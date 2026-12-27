import { latestWeightOf } from "./logic";
import type { AppState, GoalType } from "./types";

/**
 * 目标入模：gain/lose/maintain 长期保存（向导选择落盘、设置可改）。
 * 教练与热量目标优先显式目标；缺失（旧用户）回退目标体重推断，不崩。
 */

export const GOAL_LABEL: Record<GoalType, string> = {
  gain: "增肌", lose: "减脂", maintain: "维持",
};

/** 蛋白质系数 g/kg：增肌 1.8 / 减脂 2.0 保肌肉 / 维持 1.6。 */
export const PROTEIN_PER_KG: Record<GoalType, number> = {
  gain: 1.8, lose: 2.0, maintain: 1.6,
};

export function isGoalType(v: unknown): v is GoalType {
  return v === "gain" || v === "lose" || v === "maintain";
}

/** 按目标体重与当前体重推断；没体重返回 null。差 ≤0.5kg 或未设目标按维持。 */
export function inferredGoal(state: AppState): GoalType | null {
  const bw = latestWeightOf(state);
  if (!(bw > 0)) return null;
  const target = state.settings.targetWeight;
  if (!(target > 0) || Math.abs(target - bw) <= 0.5) return "maintain";
  return target > bw ? "gain" : "lose";
}

/** 生效目标：显式优先，缺失回退推断；都没法判返回 null。 */
export function resolveGoal(state: AppState): GoalType | null {
  return isGoalType(state.settings.goal) ? state.settings.goal : inferredGoal(state);
}

/** 目标来源说明（设置页小字）：显式设定 / 按目标体重推断 / 未定。 */
export function goalSourceHint(state: AppState): string {
  if (isGoalType(state.settings.goal)) return "手动设定，教练与热量目标按这个走";
  const inf = inferredGoal(state);
  return inf ? `未手动设定，按目标体重推断为${GOAL_LABEL[inf]}` : "记体重并设目标体重后自动推断，也可直接选";
}

export interface WeightProgress {
  /** 距目标绝对差 kg（保留 1 位）；无目标/无体重为 null */
  gapKg: number | null;
  /** 按方向判定是否达标：增肌 w>=目标、减脂 w<=目标、维持 |差|<=0.5 */
  reached: boolean;
  /** 进度条百分比 0–100：按起始→目标走过的比例（增减对称） */
  pct: number;
}

/**
 * 体重目标进度（增肌/减脂/维持统一口径）。
 * 旧算法 w/目标 + max(0,目标-w) 对减脂恒满格、恒「还差 0/已达标」，已废弃。
 * start 为最早称重；缺失或与目标相同（没法算比例）时未达标记 0%、达标记 100%。
 */
export function weightProgress(input: {
  current: number;
  target: number;
  start?: number;
  goal?: GoalType | null;
}): WeightProgress {
  const { current: w, target: tw } = input;
  if (!(w > 0) || !(tw > 0)) return { gapKg: null, reached: false, pct: 0 };
  const gapKg = Math.round(Math.abs(tw - w) * 10) / 10;
  const goal = input.goal
    ?? (Math.abs(tw - w) <= 0.5 ? "maintain" : tw > w ? "gain" : "lose");
  const reached = goal === "maintain"
    ? Math.abs(w - tw) <= 0.5
    : goal === "lose" ? w <= tw : w >= tw;
  if (reached) return { gapKg, reached, pct: 100 };
  const start = input.start && input.start > 0 ? input.start : w;
  if (goal === "maintain" || start === tw) {
    // 维持看离目标带多远：差 5kg 记 0，线性靠近
    const pct = goal === "maintain"
      ? Math.max(0, Math.min(99, Math.round(100 - (gapKg / 5) * 100)))
      : 0;
    return { gapKg, reached, pct };
  }
  const pct = Math.max(0, Math.min(99, Math.round(((w - start) / (tw - start)) * 100)));
  return { gapKg, reached, pct };
}
