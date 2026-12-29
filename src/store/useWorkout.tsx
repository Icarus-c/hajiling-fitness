import { useCallback, useRef, useState, type ReactNode, type RefObject } from "react";
import { decideAfterSet, supersetLabel } from "../core/superset";
import { loadPrefs } from "../core/prefs";
import { cooldownPlan } from "../core/warmup";
import { resolveRest } from "../core/rest";
import { todayStr } from "../core/seed";
import {
  applyToggleSet, buildActiveWorkout, collectPRs, doneSetCount,
  incompleteEntries, insertAddedSet, moveEntryToEnd, nextUntrainedWrap,
  recomputeSetPR, sessionFromActive,
} from "../core/workoutMachine";
import type { AppState } from "../core/types";
import { vibrateTap } from "../native/feedback";
import { CheckList } from "../components/warmup";
import type { Page } from "./context";

interface WorkoutDeps {
  stateRef: RefObject<AppState>;
  update: (mutate: (draft: AppState) => void) => void;
  toast: (msg: string) => void;
  go: (p: Page) => void;
  openSheet: (node: ReactNode) => void;
  closeSheet: () => void;
  latestWeight: number;
  startTimer: (sec: number, label?: string | null) => void;
  stopTimer: () => void;
  /** 记账/放弃后立即落盘（不等写盘防抖窗口） */
  flushSaver: () => void;
}

const TRAIN_CURSOR_KEY = "hajiling-train-cursor";

/**
 * 训练编排：开练、打卡、加组、推进、完成/放弃。
 * 状态变换走 core/workoutMachine 纯函数，这里只管副作用
 * （toast、休息计时、震动、结算弹层、跳转）。
 */
