import { EX_NAMES, SEED_ROUTINES } from "./seed";
import { sanitizeSupersets } from "./superset";
import { clampInt, clampNumber, isValidDateStr } from "./backup";
import type { AppState, Routine, WeighIn } from "./types";

/**
 * openGym JSON 兼容：
 * 计划导出 {opengym_plan, week, routines} 与完整备份 {week, routines, bodyweight, targetW, restSec, heightCm} 都能读。
 * 导出时带 name/startWeight/muscle/equipment 扩展字段（openGym 忽略未知字段），
 * 非内置/导入/自定义动作往返不丢名；同日多计划 week 数组放多个 id 不覆盖。
 */

interface OpenGymExercise {
  id: string | number;
  /** 扩展字段：动作名，保证非内置动作跨格式往返不丢 */
  name?: string;
  sets?: number;
  reps?: number;
  repsMin?: number;
  repsMax?: number;
  inc?: number;
  startWeight?: number;
  muscle?: string;
  equipment?: string;
  note?: string;
  prog?: string;
  /** 超级组标记（本应用扩展字段，openGym 忽略未知字段） */
  supersetWith?: boolean;
}

interface OpenGymRoutine {
  id: string;
  name: string;
  emoji?: string;
  ex?: OpenGymExercise[];
}

export interface OpenGymFile {
  opengym_plan?: number;
  exported?: string;
  name?: string;
  unit?: string;
  week?: Record<string, string[]>;
  routines?: OpenGymRoutine[];
  customEx?: unknown[];
  bodyweight?: { d: string; w: number }[];
  targetW?: number;
  restSec?: number;
  heightCm?: number;
}

export interface ParsedOpenGym {
  routines: Routine[];
  weighIns: WeighIn[];
  targetWeight: number | null;
  restSec: number | null;
  heightCm: number | null;
}

/**
 * 是不是 openGym 文件：显式标记，或 routines 元素带 ex 动作数组且 week 是对象。
 * 普通简易计划（exercises 字段）哪怕多带 week 也不误判成 openGym 导空壳。
 */
export function looksLikeOpenGym(o: Record<string, unknown>): boolean {
  if (!o || typeof o !== "object" || Array.isArray(o)) return false;
  if (o.opengym_plan !== undefined) return true;
  if (!Array.isArray(o.routines) || !o.routines.length) return false;
  if (!o.week || typeof o.week !== "object" || Array.isArray(o.week)) return false;
  return o.routines.some(
    (r) => !!r && typeof r === "object" && Array.isArray((r as { ex?: unknown }).ex),
  );
}

const posInt = (v: unknown, def: number, max: number): number =>
  typeof v === "number" && Number.isFinite(v) && v > 0
    ? clampInt(v, 1, max, def) : def;

