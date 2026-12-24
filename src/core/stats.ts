import { epley1RM } from "./logic";
import { weekRange } from "./muscle";
import type { Session } from "./types";

/**
 * 数据分析纯统计：总览、周容量趋势、单动作进步、频率热力、PR 列表。
 * 容量 = Σ 重量×次数（只算打卡的正式组，热身组不计）。
 */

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

/** 最近 weeks 周（含本周）的每周总容量，旧→新。 */
export function weeklyVolume(sessions: Session[], weeks = 12, today = new Date()): WeekVolume[] {
  const out: WeekVolume[] = [];
  for (let i = weeks - 1; i >= 0; i--) {
    const { start, end } = weekRange(-i, today);
    const inWeek = sessions.filter((s) => s.date >= start && s.date <= end);
    out.push({
      start,
      label: `${Number(start.slice(5, 7))}/${Number(start.slice(8, 10))}`,
      volume: inWeek.reduce((a, s) => a + sessionVolume(s), 0),
      sessions: inWeek.length,
    });
  }
  return out;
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

export interface ProgressPoint {
  date: string;
  /** 当天该动作最大重量 */
  maxWeight: number;
  /** 当天该动作估算 1RM 最大值 */
  bestE1RM: number;
  volume: number;
}

/** 单动作进步曲线数据点（按日期合并，旧→新）。 */
export function exerciseProgress(sessions: Session[], name: string): ProgressPoint[] {
  const byDate = new Map<string, ProgressPoint>();
  for (const s of sessions) {
    for (const e of s.entries) {
      if (e.name !== name) continue;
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
  const fmt = (d: Date) =>
    `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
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
}

/** 每动作 PR：历史最大重量与估算 1RM（及达成日期），按最近达成排序。 */
export function prList(sessions: Session[]): PRRecord[] {
  const map = new Map<string, PRRecord>();
  const sorted = sessions.slice().sort((a, b) => a.date.localeCompare(b.date));
  for (const s of sorted) {
    for (const e of s.entries) {
      for (const x of e.sets) {
        if (!x.done || x.warmup) continue;
        const w = +x.weight || 0;
        if (w <= 0) continue;
        const cur = map.get(e.name) ?? {
          name: e.name, maxWeight: 0, maxWeightDate: s.date,
          bestE1RM: 0, bestE1RMDate: s.date,
        };
        if (w > cur.maxWeight) { cur.maxWeight = w; cur.maxWeightDate = s.date; }
        const e1 = epley1RM(w, +x.reps);
        if (e1 > cur.bestE1RM) { cur.bestE1RM = e1; cur.bestE1RMDate = s.date; }
        map.set(e.name, cur);
      }
    }
  }
  return [...map.values()].sort((a, b) =>
    b.maxWeightDate.localeCompare(a.maxWeightDate) || b.maxWeight - a.maxWeight);
}
