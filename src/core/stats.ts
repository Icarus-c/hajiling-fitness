import { entryMatchesAliases, epley1RM, exerciseAliases } from "./logic";
import { MUSCLES, resolveMuscle, weekRange, type MuscleId } from "./muscle";
import type { Session } from "./types";
import { ymd } from "./format";

/**
 * 数据分析纯统计：总览、周容量趋势（移动平均/环比）、肌群占比、
 * 连续周与本周进度、星期分布、单动作进步、频率热力、PR 列表。
 * 容量 = Σ 重量×次数（只算打卡的正式组，热身组不计）。
 */

/** 数据分析可选时间范围（周）：影响周容量、肌群占比与频率热力。 */
export const STAT_RANGES = [4, 12, 26] as const;
export type StatRange = (typeof STAT_RANGES)[number];

export interface StatsOverview {
  sessions: number;
  totalSets: number;
  totalVolume: number;
  firstDate: string | null;
  lastDate: string | null;
}

function workSets(s: Session) {
  return s.entries.flatMap((e) =>
    e.sets.filter((x) => x.done && !x.warmup).map((x) => ({ entry: e, set: x })),
  );
}

export function sessionVolume(s: Session): number {
  return workSets(s).reduce((a, { set }) => a + (+set.weight || 0) * (+set.reps || 0), 0);
}

export function statsOverview(sessions: Session[]): StatsOverview {
  const dates = sessions.map((s) => s.date).sort();
  return {
    sessions: sessions.length,
    totalSets: sessions.reduce((a, s) => a + workSets(s).length, 0),
    totalVolume: sessions.reduce((a, s) => a + sessionVolume(s), 0),
    firstDate: dates[0] ?? null,
    lastDate: dates[dates.length - 1] ?? null,
  };
}

export interface WeekVolume {
  /** 周一日期 yyyy-mm-dd */
  start: string;
  /** 短标签，如 12/22 */
  label: string;
  volume: number;
  sessions: number;
}

/** 最近 weeks 周（含本周至今）的每周总容量，旧→新；未来日期不计（与 muscleShare 同口径）。 */
export function weeklyVolume(sessions: Session[], weeks = 12, today = new Date()): WeekVolume[] {
  const todayKey = ymd(today);
  const out: WeekVolume[] = [];
  for (let i = weeks - 1; i >= 0; i--) {
    const { start, end } = weekRange(-i, today);
    const inWeek = sessions.filter(
      (s) => s.date >= start && s.date <= end && s.date <= todayKey,
    );
    out.push({
      start,
      label: `${Number(start.slice(5, 7))}/${Number(start.slice(8, 10))}`,
      volume: inWeek.reduce((a, s) => a + sessionVolume(s), 0),
      sessions: inWeek.length,
    });
  }
  return out;
}

/** 尾随移动平均：前 window-1 个点数据不足为 null，其余为含本点往前 window 个的均值。 */
export function movingAverage(values: number[], window = 4): (number | null)[] {
  const w = Math.max(1, Math.floor(window) || 1);
  return values.map((_, i) => {
    if (i < w - 1) return null;
    let sum = 0;
    for (let j = i - w + 1; j <= i; j++) sum += values[j] || 0;
    return sum / w;
  });
}

/** 环比增减百分比（保留一位小数）；上期为 0 或负数时无从比较，返回 null。 */
export function pctChange(current: number, previous: number): number | null {
  if (!(previous > 0)) return null;
  return Math.round(((current - previous) / previous) * 1000) / 10;
}

export interface WeekVolumeTrend extends WeekVolume {
  /** 4 周移动平均容量（含本周往前 4 周）；历史不足 4 周为 null */
  ma4: number | null;
  /** 与上周容量环比增减 %；上周为 0 时为 null */
  changePct: number | null;
}

/**
 * 最近 weeks 周容量趋势，带 4 周移动平均与逐周环比。
 * 移动平均/环比会往范围外多取 3 周数据垫底，
 * 所以切到 4 周范围时第一周也有均线与环比（只要更早有记录）。
 */
