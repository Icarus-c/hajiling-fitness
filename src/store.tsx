import {
  useCallback, useEffect, useRef, useState, type ReactNode,
} from "react";
import { App as CapacitorApp } from "@capacitor/app";
import { Capacitor } from "@capacitor/core";
import { loadPrefs } from "./core/prefs";
import { decideBack, pushNavStack, type BackAction } from "./core/navigation";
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
  // sheet 栈：sheet 里再开 sheet（如快捷记录→记体重），返回先退回上一层
  const [sheetStack, setSheetStack] = useState<ReactNode[]>([]);
  const sheet = sheetStack.length ? sheetStack[sheetStack.length - 1] : null;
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
  const toast = useCallback((msg: string) => {
    setToastMsg(msg);
    window.clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => setToastMsg(null), 2600);
  }, []);

  // 保存失败必须出声：连续失败只提示一次，恢复成功后下次失败再提示
  const saveFailedRef = useRef(false);
  const saverRef = useRef(createDebouncedSaver<AppState>(
    (st) => {
      const ok = repository.save(st);
      if (!ok && !saveFailedRef.current) {
        toast("保存失败：设备存储可能已满，这次记录还没落盘，先导出备份");
      }
      saveFailedRef.current = !ok;
    }, 300,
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

  // ---- App 内导航栈：系统返回不再直接退桌面 ----
  // 优先级：本地弹层（展开卡/引导/向导步骤）→ sheet 栈 → 页面栈
  // → 兜底父页 → 首页双击退出。原生走 Capacitor backButton，
  // 网页走 history/popstate 同步（哨兵条目兜住首页返回）。
  const pageRef = useRef<Page>("home");
  const navStackRef = useRef<Page[]>([]);
  const sheetStackRef = useRef<ReactNode[]>([]);
  sheetStackRef.current = sheetStack;
  const backHandlersRef = useRef<Array<() => boolean>>([]);
  const exitHintAtRef = useRef(0);
  const historyDepthRef = useRef(1);
  const isNative = Capacitor.isNativePlatform();

  const registerBackHandler = useCallback((handler: () => boolean) => {
    backHandlersRef.current.push(handler);
    return () => {
      backHandlersRef.current = backHandlersRef.current.filter((h) => h !== handler);
    };
  }, []);

  const closeSheet = useCallback(() => {
    setSheetStack((prev) => prev.slice(0, -1));
  }, []);
  const openSheet = useCallback((node: ReactNode) => {
    setSheetStack((prev) => [...prev.slice(-4), node]);
  }, []);

  const pushHistory = useCallback(() => {
    if (isNative) return;
    historyDepthRef.current += 1;
    window.history.pushState({ hajilingDepth: historyDepthRef.current }, "");
  }, [isNative]);

  const go = useCallback((p: Page, parent?: Page) => {
    setSheetStack([]);
    if (parent && p !== parent) {
      // 指定父页的直达入口（如快捷记录底部两项）不继承当前来源，返回固定回父页。
      navStackRef.current = [parent];
    } else if (p !== pageRef.current) {
      navStackRef.current = pushNavStack(navStackRef.current, pageRef.current, p);
    }
    if (p !== pageRef.current) {
      pageRef.current = p;
      setPage(p);
      pushHistory();
    }
    if (p !== "train") window.scrollTo({ top: 0 });
  }, [pushHistory]);

  /** 真正执行一次返回，返回动作类型（网页 popstate 据此同步 history 深度）。 */
  const handleBack = useCallback((): BackAction => {
    // 本地弹层后注册先处理
    let localConsumed = false;
    for (let i = backHandlersRef.current.length - 1; i >= 0; i--) {
      if (backHandlersRef.current[i]()) { localConsumed = true; break; }
    }
    const action = decideBack({
      localConsumed,
      sheetDepth: sheetStackRef.current.length,
      stackDepth: navStackRef.current.length,
      atHome: pageRef.current === "home",
      msSinceExitHint: exitHintAtRef.current
        ? Date.now() - exitHintAtRef.current : Infinity,
    });
    if (action === "local") return action;
    if (action === "sheet") { closeSheet(); return action; }
    if (action === "page" || action === "parent") {
      const target = action === "page"
        ? navStackRef.current[navStackRef.current.length - 1]
        : ((pageRef.current === "tutorial" || pageRef.current === "history") ? "settings"
          : pageRef.current === "more" ? "plan"
          : ["muscle", "library", "superset", "stats", "photos", "tools"]
            .includes(pageRef.current) ? "more" : "home") as Page;
      if (action === "page") navStackRef.current = navStackRef.current.slice(0, -1);
      setSheetStack([]);
      pageRef.current = target;
      setPage(target);
      if (target !== "train") window.scrollTo({ top: 0 });
      return action;
    }
    if (action === "exit-hint") {
      exitHintAtRef.current = Date.now();
      toast("再按一次返回退出二十斤");
      return action;
    }
    // exit：原生直接退；网页由 popstate 调用方再 history.back 离开
    if (isNative) void CapacitorApp.exitApp();
    return action;
  }, [closeSheet, toast, isNative]);
  const handleBackRef = useRef(handleBack);
  handleBackRef.current = handleBack;

  const goBack = useCallback((): boolean => {
    // 网页：走 history.back 触发 popstate 统一处理，保持浏览器栈同步；
    // 首页哨兵层（depth=1）与原生直接处理。
    if (!isNative && historyDepthRef.current > 1) {
      window.history.back();
      return true;
    }
    return handleBackRef.current() !== "exit";
  }, [isNative]);

  useEffect(() => {
    if (isNative) {
      let removed = false;
      let handle: { remove: () => Promise<void> } | null = null;
      CapacitorApp.addListener("backButton", () => { handleBackRef.current(); })
        .then((h) => { if (removed) void h.remove(); else handle = h; })
        .catch(() => { /* 旧包无 App 插件：系统默认返回兜底 */ });
      return () => {
        removed = true;
        if (handle) void handle.remove();
      };
    }
    // 网页：哨兵条目兜住首页返回（先提示、再退出），
    // 页面跳转 pushState，浏览器返回 popstate 统一走 handleBack；
    // 关弹层/提示类返回把条目补回去，栈深不变。
    window.history.replaceState({ hajilingDepth: 0 }, "");
    window.history.pushState({ hajilingDepth: 1 }, "");
    historyDepthRef.current = 1;
    const onPop = (e: PopStateEvent) => {
      const depth = (e.state as { hajilingDepth?: number } | null)?.hajilingDepth ?? 0;
      if (depth >= historyDepthRef.current) { historyDepthRef.current = depth; return; }
      const before = historyDepthRef.current;
      historyDepthRef.current = depth;
      const action = handleBackRef.current();
      if (action === "local" || action === "sheet" || action === "exit-hint") {
        // 弹层/提示类返回没换页：补回条目，深度恢复，下次返回继续判定
        historyDepthRef.current = before;
        window.history.pushState({ hajilingDepth: before }, "");
      } else if (action === "exit") {
        window.history.back(); // 已越过哨兵，再退一步离开网页
      }
      // page/parent：接受新深度，浏览器栈与页面栈同步变浅
    };
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, [isNative]);

  const latestWeight = (() => {
    const w = state.weighIns.filter((x) => x.date <= todayStr()).slice().sort((a, b) => a.date.localeCompare(b.date));
    return w.length ? w[w.length - 1].weight : 0;
  })();

  const proteinToday = state.food
    .filter((f) => f.date === todayStr())
    .reduce((a, f) => a + (+f.protein || 0), 0);

  const trainIndexRef = useRef(0);
  const restCue = useCallback(() => {
    const active = stateRef.current.active;
    if (!active) return null;
    const from = trainIndexRef.current;
    for (let k = 0; k < active.entries.length; k++) {
      const e = active.entries[(from + k) % active.entries.length];
      const si = e.sets.findIndex((x) => !x.warmup && !x.done);
      if (si >= 0) {
        const formal = e.sets.filter((x) => !x.warmup);
        const nth = formal.indexOf(e.sets[si]) + 1;
        return `10秒后开始：${e.name}，第${nth}组，${e.sets[si].weight}公斤${e.sets[si].reps}次`;
      }
    }
    return null;
  }, []);
  const restTimer = useRestTimer(toast, restCue);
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
  trainIndexRef.current = workout.trainIndex;
  const { syncReminders } = useReminders(state, stateRef);
  const ledger = useLedger({ stateRef, update, toast, closeSheet, flushSaver });
  const importExport = useImportExport({
    stateRef, setState, update, toast, go, closeSheet,
    setSelectedRoutine, setTrainIndex: workout.setTrainIndex,
    setWarmupDoneFor: workout.setWarmupDoneFor, setShowOnboarding,
    stopTimer: restTimer.stopTimer, cancelSaver,
  });

  const value: AppContextValue = {
    state, updateState: update, page, go, goBack, registerBackHandler,
    toast, toastMsg, sheet, openSheet, closeSheet,
    selectedRoutine, setSelectedRoutine,
    trainIndex: workout.trainIndex, setTrainIndex: workout.setTrainIndex,
    warmupDoneFor: workout.warmupDoneFor,
    setWarmupDoneFor: workout.setWarmupDoneFor,
    timer: restTimer.timer, timerPlus: restTimer.timerPlus,
    timerSkip: restTimer.stopTimer, timerPauseToggle: restTimer.timerPauseToggle,
    startRest: restTimer.startTimer, restPlusBy: restTimer.timerPlusBy,
    stopRest: restTimer.stopTimer,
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
    backupBeforeUpgrade: importExport.backupBeforeUpgrade,
  };

  return <AppCtx.Provider value={value}>{children}</AppCtx.Provider>;
}
