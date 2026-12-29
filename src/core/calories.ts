import { latestWeightOf } from "./logic";
import { resolveGoal } from "./goal";
import { ymd } from "./format";
import { weekRange } from "./muscle";
import type { AppState, FoodEntry } from "./types";

/**
 * 热量账本纯逻辑：方向判定、目标热量估算、周均趋势。
 *
 * 估算口径（无年龄/活动量数据时的粗估，只作账本参照）：
 * 维持热量 ≈ 当前体重 × 33 kcal/kg；增肌盈余 +300，减脂缺口 −400，
 * 目标与当前差 ≤0.5kg（或未设目标）按维持。结果取整到 10，
 * 下限 1200 防减脂缺口把目标压得过低。手动设过 kcalTarget 用手动的。
 */

export type KcalDirection = "gain" | "cut" | "maintain";

export const MAINTENANCE_PER_KG = 33;
export const GAIN_SURPLUS = 300;
export const CUT_DEFICIT = 400;
export const KCAL_FLOOR = 1200;

/** 方向：显式目标优先，缺失按目标体重推断；都没法判返回 null。 */
export function kcalDirection(state: AppState): KcalDirection | null {
  const goal = resolveGoal(state);
  if (!goal) return null;
  return goal === "lose" ? "cut" : goal;
}

/** 自动估算的目标热量（kcal/天）；没体重返回 0。 */
export function estimatedKcalTarget(state: AppState): number {
  const bw = latestWeightOf(state);
  const dir = kcalDirection(state);
  if (!(bw > 0) || !dir) return 0;
  const maintenance = bw * MAINTENANCE_PER_KG;
  const raw = dir === "gain" ? maintenance + GAIN_SURPLUS
    : dir === "cut" ? maintenance - CUT_DEFICIT
    : maintenance;
  return Math.max(KCAL_FLOOR, Math.round(raw / 10) * 10);
}

/** 生效目标热量：手动设过（>0）用手动的，否则自动估算。 */
export function effectiveKcalTarget(state: AppState): number {
  const manual = state.settings.kcalTarget ?? 0;
  return manual > 0 ? Math.round(manual) : estimatedKcalTarget(state);
}

export function kcalDirectionLabel(dir: KcalDirection): string {
  return dir === "gain" ? "增肌盈余" : dir === "cut" ? "减脂缺口" : "维持体重";
}

/** 方向文案：饮食页/设置页共用，分方向说话。 */
export function kcalDirectionHint(state: AppState): string {
  const dir = kcalDirection(state);
  if (!dir) return "先记一次体重，热量目标按方向自动算。";
  const manual = (state.settings.kcalTarget ?? 0) > 0;
  const base = dir === "gain"
    ? "增肌方向：吃出盈余，肌肉才有料长。"
    : dir === "cut"
      ? "减脂方向：留出缺口，蛋白质别跟着砍。"
      : "维持方向：吃平就行，靠训练塑形。";
  return manual ? `${base}（目标手动设定）` : `${base}（按体重估算，设置里可改）`;
}

/** 某日热量合计；旧记录无 kcal 字段按 0，不报错。 */
export function kcalOn(food: FoodEntry[], date: string): number {
  return food
    .filter((f) => f.date === date)
    .reduce((a, f) => a + (typeof f.kcal === "number" && f.kcal > 0 ? f.kcal : 0), 0);
}

export interface WeekKcal {
  start: string;
  label: string;
  /** 该周有热量记录的天数 */
  days: number;
  /** 日均热量（只除有记录的天；无记录为 0） */
  avg: number;
  total: number;
}

/** 最近 weeks 周（含本周）周均热量趋势，旧→新。 */
export function weeklyKcal(food: FoodEntry[], weeks = 12, today = new Date()): WeekKcal[] {
  const out: WeekKcal[] = [];
  for (let i = weeks - 1; i >= 0; i--) {
    const { start, end } = weekRange(-i, today);
    const byDay = new Map<string, number>();
    for (const f of food) {
      if (f.date < start || f.date > end || f.date > ymd(today)) continue;
      if (typeof f.kcal !== "number" || !(f.kcal > 0)) continue;
      byDay.set(f.date, (byDay.get(f.date) ?? 0) + f.kcal);
    }
    const total = [...byDay.values()].reduce((a, v) => a + v, 0);
    out.push({
      start,
      label: `${Number(start.slice(5, 7))}/${Number(start.slice(8, 10))}`,
      days: byDay.size,
      avg: byDay.size ? Math.round(total / byDay.size) : 0,
      total,
    });
  }
  return out;
}
