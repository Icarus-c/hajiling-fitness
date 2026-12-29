import { catalogByName, EXERCISE_CATALOG } from "./exercises";
import { ymd } from "./format";
import {
  entryMatchesAliases, epley1RM, exerciseAliases, nextRoutine, workingSets,
} from "./logic";
import { muscleOfExercise, type MuscleId } from "./muscle";
import { isNegatedOrQuestion, normalizeCnNumbers } from "./voiceCommand";
import { sessionVolume } from "./stats";
import type {
  AppState, CoachMemory, CustomExercise, ExerciseDef, Measurement,
  Routine, Session,
} from "./types";

/** P2 纯逻辑：替代动作/围度/减载/轮换/智能添加/里程碑/教练记忆/周总结。 */

export interface AlternativeOption {
  /** 稳定身份键：目录动作 lib-<名>、自定义动作其 id；历史/PR 按它认 */
  exId: string;
  name: string;
  muscle: string;
  equipment: string;
  custom: boolean;
  sets: number;
  repsMin: number;
  repsMax: number;
  inc: number;
  startWeight: number;
}

/** 同肌群替代：目录标注替代优先，其次同肌群目录动作，再加自定义动作。 */
export function alternativesFor(
  name: string,
  custom: CustomExercise[] = [],
  muscleHint?: string,
): AlternativeOption[] {
  const current = catalogByName(name);
  const muscle = (muscleHint || current?.muscle || muscleOfExercise(name)) as MuscleId;
  const out: AlternativeOption[] = [];
  const seen = new Set([name]);
  const pushCatalog = (n: string) => {
    const e = catalogByName(n);
    if (!e || seen.has(e.name)) return;
    seen.add(e.name);
    out.push({
      exId: `lib-${e.name}`,
      name: e.name, muscle: e.muscle, equipment: e.equipment, custom: false,
      sets: e.sets, repsMin: e.repsMin, repsMax: e.repsMax,
      inc: e.inc, startWeight: e.startWeight,
    });
  };
  current?.alternatives.forEach(pushCatalog);
  EXERCISE_CATALOG.filter((e) => e.muscle === muscle).forEach((e) => pushCatalog(e.name));
  for (const e of custom) {
    if (e.muscle !== muscle || seen.has(e.name)) continue;
    seen.add(e.name);
    out.push({
      exId: e.id,
      name: e.name, muscle: e.muscle, equipment: e.equipment, custom: true,
      sets: 3, repsMin: 8, repsMax: 12, inc: 2.5, startWeight: 10,
    });
  }
  return out;
}

export function customToExerciseDef(e: CustomExercise): ExerciseDef {
  return {
    exId: e.id, name: e.name, sets: 3, reps: 10, repsMin: 8, repsMax: 12,
    inc: 2.5, startWeight: 10, note: `${e.equipment} · 自定义动作`,
    muscle: e.muscle, equipment: e.equipment,
  };
}

export type MeasurementKey = "waist" | "arm" | "chest" | "thigh";
export const MEASUREMENT_LABELS: Record<MeasurementKey, string> = {
  waist: "腰围", arm: "臂围", chest: "胸围", thigh: "腿围",
};

export function measurementTrend(
  measurements: Measurement[] = [], key: MeasurementKey,
): { date: string; value: number }[] {
  return measurements
    .filter((m) => typeof m[key] === "number" && (m[key] as number) > 0)
    .map((m) => ({ date: m.date, value: m[key] as number }))
    .sort((a, b) => a.date.localeCompare(b.date));
}

function mondayKey(date: Date): string {
  const d = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  d.setDate(d.getDate() - ((d.getDay() + 6) % 7));
  return ymd(d);
}

export interface DeloadAdvice {
  shouldDeload: boolean;
  hardWeeks: number;
  reason: string;
}

/**
 * 自动减载检测：从最近一周往前数连续「高强度周」
 * （≥3 场，或 ≥2 场且平均 RIR≤1.5 / 有疼痛≥5）。
 * 连续 ≥4 周建议减载；中间出现低量周（≤1 场或容量骤降）即断开。
 */
