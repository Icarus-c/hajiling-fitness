import { useCallback, useEffect, useRef, useState } from "react";
import { parseSmartAdd, type SmartAdd } from "../core/p2";
import { todayStr } from "../core/seed";
import {
  decideFinishExercise, parseVoiceCommand, pickVoiceCandidate, voiceCommandLabel,
  type VoiceCommand,
} from "../core/voiceCommand";
import { resolveRest } from "../core/rest";
import {
  applyCompleteRemainingSets, moveEntryToEnd, nextUntrainedIndex, nextUntrainedWrap,
} from "../core/workoutMachine";
import { vibrateTap } from "../native/feedback";
import { listenCandidates, onVoiceState, speak, stopListening, voiceStatus, type VoiceStatus } from "../native/voice";
import { loadPrefs } from "../core/prefs";
import {
  shouldUseVoiceAiFallback, voiceAiResultLabel, type VoiceAiResult,
} from "../core/voiceAi";
import { parseUnknownVoiceWithAi } from "./voiceAiFallback";
import { useApp, type AppContextValue } from "../store";

/**
 * 智能添加（快捷记录与附录手账工具入口；训练中耳机语音在 App 层弹确认）：
 * 一句话解析「卧推 3×5 @80」待确认写入；语音指令
 * （再来一组/加两点五公斤/撤销/下一动作/打卡）直接执行并播报。
 * 识别原生优先（离线），失败明确提示并保留文字版。
 */

export interface VoiceExecResult {
  msg: string;
  /** 「这个动作做完了」剩多组：界面需语音确认（全部打卡/只切下一个）。 */
  confirmRemaining?: number;
}

const remainingFormal = (e: { sets: { warmup: boolean; done: boolean }[] }) =>
  e.sets.filter((x) => !x.warmup && !x.done).length;

function currentSetInfo(app: AppContextValue): string {
  const active = app.state.active;
  const entry = active?.entries[app.trainIndex];
  if (!entry) return "没有进行中的动作";
  const si = entry.sets.findIndex((x) => !x.warmup && !x.done);
  if (si < 0) return `${entry.name}已全部打卡`;
  const formal = entry.sets.filter((x) => !x.warmup);
  const nth = formal.indexOf(entry.sets[si]) + 1;
  return `${entry.name}，第${nth}组，${entry.sets[si].weight}公斤${entry.sets[si].reps}次`;
}

/**
 * 完成当前动作：all=剩余组一次性批量补打卡后切换；skipOnly=只切换。
 * 批量打卡走纯状态变换，不逐组 toggleSet——不开组间休息表、不连震、
 * 不弹延迟「点下一个」提示；切换目标先算好（补卡只影响当前动作，
 * 不影响其他动作未练状态），后面没有未练就绕回前面漏练的。
 * 返回播报文案。
 */
export function finishExerciseNow(
  app: AppContextValue, mode: "all" | "skipOnly",
): string {
  const { state, trainIndex } = app;
  const entries = state.active?.entries ?? [];
  const entry = entries[trainIndex];
  if (!entry) return "没有进行中的动作";
  const nextIdx = nextUntrainedWrap(entries, trainIndex);
  let prNote = "";
  if (mode === "all") {
    let prs: string[] = [];
    app.updateState((draft) => {
      if (!draft.active) return;
      prs = applyCompleteRemainingSets(
        draft.active, draft.routines, draft.sessions, trainIndex,
      ).prs;
    });
    void vibrateTap(); // 只震一次
    if (prs.length) prNote = `，${prs[0]}`;
  }
  app.stopRest(); // 切动作后旧组间休息表一并清掉，不残留倒计时
  if (nextIdx < 0) return `${entry.name}完成，没有未练完的动作了${prNote}`;
  app.setTrainIndex(nextIdx);
  return `${entry.name}完成，下一个${entries[nextIdx].name}${prNote}`;
}

