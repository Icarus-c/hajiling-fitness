import type { Routine, Session } from "./types";
import { ymd } from "./format";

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
  [/腿弯举|俯卧(腿|器械)弯举|坐姿腿弯举|坐姿器械弯举/, "hamstrings"], // 坐姿哑铃弯举是二头，不误判腿后侧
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

/** 优先读记录里保存的真实肌群字段，缺失/非法才按名称推断。 */
export function resolveMuscle(e: { name: string; muscle?: string }): MuscleId {
  return e.muscle && e.muscle in MUSCLE_BY_ID
    ? (e.muscle as MuscleId)
    : muscleOfExercise(e.name);
}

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
  const fmt = ymd;
  const start = fmt(d);
  d.setDate(d.getDate() + 6);
  return { start, end: fmt(d) };
}

/** 某周已完成组数（只数 done 且非热身组），按主肌群汇总。 */
export function doneCounts(
  sessions: Session[],
  range: { start: string; end: string },
  today = new Date(),
): MuscleCounts {
  const counts = emptyCounts();
  const todayKey = ymd(today);
  for (const s of sessions) {
    if (s.date < range.start || s.date > range.end || s.date > todayKey) continue;
    for (const e of s.entries) {
      const done = e.sets.filter((x) => x.done && !x.warmup).length;
      if (done > 0) counts[resolveMuscle(e)] += done;
    }
  }
  return counts;
}