export function deloadAdvice(sessions: Session[], now = new Date()): DeloadAdvice {
  if (!sessions.length) {
    return { shouldDeload: false, hardWeeks: 0, reason: "还没训练记录，先正常练。" };
  }
  const byWeek = new Map<string, Session[]>();
  for (const s of sessions) {
    const k = mondayKey(new Date(`${s.date}T00:00:00`));
    byWeek.set(k, [...(byWeek.get(k) ?? []), s]);
  }
  let hardWeeks = 0;
  let prevVolume: number | null = null;
  for (let i = 0; i < 12; i++) {
    const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() - i * 7);
    const week = byWeek.get(mondayKey(d)) ?? [];
    if (i === 0 && week.length === 0) continue; // 本周还没练，不算断
    if (!week.length) break;
    const volume = week.reduce((a, s) => a + sessionVolume(s), 0);
    const sets = week.flatMap((s) => s.entries.flatMap((e) => workingSets(e)));
    const avgRir = sets.length
      ? sets.reduce((a, x) => a + (Number.isFinite(x.rir) ? x.rir : 3), 0) / sets.length
      : 3;
    const pain = sets.some((x) => (x.painLevel ?? 0) >= 5);
    const hard = week.length >= 3 || (week.length >= 2 && (avgRir <= 1.5 || pain));
    // 往回数时 prevVolume 是更新一周：更新一周容量骤降到本周 65% 以下，
    // 说明已经减载过了，计数到此为止（方向别反：本周比新一周低是正常爬坡）
    const deloaded = prevVolume !== null && volume > 0 && prevVolume < volume * 0.65;
    if (!hard || deloaded) break;
    hardWeeks++;
    prevVolume = volume;
  }
  if (hardWeeks >= 4) {
    return {
      shouldDeload: true, hardWeeks,
      reason: `已连续 ${hardWeeks} 周高强度训练，没有减载周。本周建议减载：重量降到平时的 60–70%、组数减半，动作照做，把疲劳卸掉再冲。`,
    };
  }
  return {
    shouldDeload: false, hardWeeks,
    reason: hardWeeks > 0
      ? `连续高强度 ${hardWeeks} 周，还没到减载线（4 周），正常推进，注意睡眠和蛋白。`
      : "近期强度不高，不需要减载。",
  };
}

/** 下一次训练：轮换制按上次 routine 顺序接下一个；星期制走原逻辑。 */
export function nextRoutineForState(
  state: Pick<AppState, "routines" | "sessions" | "settings">,
  date = new Date(),
): Routine | null {
  if (!state.routines.length) return null;
  if (state.settings.planMode !== "rotation") return nextRoutine(state.routines, date);
  const last = state.sessions.slice()
    .sort((a, b) => b.date.localeCompare(a.date) || b.id - a.id)[0];
  if (!last) return state.routines[0];
  const idx = state.routines.findIndex((r) => r.id === last.routineId);
  return state.routines[(idx + 1) % state.routines.length] ?? state.routines[0];
}

export interface SmartAdd {
  name: string;
  sets: number;
  reps: number;
  weight: number;
}

/**
 * 一句话智能添加解析：「卧推 3×5 @80」「深蹲 80kg 3组 每组5次」
 * 「杠铃划船 4*8 60公斤」。解析不出返回 null，界面让用户改。
 */