/** 执行语音指令；无进行中训练返回 null。 */
export function executeVoiceCommand(
  app: AppContextValue, cmd: VoiceCommand,
): VoiceExecResult | null {
  const { state, trainIndex, toggleSet, addSet, advanceAfterFly, updateState } = app;
  const active = state.active;
  if (!active) return null;
  const entry = active.entries[trainIndex];
  if (!entry) return null;
  switch (cmd.kind) {
    case "addSet":
      addSet(trainIndex, false);
      break;
    case "weightDelta": {
      const si = entry.sets.findIndex((x) => !x.warmup && !x.done);
      const targets = si >= 0
        ? entry.sets.map((x, i) => (i >= si && !x.warmup && !x.done ? i : -1)).filter((i) => i >= 0)
        : [];
      if (!targets.length) return { msg: "这个动作组都打完了，没法调重量" };
      updateState((draft) => {
        const e = draft.active?.entries[trainIndex];
        if (!e) return;
        for (const i of targets) {
          e.sets[i].weight = Math.max(0, Math.round((e.sets[i].weight + cmd.delta) * 100) / 100);
        }
      });
      return {
        msg: `${voiceCommandLabel(cmd)}，现在 ${Math.max(0, Math.round((entry.sets[si].weight + cmd.delta) * 100) / 100)} 公斤`,
      };
    }
    case "undo": {
      // 撤销当前动作最后一组已打卡；当前没有就往前找
      for (let ei = trainIndex; ei >= 0; ei--) {
        const sets = active.entries[ei].sets;
        for (let si = sets.length - 1; si >= 0; si--) {
          if (sets[si].done && !sets[si].warmup) {
            toggleSet(ei, si);
            return { msg: voiceCommandLabel(cmd) };
          }
        }
      }
      return { msg: "还没有打卡的组可撤销" };
    }
    case "next": {
      const nextIdx = nextUntrainedIndex(active.entries, trainIndex);
      if (nextIdx < 0) return { msg: "后面没有未练完的动作了" };
      advanceAfterFly(false);
      return { msg: `下一个${active.entries[nextIdx].name}` };
    }
    case "check": {
      const si = entry.sets.findIndex((x) => !x.warmup && !x.done);
      if (si < 0) return { msg: "这个动作组都打完了" };
      toggleSet(trainIndex, si);
      break;
    }
    case "startSet":
      app.stopRest();
      return { msg: currentSetInfo(app) };
    case "finishExercise": {
      const remaining = remainingFormal(entry);
      if (remaining === 0) return { msg: finishExerciseNow(app, "skipOnly") };
      if (decideFinishExercise(remaining) === "confirm") {
        return {
          // 提问话术与触发词解耦：原句不再含「全部打卡/只切下一个」，
          // TTS 外放被麦克风收回也不会自己命中确认（V1 自回声防线之一）
          msg: `还剩${remaining}组，要全部记完吗？说确认，或说只跳过`,
          confirmRemaining: remaining,
        };
      }
      return { msg: finishExerciseNow(app, "all") };
    }
    case "rest": {
      if (app.timer && !cmd.seconds) {
        return { msg: `正在休息，还剩${app.timer.leftSec}秒` };
      }
      const sec = cmd.seconds
        ?? resolveRest(entry.name, state.settings.restSec, loadPrefs().autoRest).seconds;
      app.startRest(sec, cmd.seconds ? null : resolveRest(
        entry.name, state.settings.restSec, loadPrefs().autoRest).label);
      return { msg: `休息${sec}秒` };
    }
    case "restPlus":
      if (app.timer) app.restPlusBy(cmd.seconds);
      else app.startRest(cmd.seconds);
      return { msg: `多歇${cmd.seconds}秒` };
    case "repeatLast": {
      // 上一组已打卡正式组（优先当前动作，再往前找）
      let prev: { weight: number; reps: number } | null = null;
      for (let ei = trainIndex; ei >= 0 && !prev; ei--) {
        const sets = active.entries[ei].sets;
        for (let si = sets.length - 1; si >= 0; si--) {
          if (sets[si].done && !sets[si].warmup) { prev = sets[si]; break; }
        }
      }
      if (!prev) return { msg: "还没有上一组可同上，先打卡一组" };
      const si = entry.sets.findIndex((x) => !x.warmup && !x.done);
      if (si < 0) return { msg: "这个动作组都打完了，说再来一组先加组" };
      const { weight, reps } = prev;
      updateState((draft) => {
        const s = draft.active?.entries[trainIndex]?.sets[si];
        if (s) { s.weight = weight; s.reps = reps; }
      });
      toggleSet(trainIndex, si);
      return { msg: `同上，${weight}公斤${reps}次，已打卡` };
    }
    case "correctReps":
    case "correctWeight": {
      for (let ei = trainIndex; ei >= 0; ei--) {
        const sets = active.entries[ei].sets;
        for (let si = sets.length - 1; si >= 0; si--) {
          if (sets[si].done && !sets[si].warmup) {
            const name = active.entries[ei].name;
            // 走 setField：已打卡组改重量/次数同步重算 PR，不留幽灵徽章
            if (cmd.kind === "correctReps") app.setField(ei, si, "reps", cmd.reps);
            else app.setField(ei, si, "weight", cmd.weight);
            return {
              msg: cmd.kind === "correctReps"
                ? `${name}上一组改成${cmd.reps}次`
                : `${name}上一组改成${cmd.weight}公斤`,
            };
          }
        }
      }
      return { msg: "还没有打卡的组可改" };
    }
    case "queryLast": {
      const want = cmd.name ?? entry.name;
      const sessions = [...state.sessions].sort((a, b) => b.date.localeCompare(a.date));
      for (const s of sessions) {
        const e = s.entries.find((x) =>
          x.name === want || x.name.includes(want) || want.includes(x.name));
        const formal = e?.sets.filter((x) => !x.warmup && x.done) ?? [];
        if (!e || !formal.length) continue;
        const best = formal.reduce((a, x) => (x.weight > a.weight ? x : a), formal[0]);
        return {
          msg: `上次${e.name}是${s.date}，${formal.length}组，最重${best.weight}公斤${best.reps}次`,
        };
      }
      return { msg: `没找到${want}的历史记录` };
    }
    case "occupied": {
      if (trainIndex >= active.entries.length - 1) {
        return { msg: "已经是最后一个动作了" };
      }
      const name = entry.name;
      // 先模拟重排算准下一个是谁，播报名与实跳一致，不谎报
      const reordered = moveEntryToEnd(active.entries, trainIndex);
      const target = reordered.findIndex(
        (x, i) => i >= trainIndex && x.sets.some((y) => !y.warmup && !y.done),
      );
      const wrap = target >= 0 ? target : nextUntrainedWrap(reordered, trainIndex);
      advanceAfterFly(true);
      return {
        msg: wrap >= 0
          ? `${name}器械被占，挪到最后，先做${reordered[wrap].name}`
          : `${name}器械被占，挪到最后`,
      };
    }
    case "adjustByInc": {
      const delta = cmd.sign * (entry.inc > 0 ? entry.inc : 2.5);
      return executeVoiceCommand(app, { kind: "weightDelta", delta });
    }
    case "restPause":
      if (!app.timer) return { msg: "现在没在休息" };
      app.timerPauseToggle();
      return { msg: app.timer.paused ? "休息继续" : "休息暂停" };
    case "restSkip":
      if (!app.timer) return { msg: currentSetInfo(app) };
      app.timerSkip();
      return { msg: `跳过休息，${currentSetInfo(app)}` };
    case "queryRemaining": {
      const cur = remainingFormal(entry);
      const all = active.entries.reduce((a, e) => a + remainingFormal(e), 0);
      return { msg: `${entry.name}还剩${cur}组，全场还剩${all}组` };
    }
    case "queryRest":
      return {
        msg: app.timer
          ? `休息还剩${app.timer.leftSec}秒${app.timer.paused ? "，已暂停" : ""}`
          : "现在没在休息",
      };
    case "queryNext": {
      const nextIdx = nextUntrainedWrap(active.entries, trainIndex);
      const next = nextIdx >= 0 ? active.entries[nextIdx] : undefined;
      if (!next) return { msg: "没有下一个动作了" };
      const si = next.sets.findIndex((x) => !x.warmup && !x.done);
      return {
        msg: `下一个${next.name}，${next.sets[si].weight}公斤${next.sets[si].reps}次`,
      };
    }
  }
  return { msg: voiceCommandLabel(cmd) };
}

