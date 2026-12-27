import { APP_VERSION, seedState } from "./seed";
import { sanitizeSupersets } from "./superset";
import type {
  ActiveEntry, ActiveWorkout, AppState, CoachMemory, CustomExercise, ExerciseDef,
  FoodEntry, Measurement, PR, Routine,
  ProgressPhoto, Session, SessionEntry, SetEntry, Settings, Suggestion, WeighIn,
} from "./types";

/**
 * 自家完整备份的结构校验与清洗。
 *
 * 原则：缺字段补默认（旧版本备份能导），类型/结构坏了明确拒绝并
 * 指出哪一处坏（food:null、sessions 缺 entries、active 半截这类），
 * 拒绝时调用方不写盘、不动现有数据。未知字段一律丢弃，
 * 只产出干净的 AppState，坏数据进不了账本也就崩不了页面。
 */

export type BackupValidation =
  | { ok: true; state: AppState }
  | { ok: false; error: string };

class Bad extends Error {}

function fail(path: string, why: string): never {
  throw new Bad(`${path} ${why}`);
}

function isObj(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

function obj(v: unknown, path: string): Record<string, unknown> {
  if (!isObj(v)) fail(path, "不是对象");
  return v as Record<string, unknown>;
}

function arr(v: unknown, path: string): unknown[] {
  if (!Array.isArray(v)) fail(path, "不是数组");
  return v as unknown[];
}

/** 可选数字：缺省用默认，出现但类型坏/越界就拒绝。 */
function num(
  v: unknown, path: string, fallback: number, min: number, max: number,
): number {
  if (v === undefined) return fallback;
  if (typeof v !== "number" || !Number.isFinite(v)) fail(path, "不是数字");
  const n = v as number;
  if (n < min || n > max) fail(path, `数值 ${n} 超出合理范围 ${min}–${max}`);
  return n;
}

function int(
  v: unknown, path: string, fallback: number, min: number, max: number,
): number {
  return Math.round(num(v, path, fallback, min, max));
}

function str(v: unknown, path: string, fallback: string): string {
  if (v === undefined) return fallback;
  if (typeof v !== "string") fail(path, "不是文字");
  return v as string;
}

function reqName(v: unknown, path: string): string {
  if (typeof v !== "string" || !v.trim()) fail(path, "缺名称");
  return (v as string).trim();
}

function bool(v: unknown, path: string, fallback: boolean): boolean {
  if (v === undefined) return fallback;
  if (typeof v !== "boolean") fail(path, "不是 true/false");
  return v as boolean;
}

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function date(v: unknown, path: string): string {
  if (typeof v !== "string" || !DATE_RE.test(v)) fail(path, "日期格式不对（要 YYYY-MM-DD）");
  const [y, m, d] = (v as string).split("-").map(Number);
  const dt = new Date(y, m - 1, d);
  if (dt.getFullYear() !== y || dt.getMonth() !== m - 1 || dt.getDate() !== d) {
    fail(path, "日期不存在");
  }
  return v as string;
}

function idNum(v: unknown, path: string, fallback: number): number {
  if (v === undefined) return fallback;
  if (typeof v !== "number" || !Number.isFinite(v)) fail(path, "不是数字 id");
  return v as number;
}

function cleanSettings(v: unknown): Settings {
  const base = seedState().settings;
  if (v === undefined) return base;
  const o = obj(v, "settings");
  // goal 可选：旧备份无此字段按推断；出现但不是 gain/lose/maintain 明确拒绝
  const goal = o.goal === undefined ? undefined
    : o.goal === "gain" || o.goal === "lose" || o.goal === "maintain" ? o.goal
    : fail("settings.goal", "目标类型不对（要 gain/lose/maintain）");
  const planMode = o.planMode === undefined ? undefined
    : o.planMode === "weekday" || o.planMode === "rotation" ? o.planMode
    : fail("settings.planMode", "计划模式不对（要 weekday/rotation）");
  return {
    ...(goal ? { goal } : {}),
    ...(planMode ? { planMode } : {}),
    heightCm: num(o.heightCm, "settings.heightCm", base.heightCm, 0, 250),
    targetWeight: num(o.targetWeight, "settings.targetWeight", base.targetWeight, 0, 300),
    proteinTarget: num(o.proteinTarget, "settings.proteinTarget", base.proteinTarget, 0, 500),
    kcalTarget: int(o.kcalTarget, "settings.kcalTarget", base.kcalTarget ?? 0, 0, 10000),
    restSec: num(o.restSec, "settings.restSec", base.restSec, 0, 1800) || base.restSec,
  };
}

function cleanExercise(v: unknown, path: string): ExerciseDef {
  const o = obj(v, path);
  const name = reqName(o.name, `${path}.name`);
  const reps = int(o.reps, `${path}.reps`, 8, 1, 999);
  const repsMin = int(o.repsMin, `${path}.repsMin`, Math.max(1, reps - 2), 1, 999);
  const repsMax = int(o.repsMax, `${path}.repsMax`, reps + 2, 1, 999);
  const ex: ExerciseDef = {
    exId: typeof o.exId === "string" && o.exId ? o.exId
      : typeof o.exId === "number" ? String(o.exId)
      : o.exId === undefined ? `imp-${name}`
      : fail(`${path}.exId`, "类型不对"),
    name,
    sets: int(o.sets, `${path}.sets`, 3, 1, 50),
    reps,
    repsMin: Math.min(repsMin, repsMax),
    repsMax: Math.max(repsMin, repsMax),
    inc: num(o.inc, `${path}.inc`, 2.5, 0, 50),
    startWeight: num(o.startWeight, `${path}.startWeight`, 20, 0, 9999),
    note: str(o.note, `${path}.note`, ""),
  };
  if (o.muscle !== undefined) ex.muscle = reqName(o.muscle, `${path}.muscle`);
  if (o.equipment !== undefined) ex.equipment = str(o.equipment, `${path}.equipment`, "");
  if (o.supersetWith !== undefined) {
    ex.supersetWith = bool(o.supersetWith, `${path}.supersetWith`, false);
    if (!ex.supersetWith) delete ex.supersetWith;
  }
  return ex;
}

function cleanRoutine(v: unknown, i: number): Routine {
  const path = `routines[${i}]`;
  const o = obj(v, path);
  const weekday = o.weekday === undefined
    ? fail(`${path}.weekday`, "缺星期（周一=1 … 周日=7）")
    : int(o.weekday, `${path}.weekday`, 1, 1, 7);
  const exercises = o.exercises === undefined
    ? []
    : arr(o.exercises, `${path}.exercises`).map(
        (e, j) => cleanExercise(e, `${path}.exercises[${j}]`),
      );
  return {
    id: typeof o.id === "string" && o.id ? o.id
      : typeof o.id === "number" ? String(o.id)
      : o.id === undefined ? `routine-${i + 1}`
      : fail(`${path}.id`, "类型不对"),
    name: o.name === undefined ? `训练日 ${i + 1}` : reqName(o.name, `${path}.name`),
    weekday,
    letter: str(o.letter, `${path}.letter`, String.fromCharCode(65 + (i % 26))),
    exercises: sanitizeSupersets(exercises),
  };
}

function cleanPR(v: unknown, path: string): PR | null {
  if (v === undefined || v === null) return null;
  const o = obj(v, path);
  return {
    type: reqName(o.type, `${path}.type`),
    value: typeof o.value === "string" ? o.value
      : typeof o.value === "number" ? String(o.value)
      : fail(`${path}.value`, "缺纪录值"),
  };
}

function cleanSet(v: unknown, path: string): SetEntry {
  const o = obj(v, path);
  const set: SetEntry = {
    weight: num(o.weight, `${path}.weight`, 0, 0, 9999),
    reps: int(o.reps, `${path}.reps`, 0, 0, 999),
    rir: int(o.rir, `${path}.rir`, 3, 0, 10),
    warmup: bool(o.warmup, `${path}.warmup`, false),
    done: bool(o.done, `${path}.done`, false),
    pr: cleanPR(o.pr, `${path}.pr`),
  };
  // painLevel 可选 0–10：旧备份无此字段照常导入；出现但坏了明确拒绝
  if (o.painLevel !== undefined) {
    set.painLevel = int(o.painLevel, `${path}.painLevel`, 0, 0, 10);
  }
  return set;
}

function cleanSessionEntry(v: unknown, path: string): SessionEntry {
  const o = obj(v, path);
  const name = reqName(o.name, `${path}.name`);
  if (o.sets === undefined) fail(`${path}.sets`, "缺组数据");
  const entry: SessionEntry = {
    exId: typeof o.exId === "string" && o.exId ? o.exId
      : typeof o.exId === "number" ? String(o.exId)
      : o.exId === undefined ? `imp-${name}`
      : fail(`${path}.exId`, "类型不对"),
    name,
    sets: arr(o.sets, `${path}.sets`).map((s, j) => cleanSet(s, `${path}.sets[${j}]`)),
  };
  if (o.supersetWith !== undefined) {
    if (bool(o.supersetWith, `${path}.supersetWith`, false)) entry.supersetWith = true;
  }
  if (o.muscle !== undefined) entry.muscle = reqName(o.muscle, `${path}.muscle`);
  if (o.note !== undefined) entry.note = str(o.note, `${path}.note`, "");
  return entry;
}

function cleanSession(v: unknown, i: number): Session {
  const path = `sessions[${i}]`;
  const o = obj(v, path);
  if (o.entries === undefined) fail(`${path}.entries`, "缺动作记录，备份不完整");
  return {
    id: idNum(o.id, `${path}.id`, i + 1),
    date: date(o.date, `${path}.date`),
    name: o.name === undefined ? "训练" : reqName(o.name, `${path}.name`),
    routineId: typeof o.routineId === "string" ? o.routineId
      : o.routineId === undefined ? ""
      : fail(`${path}.routineId`, "类型不对"),
    entries: arr(o.entries, `${path}.entries`).map(
      (e, j) => cleanSessionEntry(e, `${path}.entries[${j}]`),
    ),
  };
}

const SUGGESTION_KINDS = ["first", "add", "reps", "hold", "deload"] as const;

function cleanSuggestion(v: unknown, path: string): Suggestion {
  const o = obj(v, path);
  const kind = o.kind === undefined ? "hold"
    : (SUGGESTION_KINDS as readonly unknown[]).includes(o.kind)
      ? (o.kind as Suggestion["kind"])
      : fail(`${path}.kind`, "建议类型不对");
  return {
    weight: num(o.weight, `${path}.weight`, 0, 0, 9999),
    reps: int(o.reps, `${path}.reps`, 8, 0, 999),
    kind,
    reason: str(o.reason, `${path}.reason`, ""),
  };
}

function cleanActiveEntry(v: unknown, path: string): ActiveEntry {
  const base = cleanSessionEntry(v, path);
  const o = obj(v, path);
  const repsMin = int(o.repsMin, `${path}.repsMin`, 6, 1, 999);
  const repsMax = int(o.repsMax, `${path}.repsMax`, 10, 1, 999);
  return {
    ...base,
    note: str(o.note, `${path}.note`, ""),
    repsMin: Math.min(repsMin, repsMax),
    repsMax: Math.max(repsMin, repsMax),
    inc: num(o.inc, `${path}.inc`, 2.5, 0, 50),
    suggestion: o.suggestion === undefined
      ? { weight: base.sets[0]?.weight ?? 0, reps: base.sets[0]?.reps ?? 8, kind: "hold", reason: "" }
      : cleanSuggestion(o.suggestion, `${path}.suggestion`),
  };
}

function cleanActive(v: unknown): ActiveWorkout | null {
  if (v === undefined || v === null) return null;
  const o = obj(v, "active");
  // 进行中训练半截（缺 entries/startedAt 等）拒绝：导进来必崩，不如明确报错
  if (o.entries === undefined) fail("active.entries", "缺动作，备份不完整");
  if (typeof o.startedAt !== "number" || !Number.isFinite(o.startedAt) || o.startedAt <= 0) {
    fail("active.startedAt", "缺开始时间，备份不完整");
  }
  const entries = arr(o.entries, "active.entries").map(
    (e, j) => cleanActiveEntry(e, `active.entries[${j}]`),
  );
  if (!entries.length) fail("active.entries", "是空的，备份不完整");
  return {
    routineId: typeof o.routineId === "string" ? o.routineId
      : o.routineId === undefined ? ""
      : fail("active.routineId", "类型不对"),
    name: o.name === undefined ? "训练" : reqName(o.name, "active.name"),
    date: date(o.date, "active.date"),
    startedAt: o.startedAt as number,
    entries: sanitizeSupersets(entries),
  };
}

function cleanWeighIn(v: unknown, i: number): WeighIn {
  const path = `weighIns[${i}]`;
  const o = obj(v, path);
  if (o.weight === undefined) fail(`${path}.weight`, "缺体重");
  return {
    id: idNum(o.id, `${path}.id`, i + 1),
    date: date(o.date, `${path}.date`),
    weight: num(o.weight, `${path}.weight`, 0, 1, 500),
  };
}

function cleanFood(v: unknown, i: number): FoodEntry {
  const path = `food[${i}]`;
  const o = obj(v, path);
  const entry: FoodEntry = {
    id: idNum(o.id, `${path}.id`, i + 1),
    date: date(o.date, `${path}.date`),
    name: o.name === undefined ? "一餐" : reqName(o.name, `${path}.name`),
    protein: num(o.protein, `${path}.protein`, 0, 0, 1000),
  };
  // kcal 可选：旧备份无此字段照常导入；出现但坏了明确拒绝
  if (o.kcal !== undefined) {
    entry.kcal = int(o.kcal, `${path}.kcal`, 0, 0, 10000);
  }
  return entry;
}

/**
 * 进度照片元数据清洗：只认相对路径，拒绝绝对路径/.. /data: 内嵌图，
 * 防备份把 base64 塞进账本或路径穿越到数据目录外。
 */
function cleanProgressPhoto(v: unknown, i: number): ProgressPhoto {
  const path = `progressPhotos[${i}]`;
  const o = obj(v, path);
  const rel = o.path;
  if (typeof rel !== "string" || !rel
    || rel.startsWith("/") || rel.includes("..") || rel.includes("\\")
    || /^[a-z][a-z0-9+.-]*:/i.test(rel)) {
    fail(`${path}.path`, "不是合法的相对路径");
  }
  return {
    id: idNum(o.id, `${path}.id`, i + 1),
    date: date(o.date, `${path}.date`),
    path: rel as string,
  };
}

function cleanCustomExercise(v: unknown, i: number): CustomExercise {
  const path = `customExercises[${i}]`;
  const o = obj(v, path);
  const name = reqName(o.name, `${path}.name`);
  return {
    id: typeof o.id === "string" && o.id ? o.id : `custom-${name}`,
    name,
    muscle: reqName(o.muscle, `${path}.muscle`),
    equipment: str(o.equipment, `${path}.equipment`, "自定义"),
  };
}

function cleanMeasurement(v: unknown, i: number): Measurement {
  const path = `measurements[${i}]`;
  const o = obj(v, path);
  const m: Measurement = { id: idNum(o.id, `${path}.id`, i + 1), date: date(o.date, `${path}.date`) };
  for (const k of ["waist", "arm", "chest", "thigh"] as const) {
    if (o[k] !== undefined) m[k] = num(o[k], `${path}.${k}`, 0, 1, 300);
  }
  return m;
}

function cleanCoachMemory(v: unknown, i: number): CoachMemory {
  const path = `coachMemories[${i}]`;
  const o = obj(v, path);
  const outcome = o.outcome === undefined ? undefined
    : o.outcome === "followed" || o.outcome === "partial" || o.outcome === "skipped"
      ? o.outcome
      : fail(`${path}.outcome`, "执行情况不对");
  return {
    id: idNum(o.id, `${path}.id`, i + 1),
    date: date(o.date, `${path}.date`),
    advice: o.advice === undefined ? []
      : arr(o.advice, `${path}.advice`).map((a, j) => reqName(a, `${path}.advice[${j}]`)),
    ...(outcome ? { outcome } : {}),
    ...(o.note !== undefined ? { note: str(o.note, `${path}.note`, "") } : {}),
  };
}

/**
 * 校验并清洗一份完整备份。坏数据返回明确错误，绝不产出半成品。
 * requireComplete（用户导入完整备份时必开）：核心账本字段缺任一即拒绝，
 * 防 {settings:{}} 这类残片被当完整备份导入、把现有账本清空。
 * 内部清洗（openGym 局部数据/本地旧账本）不要求齐全，缺字段补默认。
 */
export function validateBackup(
  input: unknown,
  opts?: { requireComplete?: boolean },
): BackupValidation {
  try {
    const o = obj(input, "备份");
    if (opts?.requireComplete) {
      for (const k of ["settings", "routines", "weighIns", "sessions", "food"]) {
        if (!(k in o)) fail(k, "缺失，备份不完整（不是完整备份文件）");
      }
    }
    const state: AppState = {
      version: APP_VERSION,
      settings: cleanSettings(o.settings),
      routines: o.routines === undefined
        ? []
        : arr(o.routines, "routines").map((r, i) => cleanRoutine(r, i)),
      weighIns: o.weighIns === undefined
        ? []
        : arr(o.weighIns, "weighIns").map((w, i) => cleanWeighIn(w, i)),
      sessions: o.sessions === undefined
        ? []
        : arr(o.sessions, "sessions").map((s, i) => cleanSession(s, i)),
      food: o.food === undefined
        ? []
        : arr(o.food, "food").map((f, i) => cleanFood(f, i)),
      progressPhotos: o.progressPhotos === undefined
        ? []
        : arr(o.progressPhotos, "progressPhotos").map(
            (ph, i) => cleanProgressPhoto(ph, i),
          ),
      customExercises: o.customExercises === undefined ? []
        : arr(o.customExercises, "customExercises").map((e, i) => cleanCustomExercise(e, i)),
      measurements: o.measurements === undefined ? []
        : arr(o.measurements, "measurements").map((m, i) => cleanMeasurement(m, i)),
      coachMemories: o.coachMemories === undefined ? []
        : arr(o.coachMemories, "coachMemories").map((m, i) => cleanCoachMemory(m, i)),
      active: cleanActive(o.active),
    };
    return { ok: true, state };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : String(e) };
  }
}

/**
 * 这份 JSON 看起来是不是自家完整备份（而非 openGym/简易计划）：
 * 带 settings/sessions/food/weighIns/active 任一账本字段且无 openGym week。
 * 是备份就必须过 validateBackup，坏了明确拒绝，不许滑到计划解析蒙混。
 */
export function looksLikeBackup(json: Record<string, unknown>): boolean {
  if (json.week !== undefined) return false;
  return ["settings", "sessions", "food", "weighIns", "active", "progressPhotos",
    "customExercises", "measurements", "coachMemories"]
    .some((k) => k in json);
}
