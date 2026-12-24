import { historyFor, suggest, workingSets } from "./logic";
import { dateKey } from "./seed";
import type {
  FoodEntry, Routine, Session, WeighIn,
} from "./types";

/**
 * 首页卡片展开态的纯逻辑：计划账本、体重趋势坐标、近 7 天蛋白质、
 * 本周逐日、单次训练容量与 PR 判定。全部真实数据，无数据返回空结构。
 */

function addDays(d: Date, n: number): Date {
  const x = new Date(d);
  x.setDate(x.getDate() + n);
  return x;
}

function mondayOf(date: Date): Date {
  const d = new Date(date);
  d.setHours(0, 0, 0, 0);
  d.setDate(d.getDate() - ((d.getDay() + 6) % 7));
  return d;
}

/* ---------- 1. 今日/下一次训练：计划账本 ---------- */

export interface RoutineLedgerRow {
  exId: string;
  name: string;
  setsReps: string; // "3 组 × 6–10 次"
  last: string | null; // "上次 12-20 · 20kg × 10/10/9"，没练过为 null
  suggestion: string; // "建议 20kg × 8"
  kind: string; // suggest 的 kind：first/add/reps/hold/deload
}

export function routineLedger(
  routine: Routine,
  sessions: Session[],
  bodyweight: number,
): RoutineLedgerRow[] {
  return routine.exercises.map((ex) => {
    const hist = historyFor(ex, sessions);
    let last: string | null = null;
    if (hist.length) {
      const sets = workingSets(hist[0].entry);
      const w = Math.max(...sets.map((s) => +s.weight || 0));
      last = `上次 ${hist[0].date.slice(5)} · ${w}kg × ${sets.map((s) => s.reps).join("/")}`;
    }
    const sug = suggest(ex, sessions, bodyweight);
    return {
      exId: ex.exId,
      name: ex.name,
      setsReps: `${ex.sets} 组 × ${ex.repsMin}–${ex.repsMax} 次`,
      last,
      suggestion: `建议 ${sug.weight}kg × ${sug.reps}`,
      kind: sug.kind,
    };
  });
}

/* ---------- 2. 体重趋势图坐标 ---------- */

export interface TrendPoint { x: number; y: number; date: string; weight: number }
export interface WeightTrend {
  points: TrendPoint[];
  targetY: number;
  min: number;
  max: number;
}

/**
 * 把称重记录映射到 width×height 画布（四周留 pad）。
 * 纵轴范围同时包含目标体重，上下各留 8% 余量；只有一个点时横向居中。
 */
export function weightTrend(
  weighIns: WeighIn[],
  target: number,
  width = 320,
  height = 150,
  pad = 14,
): WeightTrend {
  const sorted = weighIns.slice().sort((a, b) => a.date.localeCompare(b.date));
  const weights = sorted.map((w) => w.weight);
  let min = Math.min(target, ...weights);
  let max = Math.max(target, ...weights);
  if (max - min < 2) { min -= 1; max += 1; }
  const span = max - min;
  min -= span * 0.08;
  max += span * 0.08;
  const y = (v: number) => pad + (1 - (v - min) / (max - min)) * (height - pad * 2);
  const points = sorted.map((w, i) => ({
    x: sorted.length === 1
      ? width / 2
      : pad + (i / (sorted.length - 1)) * (width - pad * 2),
    y: y(w.weight),
    date: w.date,
    weight: w.weight,
  }));
  return { points, targetY: y(target), min, max };
}

/**
 * 趋势图上要标体重数值小字的点下标：点少（≤8）全标；
 * 点多只标首 / 末 / 最高 / 最低，避免挤成一团。
 */
export function trendLabelIndexes(points: TrendPoint[]): Set<number> {
  const n = points.length;
  if (n <= 8) return new Set(points.map((_, i) => i));
  let hi = 0, lo = 0;
  points.forEach((pt, i) => {
    if (pt.weight > points[hi].weight) hi = i;
    if (pt.weight < points[lo].weight) lo = i;
  });
  return new Set([0, n - 1, hi, lo]);
}

/* ---------- 3. 近 7 天蛋白质 ---------- */

export interface ProteinDay {
  date: string; // YYYY-MM-DD
  weekday: number; // 周一=1 … 周日=7
  protein: number;
  isToday: boolean;
}

