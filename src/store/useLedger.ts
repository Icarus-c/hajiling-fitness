import { useCallback, type RefObject } from "react";
import { todayStr } from "../core/seed";
import type { AppState, ProgressPhoto, Settings } from "../core/types";
import { deleteProgressPhotoFile } from "../native/photos";

interface LedgerDeps {
  stateRef: RefObject<AppState>;
  update: (mutate: (draft: AppState) => void) => void;
  toast: (msg: string) => void;
  closeSheet: () => void;
  flushSaver: () => void;
}

/** 日常账本：饮食、体重、进度照片、设置。 */
export function useLedger(deps: LedgerDeps) {
  const { stateRef, update, toast, closeSheet, flushSaver } = deps;

  const addFood = useCallback((name: string, protein: number, kcal?: number) => {
    update((draft) => {
      draft.food.push({
        id: Date.now(), date: todayStr(), name, protein,
        ...(kcal !== undefined && kcal > 0 ? { kcal: Math.round(kcal) } : {}),
      });
    });
    closeSheet();
    // update 已同步推进 stateRef，合计里已含这一餐，别再加一次
    const total = stateRef.current.food
      .filter((f) => f.date === todayStr())
      .reduce((a, f) => a + f.protein, 0);
    toast(`记上了，今日蛋白质 ${total}g`);
  }, [stateRef, update, closeSheet, toast]);

  const deleteFood = useCallback((id: number) => {
    update((draft) => { draft.food = draft.food.filter((f) => f.id !== id); });
  }, [update]);

  const addProgressPhoto = useCallback((photo: ProgressPhoto) => {
    update((draft) => {
      draft.progressPhotos = [...(draft.progressPhotos ?? []), photo];
    });
    flushSaver(); // 文件已落盘，元数据立刻跟上防孤儿文件
  }, [update, flushSaver]);

  const deleteProgressPhoto = useCallback((id: number) => {
    const target = (stateRef.current.progressPhotos ?? []).find((x) => x.id === id);
    update((draft) => {
      draft.progressPhotos = (draft.progressPhotos ?? []).filter((x) => x.id !== id);
    });
    flushSaver();
    if (target) void deleteProgressPhotoFile(target.path);
  }, [stateRef, update, flushSaver]);

  const saveWeight = useCallback((w: number) => {
    update((draft) => {
      draft.weighIns = draft.weighIns.filter((x) => x.date !== todayStr());
      draft.weighIns.push({ id: Date.now(), date: todayStr(), weight: w });
    });
    closeSheet();
    toast(`体重记上了：${w}kg`);
  }, [update, closeSheet, toast]);

  const updateSettings = useCallback((patch: Partial<Settings>) => {
    update((draft) => { Object.assign(draft.settings, patch); });
  }, [update]);

  return {
    addFood, deleteFood, addProgressPhoto, deleteProgressPhoto,
    saveWeight, updateSettings,
  };
}
