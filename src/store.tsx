import {
  createContext, useCallback, useContext, useEffect, useRef, useState,
  type ReactNode,
} from "react";
import { detectPR, suggest } from "./core/logic";
import { parseOpenGym, toOpenGymPlan, type OpenGymFile } from "./core/opengym";
import { parsePlanImport } from "./core/planImport";
import { decideAfterSet, sanitizeSupersets, supersetLabel } from "./core/superset";
import { loadPrefs, updatePrefs } from "./core/prefs";
import { cooldownPlan } from "./core/warmup";
import { resolveRest } from "./core/rest";
import { CheckList } from "./components/warmup";
import { todayStr } from "./core/seed";
import type { AppState, Routine, Settings } from "./core/types";
import { repository } from "./data/repository";
import {
  cancelRestNotification, scheduleRestNotification, vibrateRestDone, vibrateTap,
} from "./native/feedback";
import {
  drainIslandActions, hideIsland, islandContentForWorkout, onIslandAction,
  showTrainingIsland, type QueuedIslandAction,
} from "./native/island";

export type Page = "home" | "plan" | "train" | "food" | "more" | "coach" | "settings" | "muscle" | "tutorial" | "library" | "superset" | "stats";

interface TimerState {
  endAt: number;
  leftSec: number;
  totalSec: number;
  /** 休息暂停中：倒计时冻结，岛/App 横幅按钮变「继续」 */
  paused: boolean;
  /** 休息建议小字（如「复合动作 · 建议歇 180 秒」），手动全局模式为 null */
  label: string | null;
}

interface AppContextValue {
  state: AppState;
  page: Page;
  go: (p: Page) => void;
  toast: (msg: string) => void;
  toastMsg: string | null;
  sheet: ReactNode | null;
  openSheet: (node: ReactNode) => void;
  closeSheet: () => void;
  selectedRoutine: string | null;
  setSelectedRoutine: (id: string | null) => void;
  trainIndex: number;
  setTrainIndex: (i: number) => void;
  /** 热身卡已处理（完成/跳过）的训练 startedAt；岛图标热身态判定用 */
  warmupDoneFor: number | null;
  setWarmupDoneFor: (startedAt: number | null) => void;
  timer: TimerState | null;
  timerPlus: () => void;
  timerSkip: () => void;
  timerPauseToggle: () => void;
  latestWeight: number;
  proteinToday: number;
  startWorkout: (routineId: string) => void;
  toggleSet: (ei: number, si: number) => void;
  setField: (ei: number, si: number, field: "weight" | "reps" | "rir", val: number) => void;
  addSet: (ei: number, warmup: boolean) => void;
  advanceAfterFly: (skip: boolean) => void;
  finishWorkout: (confirmed?: boolean) => void;
  discardWorkout: () => void;
  addFood: (name: string, protein: number) => void;
  deleteFood: (id: number) => void;
  saveWeight: (w: number) => void;
  updateSettings: (patch: Partial<Settings>) => void;
  importOpenGym: (file: File) => void;
  /** 统一导入：备份 JSON / openGym / 简单计划格式，自动识别。成功返回 true。 */
  importAnyText: (text: string) => boolean;
  /** 采用计划（模板/导入）：替换 routines，训练记录保留。 */
  applyRoutines: (routines: Routine[]) => void;
  /** 向导完成：写身高/体重/目标/蛋白质（可空）+ 计划（可空），标记 onboarded。 */
  completeOnboarding: (data: {
    routines?: Routine[]; heightCm?: number; weight?: number;
    targetWeight?: number; proteinTarget?: number;
  }) => void;
  showOnboarding: boolean;
  setShowOnboarding: (v: boolean) => void;
  exportOpenGym: () => void;
  exportBackup: () => void;
}

const Ctx = createContext<AppContextValue | null>(null);

export function useApp(): AppContextValue {
  const v = useContext(Ctx);
  if (!v) throw new Error("useApp must be used inside AppProvider");
  return v;
}

