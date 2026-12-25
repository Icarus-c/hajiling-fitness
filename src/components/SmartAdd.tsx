import { useCallback, useEffect, useRef, useState } from "react";
import { parseSmartAdd, type SmartAdd } from "../core/p2";
import { todayStr } from "../core/seed";
import { parseVoiceCommand, voiceCommandLabel, type VoiceCommand } from "../core/voiceCommand";
import { listenOnce, onVoiceState, speak, voiceStatus, type VoiceStatus } from "../native/voice";
import { loadPrefs } from "../core/prefs";
import { useApp, type AppContextValue } from "../store";

/**
 * 智能添加（附录手账工具入口；训练中耳机语音在 App 层弹确认）：
 * 一句话解析「卧推 3×5 @80」待确认写入；语音指令
 * （再来一组/加两点五公斤/撤销/下一动作/打卡）直接执行并播报。
 * 识别原生优先（离线），失败明确提示并保留文字版。
 */

/** 执行语音指令，返回提示文案；无进行中训练返回 null。 */
export function executeVoiceCommand(
  app: AppContextValue, cmd: VoiceCommand,
): string | null {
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
      if (!targets.length) return "这个动作组都打完了，没法调重量";
      updateState((draft) => {
        const e = draft.active?.entries[trainIndex];
        if (!e) return;
        for (const i of targets) {
          e.sets[i].weight = Math.max(0, Math.round((e.sets[i].weight + cmd.delta) * 100) / 100);
        }
      });
      break;
    }
    case "undo": {
      // 撤销当前动作最后一组已打卡；当前没有就往前找
      for (let ei = trainIndex; ei >= 0; ei--) {
        const sets = active.entries[ei].sets;
        for (let si = sets.length - 1; si >= 0; si--) {
          if (sets[si].done && !sets[si].warmup) {
            toggleSet(ei, si);
            return voiceCommandLabel(cmd);
          }
        }
      }
      return "还没有打卡的组可撤销";
    }
    case "next":
      advanceAfterFly(false);
      break;
    case "check": {
      const si = entry.sets.findIndex((x) => !x.warmup && !x.done);
      if (si < 0) return "这个动作组都打完了";
      toggleSet(trainIndex, si);
      break;
    }
    case "rest":
      return "打卡后会自动开始休息计时";
  }
  return voiceCommandLabel(cmd);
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
  if (s.sessionActive) parts.push("耳机语音已开启");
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

export function SmartAddCard() {
  const app = useApp();
  const { state, toast } = app;
  const [text, setText] = useState("");
  const [parsed, setParsed] = useState<SmartAdd | null>(null);
  const [target, setTarget] = useState<"active" | "session" | "plan">(
    state.active ? "active" : "session",
  );
  const [listening, setListening] = useState(false);
  const [status, setStatus] = useState<VoiceStatus | null>(null);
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
    const offVoiceState = onVoiceState((voiceState) => {
      if (voiceState.startsWith("permission")) void refreshStatus();
    });
    const onVisible = () => {
      if (document.visibilityState === "visible") void refreshStatus();
    };
    window.addEventListener("focus", onVisible);
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      statusSeqRef.current += 1;
      offVoiceState();
      window.removeEventListener("focus", onVisible);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [refreshStatus]);

  const handleText = (t: string, fromVoice: boolean) => {
    const cmd = parseVoiceCommand(t);
    if (cmd && state.active) {
      const msg = executeVoiceCommand(app, cmd);
      if (msg) {
        toast(msg);
        if (fromVoice && loadPrefs().restSpeech) speak(msg);
        setText("");
        setParsed(null);
        return;
      }
    }
    const p = parseSmartAdd(t);
    setParsed(p);
    if (!p) toast("没解析出来，试试「卧推 3×5 @80」或说「再来一组」");
  };

  const listen = async () => {
    setListening(true);
    try {
      const heard = await listenOnce();
      setText(heard);
      handleText(heard, true);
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
    <div className="card">
      <h3 className="serif">🎙 智能添加</h3>
      <p className="muted">
        一句话填卡片，如「卧推 3×5 @80」；训练中也可说「再来一组」「加两点五公斤」
        「撤销」「下一动作」。动作类先确认再写入。
      </p>
      <div className="toolrow">
        <input value={text} onChange={(e) => setText(e.target.value)}
          placeholder="卧推 3×5 @80" aria-label="智能添加文字" />
        <button className="btn small ghost" onClick={listen} disabled={listening}>
          {listening ? "听着…" : "🎙 语音"}
        </button>
      </div>
      <p className="muted small">{voiceStatusHint(status)}</p>
      <div style={{ height: 8 }} />
      <button className="btn" onClick={() => handleText(text, false)}>解析</button>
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