/** 计划中每周组数（routines 全部训练日合计），按主肌群汇总。 */
export function plannedCounts(routines: Routine[]): MuscleCounts {
  const counts = emptyCounts();
  for (const r of routines) {
    for (const e of r.exercises) {
      counts[resolveMuscle(e)] += Math.max(0, e.sets || 0);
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

/* ===== 详细版：色阶 / 详情 / 贡献排行 / 周对比 / 弱项（纯函数） ===== */

/**
 * 朱砂色阶 0–4：按组数占目标下限的比例分档，边界分明好辨认。
 * 0=未练，1=<40%，2=40–69%，3=70–99%，4=已达下限。
 * 无目标（其他）：有组数记 2 档，无组数 0 档。
 */
export function heatLevel(count: number, target: [number, number] | null): number {
  if (count <= 0) return 0;
  if (!target) return 2;
  const r = count / target[0];
  if (r >= 1) return 4;
  if (r >= 0.7) return 3;
  if (r >= 0.4) return 2;
  return 1;
}

export type MuscleStatus = "below" | "in" | "above" | "none";

export interface MuscleDetail {
  def: MuscleDef;
  /** 当前口径组数（已完成本周/上周或计划，调用方决定） */
  count: number;
  /** 本周已完成组数 */
  thisWeek: number;
  /** 上周已完成组数 */
  lastWeek: number;
  /** 本周已完成 − 上周已完成 */
  delta: number;
  /** 离目标下限还差几组（已达下限或无目标为 0） */
  gap: number;
  status: MuscleStatus;
}

export function muscleDetail(
  id: MuscleId,
  count: number,
  thisWeek: number,
  lastWeek: number,
): MuscleDetail {
  const def = MUSCLE_BY_ID[id];
  const status: MuscleStatus = !def.target
    ? "none"
    : count < def.target[0]
      ? "below"
      : count > def.target[1]
        ? "above"
        : "in";
  return {
    def,
    count,
    thisWeek,
    lastWeek,
    delta: thisWeek - lastWeek,
    gap: def.target ? Math.max(0, def.target[0] - count) : 0,
    status,
  };
}

export interface ExerciseContribution {
  name: string;
  sets: number;
}

function rankContributions(map: Map<string, number>): ExerciseContribution[] {
  return [...map.entries()]
    .filter(([, sets]) => sets > 0)
    .map(([name, sets]) => ({ name, sets }))
    .sort((a, b) => b.sets - a.sets || (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
}

/** 某肌群在某周已完成组数的动作贡献排行（同名动作跨训练日合并，只数 done 非热身组）。 */
export function doneContributions(
  sessions: Session[],
  range: { start: string; end: string },
  id: MuscleId,
): ExerciseContribution[] {
  const map = new Map<string, number>();
  for (const s of sessions) {
    if (s.date < range.start || s.date > range.end) continue;
    for (const e of s.entries) {
      if (resolveMuscle(e) !== id) continue;
      const done = e.sets.filter((x) => x.done && !x.warmup).length;
      if (done > 0) map.set(e.name, (map.get(e.name) ?? 0) + done);
    }
  }
  return rankContributions(map);
}

/** 某肌群在计划（全部训练日）中的动作贡献排行（同名动作跨训练日合并）。 */
export function plannedContributions(routines: Routine[], id: MuscleId): ExerciseContribution[] {
  const map = new Map<string, number>();
  for (const r of routines) {
    for (const e of r.exercises) {
      if (resolveMuscle(e) !== id) continue;
      const sets = Math.max(0, e.sets || 0);
      if (sets > 0) map.set(e.name, (map.get(e.name) ?? 0) + sets);
    }
  }
  return rankContributions(map);
}

export interface MuscleComparison {
  def: MuscleDef;
  thisWeek: number;
  lastWeek: number;
  /** 本周 − 上周 */
  delta: number;
}

/**
 * 本周 vs 上周每肌群差值：涨得最多的排前面，差值相同按 MUSCLES 顺序。
 * 「其他」仅在任一周有组数时出现。
 */
export function weekComparison(thisWeek: MuscleCounts, lastWeek: MuscleCounts): MuscleComparison[] {
  return MUSCLES
    .filter((m) => m.id !== "other" || thisWeek.other > 0 || lastWeek.other > 0)
    .map((def, i) => ({
      def,
      thisWeek: thisWeek[def.id],
      lastWeek: lastWeek[def.id],
      delta: thisWeek[def.id] - lastWeek[def.id],
      i,
    }))
    .sort((a, b) => b.delta - a.delta || a.i - b.i)
    .map(({ i: _i, ...row }) => row);
}

/** 弱项补量方向：给动作类型，不开具体处方（组数/重量仍按计划走）。 */
const SUGGESTIONS: Record<MuscleId, string> = {
  chest: "加卧推、上斜推胸这类推的动作",
  back: "加划船、高位下拉这类拉的动作",
  quads: "加深蹲、腿举或腿屈伸",
  hamstrings: "加罗马尼亚硬拉或腿弯举",
  glutes: "加臀推、髋外展这类臀部动作",
  frontDelt: "加推举、前平举",
  sideDelt: "加哑铃侧平举",
  rearDelt: "加面拉、反向飞鸟",
  biceps: "加哑铃/杠铃弯举",
  triceps: "加绳索下压、臂屈伸",
  calves: "加站姿/坐姿提踵",
  abs: "加卷腹、悬垂举腿",
  traps: "加耸肩",
  forearms: "加腕弯举、农夫行走",
  other: "",
};

export interface WeakMuscle {
  def: MuscleDef;
  count: number;
  /** 离目标下限还差几组 */
  gap: number;
  suggestion: string;
}

/**
 * 低于目标下限的肌群，按缺口从大到小排；缺口相同先排完成比例低的，
 * 再按 MUSCLES 顺序。无目标的「其他」不算弱项。
 */
export function weakMuscles(counts: MuscleCounts): WeakMuscle[] {
  return MUSCLES
    .filter((m) => m.target && counts[m.id] < m.target[0])
    .map((def, i) => ({
      def,
      count: counts[def.id],
      gap: (def.target as [number, number])[0] - counts[def.id],
      suggestion: SUGGESTIONS[def.id],
      ratio: counts[def.id] / (def.target as [number, number])[0],
      i,
    }))
    .sort((a, b) => b.gap - a.gap || a.ratio - b.ratio || a.i - b.i)
    .map(({ ratio: _ratio, i: _i, ...row }) => row);
}

/* ===== 肌群恢复状态：按上次练到的日期估算（只按天，不假装精确到小时） ===== */

export type RecoveryStatus = "recovering" | "ready" | "fresh" | "never";

export interface MuscleRecovery {
  def: MuscleDef;
  status: RecoveryStatus;
  /** 上次练到该肌群的日期，无记录 null */
  lastDate: string | null;
  /** 距上次的天数（今天练=0），无记录 null */
  daysSince: number | null;
  /** 上次那场该肌群的正式组数 */
  lastSets: number;
  label: string;
}

const RECOVERY_LABEL: Record<RecoveryStatus, string> = {
  recovering: "恢复中",
  ready: "可再练",
  fresh: "久未练",
  never: "没练过",
};

/**
 * 恢复估算：昨天/今天练过=恢复中（大肌群一般要 48 小时上下）；
 * 2–4 天前=可再练；5 天以上=久未练。只作排课参考，酸痛明显就再歇。
 */
export function muscleRecovery(sessions: Session[], today = new Date()): MuscleRecovery[] {
  const todayStr = ymd(today);
  const dayDiff = (date: string) => Math.round(
    (Date.parse(`${todayStr}T00:00:00Z`) - Date.parse(`${date}T00:00:00Z`)) / 86400000,
  );
  return MUSCLES.filter((m) => m.id !== "other").map((def) => {
    let lastDate: string | null = null;
    let lastSets = 0;
    for (const s of sessions) {
      if (s.date > todayStr) continue;
      let sets = 0;
      for (const e of s.entries) {
        if (resolveMuscle(e) !== def.id) continue;
        sets += e.sets.filter((x) => x.done && !x.warmup).length;
      }
      if (sets > 0 && (lastDate === null || s.date >= lastDate)) {
        if (s.date === lastDate) lastSets += sets;
        else { lastDate = s.date; lastSets = sets; }
      }
    }
    const daysSince = lastDate === null ? null : dayDiff(lastDate);
    const status: RecoveryStatus = daysSince === null ? "never"
      : daysSince <= 1 ? "recovering"
      : daysSince <= 4 ? "ready" : "fresh";
    return { def, status, lastDate, daysSince, lastSets, label: RECOVERY_LABEL[status] };
  });
}