export function volumeTrend(
  sessions: Session[], weeks = 12, today = new Date(),
): WeekVolumeTrend[] {
  const extended = weeklyVolume(sessions, weeks + 3, today);
  const ma = movingAverage(extended.map((w) => w.volume), 4);
  return extended.slice(3).map((w, i) => ({
    ...w,
    ma4: ma[i + 3],
    changePct: pctChange(w.volume, extended[i + 2].volume),
  }));
}

export interface MuscleShareRow {
  id: MuscleId;
  name: string;
  /** 范围内正式组总数 */
  sets: number;
  /** 周均组数（总组数 ÷ 实际跨度周数，保留一位小数） */
  perWeek: number;
  /** 占全部正式组的比例 0–1 */
  share: number;
  /** 每周目标组数参考范围；「其他」无目标 */
  target: [number, number] | null;
}

export interface MuscleShare {
  rows: MuscleShareRow[];
  totalSets: number;
  /** 周均的分母：范围内首场所在周到本周的周数（封顶所选范围）；无记录为 0 */
  spanWeeks: number;
  weeks: number;
}

function mondayOf(dateStr: string): Date {
  const d = new Date(`${dateStr}T00:00:00`);
  d.setDate(d.getDate() - ((d.getDay() + 6) % 7));
  return d;
}

/**
 * 近 weeks 周训练量按肌群占比：每肌群正式组数、周均组数与占比，
 * 按组数从多到少（同组数按 MUSCLES 顺序），无组数的肌群不出现。
 * 周均按首场至今的实际跨度算，刚开练时不被空周稀释；未来日期不计。
 */
export function muscleShare(
  sessions: Session[], weeks = 12, today = new Date(),
): MuscleShare {
  const { start } = weekRange(-(weeks - 1), today);
  const todayStr = ymd(today);
  const inRange = sessions.filter((s) => s.date >= start && s.date <= todayStr);
  const counts = new Map<MuscleId, number>();
  let totalSets = 0;
  for (const s of inRange) {
    for (const { entry } of workSets(s)) {
      const id = resolveMuscle(entry);
      counts.set(id, (counts.get(id) ?? 0) + 1);
      totalSets++;
    }
  }
  if (!totalSets) return { rows: [], totalSets: 0, spanWeeks: 0, weeks };
  const firstDate = inRange.map((s) => s.date).sort()[0];
  const spanWeeks = Math.min(
    weeks,
    Math.max(1, Math.round(
      (mondayOf(todayStr).getTime() - mondayOf(firstDate).getTime()) / (7 * 86400000),
    ) + 1),
  );
  const rows = MUSCLES
    .filter((m) => (counts.get(m.id) ?? 0) > 0)
    .map((m) => {
      const sets = counts.get(m.id) ?? 0;
      return {
        id: m.id,
        name: m.name,
        sets,
        perWeek: Math.round((sets / spanWeeks) * 10) / 10,
        share: sets / totalSets,
        target: m.target,
      };
    })
    .sort((a, b) => b.sets - a.sets);
  return { rows, totalSets, spanWeeks, weeks };
}

export interface TrainingStreak {
  /** 连续有训练的周数：本周还没练不算断，从上周往前数 */
  streakWeeks: number;
  /** 历史最长连续周数 */
  bestStreakWeeks: number;
  /** 本周已练场次（未来日期不计） */
  thisWeekSessions: number;
  weeklyGoal: number;
  /** 本周进度 0–1（封顶 1） */
  progress: number;
  trainedThisWeek: boolean;
}