/** 把智能添加解析结果写入目标（active/session/plan），成功返回 true。 */
export function writeSmartAdd(
  app: AppContextValue, p: SmartAdd, target: "active" | "session" | "plan",
): boolean {
  const { state, updateState } = app;
  if (target === "active" && !state.active) return false;
  if (target === "plan" && !state.routines.length) return false;
  updateState((draft) => {
    if (target === "active" && draft.active) {
      draft.active.entries.push({
        exId: `smart-${p.name}`, name: p.name, note: "智能添加",
        repsMin: Math.max(1, p.reps - 2), repsMax: p.reps + 2, inc: 2.5,
        suggestion: { weight: p.weight, reps: p.reps, kind: "first", reason: "智能添加预填" },
        sets: Array.from({ length: p.sets }, () => ({
          weight: p.weight, reps: p.reps, rir: 3, warmup: false, done: false, pr: null,
        })),
      });
    } else if (target === "session") {
      draft.sessions.push({
        id: Date.now(), date: todayStr(), name: "智能添加", routineId: "",
        entries: [{
          exId: `smart-${p.name}`, name: p.name,
          sets: Array.from({ length: p.sets }, () => ({
            weight: p.weight, reps: p.reps, rir: 3, warmup: false, done: true, pr: null,
          })),
        }],
      });
    } else if (draft.routines[0]) {
      draft.routines[0].exercises.push({
        exId: `smart-${p.name}`, name: p.name, sets: p.sets, reps: p.reps,
        repsMin: Math.max(1, p.reps - 2), repsMax: p.reps + 2,
        inc: 2.5, startWeight: p.weight, note: "智能添加",
      });
    }
  });
  return true;
}