export function parseSmartAdd(text: string): SmartAdd | null {
  if (isNegatedOrQuestion(text)) return null;
  // 中文数字统一：「卧推三组五次八十公斤」「深蹲三乘五」先归一再解析
  // 「一百六十斤」先借公斤单位归一数字，解析后再折半（normalize 不认斤）
  const jinOnly = /斤/.test(text) && !/kg|公斤|千克/i.test(text);
  const raw = jinOnly ? text.trim().replace(/斤/g, "公斤") : text.trim();
  const t = normalizeCnNumbers(raw).replace(/[，,]/g, " ");
  if (!t) return null;
  let sets = 0, reps = 0, weight = 0;
  const sr = /(\d+)\s*(?:组\s*)?[×xX*]\s*(\d+)\s*(?:次|个)?/.exec(t)
    || /(\d+)\s*组[^0-9]{0,6}(\d+)\s*(?:次|个)/.exec(t);
  if (sr) { sets = Number(sr[1]); reps = Number(sr[2]); }
  // 自然说法单组：「卧推六十公斤八个」「卧推八个六十公斤」默认 1 组
  if (!sr && !/刚才|上一组|上组/.test(t)) {
    const single = /(\d+)\s*(?:次|个)/.exec(t);
    if (single) { sets = 1; reps = Number(single[1]); }
  }
  // 重量：kg/公斤/千克/@数值，或斤（折算 kg）；句首紧贴动作名的数字
  // （如「12kg哑铃弯举」）是动作名的一部分，不当训练重量删掉
  const atM = /@\s*(\d+(?:\.\d+)?)/.exec(t);
  const kgM = /(\d+(?:\.\d+)?)\s*(?:kg|公斤|千克)/i.exec(t);
  const jinM = /(\d+(?:\.\d+)?)\s*斤/.exec(t);
  const namedWeight = /重量\s*(\d+(?:\.\d+)?)\s*(斤)?/.exec(t);
  const leadingWeight = (m: RegExpExecArray | null) =>
    !!m && m.index === 0 && /[\u4e00-\u9fa5]/.test(t.slice(m[0].length, m[0].length + 1));
  if (atM) weight = Number(atM[1]);
  else if (kgM && !leadingWeight(kgM)) {
    weight = jinOnly ? Math.round((Number(kgM[1]) / 2) * 100) / 100 : Number(kgM[1]);
  }
  else if (jinM && !leadingWeight(jinM)) weight = Math.round((Number(jinM[1]) / 2) * 100) / 100;
  else if (namedWeight) {
    weight = Number(namedWeight[1]);
    if (namedWeight[2]) weight = Math.round((weight / 2) * 100) / 100;
  }
  let name = t
    .replace(/(\d+)\s*(?:组\s*)?[×xX*]\s*(\d+)\s*(?:次|个)?/g, " ")
    .replace(/(\d+)\s*组[^0-9]{0,6}(\d+)\s*(?:次|个)/g, " ");
  // 只删真正当重量解析掉的那处文本，动作名内嵌数字保留
  const weightMatch = atM ?? (kgM && !leadingWeight(kgM) ? kgM
    : jinM && !leadingWeight(jinM) ? jinM : namedWeight);
  if (weightMatch) {
    const idx = name.indexOf(weightMatch[0]);
    if (idx >= 0) name = `${name.slice(0, idx)} ${name.slice(idx + weightMatch[0].length)}`;
  }
  name = name
    .replace(/\d+\s*(?:次|个)/g, " ")
    .replace(/做完了|做了|完成/g, " ")
    .replace(/\s+/g, " ").trim();
  if (!name || sets < 1 || sets > 20 || reps < 1 || reps > 200 || weight < 0 || weight > 999) {
    return null;
  }
  return { name, sets, reps, weight };
}

export interface E1rmPoint { date: string; e1rm: number; maxWeight: number }

export function e1rmTrend(
  sessionsIn: Session[],
  name: string | { exId?: string; name: string },
  today = new Date(),
): E1rmPoint[] {
  const sessions = sessionsIn.filter((x) => x.date <= ymd(today));
  const aliases = exerciseAliases(typeof name === "string" ? { name } : name, sessions);
  const byDate = new Map<string, E1rmPoint>();
  for (const s of sessions) {
    for (const e of s.entries) {
      if (!entryMatchesAliases(e, aliases)) continue;
      for (const x of workingSets(e)) {
        const cur = byDate.get(s.date) ?? { date: s.date, e1rm: 0, maxWeight: 0 };
        cur.e1rm = Math.max(cur.e1rm, epley1RM(x.weight, x.reps));
        cur.maxWeight = Math.max(cur.maxWeight, x.weight);
        byDate.set(s.date, cur);
      }
    }
  }
  return [...byDate.values()].filter((p) => p.e1rm > 0)
    .sort((a, b) => a.date.localeCompare(b.date));
}

export interface Milestone {
  id: string;
  label: string;
  detail: string;
  unlocked: boolean;
}

