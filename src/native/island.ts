import { Capacitor, registerPlugin } from "@capacitor/core";
import type { ActiveWorkout } from "../core/types";

/**
 * 小米灵动岛 / 焦点通知桥。
 * 原生侧 IslandPlugin（Java，由 scripts/apply-android-config.py 注入生成工程）
 * 发 ongoing 常驻通知并在 extras 塞 miui.focus.param，HyperOS SystemUI
 * 若认可就渲染上岛；不支持/无权限时退化为普通常驻通知。
 * Web / 非原生环境全部 no-op。
 */

export interface IslandContent {
  title: string;
  text: string;
  subText: string;
  /** 0-100，-1 表示不显示进度 */
  progress: number;
}

interface IslandPlugin {
  show(options: IslandContent): Promise<void>;
  update(options: IslandContent): Promise<void>;
  hide(): Promise<void>;
}

const Island = registerPlugin<IslandPlugin>("Island");

const isNative = () => Capacitor.isNativePlatform();

export function formatMmSs(totalSec: number): string {
  const s = Math.max(0, Math.round(totalSec));
  return `${String(Math.floor(s / 60)).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`;
}

/**
 * 岛上文案拼装（纯函数，可单测）。
 * restLeftSec 非 null = 组间休息中；否则显示当前动作与组进度。
 */
export function islandContentForWorkout(
  active: ActiveWorkout,
  trainIndex: number,
  restLeftSec: number | null,
): IslandContent {
  const entries = active.entries;
  const idx = Math.min(Math.max(trainIndex, 0), Math.max(entries.length - 1, 0));
  const entry = entries[idx];
  const workSets = entries.flatMap((e) => e.sets.filter((s) => !s.warmup));
  const doneSets = workSets.filter((s) => s.done).length;
  const progress = workSets.length
    ? Math.round((doneSets / workSets.length) * 100)
    : -1;

  if (restLeftSec !== null) {
    return {
      title: "休息中",
      text: `剩余 ${formatMmSs(restLeftSec)}`,
      subText: entry ? `${active.name} · 下一组 ${entry.name}` : active.name,
      progress,
    };
  }

  if (!entry) {
    return { title: active.name, text: "训练进行中", subText: "", progress };
  }
  const work = entry.sets.filter((s) => !s.warmup);
  const firstUndone = work.findIndex((s) => !s.done);
  const setNo = firstUndone >= 0 ? firstUndone + 1 : Math.max(work.length, 1);
  return {
    title: active.name,
    text: `${entry.name} 第 ${setNo}/${Math.max(work.length, 1)} 组`,
    subText: `已打卡 ${doneSets}/${workSets.length} 组`,
    progress,
  };
}

export async function showTrainingIsland(content: IslandContent): Promise<void> {
  if (!isNative()) return;
  try { await Island.show(content); } catch { /* 静默：上不了岛不影响训练 */ }
}

export async function updateIsland(content: IslandContent): Promise<void> {
  if (!isNative()) return;
  try { await Island.update(content); } catch { /* 静默 */ }
}

export async function hideIsland(): Promise<void> {
  if (!isNative()) return;
  try { await Island.hide(); } catch { /* 静默 */ }
}