/** 含今天在内的近 7 天，每天蛋白质合计（没记为 0），按日期升序。 */
export function proteinLast7Days(food: FoodEntry[], now = new Date()): ProteinDay[] {
  const byDay = new Map<string, number>();
  food.forEach((f) => {
    byDay.set(f.date, (byDay.get(f.date) || 0) + (+f.protein || 0));
  });
  const todayKey = dateKey(now);
  return Array.from({ length: 7 }, (_, i) => {
    const d = addDays(now, i - 6);
    const key = dateKey(d);
    return {
      date: key,
      weekday: ((d.getDay() + 6) % 7) + 1,
      protein: Math.round((byDay.get(key) || 0) * 10) / 10,
      isToday: key === todayKey,
    };
  });
}

/* ---------- 4. 本周逐日 + 连续周数 ---------- */

export interface WeekDayRow {
  date: string;
  weekday: number;
  planName: string | null; // 当天计划名，休息日为 null
  done: boolean;
  isToday: boolean;
  isPast: boolean;
}

export function weekDayRows(
  routines: Routine[],
  sessions: Session[],
  now = new Date(),
): WeekDayRow[] {
  const monday = mondayOf(now);
  const todayKey = dateKey(now);
  const doneDates = new Set(sessions.map((s) => String(s.date).slice(0, 10)));
  return Array.from({ length: 7 }, (_, i) => {
    const d = addDays(monday, i);
    const key = dateKey(d);
    const routine = routines.find((r) => r.weekday === i + 1);
    return {
      date: key,
      weekday: i + 1,
      planName: routine ? routine.name : null,
      done: doneDates.has(key),
      isToday: key === todayKey,
      isPast: key < todayKey,
    };
  });
}

/**
 * 连续有训练的周数：从本周往前数，本周还没练则从上周起算，
 * 断一周即停。没练过为 0。
 */
export function trainingStreakWeeks(sessions: Session[], now = new Date()): number {
  if (!sessions.length) return 0;
  const weeksWith = new Set(
    sessions.map((s) => dateKey(mondayOf(new Date(`${String(s.date).slice(0, 10)}T00:00:00`)))),
  );
  let cursor = mondayOf(now);
  if (!weeksWith.has(dateKey(cursor))) cursor = addDays(cursor, -7);
  let streak = 0;
  while (weeksWith.has(dateKey(cursor))) {
    streak += 1;
    cursor = addDays(cursor, -7);
  }
  return streak;
}

export function sessionsInMonth(sessions: Session[], now = new Date()): number {
  const prefix = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;
  return sessions.filter((s) => String(s.date).startsWith(prefix)).length;
}

/* ---------- 5. 单次训练：总容量与 PR ---------- */

export interface SessionSummary {
  totalSets: number; // 正式组（已完成、非热身）
  totalVolume: number; // Σ 重量×次数（kg）
  exerciseCount: number;
}

export function sessionSummary(session: Session): SessionSummary {
  let totalSets = 0;
  let totalVolume = 0;
  for (const entry of session.entries) {
    for (const s of workingSets(entry)) {
      totalSets += 1;
      totalVolume += (+s.weight || 0) * (+s.reps || 0);
    }
  }
  return {
    totalSets,
    totalVolume: Math.round(totalVolume),
    exerciseCount: session.entries.length,
  };
}

/**
 * 本次训练里破了历史最大重量的动作 exId 集合。
 * 历史 = 日期更早的训练（同日按 id 更小）；第一次练不算 PR。
 * 组上已存的 pr 标记也认。
 */
export function sessionPRs(session: Session, all: Session[]): Set<string> {
  const prior = all.filter(
    (s) => s.date < session.date || (s.date === session.date && s.id < session.id),
  );
  const out = new Set<string>();
  for (const entry of session.entries) {
    const sets = workingSets(entry);
    if (!sets.length) continue;
    if (sets.some((s) => s.pr)) { out.add(entry.exId); continue; }
    const best = Math.max(...sets.map((s) => +s.weight || 0));
    let histBest = 0;
    for (const s of prior) {
      const e = s.entries.find((x) => x.exId === entry.exId || x.name === entry.name);
      if (e) {
        for (const set of workingSets(e)) histBest = Math.max(histBest, +set.weight || 0);
      }
    }
    if (histBest > 0 && best > histBest) out.add(entry.exId);
  }
  return out;
}