export function voiceStatusHint(s: VoiceStatus | null): string {
  if (!s) return "语音状态检测中…";
  if (!s.native) return "网页/旧包：语音走浏览器能力，可能不可用，文字版照常。";
  if (!s.recognizerAvailable) return "这台设备没有语音识别服务，文字版照常可用。";
  const parts = [s.onDeviceAvailable ? "离线识别可用" : "系统识别（可能联网）"];
  parts.push(s.micPermission ? "麦克风已授权" : "麦克风未授权，点语音时会申请");
  if (s.sessionActive) parts.push("耳机语音已开启（无媒体大卡模式，双击无反应先查下方最近耳机键）");
  if (s.sessionActive && s.otherMusicActive) {
    parts.push(`检测到其他音乐播放，媒体键抢占中（已抢回${s.reclaimCount ?? 0}次）`);
  }
  if (s.recognizerPackage) parts.push(`识别服务 ${s.recognizerPackage}`);
  parts.push(s.recognizerIntentAvailable ? "系统识别界面兜底可用" : "系统识别界面不可用");
  if (s.lastScoState) parts.push(`蓝牙麦克风通道 ${s.bluetoothScoOn ? "已连接" : s.lastScoState}`);
  if (s.lastRecognizerErrorCode) {
    parts.push(`最近识别错误码 ${s.lastRecognizerErrorCode}（${s.lastRecognizerErrorStage || "?"}）`);
  }
  if (s.lastKeyAt) {
    const t = new Date(s.lastKeyAt);
    const hh = String(t.getHours()).padStart(2, "0");
    const mm = String(t.getMinutes()).padStart(2, "0");
    const ss = String(t.getSeconds()).padStart(2, "0");
    parts.push(`最近耳机键 ${hh}:${mm}:${ss} 键码${s.lastKeyCode ?? "?"} ${s.lastKeyAction || "未识别"}（${s.lastKeySource || "?"}，共${s.keyEventCount ?? 0}次）`);
  } else if (s.native) {
    parts.push("还没收到过耳机键（训练中双击后回来查这里）");
  }
  return parts.join(" · ");
}

