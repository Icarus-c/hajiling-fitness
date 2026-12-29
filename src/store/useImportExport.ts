import { useCallback, useRef, type RefObject } from "react";
import {
  looksLikeOpenGym, parseOpenGym, toOpenGymPlan, type OpenGymFile,
} from "../core/opengym";
import { parsePlanImport } from "../core/planImport";
import {
  looksLikeBackup, sanitizeRoutines, sanitizeStateForWrite, validateBackup,
} from "../core/backup";
import { PROTEIN_PER_KG } from "../core/logic";
import {
  decryptBackupText, encryptBackupText, looksLikeEncryptedBackup,
  validateEncryptedEnvelope, MAX_CIPHERTEXT_B64_CHARS,
} from "../core/backupCrypto";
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

  // 关键写入立即落盘，不等 300ms 防抖窗口（导入后立刻杀进程也不丢）；
  // 防抖 saver 之后写的是同一份或更新的状态，不会覆盖回旧账本。
  // 返回是否真落盘（P1-04）：调用方据此提示，不许把没存上说成成功。
  const persistNow = useCallback((): boolean => {
    return repository.save(stateRef.current);
  }, [stateRef]);

  const applyRoutines = useCallback(
    (routines: Routine[], opts?: { snapshotBefore?: boolean }) => {
      // 统一清洗门禁：凡进 state.routines 必能过 validateBackup
      const cleaned = sanitizeRoutines(routines);
      if (!cleaned || !cleaned.length) {
        toast("计划是空的或格式不对，现有计划没动");
        return false;
      }
      if (opts?.snapshotBefore && !saveImportSnapshot(stateRef.current)) {
        toast("快照没存上（存储可能已满），先导出备份再导入，现有数据没动");
        return false;
      }
      update((draft) => { draft.routines = cleaned; });
      if (!persistNow()) {
        toast("计划已应用但没存上（存储可能已满），先导出备份，别杀进程");
      }
      setSelectedRoutine(null);
      return true;
    },
    [stateRef, update, setSelectedRoutine, toast, persistNow],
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
    const photos = stateRef.current.progressPhotos ?? [];
    stateRef.current = blank;
    setState(blank);
    setSelectedRoutine(null);
    setTrainIndex(0);
    setWarmupDoneFor(null);
    stopTimer();
    closeSheet();
    go("home");
    // 照片移进隔离区不直删：快照恢复时移回，照片才恢复得了。
    // await 全部移动结果再报（P2-14）：有没移成的明确说几张。
    void Promise.all(photos.map((ph) => trashProgressPhotoFile(ph.path)))
      .then((results) => {
        const failed = results.filter((ok) => !ok).length;
        toast(failed
          ? `已重置为空白账本；${failed} 张照片没能移入隔离区，恢复快照时可能显示缺失`
          : "已重置为空白账本，设置里可恢复重置前数据");
      });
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
    setSelectedRoutine(null);
    setTrainIndex(0);
    stopTimer();
    setWarmupDoneFor(null);
    closeSheet();
    // 重置时移进隔离区的照片移回原位；await 结果再报（P2-14）
    const photos = snap.state.progressPhotos ?? [];
    void Promise.all(photos.map((ph) => restoreProgressPhotoFile(ph.path)))
      .then((results) => {
        const failed = results.filter((ok) => !ok).length;
        toast(failed
          ? `已恢复到导入前的数据；${failed} 张照片文件不在本机，显示为缺失`
          : "已恢复到导入前的数据");
      });
    return true;
  }, [
    stateRef, setState, cancelSaver, setSelectedRoutine, setTrainIndex,
    stopTimer, setWarmupDoneFor, closeSheet, toast,
  ]);

  const completeOnboarding = useCallback((data: {
    routines?: Routine[]; heightCm?: number; weight?: number;
    targetWeight?: number; proteinTarget?: number; goal?: import("../core/types").GoalType;
  }) => {
    // 向导数值先过范围门禁：越界/负数不写进账本（防重启整本判坏）
    const inRange = (v: number | undefined, min: number, max: number) =>
      v !== undefined && Number.isFinite(v) && v >= min && v <= max ? v : undefined;
    const heightCm = inRange(data.heightCm, 50, 250);
    const weight = inRange(data.weight, 20, 500);
    const targetWeight = inRange(data.targetWeight, 20, 300);
    let proteinTarget = inRange(data.proteinTarget, 1, 500);
    // 向导传来的若正是「体重×目标系数」的自动值，不落成手动固定值：
    // 保持 0=自动，之后体重/目标变了目标跟着变
    if (proteinTarget !== undefined && weight && data.goal
      && proteinTarget === Math.round(weight * PROTEIN_PER_KG[data.goal])) {
      proteinTarget = undefined;
    }
    const routines = data.routines?.length ? sanitizeRoutines(data.routines) : null;
    update((draft) => {
      if (routines?.length) draft.routines = routines;
      if (heightCm) draft.settings.heightCm = heightCm;
      if (targetWeight) draft.settings.targetWeight = targetWeight;
      if (proteinTarget) draft.settings.proteinTarget = proteinTarget;
      if (data.goal) draft.settings.goal = data.goal;
      if (weight) {
        draft.weighIns = draft.weighIns.filter((x) => x.date !== todayStr());
        draft.weighIns.push({ id: Date.now(), date: todayStr(), weight });
      }
    });
    if (!persistNow()) {
      toast("向导数据没存上（存储可能已满），先导出备份，别杀进程");
    }
    updatePrefs({ onboarded: true });
    setSelectedRoutine(null);
    setShowOnboarding(false);
  }, [update, persistNow, setSelectedRoutine, setShowOnboarding, toast]);

  const importAnyTextRef = useRef<(text: string) => Promise<boolean>>(async () => false);

  /**
   * 统一导入识别：加密备份 / 自家备份 / openGym / 简单计划格式。
   * 备份先完整校验，坏了明确报错且不写盘。
   */
  const importAnyText = useCallback(async (text: string): Promise<boolean> => {
    // 大小上限（P2-05）：超大文本不解析，防卡死/内存爆
    if (text.length > MAX_CIPHERTEXT_B64_CHARS + 1_000_000) {
      toast("导入失败：文件太大，不像自家备份，现有数据没动");
      return false;
    }
    // 加密备份信封：等解密+导入真完成才返回结果，上游（向导）不会提前推进。
    // 看起来像加密备份但信封坏了，明确报错，不滑到计划解析蒙混（P2-05）。
    try {
      const parsed0: unknown = JSON.parse(text);
      if (looksLikeEncryptedBackup(parsed0)) {
        const envelope = validateEncryptedEnvelope(parsed0);
        if (!envelope.ok) {
          toast(`导入失败：${envelope.error}，现有数据没动`);
          return false;
        }
        const password = window.prompt("这是加密备份，输入导出时设的密码");
        if (!password) { toast("已取消导入，现有数据没动"); return false; }
        try {
          const plain = await decryptBackupText(envelope.envelope, password);
          return await importAnyTextRef.current(plain);
        } catch (e) {
          toast(`导入失败：${e instanceof Error ? e.message : "密码不对或文件损坏"}`);
          return false;
        }
      }
    } catch { /* 非 JSON 落到下面宽容解析 */ }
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
      // 新版备份（P2-03）：新版独有字段可能丢失，用户确认了才导
      if (checked.version.newerThanApp
        && !window.confirm(
          `${checked.warnings[0] ?? "这份备份来自更新的版本"}。仍要导入吗？`)) {
        toast("已取消导入，现有数据没动");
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
      stopTimer();
      setWarmupDoneFor(null);
      closeSheet();
      const repairNote = checked.repairs.length
        ? `；自动修复 ${checked.repairs.length} 处（明细见设置·自动修复报告）`
        : "";
      const warnNote = !checked.version.newerThanApp && checked.warnings.length
        ? `；${checked.warnings[0]}`
        : "";
      toast(`导入成功：完整备份已恢复（设置里可恢复导入前数据）${repairNote}${warnNote}`);
      return true;
    }

    if (json && looksLikeOpenGym(json)) {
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
          // 体重按日期合并（同日以导入为准），不整锅覆盖现有体重账本
          if (parsed.weighIns.length) {
            const byDate = new Map(parsed.weighIns.map((w) => [w.date, w]));
            draft.weighIns = [
              ...draft.weighIns.filter((w) => !byDate.has(w.date)),
              ...byDate.values(),
            ].sort((a, b) => a.date.localeCompare(b.date));
          }
          // settings 字段已在 parseOpenGym 过范围清洗，异常值不会进账本
          if (parsed.targetWeight) draft.settings.targetWeight = parsed.targetWeight;
          if (parsed.restSec) draft.settings.restSec = parsed.restSec;
          if (parsed.heightCm) draft.settings.heightCm = parsed.heightCm;
        });
        const saved = persistNow();
        setSelectedRoutine(null);
        setTrainIndex(0);
        closeSheet();
        toast(saved
          ? `导入成功：${parsed.routines.length} 个训练日`
          : `导入已应用但没存上（存储可能已满），先导出备份，别杀进程`);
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
    stopTimer, setWarmupDoneFor, persistNow,
    closeSheet, toast, update, applyRoutines,
  ]);

  importAnyTextRef.current = importAnyText;

  const importOpenGym = useCallback((file: File) => {
    file.text()
      .then((t) => importAnyText(t))
      .catch(() => toast("读取文件失败，现有数据没动"));
  }, [importAnyText, toast]);

  const exportOpenGym = useCallback(() => {
    void download(`opengym-plan-${todayStr()}.json`, toOpenGymPlan(stateRef.current))
      .then((r) => toast(r.confirmed
        ? "已导出 openGym 兼容计划到 Documents"
        : "已触发下载，请确认文件已保存到设备"));
  }, [stateRef, toast]);

  const exportBackup = useCallback((password?: string) => {
    const photos = stateRef.current.progressPhotos?.length ?? 0;
    const photoNote = photos > 0
      ? `；进度照片 ${photos} 张文件不随 JSON，换机不会恢复`
      : "";
    if (password) {
      return encryptBackupText(JSON.stringify(sanitizeStateForWrite(stateRef.current)), password)
        .then((envelope) => download(`fitness-backup-encrypted-${todayStr()}.json`, envelope))
        .then((r) => {
          if (r.confirmed) {
            updatePrefs({ lastBackupExportAt: todayStr(), backupSnoozeUntil: "" });
            toast(`已导出加密备份到 Documents，密码忘了无法恢复${photoNote}`);
          } else {
            toast(`已触发下载，请确认加密备份已保存；密码忘了无法恢复${photoNote}`);
          }
        })
        .catch((e: unknown) => toast(
          `加密导出失败：${e instanceof Error ? e.message : "文件没写出去"}，现有数据没动`));
    }
    return download(`fitness-backup-${todayStr()}.json`, sanitizeStateForWrite(stateRef.current))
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

  /** 升级前自动备份：先快照（设置里可恢复），再导出一份升级前文件留底。 */
  const backupBeforeUpgrade = useCallback((targetVersion: string) => {
    const snapped = saveImportSnapshot(stateRef.current);
    void download(
      `fitness-backup-before-v${targetVersion}-${todayStr()}.json`,
      sanitizeStateForWrite(stateRef.current),
    ).then((r) => {
      if (r.confirmed) {
        updatePrefs({ lastBackupExportAt: todayStr(), backupSnoozeUntil: "" });
      }
      toast(snapped
        ? "升级前已自动备份（快照+文件），放心装新版"
        : "升级前备份文件已导出，快照没存上（存储可能已满）");
    }).catch(() => toast(snapped
      ? "升级前快照已存，备份文件没写出去"
      : "升级前备份没存上（存储可能已满），建议先手动导出再升级"));
  }, [stateRef, toast]);

  return {
    applyRoutines, resetLedger, importSnapshotInfo, restoreImportSnapshot,
    completeOnboarding, importAnyText, importOpenGym, exportOpenGym, exportBackup,
    backupBeforeUpgrade,
  };
}
