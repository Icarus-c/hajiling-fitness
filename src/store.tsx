import {
  useCallback, useEffect, useRef, useState, type ReactNode,
} from "react";
import { loadPrefs } from "./core/prefs";
import { createDebouncedSaver, produce } from "./core/draft";
import { todayStr } from "./core/seed";
import type { AppState } from "./core/types";
import { repository } from "./data/repository";
import { AppCtx, type AppContextValue, type Page } from "./store/context";
import { useRestTimer } from "./store/useRestTimer";
import { useReminders } from "./store/useReminders";
import { useIslandSync } from "./store/useIslandSync";
import { useWorkout } from "./store/useWorkout";
import { useLedger } from "./store/useLedger";
import { useImportExport } from "./store/useImportExport";

export { useApp, type AppContextValue, type Page } from "./store/context";

/**
 * App 状态中枢：只做组装。职责拆分：
 * - store/context.ts        Context 类型与 useApp
 * - store/useWorkout.tsx    训练编排（状态变换在 core/workoutMachine 纯函数）
 * - store/useRestTimer.ts   组间休息计时
 * - store/useIslandSync.ts  灵动岛同步 + 岛按钮消费
 * - store/useReminders.ts   训练日提醒排期
 * - store/useLedger.ts      饮食/体重/照片/设置账本
 * - store/useImportExport.ts 导入导出/重置/快照/向导落账
 */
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
  const toastTimer = useRef<number | undefined>(undefined);
  const stateRef = useRef(state);
  stateRef.current = state;

  // 写盘防抖 300ms：连续打卡/改数字只落一次盘；切后台/关键操作 flush，
  // 导入/恢复/重置同步写盘前 cancel，防待写旧状态覆盖新账本。
  const saverRef = useRef(createDebouncedSaver<AppState>(
    (st) => repository.save(st), 300,
  ));
  useEffect(() => {
    const flush = () => saverRef.current.flush();
    const onVisible = () => {
      if (document.visibilityState === "hidden") flush();
    };
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("pagehide", flush);
    return () => {
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("pagehide", flush);
      flush();
    };
  }, []);

  const flushSaver = useCallback(() => saverRef.current.flush(), []);
  const cancelSaver = useCallback(() => saverRef.current.cancel(), []);

  const update = useCallback((mutate: (draft: AppState) => void) => {
    // 增量分支更新：copy-on-write 草稿，只克隆被写的分支，
    // 未碰分支与原状态共享引用（岛动作连发也靠 stateRef 同步推进）。
    const next = produce(stateRef.current, mutate);
    if (next === stateRef.current) return;
    stateRef.current = next;
    setState(next);
    saverRef.current.schedule(next);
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

  const restTimer = useRestTimer(toast);
  const workout = useWorkout({
    stateRef, update, toast, go, openSheet, closeSheet, latestWeight,
    startTimer: restTimer.startTimer, stopTimer: restTimer.stopTimer,
    flushSaver,
  });
  useIslandSync({
    state, stateRef,
    trainIndex: workout.trainIndex, timer: restTimer.timer,
    warmupDoneFor: workout.warmupDoneFor,
    toggleSet: workout.toggleSet, advanceAfterFly: workout.advanceAfterFly,
    stopTimer: restTimer.stopTimer, timerPlus: restTimer.timerPlus,
    timerPauseToggle: restTimer.timerPauseToggle, toast,
  });
  const { syncReminders } = useReminders(state, stateRef);
  const ledger = useLedger({ stateRef, update, toast, closeSheet, flushSaver });
  const importExport = useImportExport({
    stateRef, setState, update, toast, go, closeSheet,
    setSelectedRoutine, setTrainIndex: workout.setTrainIndex,
    setWarmupDoneFor: workout.setWarmupDoneFor, setShowOnboarding,
    stopTimer: restTimer.stopTimer, cancelSaver,
  });

  const value: AppContextValue = {
    state, updateState: update, page, go, toast, toastMsg, sheet, openSheet, closeSheet,
    selectedRoutine, setSelectedRoutine,
    trainIndex: workout.trainIndex, setTrainIndex: workout.setTrainIndex,
    warmupDoneFor: workout.warmupDoneFor,
    setWarmupDoneFor: workout.setWarmupDoneFor,
    timer: restTimer.timer, timerPlus: restTimer.timerPlus,
    timerSkip: restTimer.stopTimer, timerPauseToggle: restTimer.timerPauseToggle,
    latestWeight, proteinToday,
    startWorkout: workout.startWorkout, toggleSet: workout.toggleSet,
    setField: workout.setField, addSet: workout.addSet,
    advanceAfterFly: workout.advanceAfterFly,
    finishWorkout: workout.finishWorkout, discardWorkout: workout.discardWorkout,
    addFood: ledger.addFood, deleteFood: ledger.deleteFood,
    addProgressPhoto: ledger.addProgressPhoto,
    deleteProgressPhoto: ledger.deleteProgressPhoto,
    saveWeight: ledger.saveWeight, updateSettings: ledger.updateSettings,
    importOpenGym: importExport.importOpenGym,
    importAnyText: importExport.importAnyText,
    applyRoutines: importExport.applyRoutines,
    resetLedger: importExport.resetLedger,
    importSnapshotInfo: importExport.importSnapshotInfo,
    restoreImportSnapshot: importExport.restoreImportSnapshot,
    syncReminders,
    completeOnboarding: importExport.completeOnboarding,
    showOnboarding, setShowOnboarding,
    exportOpenGym: importExport.exportOpenGym,
    exportBackup: importExport.exportBackup,
  };

  return <AppCtx.Provider value={value}>{children}</AppCtx.Provider>;
}