export function SmartAddCard({ inSheet = false }: { inSheet?: boolean }) {
  const app = useApp();
  const { state, toast } = app;
  const [text, setText] = useState("");
  const [parsed, setParsed] = useState<SmartAdd | null>(null);
  const [target, setTarget] = useState<"active" | "session" | "plan">(
    state.active ? "active" : "session",
  );
  const [listening, setListening] = useState(false);
  const [aiBusy, setAiBusy] = useState(false);
  const [aiPending, setAiPending] = useState<{ heard: string; result: VoiceAiResult } | null>(null);
  const [aiFinish, setAiFinish] = useState<number | null>(null);
  const [status, setStatus] = useState<VoiceStatus | null>(null);
  const [listenMode, setListenMode] = useState("");
  const statusSeqRef = useRef(0);

  // 状态行只作展示，识别是否放行由原生 listen() 实时查权限决定；
  // 授权事件、回前台、每次识别结束都重新向原生取，避免旧状态滞留。
  const refreshStatus = useCallback(async () => {
    const seq = ++statusSeqRef.current;
    const s = await voiceStatus();
    if (seq === statusSeqRef.current) setStatus(s);
    return s;
  }, []);

  useEffect(() => {
    void refreshStatus();
    const offVoiceState = onVoiceState((voiceState, detail) => {
      if (voiceState.startsWith("permission")) void refreshStatus();
      if (voiceState === "retryOnline") setListenMode("离线识别失败，已切系统在线识别");
      else if (voiceState === "retryIntent") setListenMode("已切系统识别界面");
      else if (voiceState === "listening" && detail?.mode) {
        setListenMode(`识别中（${detail.mode}）`);
      }
    });
    const onVisible = () => {
      if (document.visibilityState === "visible") void refreshStatus();
    };
    window.addEventListener("focus", onVisible);
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      statusSeqRef.current += 1;
      void stopListening(); // 卸载停在途识别，防迟到结果
      offVoiceState();
      window.removeEventListener("focus", onVisible);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [refreshStatus]);

  const handleText = async (t: string, fromVoice: boolean) => {
    setAiPending(null);
    setAiFinish(null);
    const cmd = parseVoiceCommand(t);
    if (cmd && state.active) {
      const res = executeVoiceCommand(app, cmd);
      if (res) {
        toast(res.msg);
        if (fromVoice && loadPrefs().voiceFeedback) speak(res.msg);
        setText("");
        setParsed(null);
        return;
      }
    }
    const p = parseSmartAdd(t);
    setParsed(p);
    if (p) return;
    // 本地没听懂：语音句送已配 AI 解析，确认后才执行
    if (fromVoice && loadPrefs().voiceAiFallback && shouldUseVoiceAiFallback(t)) {
      setAiBusy(true);
      toast(`本地没听懂，问 AI 解析「${t}」…`);
      try {
        const result = await parseUnknownVoiceWithAi(t, {
          currentExercise: state.active?.entries[app.trainIndex]?.name,
          exercises: state.active?.entries.map((e) => e.name),
        });
        if (!result) {
          toast(`AI 也没解析出来「${t}」，换个说法或说「再来一组」`);
          return;
        }
        if (result.type === "smartAdd") {
          setParsed(result.smart);
          toast("AI 解析好了，确认后写入");
        } else {
          setAiPending({ heard: t, result });
        }
      } catch (e) {
        toast(e instanceof Error ? e.message : "AI 解析失败，换个说法");
      } finally {
        setAiBusy(false);
      }
      return;
    }
    toast("没解析出来，试试「卧推 3×5 @80」或说「再来一组」");
  };

  const confirmAi = () => {
    if (!aiPending || aiPending.result.type !== "command") return;
    const cmd = aiPending.result.cmd;
    setAiPending(null);
    if (!state.active) {
      toast("没有进行中的训练，先开练再用语音指令");
      return;
    }
    const res = executeVoiceCommand(app, cmd);
    if (res?.confirmRemaining) {
      setAiFinish(res.confirmRemaining);
      toast(res.msg);
      if (loadPrefs().voiceFeedback) speak(res.msg);
    } else if (res) {
      toast(res.msg);
      if (loadPrefs().voiceFeedback) speak(res.msg);
      setText("");
    }
  };

  const listen = async () => {
    setListening(true);
    setListenMode("");
    try {
      const result = await listenCandidates("dictation");
      setListenMode(`本次识别：${result.mode}${result.offline ? "（离线）" : ""}`);
      const picked = pickVoiceCandidate(result.alternatives, parseSmartAdd);
      if (picked.ambiguous) {
        toast("听到了两种指令，没敢执行，再说一次");
        return;
      }
      setText(picked.text);
      await handleText(picked.text, true);
    } catch (e) {
      toast(e instanceof Error ? e.message : "语音识别失败，先用文字版");
    } finally {
      await refreshStatus();
      setListening(false);
    }
  };

  const confirm = () => {
    if (!parsed) return;
    if (!writeSmartAdd(app, parsed, target)) {
      toast(target === "active" ? "没有进行中的训练，换个写入方式" : "还没有计划，先去计划页选一套");
      return;
    }
    toast(`「${parsed.name}」已写入`);
    setParsed(null);
    setText("");
  };

  return (
    <div className={inSheet ? undefined : "card"}>
      <h3 className="serif">🎙 智能添加</h3>
      <p className="muted">
        一句话填卡片，如「卧推 3×5 @80」或「卧推六十公斤八个」；训练中也可自然说
        「同上」「刚才那组改七个」「上次卧推多少」「器械被占」「太重了」。
        动作类先确认再写入。
      </p>
      <div className="toolrow">
        <input value={text} onChange={(e) => setText(e.target.value)}
          placeholder="卧推 3×5 @80" aria-label="智能添加文字" />
        <button className="btn small ghost" onClick={listen} disabled={listening}>
          {listening ? "听着…" : "🎙 语音"}
        </button>
      </div>
      <p className="muted small">{voiceStatusHint(status)}{listenMode ? ` · ${listenMode}` : ""}</p>
      <div style={{ height: 8 }} />
      <button className="btn" onClick={() => void handleText(text, false)} disabled={aiBusy}>{aiBusy ? "AI 解析中…" : "解析"}</button>
      {aiPending && (
        <div className="toolconfirm">
          <span className="muted">你说：「{aiPending.heard}」AI 这么理解，确认才执行</span>
          <b className="serif">{voiceAiResultLabel(aiPending.result)}</b>
          <button className="btn redbtn" onClick={confirmAi}>确认执行</button>
          <button className="btn ghost" onClick={() => setAiPending(null)}>不是这个，取消</button>
        </div>
      )}
      {aiFinish !== null && (
        <div className="toolconfirm">
          <b className="serif">还剩 {aiFinish} 组</b>
          <button className="btn redbtn" onClick={() => {
            setAiFinish(null); toast(finishExerciseNow(app, "all")); setText("");
          }}>剩余组全部打卡</button>
          <button className="btn ghost" onClick={() => {
            setAiFinish(null); toast(finishExerciseNow(app, "skipOnly")); setText("");
          }}>只切下一个</button>
        </div>
      )}
      {parsed && (
        <div className="toolconfirm">
          <b className="serif">{parsed.name}</b>
          <span>{parsed.sets} 组 × {parsed.reps} 次 @ {parsed.weight}kg</span>
          <select value={target} onChange={(e) => setTarget(e.target.value as typeof target)}
            aria-label="写入方式">
            <option value="active">加入当前训练</option>
            <option value="session">记为今日训练</option>
            <option value="plan">加入计划第一天</option>
          </select>
          <button className="btn redbtn" onClick={confirm}>确认写入</button>
        </div>
      )}
    </div>
  );
}
