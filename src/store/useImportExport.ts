import { useCallback, type RefObject } from "react";
import { parseOpenGym, toOpenGymPlan, type OpenGymFile } from "../core/opengym";
import { parsePlanImport } from "../core/planImport";
import { looksLikeBackup, validateBackup } from "../core/backup";
import { updatePrefs } from "../core/prefs";
import { todayStr } from "../core/seed";
import type { AppState, Routine } from "../core/types";
import {
  loadImportSnapshot, repository, resetStoredState, saveImportSnapshot,
} from "../data/repository";
import { deleteProgressPhotoFile } from "../native/photos";
import type { Page } from "./context";

function download(name: string, obj: unknown) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(
    new Blob([JSON.stringify(obj, null, 2)], { type: "application/json" }),
  );
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}

interface ImportExportDeps {
  stateRef: RefObject<AppState>;
  setState: (s: AppState) => void;
  update: (mutate: (draft: AppState) => void) => void;
  toast: (msg: string) => void;
  go: (p: Page) => void;
  closeSheet: () => void;
  setSelectedRoutine: (id: string | null) => void;
  setTrainIndex: (i: number) => void;
  setWarmupDoneFor: (startedAt: number | null) => void;
  setShowOnboarding: (v: boolean) => void;
  stopTimer: () => void;
  /** 同步写盘前取消待写防抖，防旧状态覆盖新账本 */
  cancelSaver: () => void;
}

/**
 * 导入导出与账本级操作：采用计划、重置、快照恢复、统一导入识别
 * （自家备份 / openGym / 简单计划格式）、导出、向导完成落账。
 * 任何覆盖写入前先快照当前账本，设置里可恢复。
 */
