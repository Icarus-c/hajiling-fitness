import { createContext, useContext, type ReactNode } from "react";
import type { AppState, ProgressPhoto, Routine, Settings } from "../core/types";
import type { TimerState } from "./useRestTimer";

export type Page = "home" | "plan" | "train" | "food" | "more" | "coach" | "settings" | "muscle" | "tutorial" | "library" | "superset" | "stats" | "photos" | "tools" | "history" | "profile";

export interface AppContextValue {
  state: AppState;
  /** 通用账本更新（P2 工具页/计划编辑/历史编辑用，走同一增量更新+防抖写盘） */
  updateState: (mutate: (draft: AppState) => void) => void;
  page: Page;
  /** 跳转到页面；给 parent 时把返回栈重置为该父页（如快捷入口固定回首页）。 */
  go: (p: Page, parent?: Page) => void;
  /** App 内返回：本地弹层→sheet→页面栈→父页→双击退出。返回是否已消费。 */
  goBack: () => boolean;
  /**
   * 注册本地返回处理器（展开卡/引导气泡/向导步骤等页面内弹层）：
   * 系统返回时按后注册先处理调用，返回 true 表示已消费。
   * 返回注销函数，组件卸载/弹层关闭时调用。
   */
  registerBackHandler: (handler: () => boolean) => () => void;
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
  /** 语音指令用：启动/重置休息、延长休息、结束休息。 */
  startRest: (sec: number, label?: string | null) => void;
  restPlusBy: (sec: number) => void;
  stopRest: () => void;
  latestWeight: number;
  proteinToday: number;
  startWorkout: (routineId: string) => void;
  toggleSet: (ei: number, si: number) => void;
  setField: (ei: number, si: number, field: "weight" | "reps" | "rir" | "painLevel", val: number) => void;
  addSet: (ei: number, warmup: boolean) => void;
  advanceAfterFly: (skip: boolean) => void;
  finishWorkout: (confirmed?: boolean) => void;
  discardWorkout: () => void;
  addFood: (name: string, protein: number, kcal?: number) => void;
  /** 进度照片元数据入账（文件已由 native/photos 落盘）。 */
  addProgressPhoto: (photo: ProgressPhoto) => void;
  /** 删进度照片：元数据与文件同步删。 */
  deleteProgressPhoto: (id: number) => void;
  deleteFood: (id: number) => void;
  saveWeight: (w: number) => void;
  updateSettings: (patch: Partial<Settings>) => void;
  importOpenGym: (file: File) => void;
  /** 统一导入：备份 JSON / openGym / 简单计划格式，自动识别。成功返回 true。 */
  importAnyText: (text: string) => Promise<boolean>;
  /** 采用计划（模板/导入）：替换 routines，训练记录保留。导入时先快照。 */
  applyRoutines: (routines: Routine[], opts?: { snapshotBefore?: boolean }) => boolean;
  /** 重置为空白账本（调用方二次确认）；导入前快照保留，可恢复。 */
  resetLedger: () => void;
  /** 导入前快照信息（无则 null），设置页显示恢复入口用。 */
  importSnapshotInfo: () => { savedAt: number } | null;
  /** 恢复到导入前快照；恢复前再快照当前账本，可来回切。成功返回 true。 */
  restoreImportSnapshot: () => boolean;
  /** 按当前偏好/计划重排训练日提醒，返回结果给设置页提示。 */
  syncReminders: () => Promise<{ ok: boolean; message: string }>;
  /** 向导完成：写身高/体重/目标/蛋白质（可空）+ 计划（可空），标记 onboarded。 */
  completeOnboarding: (data: {
    routines?: Routine[]; heightCm?: number; weight?: number;
    targetWeight?: number; proteinTarget?: number; goal?: import("../core/types").GoalType;
  }) => void;
  showOnboarding: boolean;
  setShowOnboarding: (v: boolean) => void;
  exportOpenGym: () => void;
  /** 导出备份；给密码则 AES-GCM 加密导出（密码不保存）。 */
  exportBackup: (password?: string) => Promise<void>;
  /** 升级前自动备份：快照 + 导出一份升级前备份文件。 */
  backupBeforeUpgrade: (targetVersion: string) => void;
}

export const AppCtx = createContext<AppContextValue | null>(null);

export function useApp(): AppContextValue {
  const v = useContext(AppCtx);
  if (!v) throw new Error("useApp must be used inside AppProvider");
  return v;
}