function download(name: string, obj: unknown) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(
    new Blob([JSON.stringify(obj, null, 2)], { type: "application/json" }),
  );
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}

export function AppProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<AppState>(() => repository.load());
  const [page, setPage] = useState<Page>("home");
  const [toastMsg, setToastMsg] = useState<string | null>(null);
  const [sheet, setSheet] = useState<ReactNode | null>(null);
  const [selectedRoutine, setSelectedRoutine] = useState<string | null>(null);
  const [showOnboarding, setShowOnboarding] = useState<boolean>(() => {
    const init = repository.load();
    const hasData = init.routines.length > 0 || init.sessions.length > 0
      || init.weighIns.length > 0;
    return !loadPrefs().onboarded && !hasData;
  });
  const [trainIndex, setTrainIndex] = useState(0);
  const [warmupDoneFor, setWarmupDoneFor] = useState<number | null>(null);
  const [timer, setTimer] = useState<TimerState | null>(null);
  const toastTimer = useRef<number | undefined>(undefined);
  const stateRef = useRef(state);
  stateRef.current = state;

  const update = useCallback((mutate: (draft: AppState) => void) => {
    setState((prev) => {
      const draft = structuredClone(prev);
      mutate(draft);
      repository.save(draft);
      return draft;
    });
  }, []);

  const toast = useCallback((msg: string) => {
    setToastMsg(msg);
    window.clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => setToastMsg(null), 2600);
  }, []);

  const closeSheet = useCallback(() => setSheet(null), []);
  const openSheet = useCallback((node: ReactNode) => setSheet(node), []);

  const go = useCallback((p: Page) => {
    setSheet(null);
    setPage(p);
    if (p !== "train") window.scrollTo({ top: 0 });
  }, []);

  const latestWeight = (() => {
    const w = state.weighIns.slice().sort((a, b) => a.date.localeCompare(b.date));
    return w.length ? w[w.length - 1].weight : 0;
  })();

  const proteinToday = state.food
    .filter((f) => f.date === todayStr())
    .reduce((a, f) => a + (+f.protein || 0), 0);

  /* ---------- 休息计时 ---------- */
  const stopTimer = useCallback(() => {
    setTimer(null);
    void cancelRestNotification();
  }, []);

  const startTimer = useCallback((sec: number, label: string | null = null) => {
    setTimer({ endAt: Date.now() + sec * 1000, leftSec: sec, totalSec: sec, paused: false, label });
    void scheduleRestNotification(sec);
  }, []);

  useEffect(() => {
    if (!timer || timer.paused) return;
    const int = window.setInterval(() => {
      const left = Math.max(0, Math.round((timer.endAt - Date.now()) / 1000));
      if (left <= 0) {
        window.clearInterval(int);
        setTimer(null);
        toast("休息结束，开始下一组");
        void vibrateRestDone();
      } else {
        setTimer((t) => (t ? { ...t, leftSec: left } : t));
      }
    }, 250);
    return () => window.clearInterval(int);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [timer?.endAt, timer?.paused]);

  /* ---------- 灵动岛/焦点通知同步 ----------
   * 训练状态/当前动作/休息倒计时任一变化就同步上岛；无训练或开关关则撤岛。
   * 内容去重，避免改重量等无关状态变化刷通知。休息 leftSec 每秒变一次。 */
  const islandPayloadRef = useRef<string>("");
  useEffect(() => {
    if (!state.active || !loadPrefs().islandNotification) {
      if (islandPayloadRef.current) {
        islandPayloadRef.current = "";
        void hideIsland();
      }
      return;
    }
    const content = islandContentForWorkout(
      state.active, trainIndex, timer ? timer.leftSec : null, timer?.paused ?? false,
      warmupDoneFor !== state.active.startedAt,
    );
    const key = JSON.stringify(content);
    if (key === islandPayloadRef.current) return;
    islandPayloadRef.current = key;
    void showTrainingIsland(content);
  }, [state.active, trainIndex, timer, warmupDoneFor]);

  const timerPlus = useCallback(() => {
    setTimer((t) => {
      if (!t) return t;
      if (t.paused) {
        return { ...t, leftSec: t.leftSec + 15, totalSec: t.totalSec + 15 };
      }
      const endAt = t.endAt + 15000;
      void scheduleRestNotification(Math.max(1, Math.round((endAt - Date.now()) / 1000)));
      return { ...t, endAt, leftSec: Math.round((endAt - Date.now()) / 1000), totalSec: t.totalSec + 15 };
    });
  }, []);

  const timerPauseToggle = useCallback(() => {
    setTimer((t) => {
      if (!t) return t;
      if (t.paused) {
        void scheduleRestNotification(Math.max(1, t.leftSec));
        return { ...t, paused: false, endAt: Date.now() + t.leftSec * 1000 };
      }
      void cancelRestNotification();
      return {
        ...t, paused: true,
        leftSec: Math.max(0, Math.round((t.endAt - Date.now()) / 1000)),
      };
    });
  }, []);

  /* ---------- 训练 ---------- */
  const startWorkout = useCallback((routineId: string) => {
    const cur = stateRef.current;
    setTrainIndex(0);
    if (cur.active && cur.active.routineId !== routineId) {
      if (!window.confirm("已有一场训练进行中，放弃它改练这个？")) {
        go("train");
        return;
      }
    }
    if (!cur.active || cur.active.routineId !== routineId) {
      const r = cur.routines.find((x) => x.id === routineId);
      if (!r) return;
      const bw = latestWeight;
      update((draft) => {
        draft.active = {
          routineId: r.id,
          name: r.name,
          date: todayStr(),
          startedAt: Date.now(),
          entries: sanitizeSupersets(r.exercises).map((e) => {
            const sug = suggest(e, draft.sessions, bw);
            return {
              exId: e.exId, name: e.name, note: e.note,
              ...(e.supersetWith ? { supersetWith: true } : {}),
              repsMin: e.repsMin, repsMax: e.repsMax, inc: e.inc,
              suggestion: sug,
              sets: Array.from({ length: e.sets }, () => ({
                weight: sug.weight, reps: sug.reps, rir: 3,
                warmup: false, done: false, pr: null,
              })),
            };
          }),
        };
      });
    }
    go("train");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [go, update, latestWeight]);

  const toggleSet = useCallback((ei: number, si: number) => {
    const cur = stateRef.current;
    if (!cur.active) return;
    const entry = cur.active.entries[ei];
    const set = entry.sets[si];
    const nowDone = !set.done;
    let prMsg: string | null = null;
    let exerciseDoneMsg: string | null = null;
    update((draft) => {
      if (!draft.active) return;
      const e = draft.active.entries[ei];
      const s = e.sets[si];
      s.done = nowDone;
      if (nowDone) {
        const routine = draft.routines.find((r) => r.id === draft.active!.routineId);
        const exDef = routine?.exercises.find((x) => x.exId === e.exId);
        s.pr = exDef ? detectPR(exDef, s, draft.sessions) : null;
        if (s.pr) prMsg = `新纪录：${e.name} ${s.pr.type} ${s.pr.value}`;
        const work = e.sets.filter((x) => !x.warmup);
        if (!s.warmup && work.every((x) => x.done)) {
          exerciseDoneMsg = `「${e.name}」做完了，点「做完了，下一个」`;
        }
      } else {
        s.pr = null;
      }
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
      else if (exerciseDoneMsg) window.setTimeout(() => toast(exerciseDoneMsg!), 350);
    }
  }, [update, toast, startTimer, stopTimer]);

  const setField = useCallback(
    (ei: number, si: number, field: "weight" | "reps" | "rir", val: number) => {
      update((draft) => {
        if (draft.active) draft.active.entries[ei].sets[si][field] = val;
      });
    },
    [update],
  );

  const addSet = useCallback((ei: number, warmup: boolean) => {
    update((draft) => {
      if (!draft.active) return;
      const e = draft.active.entries[ei];
      const base = warmup
        ? Math.round(e.suggestion.weight * 0.5 * 2) / 2
        : e.suggestion.weight;
      const s = {
        weight: base,
        reps: warmup ? 8 : e.suggestion.reps,
        rir: warmup ? 5 : 3,
        warmup,
        done: false,
        pr: null,
      };
      if (warmup) {
        const idx = e.sets.findIndex((x) => !x.warmup);
        e.sets.splice(idx < 0 ? e.sets.length : idx, 0, s);
      } else {
        e.sets.push(s);
      }
    });
  }, [update]);

  /** 卡片飞走动画结束后调用：skip=器械被占挪到最后；否则进下一个未练动作。 */
  const advanceAfterFly = useCallback((skip: boolean) => {
    const cur = stateRef.current;
    if (!cur.active) return;
    if (skip) {
      const movedName = cur.active.entries[trainIndex]?.name;
      update((draft) => {
        if (!draft.active) return;
        const [moved] = draft.active.entries.splice(trainIndex, 1);
        draft.active.entries.push(moved);
        // 顺序变了，超级组相邻关系失效的标记清掉
        draft.active.entries = sanitizeSupersets(draft.active.entries);
      });
      toast(`「${movedName}」器械被占，挪到最后`);
      return;
    }
    const nextIdx = cur.active.entries.findIndex(
      (x, i) => i > trainIndex && x.sets.some((y) => !y.warmup && !y.done),
    );
    if (nextIdx >= 0) setTrainIndex(nextIdx);
    else toast("全部动作练完了，点完成训练记账");
  }, [trainIndex, update, toast]);

  /* ---------- 灵动岛操作按钮 ----------
   * 通知上点「记录本组 / 下一个动作 / 暂停 / +15S / 跳过」：原生先落盘队列，
   * 这里在启动、回前台、收到插件事件时统一消费执行（去重在
   * core/islandActions）。重量/次数/RIR 用卡面当前预填值。 */
  const trainIndexRef = useRef(trainIndex);
  trainIndexRef.current = trainIndex;
  const timerRef = useRef(timer);
  timerRef.current = timer;

  const handleIslandAction = useCallback((action: QueuedIslandAction) => {
    const cur = stateRef.current;
    if (!cur.active) return;
    // 点击对应的场次与当前训练不一致（旧通知/已换场次）：丢弃
    if (action.workoutStartedAt && action.workoutStartedAt !== cur.active.startedAt) return;
    if (action.kind === "completeSet") {
      const entries = cur.active.entries;
      const ei = Math.min(Math.max(trainIndexRef.current, 0), entries.length - 1);
      const entry = entries[ei];
      if (!entry) return;
      const si = entry.sets.findIndex((x) => !x.warmup && !x.done);
      if (si < 0) return; // 当前动作已全打完，不误打下一动作
      toggleSet(ei, si);
    } else if (action.kind === "nextExercise") {
      // 语义同 App 内「做完了，下一个」：未打卡组保留未打，进下一个未练动作
      advanceAfterFly(false);
    } else if (action.kind === "skipRest") {
      if (timerRef.current) {
        stopTimer();
        toast("休息跳过，开始下一组");
      }
    } else if (action.kind === "plus15") {
      if (timerRef.current) timerPlus();
    } else if (action.kind === "pauseTimer") {
      if (timerRef.current && !timerRef.current.paused) timerPauseToggle();
    } else if (action.kind === "resumeTimer") {
      if (timerRef.current?.paused) timerPauseToggle();
    }
  }, [toggleSet, stopTimer, timerPlus, timerPauseToggle, advanceAfterFly, toast]);

  const islandActionHandlerRef = useRef(handleIslandAction);
  islandActionHandlerRef.current = handleIslandAction;

  useEffect(() => {
    const drain = () => { void drainIslandActions(islandActionHandlerRef.current); };
    drain(); // 启动：进程被杀期间点的动作在这里补执行
    const off = onIslandAction(drain); // 进程活着：点击即时执行
    const onVisible = () => {
      if (document.visibilityState === "visible") drain();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      off();
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, []);

  const finishWorkout = useCallback((confirmed = false) => {
    const cur = stateRef.current;
    if (!cur.active) return;
    const a = cur.active;
    const done = a.entries.reduce((n, e) => n + e.sets.filter((s) => s.done).length, 0);
    if (!done) {
      toast("先至少打卡一组");
      return;
    }
    const incomplete = a.entries
      .map((e, i) => {
        const work = e.sets.filter((x) => !x.warmup);
        const dw = work.filter((x) => x.done).length;
        return dw < work.length ? { i, name: e.name, dw, total: work.length } : null;
      })
      .filter((x): x is { i: number; name: string; dw: number; total: number } => x !== null);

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

    const prs: string[] = [];
    a.entries.forEach((e) =>
      e.sets.forEach((s) => { if (s.pr) prs.push(`${e.name} ${s.pr.type} ${s.pr.value}`); }),
    );
    update((draft) => {
      if (!draft.active) return;
      draft.sessions.push({
        id: Date.now(),
        date: draft.active.date,
        name: draft.active.name,
        routineId: draft.active.routineId,
        entries: draft.active.entries.map((e) => ({
          exId: e.exId, name: e.name, sets: e.sets,
          ...(e.supersetWith ? { supersetWith: true } : {}),
        })),
      });
      draft.active = null;
    });
    stopTimer();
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
        {cooldownPlan(a.entries.filter((e) => e.sets.some((x) => x.done && !x.warmup)).map((e) => e.name)).length > 0 && (
          <>
            <h3 className="serif" style={{ marginTop: 14 }}>放松一下再走</h3>
            <p className="muted">练到的部位拉一拉，每项 20–30 秒，不疼为准。</p>
            <CheckList items={cooldownPlan(a.entries.filter((e) => e.sets.some((x) => x.done && !x.warmup)).map((e) => e.name))} />
          </>
        )}
        <button className="btn redbtn" onClick={() => { closeSheet(); go("home"); }}>
          完成，回今日页
        </button>
      </>,
    );
  }, [update, toast, openSheet, closeSheet, go, stopTimer]);

  const discardWorkout = useCallback(() => {
    if (!window.confirm("放弃这场训练？已打卡的组不会保存。")) return;
    update((draft) => { draft.active = null; });
    stopTimer();
    go("home");
  }, [update, stopTimer, go]);

  /* ---------- 饮食 / 体重 ---------- */
  const addFood = useCallback((name: string, protein: number) => {
    update((draft) => {
      draft.food.push({ id: Date.now(), date: todayStr(), name, protein });
    });
    closeSheet();
    const total = stateRef.current.food
      .filter((f) => f.date === todayStr())
      .reduce((a, f) => a + f.protein, 0) + protein;
    toast(`记上了，今日蛋白质 ${total}g`);
  }, [update, closeSheet, toast]);

  const deleteFood = useCallback((id: number) => {
    update((draft) => { draft.food = draft.food.filter((f) => f.id !== id); });
  }, [update]);

  const saveWeight = useCallback((w: number) => {
    update((draft) => {
      draft.weighIns = draft.weighIns.filter((x) => x.date !== todayStr());
      draft.weighIns.push({ id: Date.now(), date: todayStr(), weight: w });
    });
    closeSheet();
    toast(`体重记上了：${w}kg`);
  }, [update, closeSheet, toast]);

  /* ---------- 设置 ---------- */
  const updateSettings = useCallback((patch: Partial<Settings>) => {
    update((draft) => { Object.assign(draft.settings, patch); });
  }, [update]);

  /* ---------- 导入导出 ---------- */
  const applyRoutines = useCallback((routines: Routine[]) => {
    update((draft) => { draft.routines = routines; });
    setSelectedRoutine(null);
  }, [update]);

  const completeOnboarding = useCallback((data: {
    routines?: Routine[]; heightCm?: number; weight?: number;
    targetWeight?: number; proteinTarget?: number;
  }) => {
    update((draft) => {
      if (data.routines?.length) draft.routines = data.routines;
      if (data.heightCm) draft.settings.heightCm = data.heightCm;
      if (data.targetWeight) draft.settings.targetWeight = data.targetWeight;
      if (data.proteinTarget) draft.settings.proteinTarget = data.proteinTarget;
      if (data.weight) {
        draft.weighIns = draft.weighIns.filter((x) => x.date !== todayStr());
        draft.weighIns.push({ id: Date.now(), date: todayStr(), weight: data.weight });
      }
    });
    updatePrefs({ onboarded: true });
    setSelectedRoutine(null);
    setShowOnboarding(false);
  }, [update]);

  /** 统一导入识别：自家备份 / openGym / 简单计划格式。 */
  const importAnyText = useCallback((text: string): boolean => {
    try {
      const json = JSON.parse(text) as Record<string, unknown>;
      // 自家完整备份：有 settings + sessions 数组
      if (json && Array.isArray(json.routines) && json.settings
        && Array.isArray(json.sessions)) {
        const backup = json as unknown as AppState;
        update((draft) => { Object.assign(draft, structuredClone(backup)); });
        setSelectedRoutine(null);
        closeSheet();
        toast("导入成功：完整备份已恢复");
        return true;
      }
      // openGym：有 week 排期
      if (json && Array.isArray(json.routines) && json.week) {
        const parsed = parseOpenGym(json as unknown as OpenGymFile);
        update((draft) => {
          draft.routines = parsed.routines;
          if (parsed.weighIns.length) draft.weighIns = parsed.weighIns;
          if (parsed.targetWeight) draft.settings.targetWeight = parsed.targetWeight;
          if (parsed.restSec) draft.settings.restSec = parsed.restSec;
          if (parsed.heightCm) draft.settings.heightCm = parsed.heightCm;
        });
        setSelectedRoutine(null);
        closeSheet();
        toast(`导入成功：${parsed.routines.length} 个训练日`);
        return true;
      }
    } catch { /* 不是纯 JSON，落到简单格式宽容解析 */ }
    try {
      const routines = parsePlanImport(text);
      applyRoutines(routines);
      closeSheet();
      toast(`导入成功：${routines.length} 个训练日`);
      return true;
    } catch (e) {
      toast(`导入失败：${e instanceof Error ? e.message : String(e)}`);
      return false;
    }
  }, [update, closeSheet, toast, applyRoutines]);

  const importOpenGym = useCallback((file: File) => {
    file.text().then((t) => { importAnyText(t); });
  }, [importAnyText]);

  const exportOpenGym = useCallback(() => {
    download(`opengym-plan-${todayStr()}.json`, toOpenGymPlan(stateRef.current));
    toast("已导出 openGym 兼容计划");
  }, [toast]);

  const exportBackup = useCallback(() => {
    download(`fitness-backup-${todayStr()}.json`, stateRef.current);
    toast("已导出完整备份");
  }, [toast]);

  const value: AppContextValue = {
    state, page, go, toast, toastMsg, sheet, openSheet, closeSheet,
    selectedRoutine, setSelectedRoutine, trainIndex, setTrainIndex,
    warmupDoneFor, setWarmupDoneFor,
    timer, timerPlus, timerSkip: stopTimer, timerPauseToggle,
    latestWeight, proteinToday,
    startWorkout, toggleSet, setField, addSet, advanceAfterFly,
    finishWorkout, discardWorkout,
    addFood, deleteFood, saveWeight,
    updateSettings, importOpenGym, importAnyText, applyRoutines,
    completeOnboarding, showOnboarding, setShowOnboarding,
    exportOpenGym, exportBackup,
  };

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}
