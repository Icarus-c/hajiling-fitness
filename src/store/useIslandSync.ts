import { useCallback, useEffect, useRef, type RefObject } from "react";
import { loadPrefs } from "../core/prefs";
import { firstUndoneWorkSet, nextUntrainedWrap } from "../core/workoutMachine";
import type { AppState } from "../core/types";
import {
  drainIslandActions, hideIsland, islandContentForWorkout, onIslandAction,
  showTrainingIsland, type QueuedIslandAction,
} from "../native/island";
import type { TimerState } from "./useRestTimer";

interface IslandDeps {
  state: AppState;
  stateRef: RefObject<AppState>;
  trainIndex: number;
  timer: TimerState | null;
  warmupDoneFor: number | null;
  toggleSet: (ei: number, si: number) => void;
  advanceAfterFly: (skip: boolean) => void;
  stopTimer: () => void;
  timerPlus: () => void;
  timerPauseToggle: () => void;
  toast: (msg: string) => void;
}

/**
 * 灵动岛/焦点通知同步 + 岛上操作按钮消费。
 * 同步：训练状态/当前动作/休息倒计时任一变化就上岛；无训练或开关关则撤岛。
 * 内容去重，避免改重量等无关状态变化刷通知。休息 leftSec 每秒变一次。
 * 按钮：通知上点「记录本组 / 下一个动作 / 暂停 / +15S / 跳过」，原生先落盘
 * 队列，这里在启动、回前台、收到插件事件时统一消费执行（去重在
 * core/islandActions）。重量/次数/RIR 用卡面当前预填值。
 */
export function useIslandSync(deps: IslandDeps) {
  const {
    state, stateRef, trainIndex, timer, warmupDoneFor,
    toggleSet, advanceAfterFly, stopTimer, timerPlus, timerPauseToggle, toast,
  } = deps;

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

  // 同步游标：一次 drain 里连消费 nextExercise 再 completeSet 时，
  // completeSet 必须落在新动作上，不能读 React 渲染前的旧 trainIndex。
  const cursorRef = useRef(trainIndex);
  cursorRef.current = trainIndex;
  const timerRef = useRef(timer);
  timerRef.current = timer;
  // 岛按钮防手抖连点：同类动作 500ms 内只执行一次（明确节流，不吞队列）
  const lastCompleteAtRef = useRef(0);
  const lastNextAtRef = useRef(0);

  const handleIslandAction = useCallback((action: QueuedIslandAction) => {
    const cur = stateRef.current;
    if (!cur.active) return;
    // 点击对应的场次与当前训练不一致（旧通知/已换场次）：丢弃
    if (action.workoutStartedAt && action.workoutStartedAt !== cur.active.startedAt) return;
    if (action.kind === "completeSet") {
      const now = Date.now();
      if (now - lastCompleteAtRef.current < 500) return;
      lastCompleteAtRef.current = now;
      const entries = cur.active.entries;
      const ei = Math.min(Math.max(cursorRef.current, 0), entries.length - 1);
      const entry = entries[ei];
      if (!entry) return;
      const si = firstUndoneWorkSet(entry);
      if (si < 0) return; // 当前动作已全打完，不误打下一动作
      toggleSet(ei, si);
    } else if (action.kind === "nextExercise") {
      const now = Date.now();
      if (now - lastNextAtRef.current < 500) return;
      lastNextAtRef.current = now;
      // 先同步推进游标（与 advanceAfterFly 的回绕目标一致），
      // 紧随其后的 completeSet 才打在新动作上
      const target = nextUntrainedWrap(cur.active.entries, cursorRef.current);
      if (target >= 0) cursorRef.current = target;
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
  }, [stateRef, toggleSet, stopTimer, timerPlus, timerPauseToggle, advanceAfterFly, toast]);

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
}
