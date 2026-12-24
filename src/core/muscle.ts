import type { Routine, Session } from "./types";

/**
 * 肌肉量统计：动作 → 主肌群映射 + 每周组数统计。
 * 周目标范围为通用增肌训练量建议（每肌群每周有效组数的大致区间，
 * 参考常见肌肥大文献/教练共识：大肌群 10–20 组、小肌群 4–12 组），
 * 只作参考标尺，不是硬性指标。
 */

export type MuscleId =
  | "chest" | "back" | "frontDelt" | "sideDelt" | "rearDelt"
  | "biceps" | "triceps" | "forearms" | "abs"
  | "quads" | "hamstrings" | "glutes" | "calves" | "traps" | "other";

export interface MuscleDef {
  id: MuscleId;
  name: string;
  /** 每周目标组数范围 [下限, 上限]；other 无目标 */
  target: [number, number] | null;
}

export const MUSCLES: MuscleDef[] = [
  { id: "chest", name: "胸部", target: [10, 20] },
  { id: "back", name: "背部", target: [10, 20] },
  { id: "quads", name: "股四头肌", target: [8, 18] },
  { id: "hamstrings", name: "腘绳肌", target: [6, 16] },
  { id: "glutes", name: "臀部", target: [4, 16] },
  { id: "frontDelt", name: "三角肌前束", target: [4, 12] },
  { id: "sideDelt", name: "三角肌中束", target: [6, 16] },
  { id: "rearDelt", name: "三角肌后束", target: [4, 12] },
  { id: "biceps", name: "肱二头肌", target: [6, 16] },
  { id: "triceps", name: "肱三头肌", target: [6, 16] },
  { id: "calves", name: "小腿", target: [6, 16] },
  { id: "abs", name: "腹部", target: [6, 16] },
  { id: "traps", name: "斜方肌", target: [4, 12] },
  { id: "forearms", name: "前臂", target: [4, 12] },
  { id: "other", name: "其他", target: null },
];

export const MUSCLE_BY_ID: Record<MuscleId, MuscleDef> = Object.fromEntries(
  MUSCLES.map((m) => [m.id, m]),
) as Record<MuscleId, MuscleDef>;

/**
 * 关键词规则（顺序即优先级，先匹配先生效）。
 * 覆盖模板库全部动作 + 常见动作；未知动作归「其他」，不丢数据。
 */
const RULES: [RegExp, MuscleId][] = [
  // 腿部器械先于「弯举」等通用词
  [/腿弯举|俯卧.*弯举|坐姿.*弯举/, "hamstrings"],
  [/腿屈伸|腿伸展/, "quads"],
  [/臀推|臀桥|髋外展|后踢|蚌式/, "glutes"],
  [/提踵|踮脚/, "calves"],
  [/罗马尼亚硬拉|直腿硬拉|早安式|山羊挺身|髋铰链/, "hamstrings"],
  [/深蹲|腿举|箭步蹲|弓步|分腿蹲|哈克|倒蹬/, "quads"],
  [/硬拉/, "hamstrings"],
  // 肩三束
  [/侧平举|侧举/, "sideDelt"],
  [/面拉|反向飞鸟|俯身飞鸟|后束|蝴蝶机反向/, "rearDelt"],
  [/前平举/, "frontDelt"],
  [/推举|推肩|肩推|阿诺德/, "frontDelt"],
  [/耸肩/, "traps"],
  // 胸
  [/卧推|推胸|飞鸟|夹胸|蝴蝶机|俯卧撑|上斜|下斜/, "chest"],
  // 背
  [/划船|下拉|引体|直臂下压|T杠|坐姿拉|高位拉|单臂拉/, "back"],
  // 手臂（下压/臂屈伸先于弯举）
  [/绳索下压|下压|臂屈伸|窄距|过头臂|颅骨|法式/, "triceps"],
  [/腕弯举|握力|农夫行走|卷腕/, "forearms"],
  [/弯举|二头/, "biceps"],
  // 腹
  [/卷腹|举腿|平板|腹|俄罗斯转体|死虫|悬垂/, "abs"],
  // 兜底部位词
  [/胸/, "chest"],
  [/背/, "back"],
  [/肩/, "frontDelt"],
  [/臀/, "glutes"],
  [/腿/, "quads"],
];

export function muscleOfExercise(name: string): MuscleId {
  const n = (name || "").trim();
  for (const [re, id] of RULES) if (re.test(n)) return id;
  return "other";
}

export type MuscleCounts = Record<MuscleId, number>;

export function emptyCounts(): MuscleCounts {
  return Object.fromEntries(MUSCLES.map((m) => [m.id, 0])) as MuscleCounts;
}

/** 某周的起止日期（周一为首日），offsetWeeks=0 本周、-1 上周。返回 yyyy-mm-dd。 */
export function weekRange(offsetWeeks: number, today = new Date()): { start: string; end: string } {
  const d = new Date(today.getFullYear(), today.getMonth(), today.getDate());
  const dow = (d.getDay() + 6) % 7; // 周一=0
  d.setDate(d.getDate() - dow + offsetWeeks * 7);
  const fmt = (x: Date) =>
    `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, "0")}-${String(x.getDate()).padStart(2, "0")}`;
  const start = fmt(d);
  d.setDate(d.getDate() + 6);
  return { start, end: fmt(d) };
}

/** 某周已完成组数（只数 done 且非热身组），按主肌群汇总。 */
export function doneCounts(sessions: Session[], range: { start: string; end: string }): MuscleCounts {
  const counts = emptyCounts();
  for (const s of sessions) {
    if (s.date < range.start || s.date > range.end) continue;
    for (const e of s.entries) {
      const done = e.sets.filter((x) => x.done && !x.warmup).length;
      if (done > 0) counts[muscleOfExercise(e.name)] += done;
    }
  }
  return counts;
}

/** 计划中每周组数（routines 全部训练日合计），按主肌群汇总。 */
export function plannedCounts(routines: Routine[]): MuscleCounts {
  const counts = emptyCounts();
  for (const r of routines) {
    for (const e of r.exercises) {
      counts[muscleOfExercise(e.name)] += Math.max(0, e.sets || 0);
    }
  }
  return counts;
}

export interface MuscleRow {
  def: MuscleDef;
  count: number;
  /** count / 目标下限，封顶 1；无目标为 0。着色深浅用。 */
  ratio: number;
}

/** 列表行：有目标肌群按 MUSCLES 顺序；「其他」仅在有组数时出现且排最后。 */
export function muscleRows(counts: MuscleCounts): MuscleRow[] {
  return MUSCLES.filter((m) => m.id !== "other" || counts.other > 0).map((def) => ({
    def,
    count: counts[def.id],
    ratio: def.target ? Math.min(1, counts[def.id] / def.target[0]) : 0,
  }));
}
