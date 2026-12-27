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
import { restoreProgressPhotoFile, trashProgressPhotoFile } from "../native/photos";
import { exportTextFile } from "../native/exportFile";
import type { Page } from "./context";

async function download(name: string, obj: unknown) {
  return exportTextFile(name, JSON.stringify(obj, null, 2));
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
      if (opts?.snapshotBefore && !saveImportSnapshot(stateRef.current)) {
        toast("快照没存上（存储可能已满），先导出备份再导入，现有数据没动");
        return false;
      }
      update((draft) => { draft.routines = routines; });
      setSelectedRoutine(null);
      return true;
    },
    [stateRef, update, setSelectedRoutine, toast],
  );

  const resetLedger = useCallback(() => {
    // 重置前也留一份快照，后悔了能在设置里恢复；快照存不上就不重置
    if (!saveImportSnapshot(stateRef.current)) {
      toast("快照没存上（存储可能已满），先导出备份再重置，现有数据没动");
      return;
    }
    cancelSaver();
    const { state: blank, saved } = resetStoredState();
    if (!saved) {
      toast("重置没存上（存储可能已满），现有数据没动");
      return;
    }
    // 照片移进隔离区不直删：快照恢复时移回，照片才恢复得了
    for (const ph of stateRef.current.progressPhotos ?? []) {
      void trashProgressPhotoFile(ph.path);
    }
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
    // 恢复前把当前账本再快照，来回切不丢；任一步存不上就停手不覆盖
    if (!saveImportSnapshot(stateRef.current)) {
      toast("快照没存上（存储可能已满），恢复已取消，现有数据没动");
      return false;
    }
    cancelSaver();
    if (!repository.save(snap.state)) {
      toast("恢复没存上（存储可能已满），现有数据没动");
      return false;
    }
    stateRef.current = snap.state;
    setState(snap.state);
    // 重置时移进隔离区的照片移回原位
    for (const ph of snap.state.progressPhotos ?? []) {
      void restoreProgressPhotoFile(ph.path);
    }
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
      const checked = validateBackup(json, { requireComplete: true });
      if (!checked.ok) {
        toast(`导入失败：备份已损坏（${checked.error}），现有数据没动`);
        return false;
      }
      if (!saveImportSnapshot(stateRef.current)) {
        toast("导入失败：快照没存上（存储可能已满），现有数据没动");
        return false;
      }
      cancelSaver();
      if (!repository.save(checked.state)) {
        toast("导入失败：新账本没存上（存储可能已满），现有数据没动");
        return false;
      }
      stateRef.current = checked.state;
      setState(checked.state);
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
        if (!saveImportSnapshot(stateRef.current)) {
          toast("导入失败：快照没存上（存储可能已满），现有数据没动");
          return false;
        }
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
      if (!applyRoutines(routines, { snapshotBefore: true })) return false;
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
    void download(`opengym-plan-${todayStr()}.json`, toOpenGymPlan(stateRef.current))
      .then((r) => toast(r.confirmed
        ? "已导出 openGym 兼容计划到 Documents"
        : "已触发下载，请确认文件已保存到设备"));
  }, [stateRef, toast]);

  const exportBackup = useCallback(() => {
    const photos = stateRef.current.progressPhotos?.length ?? 0;
    const photoNote = photos > 0
      ? `；进度照片 ${photos} 张文件不随 JSON，换机不会恢复`
      : "";
    void download(`fitness-backup-${todayStr()}.json`, stateRef.current)
      .then((r) => {
        if (r.confirmed) {
          // 真落盘才清备份提醒
          updatePrefs({ lastBackupExportAt: todayStr(), backupSnoozeUntil: "" });
          toast(`已导出账本备份到 Documents${photoNote}`);
        } else {
          toast(`已触发下载，请确认文件已保存；没确认前备份提醒保留${photoNote}`);
        }
      })
      .catch(() => toast("导出失败：文件没写出去，现有数据没动"));
  }, [stateRef, toast]);

  return {
    applyRoutines, resetLedger, importSnapshotInfo, restoreImportSnapshot,
    completeOnboarding, importAnyText, importOpenGym, exportOpenGym, exportBackup,
  };
}