/** 连续训练周数与本周进度；weeklyGoal 为每周目标场次（钳到 1–7）。 */
export function trainingStreak(
  sessions: Session[], today = new Date(), weeklyGoal = 3,
): TrainingStreak {
  const goal = Number.isFinite(weeklyGoal)
    ? Math.min(7, Math.max(1, Math.round(weeklyGoal))) : 3;
  const todayStr = ymd(today);
  const past = sessions.filter((s) => s.date <= todayStr);
  const { start, end } = weekRange(0, today);
  const thisWeekSessions = past.filter((s) => s.date >= start && s.date <= end).length;
  const mondays = [...new Set(past.map((s) => ymd(mondayOf(s.date))))].sort();
  const mondaySet = new Set(mondays);
  const cursor = mondayOf(todayStr);
  if (!mondaySet.has(ymd(cursor))) cursor.setDate(cursor.getDate() - 7);
  let streakWeeks = 0;
  while (mondaySet.has(ymd(cursor))) {
    streakWeeks++;
    cursor.setDate(cursor.getDate() - 7);
  }
  let bestStreakWeeks = 0;
  let run = 0;
  let prev: number | null = null;
  for (const m of mondays) {
    const t = mondayOf(m).getTime();
    run = prev !== null && Math.round((t - prev) / 86400000) === 7 ? run + 1 : 1;
    bestStreakWeeks = Math.max(bestStreakWeeks, run);
    prev = t;
  }
  return {
    streakWeeks,
    bestStreakWeeks,
    thisWeekSessions,
    weeklyGoal: goal,
    progress: Math.min(1, thisWeekSessions / goal),
    trainedThisWeek: thisWeekSessions > 0,
  };
}

export interface WeekdayRow {
  /** 周一=1 … 周日=7 */
  weekday: number;
  label: string;
  sessions: number;
  /** 占全部场次的比例 0–1 */
  share: number;
  isToday: boolean;
}

/** 星期分布：周一到周日各练了多少场（全部历史，未来日期不计）。 */
export function weekdayDistribution(
  sessions: Session[], today = new Date(),
): WeekdayRow[] {
  const todayStr = ymd(today);
  const counts = [0, 0, 0, 0, 0, 0, 0];
  let total = 0;
  for (const s of sessions) {
    if (s.date > todayStr) continue;
    const d = new Date(`${s.date}T00:00:00`);
    if (Number.isNaN(d.getTime())) continue;
    counts[(d.getDay() + 6) % 7]++;
    total++;
  }
  const todayIdx = (today.getDay() + 6) % 7;
  return ["一", "二", "三", "四", "五", "六", "日"].map((label, i) => ({
    weekday: i + 1,
    label,
    sessions: counts[i],
    share: total ? counts[i] / total : 0,
    isToday: i === todayIdx,
  }));
}