export function useImportExport(deps: ImportExportDeps) {
  const {
    stateRef, setState, update, toast, go, closeSheet,
    setSelectedRoutine, setTrainIndex, setWarmupDoneFor,
    setShowOnboarding, stopTimer, cancelSaver,
  } = deps;

  const applyRoutines = useCallback(
    (routines: Routine[], opts?: { snapshotBefore?: boolean }) => {
      if (opts?.snapshotBefore) saveImportSnapshot(stateRef.current);
      update((draft) => { draft.routines = routines; });
      setSelectedRoutine(null);
    },
    [stateRef, update, setSelectedRoutine],
  );

  const resetLedger = useCallback(() => {
    // 重置前也留一份快照，后悔了能在设置里恢复
    saveImportSnapshot(stateRef.current);
    cancelSaver();
    // 重置同时清掉进度照片文件（元数据随账本清空，文件别留孤儿）
    for (const ph of stateRef.current.progressPhotos ?? []) {
      void deleteProgressPhotoFile(ph.path);
    }
    const blank = resetStoredState();
    stateRef.current = blank;
    setState(blank);
    setSelectedRoutine(null);
    setTrainIndex(0);
    setWarmupDoneFor(null);
    stopTimer();
    closeSheet();
    go("home");
    toast("已重置为空白账本，设置里可恢复重置前数据");
  }, [
    stateRef, setState, cancelSaver, setSelectedRoutine, setTrainIndex,
    setWarmupDoneFor, stopTimer, closeSheet, go, toast,
  ]);

  const importSnapshotInfo = useCallback((): { savedAt: number } | null => {
    const snap = loadImportSnapshot();
    return snap ? { savedAt: snap.savedAt } : null;
  }, []);

  const restoreImportSnapshot = useCallback((): boolean => {
    const snap = loadImportSnapshot();
    if (!snap) {
      toast("没有可恢复的快照");
      return false;
    }
    // 恢复前把当前账本再快照，来回切不丢
    saveImportSnapshot(stateRef.current);
    cancelSaver();
    stateRef.current = snap.state;
    setState(snap.state);
    repository.save(snap.state);
    setSelectedRoutine(null);
    setTrainIndex(0);
    closeSheet();
    toast("已恢复到导入前的数据");
    return true;
  }, [stateRef, setState, cancelSaver, setSelectedRoutine, setTrainIndex, closeSheet, toast]);

  const completeOnboarding = useCallback((data: {
    routines?: Routine[]; heightCm?: number; weight?: number;
    targetWeight?: number; proteinTarget?: number; goal?: import("../core/types").GoalType;
  }) => {
    update((draft) => {
      if (data.routines?.length) draft.routines = data.routines;
      if (data.heightCm) draft.settings.heightCm = data.heightCm;
      if (data.targetWeight) draft.settings.targetWeight = data.targetWeight;
      if (data.proteinTarget) draft.settings.proteinTarget = data.proteinTarget;
      if (data.goal) draft.settings.goal = data.goal;
      if (data.weight) {
        draft.weighIns = draft.weighIns.filter((x) => x.date !== todayStr());
        draft.weighIns.push({ id: Date.now(), date: todayStr(), weight: data.weight });
      }
    });
    updatePrefs({ onboarded: true });
    setSelectedRoutine(null);
    setShowOnboarding(false);
  }, [update, setSelectedRoutine, setShowOnboarding]);

  /**
   * 统一导入识别：自家备份 / openGym / 简单计划格式。
   * 备份先完整校验，坏了明确报错且不写盘。
   */
  const importAnyText = useCallback((text: string): boolean => {
    let json: Record<string, unknown> | null = null;
    try {
      const parsed: unknown = JSON.parse(text);
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
        json = parsed as Record<string, unknown>;
      }
    } catch { /* 不是纯 JSON，落到简单格式宽容解析 */ }

    if (json && looksLikeBackup(json)) {
      const checked = validateBackup(json);
      if (!checked.ok) {
        toast(`导入失败：备份已损坏（${checked.error}），现有数据没动`);
        return false;
      }
      saveImportSnapshot(stateRef.current);
      cancelSaver();
      stateRef.current = checked.state;
      setState(checked.state);
      repository.save(checked.state);
      setSelectedRoutine(null);
      setTrainIndex(0);
      closeSheet();
      toast("导入成功：完整备份已恢复（设置里可恢复导入前数据）");
      return true;
    }

    if (json && Array.isArray(json.routines) && json.week) {
      try {
        const parsed = parseOpenGym(json as unknown as OpenGymFile);
        const checked = validateBackup({
          routines: parsed.routines, weighIns: parsed.weighIns,
        });
        if (!checked.ok) {
          toast(`导入失败：文件数据已损坏（${checked.error}），现有数据没动`);
          return false;
        }
        parsed.routines = checked.state.routines;
        parsed.weighIns = checked.state.weighIns;
        saveImportSnapshot(stateRef.current);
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
      } catch (e) {
        toast(`导入失败：${e instanceof Error ? e.message : String(e)}，现有数据没动`);
        return false;
      }
    }

    try {
      const routines = parsePlanImport(text);
      applyRoutines(routines, { snapshotBefore: true });
      closeSheet();
      toast(`导入成功：${routines.length} 个训练日`);
      return true;
    } catch (e) {
      toast(`导入失败：${e instanceof Error ? e.message : String(e)}`);
      return false;
    }
  }, [
    stateRef, setState, cancelSaver, setSelectedRoutine, setTrainIndex,
    closeSheet, toast, update, applyRoutines,
  ]);

  const importOpenGym = useCallback((file: File) => {
    file.text().then((t) => { importAnyText(t); });
  }, [importAnyText]);

  const exportOpenGym = useCallback(() => {
    download(`opengym-plan-${todayStr()}.json`, toOpenGymPlan(stateRef.current));
    toast("已导出 openGym 兼容计划");
  }, [stateRef, toast]);

  const exportBackup = useCallback(() => {
    download(`fitness-backup-${todayStr()}.json`, stateRef.current);
    // 备份提醒清零：记导出日期并清延后
    updatePrefs({ lastBackupExportAt: todayStr(), backupSnoozeUntil: "" });
    toast("已导出完整备份");
  }, [stateRef, toast]);

  return {
    applyRoutines, resetLedger, importSnapshotInfo, restoreImportSnapshot,
    completeOnboarding, importAnyText, importOpenGym, exportOpenGym, exportBackup,
  };
}