export function parseOpenGym(json: OpenGymFile): ParsedOpenGym {
  if (!json || !Array.isArray(json.routines)) {
    throw new Error("不是 openGym 计划/备份文件");
  }
  const week = json.week && typeof json.week === "object" ? json.week : {};
  const byId: Record<string, OpenGymRoutine> = {};
  json.routines.forEach((r) => { if (r && typeof r.id === "string") byId[r.id] = r; });
  const days = Object.keys(week).map(Number)
    .filter((d) => Number.isInteger(d) && d >= 1 && d <= 7)
    .sort((a, b) => a - b);
  const letters = ["A", "B", "C", "D", "E", "F", "G", "H"];
  const routines: Routine[] = [];
  const usedIds = new Set<string>();
  for (const d of days) {
    const ids = Array.isArray(week[d]) ? week[d] : [];
    // 同日多个计划全部展开，不只取 [0] 丢弃其余
    for (const id of ids) {
      const r = byId[id];
      if (!r || !Array.isArray(r.ex) || !r.ex.length) continue;
      const exercises = sanitizeSupersets(r.ex.map((e) => {
        const seed = SEED_ROUTINES.flatMap((x) => x.exercises).find(
          (x) => x.exId === String(e.id),
        );
        const reps = posInt(e.reps, 8, 999);
        const repsMin = posInt(e.repsMin, Math.max(1, reps - 2), 999);
        const repsMax = posInt(e.repsMax, reps + 2, 999);
        return {
          exId: String(e.id),
          name: (typeof e.name === "string" && e.name.trim() ? e.name.trim() : "")
            || EX_NAMES[String(e.id)] || seed?.name || `动作 ${e.id}`,
          sets: posInt(e.sets, 3, 50),
          reps,
          repsMin: Math.min(repsMin, repsMax),
          repsMax: Math.max(repsMin, repsMax),
          inc: typeof e.inc === "number" && Number.isFinite(e.inc)
            ? clampNumber(e.inc, 0, 50, 2.5) : 2.5,
          startWeight: typeof e.startWeight === "number" && Number.isFinite(e.startWeight)
            ? clampNumber(e.startWeight, 0, 9999, 20)
            : seed ? seed.startWeight : 20,
          note: e.note || seed?.note || "",
          ...(typeof e.muscle === "string" && e.muscle.trim()
            ? { muscle: e.muscle.trim() } : seed?.muscle ? { muscle: seed.muscle } : {}),
          ...(typeof e.equipment === "string" && e.equipment
            ? { equipment: e.equipment } : {}),
          ...(e.supersetWith ? { supersetWith: true } : {}),
        };
      }));
      if (!exercises.length) continue;
      // 同一 routine 排多天/同日重复引用时生成唯一 id，防查找串台
      let routineId = r.id;
      if (usedIds.has(routineId)) routineId = `${r.id}__w${d}_${routines.length}`;
      usedIds.add(routineId);
      routines.push({
        id: routineId,
        name: typeof r.name === "string" && r.name.trim() ? r.name : `训练日 ${routines.length + 1}`,
        weekday: d,
        letter: letters[routines.length] || String(routines.length + 1),
        exercises,
      });
    }
  }
  if (!routines.length) throw new Error("文件里没有排进周计划的训练日");
  const weighIns: WeighIn[] = (Array.isArray(json.bodyweight) ? json.bodyweight : [])
    .filter((b) => b && isValidDateStr(b.d)
      && typeof b.w === "number" && Number.isFinite(b.w))
    .map((b, i) => ({ id: i + 1, date: b.d, weight: clampNumber(b.w, 1, 500, 60) }));
  const inRange = (v: unknown, min: number, max: number): number | null =>
    typeof v === "number" && Number.isFinite(v) && v >= min && v <= max ? v : null;
  return {
    routines,
    weighIns,
    targetWeight: inRange(json.targetW, 1, 300),
    restSec: (() => {
      const v = inRange(json.restSec, 1, 1800);
      return v === null ? null : Math.round(v);
    })(),
    heightCm: inRange(json.heightCm, 50, 250),
  };
}

export function toOpenGymPlan(state: AppState): OpenGymFile {
  const week: Record<string, string[]> = {};
  // 同日多计划放同一数组，不覆盖
  state.routines.forEach((r) => {
    week[r.weekday] = [...(week[r.weekday] ?? []), r.id];
  });
  return {
    opengym_plan: 1,
    exported: new Date().toISOString().slice(0, 10),
    name: "",
    unit: "kg",
    week,
    routines: state.routines.map((r) => ({
      id: r.id,
      name: r.name,
      emoji: "",
      ex: r.exercises.map((e) => ({
        id: e.exId,
        name: e.name,
        sets: e.sets,
        reps: e.reps,
        prog: "double",
        inc: e.inc,
        repsMin: e.repsMin,
        repsMax: e.repsMax,
        startWeight: e.startWeight,
        note: e.note,
        ...(e.muscle ? { muscle: e.muscle } : {}),
        ...(e.equipment ? { equipment: e.equipment } : {}),
        ...(e.supersetWith ? { supersetWith: true } : {}),
      })),
    })),
    customEx: [],
  };
}
