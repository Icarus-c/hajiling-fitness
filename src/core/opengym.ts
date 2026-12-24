import { EX_NAMES, SEED_ROUTINES } from "./seed";
import { sanitizeSupersets } from "./superset";
import type { AppState, Routine, WeighIn } from "./types";

/**
 * openGym JSON 兼容：
 * 计划导出 {opengym_plan, week, routines} 与完整备份 {week, routines, bodyweight, targetW, restSec, heightCm} 都能读。
 */

interface OpenGymExercise {
  id: string | number;
  sets?: number;
  reps?: number;
  repsMin?: number;
  repsMax?: number;
  inc?: number;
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

export function parseOpenGym(json: OpenGymFile): ParsedOpenGym {
  if (!json || !Array.isArray(json.routines)) {
    throw new Error("不是 openGym 计划/备份文件");
  }
  const week = json.week || {};
  const byId: Record<string, OpenGymRoutine> = {};
  json.routines.forEach((r) => { byId[r.id] = r; });
  const days = Object.keys(week).map(Number).sort((a, b) => a - b);
  const letters = ["A", "B", "C", "D", "E", "F"];
  const routines = days
    .map((d, i): Routine | null => {
      const r = byId[(week[d] || [])[0]];
      if (!r) return null;
      return {
        id: r.id,
        name: r.name,
        weekday: d,
        letter: letters[i] || String(i + 1),
        exercises: sanitizeSupersets((r.ex || []).map((e) => {
          const seed = SEED_ROUTINES.flatMap((x) => x.exercises).find(
            (x) => x.exId === String(e.id),
          );
          return {
            exId: String(e.id),
            name: EX_NAMES[String(e.id)] || seed?.name || `动作 ${e.id}`,
            sets: e.sets || 3,
            reps: e.reps || 8,
            repsMin: e.repsMin || Math.max(1, (e.reps || 8) - 2),
            repsMax: e.repsMax || (e.reps || 8) + 2,
            inc: e.inc || 2.5,
            startWeight: seed ? seed.startWeight : 20,
            note: e.note || seed?.note || "",
            ...(e.supersetWith ? { supersetWith: true } : {}),
          };
        })),
      };
    })
    .filter((r): r is Routine => r !== null);
  if (!routines.length) throw new Error("文件里没有排进周计划的训练日");
  return {
    routines,
    weighIns: (json.bodyweight || []).map((b, i) => ({ id: i + 1, date: b.d, weight: b.w })),
    targetWeight: json.targetW || null,
    restSec: json.restSec || null,
    heightCm: json.heightCm || null,
  };
}

export function toOpenGymPlan(state: AppState): OpenGymFile {
  const week: Record<string, string[]> = {};
  state.routines.forEach((r) => { week[r.weekday] = [r.id]; });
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
        sets: e.sets,
        reps: e.reps,
        prog: "double",
        inc: e.inc,
        repsMin: e.repsMin,
        repsMax: e.repsMax,
        note: e.note,
        ...(e.supersetWith ? { supersetWith: true } : {}),
      })),
    })),
    customEx: [],
  };
}