/** 有记录的动作名，按出现场次从多到少。 */
export function trainedExerciseNames(sessions: Session[]): string[] {
  const count = new Map<string, number>();
  for (const s of sessions) {
    for (const e of s.entries) {
      if (e.sets.some((x) => x.done && !x.warmup)) {
        count.set(e.name, (count.get(e.name) ?? 0) + 1);
      }
    }
  }
  return [...count.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .map(([name]) => name);
}

/**
 * e1RM 可选动作全名单：有带重量正式组的动作都在内（徒手零重量不算），
 * 深蹲/卧推/硬拉类排最前，其余按出现场次从多到少。
 */
export function e1rmExerciseNames(sessions: Session[]): string[] {
  const count = new Map<string, number>();
  for (const s of sessions) {
    for (const e of s.entries) {
      if (e.sets.some((x) => x.done && !x.warmup && +x.weight > 0 && +x.reps > 0)) {
        count.set(e.name, (count.get(e.name) ?? 0) + 1);
      }
    }
  }
  const rank = (n: string) => (/深蹲/.test(n) ? 0 : /卧推/.test(n) ? 1 : /硬拉/.test(n) ? 2 : 3);
  return [...count.entries()]
    .sort((a, b) => rank(a[0]) - rank(b[0]) || b[1] - a[1] || a[0].localeCompare(b[0]))
    .map(([name]) => name);
}

export interface ProgressPoint {
  date: string;
  /** 当天该动作最大重量 */
  maxWeight: number;
  /** 当天该动作估算 1RM 最大值 */
  bestE1RM: number;
  volume: number;
}

/**
 * 单动作进步曲线数据点（按日期合并，旧→新）。
 * 身份口径与 PR 榜/historyFor 一致：同名不同 exId、改名同 exId 都合并，
 * 改名不断曲线。name 可传动作名，也可传 {exId,name} 精确锚定。
 */
export function exerciseProgress(
  sessions: Session[],
  name: string | { exId?: string; name: string },
): ProgressPoint[] {
  const seed = typeof name === "string" ? { name } : name;
  const aliases = exerciseAliases(seed, sessions);
  const byDate = new Map<string, ProgressPoint>();
  for (const s of sessions) {
    for (const e of s.entries) {
      if (!entryMatchesAliases(e, aliases)) continue;
      for (const x of e.sets) {
        if (!x.done || x.warmup) continue;
        const p = byDate.get(s.date) ?? { date: s.date, maxWeight: 0, bestE1RM: 0, volume: 0 };
        p.maxWeight = Math.max(p.maxWeight, +x.weight || 0);
        p.bestE1RM = Math.max(p.bestE1RM, epley1RM(+x.weight, +x.reps));
        p.volume += (+x.weight || 0) * (+x.reps || 0);
        byDate.set(s.date, p);
      }
    }
  }
  return [...byDate.values()].sort((a, b) => a.date.localeCompare(b.date));
}

export interface HeatCell {
  date: string;
  /** 当天训练场次 */
  count: number;
  volume: number;
  /** 未来日期（本周还没到的日子） */
  future: boolean;
}

/** 近 weeks 周频率热力：weeks 列 × 7 行（周一→周日），旧周在左。 */
export function frequencyHeatmap(
  sessions: Session[], weeks = 12, today = new Date(),
): HeatCell[][] {
  const byDate = new Map<string, { count: number; volume: number }>();
  for (const s of sessions) {
    const cur = byDate.get(s.date) ?? { count: 0, volume: 0 };
    cur.count++;
    cur.volume += sessionVolume(s);
    byDate.set(s.date, cur);
  }
  const fmt = ymd;
  const todayStr = fmt(today);
  const cols: HeatCell[][] = [];
  for (let i = weeks - 1; i >= 0; i--) {
    const { start } = weekRange(-i, today);
    const monday = new Date(`${start}T00:00:00`);
    const col: HeatCell[] = [];
    for (let d = 0; d < 7; d++) {
      const day = new Date(monday);
      day.setDate(monday.getDate() + d);
      const date = fmt(day);
      const hit = byDate.get(date);
      col.push({
        date,
        count: hit?.count ?? 0,
        volume: hit?.volume ?? 0,
        future: date > todayStr,
      });
    }
    cols.push(col);
  }
  return cols;
}

export interface PRRecord {
  name: string;
  maxWeight: number;
  maxWeightDate: string;
  bestE1RM: number;
  bestE1RMDate: string;
  /** 单组最大次数（徒手动作的次数 PR；带负重也记，供参考） */
  maxReps: number;
  maxRepsDate: string;
  /** 全程无负重（徒手）：榜上显示次数而非重量 */
  bodyweight: boolean;
  /** 主肌群（按动作名推断，同 muscle.ts） */
  muscle: MuscleId;
  muscleName: string;
  /** 最大重量或估算 1RM 任一在近 30 天内达成（含今天） */
  recent: boolean;
}

/** 日期是否在近 days 天内（含今天，未来日期不算）。 */
export function isRecentDate(date: string, today = new Date(), days = 30): boolean {
  const [y, m, d] = date.split("-").map(Number);
  if (!y || !m || !d) return false;
  const diff = Math.round(
    (Date.UTC(today.getFullYear(), today.getMonth(), today.getDate())
      - Date.UTC(y, m - 1, d)) / 86400000,
  );
  return diff >= 0 && diff <= days;
}

/** 每动作 PR：历史最大重量与估算 1RM（及达成日期），按最近达成排序。 */
export function prList(sessions: Session[], today = new Date()): PRRecord[] {
  interface Group {
    rec: PRRecord;
    names: Set<string>;
    exIds: Set<string>;
  }
  const groups: Group[] = [];
  const sorted = sessions.slice().sort((a, b) => a.date.localeCompare(b.date) || a.id - b.id);
  for (const s of sorted) {
    for (const e of s.entries) {
      for (const x of e.sets) {
        if (!x.done || x.warmup) continue;
        const w = +x.weight || 0;
        const reps = +x.reps || 0;
        if (w <= 0 && reps <= 0) continue;
        const muscle = resolveMuscle(e);
        // 身份合并：同名不同 exId（tpl-/lib-/imp-）与同 exId 改名都归一行，
        // 与进步曲线/historyFor 同口径，不再同名裂两行、改名断榜。
        const hits = groups.filter(
          (g) => g.names.has(e.name.trim()) || (!!e.exId && g.exIds.has(e.exId)),
        );
        let group = hits[0];
        if (!group) {
          group = {
            rec: {
              name: e.name, maxWeight: 0, maxWeightDate: s.date,
              bestE1RM: 0, bestE1RMDate: s.date,
              maxReps: 0, maxRepsDate: s.date, bodyweight: true,
              muscle,
              muscleName: MUSCLES.find((m) => m.id === muscle)?.name ?? "其他",
              recent: false,
            },
            names: new Set(), exIds: new Set(),
          };
          groups.push(group);
        }
        // 一条记录同时桥接两个旧组（名对上一组、exId 对上另一组）时合并
        for (const other of hits.slice(1)) {
          const a = group.rec;
          const b = other.rec;
          if (b.maxWeight > a.maxWeight) { a.maxWeight = b.maxWeight; a.maxWeightDate = b.maxWeightDate; }
          if (b.bestE1RM > a.bestE1RM) { a.bestE1RM = b.bestE1RM; a.bestE1RMDate = b.bestE1RMDate; }
          if (b.maxReps > a.maxReps) { a.maxReps = b.maxReps; a.maxRepsDate = b.maxRepsDate; }
          a.bodyweight = a.bodyweight && b.bodyweight;
          other.names.forEach((n) => group.names.add(n));
          other.exIds.forEach((id) => group.exIds.add(id));
          groups.splice(groups.indexOf(other), 1);
        }
        group.names.add(e.name.trim());
        if (e.exId) group.exIds.add(e.exId);
        const cur = group.rec;
        cur.name = e.name; // 显示名跟最新一次记录走
        cur.muscle = muscle;
        cur.muscleName = MUSCLES.find((m) => m.id === muscle)?.name ?? "其他";
        if (w > 0) cur.bodyweight = false;
        if (w > cur.maxWeight) { cur.maxWeight = w; cur.maxWeightDate = s.date; }
        const e1 = epley1RM(w, reps);
        if (e1 > cur.bestE1RM) { cur.bestE1RM = e1; cur.bestE1RMDate = s.date; }
        if (reps > cur.maxReps) { cur.maxReps = reps; cur.maxRepsDate = s.date; }
      }
    }
  }
  const map = groups.map((g) => g.rec);
  for (const p of map) {
    p.recent = isRecentDate(p.maxWeightDate, today) || isRecentDate(p.bestE1RMDate, today)
      || (p.bodyweight && isRecentDate(p.maxRepsDate, today));
  }
  const latestOf = (p: PRRecord) => p.bodyweight ? p.maxRepsDate : p.maxWeightDate;
  return map.sort((a, b) =>
    latestOf(b).localeCompare(latestOf(a)) || b.maxWeight - a.maxWeight || b.maxReps - a.maxReps);
}

export type PRSort = "recent" | "weight" | "e1rm";

/** PR 榜视图：按肌群筛选（all=全部）+ 排序切换；不改原数组。 */
export function prView(
  prs: PRRecord[], muscle: MuscleId | "all" = "all", sort: PRSort = "recent",
): PRRecord[] {
  const latest = (p: PRRecord) => {
    const d = p.maxWeightDate > p.bestE1RMDate ? p.maxWeightDate : p.bestE1RMDate;
    return p.bodyweight && p.maxRepsDate > d ? p.maxRepsDate : d;
  };
  return prs
    .filter((p) => muscle === "all" || p.muscle === muscle)
    .slice()
    .sort((a, b) => {
      if (sort === "weight") return b.maxWeight - a.maxWeight || b.maxReps - a.maxReps;
      if (sort === "e1rm") return b.bestE1RM - a.bestE1RM || b.maxReps - a.maxReps;
      return latest(b).localeCompare(latest(a)) || b.maxWeight - a.maxWeight;
    });
}

/** PR 榜里实际出现的肌群（按 MUSCLES 顺序），供筛选 chips 用。 */
export function prMuscles(
  prs: PRRecord[],
): { id: MuscleId; name: string; count: number }[] {
  return MUSCLES
    .map((m) => ({
      id: m.id, name: m.name,
      count: prs.filter((p) => p.muscle === m.id).length,
    }))
    .filter((m) => m.count > 0);
}
