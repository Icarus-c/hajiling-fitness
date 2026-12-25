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