export function milestones(sessionsIn: Session[], now = new Date()): Milestone[] {
  const sessions = sessionsIn.filter((x) => x.date <= ymd(now));
  const total = sessions.length;
  const dates = [...new Set(sessions.map((s) => s.date))].sort();
  // 连续周：含本周或上周往前数有训练的周
  const weeks = new Set(dates.map((d) => mondayKey(new Date(`${d}T00:00:00`))));
  let streakWeeks = 0;
  for (let i = 0; i < 104; i++) {
    const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() - i * 7);
    if (weeks.has(mondayKey(d))) streakWeeks++;
    else if (i > 0) break;
  }
  const volume = sessions.reduce((a, s) => a + sessionVolume(s), 0);
  const defs: [string, string, string, boolean][] = [
    ["first", "开练", "完成第 1 场训练", total >= 1],
    ["s10", "十场", "累计 10 场训练", total >= 10],
    ["s30", "三十场", "累计 30 场训练", total >= 30],
    ["s50", "五十场", "累计 50 场训练", total >= 50],
    ["s100", "百场", "累计 100 场训练", total >= 100],
    ["w4", "连练四周", "连续 4 周每周都练", streakWeeks >= 4],
    ["w12", "连练十二周", "连续 12 周每周都练", streakWeeks >= 12],
    ["v10", "十万容量", "累计容量 10 万 kg", volume >= 100000],
    ["v50", "五十万容量", "累计容量 50 万 kg", volume >= 500000],
  ];
  return defs.map(([id, label, detail, unlocked]) => ({ id, label, detail, unlocked }));
}

export function coachMemoryAdvice(
  memories: CoachMemory[] = [], sessions: Session[] = [],
): string {
  const last = memories.slice().sort((a, b) => b.date.localeCompare(a.date) || b.id - a.id)[0];
  if (!last) return "还没有教练记忆：保存一次本周建议，下周教练会对照执行情况调整口径。";
  const after = sessions.filter((s) => s.date > last.date).length;
  if (last.outcome === "followed") {
    return `上次建议（${last.date}）你执行了，之后练了 ${after} 场。有效就延续：本周小步推进，不突然加量。`;
  }
  if (last.outcome === "partial") {
    return `上次建议（${last.date}）只执行了一部分，之后练了 ${after} 场。本周把目标拆小，先保住能做到的那一半。`;
  }
  if (last.outcome === "skipped") {
    return `上次建议（${last.date}）没执行，之后练了 ${after} 场。先不加新要求，恢复规律训练本身就是本周目标。`;
  }
  return `已保存 ${last.date} 的建议，执行情况还没标记。标记后教练下周会据此调整。`;
}

export interface WeeklySummary {
  start: string;
  end: string;
  sessions: number;
  sets: number;
  volume: number;
  proteinAvg: number;
  weightChange: number | null;
  topExercise: string | null;
}

export function weeklySummary(state: AppState, now = new Date()): WeeklySummary {
  const monday = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  monday.setDate(monday.getDate() - ((monday.getDay() + 6) % 7));
  const sunday = new Date(monday); sunday.setDate(monday.getDate() + 6);
  const start = ymd(monday), end = ymd(sunday);
  const todayKey = ymd(now);
  const week = state.sessions.filter(
    (s) => s.date >= start && s.date <= end && s.date <= todayKey,
  );
  const sets = week.reduce(
    (a, s) => a + s.entries.reduce((m, e) => m + workingSets(e).length, 0), 0);
  const proteinByDay = new Map<string, number>();
  for (const f of state.food) {
    if (f.date >= start && f.date <= end && f.date <= todayKey) {
      proteinByDay.set(f.date, (proteinByDay.get(f.date) ?? 0) + f.protein);
    }
  }
  const proteinVals = [...proteinByDay.values()];
  const weights = state.weighIns
    .filter((w) => w.date >= start && w.date <= end && w.date <= todayKey)
    .sort((a, b) => a.date.localeCompare(b.date));
  const counts = new Map<string, number>();
  week.forEach((s) => s.entries.forEach((e) =>
    counts.set(e.name, (counts.get(e.name) ?? 0) + workingSets(e).length)));
  const top = [...counts.entries()].sort((a, b) => b[1] - a[1])[0];
  return {
    start, end, sessions: week.length, sets,
    volume: Math.round(week.reduce((a, s) => a + sessionVolume(s), 0)),
    proteinAvg: proteinVals.length
      ? Math.round(proteinVals.reduce((a, b) => a + b, 0) / proteinVals.length) : 0,
    weightChange: weights.length >= 2
      ? Math.round((weights[weights.length - 1].weight - weights[0].weight) * 10) / 10
      : null,
    topExercise: top?.[0] ?? null,
  };
}

/** 计划编辑纯函数：移动/删除动作（返回新数组，不改原数组）。 */
export function moveExercise<T>(list: T[], from: number, to: number): T[] {
  if (from < 0 || from >= list.length || to < 0 || to >= list.length) return list.slice();
  const out = list.slice();
  const [item] = out.splice(from, 1);
  out.splice(to, 0, item);
  return out;
}