export function useWorkout(deps: WorkoutDeps) {
  const {
    stateRef, update, toast, go, openSheet, closeSheet,
    latestWeight, startTimer, stopTimer, flushSaver,
  } = deps;
  // 当前动作游标持久化（按场次 startedAt 绑定）：杀进程/重开 App 后
  // 卡片与岛「记录本组」仍对准上次练的动作，不回落到第 1 个误打。
  const [trainIndex, setTrainIndexState] = useState<number>(() => {
    try {
      const raw = localStorage.getItem(TRAIN_CURSOR_KEY);
      const active = stateRef.current.active;
      if (!raw || !active) return 0;
      const c = JSON.parse(raw) as { startedAt?: number; index?: number };
      if (c.startedAt === active.startedAt && typeof c.index === "number"
        && c.index >= 0 && c.index < active.entries.length) return c.index;
    } catch { /* 坏存档回落 0 */ }
    return 0;
  });
  const trainIndexRef = useRef(trainIndex);
  const cursorWarnedRef = useRef(false);
  const setTrainIndex = useCallback((i: number) => {
    trainIndexRef.current = i; // 同步推进：岛连发 next+complete 不读旧下标
    setTrainIndexState(i);
    try {
      localStorage.setItem(TRAIN_CURSOR_KEY, JSON.stringify({
        startedAt: stateRef.current.active?.startedAt ?? 0, index: i,
      }));
      cursorWarnedRef.current = false;
    } catch {
      if (!cursorWarnedRef.current) { cursorWarnedRef.current = true; toast("训练位置存不下，关掉 App 可能回到第一个动作"); }
    }
  }, [stateRef, toast]);
  const [warmupDoneFor, setWarmupDoneFor] = useState<number | null>(null);

  const startWorkout = useCallback((routineId: string) => {
    const cur = stateRef.current;
    if (cur.active && cur.active.routineId !== routineId) {
      if (!window.confirm("已有一场训练进行中，放弃它改练这个？")) {
        go("train");
        return;
      }
    }
    if (!cur.active || cur.active.routineId !== routineId) {
      const r = cur.routines.find((x) => x.id === routineId);
      if (!r) return;
      if (!r.exercises.length) { toast("这个训练日还没有动作，先加动作再开练"); return; }
      const bw = latestWeight;
      update((draft) => {
        draft.active = buildActiveWorkout(
          r, draft.sessions, bw, todayStr(), Date.now(),
        );
      });
      setTrainIndex(0); // 新场次从第一个动作开始（续练同场次保留游标）
    }
    go("train");
  }, [stateRef, go, update, latestWeight, setTrainIndex, toast]);

  const toggleSet = useCallback((ei: number, si: number) => {
    const cur = stateRef.current;
    if (!cur.active) return;
    const entry = cur.active.entries[ei];
    const set = entry.sets[si];
    let prMsg: string | null = null;
    let exerciseDoneMsg: string | null = null;
    let nowDone = false;
    update((draft) => {
      if (!draft.active) return;
      const out = applyToggleSet(draft.active, draft.routines, draft.sessions, ei, si);
      nowDone = out.nowDone;
      prMsg = out.prMsg;
      exerciseDoneMsg = out.exerciseDoneMsg;
    });
    if (nowDone) {
      void vibrateTap();
      // 超级组：A1 打卡不休息直接切 A2 连做；A2 打卡才休息并切回 A1
      const decision = !set.warmup && cur.active
        ? decideAfterSet(cur.active.entries, ei)
        : { rest: !set.warmup, nextIndex: null };
      if (decision.rest && !set.warmup) {
        const rest = resolveRest(entry.name, cur.settings.restSec, loadPrefs().autoRest);
        startTimer(rest.seconds, rest.label);
      }
      if (!decision.rest) stopTimer();
      if (decision.nextIndex !== null && cur.active) {
        const label = supersetLabel(cur.active.entries, decision.nextIndex);
        setTrainIndex(decision.nextIndex);
        toast(decision.rest
          ? `超级组一轮完成，休息后做 ${label ?? "下一动作"}`
          : `不休息，直接做 ${label ?? "下一动作"}`);
      } else if (prMsg) toast(prMsg);
      else if (exerciseDoneMsg) {
        // 延迟提示只在用户还停在本动作时弹，已切走就不误导
        window.setTimeout(() => {
          if (trainIndexRef.current === ei) toast(exerciseDoneMsg!);
        }, 350);
      }
    }
  }, [stateRef, update, toast, startTimer, stopTimer, setTrainIndex]);

  const setField = useCallback(
    (ei: number, si: number, field: "weight" | "reps" | "rir" | "painLevel", val: number) => {
      update((draft) => {
        const entry = draft.active?.entries[ei];
        if (!entry) return;
        entry.sets[si][field] = val;
        // 已打卡组改重量/次数后 PR 跟着重算，不留幽灵徽章
        if ((field === "weight" || field === "reps") && entry.sets[si].done) {
          entry.sets[si].pr = recomputeSetPR(entry, entry.sets[si], draft.sessions);
          // 同动作已有不低于本组的 PR 时不重复标（与打卡去重口径一致）
          const pr = entry.sets[si].pr;
          if (pr) {
            const val = parseFloat(pr.value) || 0;
            const beaten = entry.sets.some((x, xi) => xi !== si && x.done && x.pr
              && x.pr.type === pr.type && (parseFloat(x.pr.value) || 0) >= val);
            if (beaten) entry.sets[si].pr = null;
          }
        }
      });
    },
    [update],
  );

  const addSet = useCallback((ei: number, warmup: boolean) => {
    update((draft) => {
      if (!draft.active) return;
      insertAddedSet(draft.active.entries[ei], warmup);
    });
  }, [update]);

  /**
   * 卡片飞走动画结束后调用：skip=器械被占挪到最后；否则进下一个未练
   * 动作（后面没有就绕回前面漏练的，超级组 A1 不会被锁死回不去）。
   * 下标读同步 ref，岛按钮连发时不读渲染前的旧值。
   */
  const advanceAfterFly = useCallback((skip: boolean) => {
    const cur = stateRef.current;
    if (!cur.active) return;
    const entries = cur.active.entries;
    const idx = Math.min(Math.max(trainIndexRef.current, 0), entries.length - 1);
    if (skip) {
      if (idx >= entries.length - 1) {
        toast("已经是最后一个动作了");
        return;
      }
      const movedName = entries[idx]?.name;
      const reordered = moveEntryToEnd(entries, idx);
      update((draft) => {
        if (!draft.active) return;
        draft.active.entries = moveEntryToEnd(draft.active.entries, idx);
      });
      // 焦点落到挪走后当前位置起第一个未练动作（没有就绕回前面）
      const target = reordered.findIndex(
        (x, i) => i >= idx && x.sets.some((y) => !y.warmup && !y.done),
      );
      const wrap = target >= 0 ? target : nextUntrainedWrap(reordered, idx);
      setTrainIndex(wrap >= 0 ? wrap : idx);
      toast(`「${movedName}」器械被占，挪到最后`);
      return;
    }
    const nextIdx = nextUntrainedWrap(entries, idx);
    if (nextIdx >= 0) setTrainIndex(nextIdx);
    else if (entries[idx]?.sets.some((y) => !y.warmup && !y.done)) {
      toast("只剩这个动作没练完了");
    } else toast("全部动作练完了，点完成训练记账");
  }, [stateRef, update, toast, setTrainIndex]);

  const finishWorkout = useCallback((confirmed = false) => {
    const cur = stateRef.current;
    if (!cur.active) return;
    const a = cur.active;
    const done = doneSetCount(a);
    if (!done) {
      toast("先至少打卡一组");
      return;
    }
    const incomplete = incompleteEntries(a);

    if (incomplete.length && !confirmed) {
      openSheet(
        <>
          <div className="sheethead"><span className="kicker mono">结束检查 · CHECK</span></div>
          <h2 className="serif" style={{ fontSize: 24 }}>还有 {incomplete.length} 个动作没练完。</h2>
          <ul className="ledger">
            {incomplete.map((x) => (
              <li key={x.i}>
                <span className="no">{x.i + 1}</span>
                <span>{x.name}</span>
                <span className="dots" />
                <span className="val">{x.dw} / {x.total} 组</span>
              </li>
            ))}
          </ul>
          <p className="muted">回去补练，或者就这样记账，未练的组不会算进下次建议。</p>
          <button className="btn" onClick={closeSheet}>回去补练</button>
          <div style={{ height: 10 }} />
          <button className="btn redbtn" onClick={() => { closeSheet(); finishWorkout(true); }}>
            就这样完成，记入账本
          </button>
        </>,
      );
      return;
    }

    const prs = collectPRs(a);
    update((draft) => {
      if (!draft.active) return;
      draft.sessions.push(sessionFromActive(draft.active, Date.now()));
      draft.active = null;
    });
    stopTimer();
    flushSaver(); // 记账完成立即落盘，不等防抖窗口
    const cooldown = cooldownPlan(a.entries.filter((e) => e.sets.some((x) => x.done && !x.warmup)).map((e) => ({ name: e.name, muscle: e.muscle })));
    openSheet(
      <>
        <h2 className="serif">练完了，记上了</h2>
        <p className="muted">
          共 {done} 组。
          {prs.length > 0 && (
            <>
              <br /><b>本场新纪录：</b><br />
              {prs.map((p) => <span key={p}>{p}<br /></span>)}
            </>
          )}
          <br />下次打开，建议重量会按双重递进自动算好并写明理由。
        </p>
        {cooldown.length > 0 && (
          <>
            <h3 className="serif" style={{ marginTop: 14 }}>放松一下再走</h3>
            <p className="muted">练到的部位拉一拉，每项 20–30 秒，不疼为准。</p>
            <CheckList items={cooldown} />
          </>
        )}
        <button className="btn redbtn" onClick={() => { closeSheet(); go("home"); }}>
          完成，回今日页
        </button>
      </>,
    );
  }, [stateRef, update, toast, openSheet, closeSheet, go, stopTimer, flushSaver]);

  const discardWorkout = useCallback(() => {
    if (!window.confirm("放弃这场训练？已打卡的组不会保存。")) return;
    update((draft) => { draft.active = null; });
    flushSaver();
    stopTimer();
    go("home");
  }, [update, flushSaver, stopTimer, go]);

  return {
    trainIndex, setTrainIndex, warmupDoneFor, setWarmupDoneFor,
    startWorkout, toggleSet, setField, addSet, advanceAfterFly,
    finishWorkout, discardWorkout,
  };
}
