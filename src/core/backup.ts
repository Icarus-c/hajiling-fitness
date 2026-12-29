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
 * 带 sessions/food/weighIns/active 等账本字段且无 openGym week；
 * 单独一个 settings 不算（简单计划常被 AI 多加 settings，误判会报假损坏）。
 * 是备份就必须过 validateBackup，坏了明确拒绝，不许滑到计划解析蒙混。
 */
export function looksLikeBackup(json: Record<string, unknown>): boolean {
  if (json.week !== undefined) return false;
  return ["sessions", "food", "weighIns", "active", "progressPhotos",
    "customExercises", "measurements", "coachMemories"]
    .some((k) => k in json);
}

/* ===== 宽容修复（本地加载 / 写入落盘专用） =====
 * 严格 validateBackup 给用户主动导入外部文件用（坏文件明确拒绝）；
 * App 自己读本地账本、自己写盘绝不能因一条越界记录整本变空白：
 * 数值越界 clamp、日期坏/结构坏只剔该条、active 空只清 active。
 */

/** 与严格校验同源的数值范围：UI 写入、导入清洗、落盘清洗共用这一组。 */
export const STATE_LIMITS = {
  heightCm: { min: 0, max: 250 },
  targetWeight: { min: 0, max: 300 },
  proteinTarget: { min: 0, max: 500 },
  kcalTarget: { min: 0, max: 10000 },
  restSec: { min: 1, max: 1800 },
  weighInKg: { min: 1, max: 500 },
  mealProtein: { min: 0, max: 1000 },
  mealKcal: { min: 0, max: 10000 },
  measurementCm: { min: 1, max: 300 },
  planSets: { min: 1, max: 50 },
  planReps: { min: 1, max: 999 },
  startWeightKg: { min: 0, max: 9999 },
  incKg: { min: 0, max: 50 },
  setWeightKg: { min: 0, max: 9999 },
  setReps: { min: 0, max: 999 },
  rir: { min: 0, max: 10 },
  painLevel: { min: 0, max: 10 },
  weekday: { min: 1, max: 7 },
} as const;

/** 有限数 clamp 到 [min,max]；非有限返回 fallback。 */
export function clampNumber(v: unknown, min: number, max: number, fallback: number): number {
  const n = typeof v === "number" ? v : Number(v);
  return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : fallback;
}

export function clampInt(v: unknown, min: number, max: number, fallback: number): number {
  return Math.round(clampNumber(v, min, max, fallback));
}

/** YYYY-MM-DD 且日期真实存在。 */
export function isValidDateStr(v: unknown): v is string {
  if (typeof v !== "string" || !DATE_RE.test(v)) return false;
  const [y, m, d] = v.split("-").map(Number);
  const dt = new Date(y, m - 1, d);
  return dt.getFullYear() === y && dt.getMonth() === m - 1 && dt.getDate() === d;
}

export interface LooseLoadResult {
  ok: boolean;
  state: AppState;
  /** 被剔除的坏记录条数（日期坏/结构坏的单条） */
  droppedCount: number;
  /** 被 clamp/补默认修正的字段数 */
  fixedCount: number;
}

export function loadLocalStateLoose(input: unknown): LooseLoadResult {
  if (!isObj(input)) {
    return { ok: false, state: seedState(), droppedCount: 0, fixedCount: 0 };
  }
  const o = input;
  const base = seedState();
  let dropped = 0;
  let fixed = 0;

  const looseNum = (v: unknown, def: number, min: number, max: number): number => {
    const n = typeof v === "number" ? v : Number(v);
    if (!Number.isFinite(n)) { fixed++; return def; }
    const c = Math.min(max, Math.max(min, n));
    if (c !== n) fixed++;
    return c;
  };
  const looseInt = (v: unknown, def: number, min: number, max: number): number => {
    const n = looseNum(v, def, min, max);
    const r = Math.round(n);
    if (r !== n) fixed++;
    return r;
  };
  const looseId = (v: unknown, fallback: number): number => {
    if (typeof v === "number" && Number.isFinite(v)) return v;
    fixed++;
    return fallback;
  };
  const looseName = (v: unknown, fallback: string): string => {
    if (typeof v === "string" && v.trim()) return v.trim();
    fixed++;
    return fallback;
  };
  function cleanEach<T>(list: unknown, fn: (v: unknown, i: number) => T | null): T[] {
    if (!Array.isArray(list)) {
      if (list !== undefined) fixed++;
      return [];
    }
    const out: T[] = [];
    list.forEach((item, i) => {
      try {
        const v = fn(item, i);
        if (v === null) dropped++;
        else out.push(v);
      } catch { dropped++; }
    });
    return out;
  }

  // settings 逐字段恢复，单个坏字段不拖垮其余
  const rawS = isObj(o.settings) ? o.settings : {};
  if (o.settings !== undefined && !isObj(o.settings)) fixed++;
  const settings: Settings = {
    ...(rawS.goal === "gain" || rawS.goal === "lose" || rawS.goal === "maintain"
      ? { goal: rawS.goal } : {}),
    ...(rawS.planMode === "rotation" || rawS.planMode === "weekday"
      ? { planMode: rawS.planMode } : {}),
    heightCm: looseNum(rawS.heightCm, base.settings.heightCm, STATE_LIMITS.heightCm.min, STATE_LIMITS.heightCm.max),
    targetWeight: looseNum(rawS.targetWeight, 0, 0, 300),
    proteinTarget: looseNum(rawS.proteinTarget, 0, 0, 500),
    kcalTarget: looseInt(rawS.kcalTarget, 0, 0, 10000),
    restSec: looseInt(rawS.restSec, base.settings.restSec, 1, 1800),
  };

  const looseExercise = (v: unknown): ExerciseDef | null => {
    if (!isObj(v) || typeof v.name !== "string" || !v.name.trim()) return null;
    const name = v.name.trim();
    const reps = looseInt(v.reps, 8, 1, 999);
    const repsMin = looseInt(v.repsMin, Math.max(1, reps - 2), 1, 999);
    const repsMax = looseInt(v.repsMax, reps + 2, 1, 999);
    if (repsMin > repsMax) fixed++;
    const ex: ExerciseDef = {
      exId: typeof v.exId === "string" && v.exId ? v.exId
        : typeof v.exId === "number" ? String(v.exId) : `imp-${name}`,
      name,
      sets: looseInt(v.sets, 3, 1, 50),
      reps,
      repsMin: Math.min(repsMin, repsMax),
      repsMax: Math.max(repsMin, repsMax),
      inc: looseNum(v.inc, 2.5, 0, 50),
      startWeight: looseNum(v.startWeight, 20, 0, 9999),
      note: typeof v.note === "string" ? v.note : "",
      ...(typeof v.muscle === "string" && v.muscle.trim() ? { muscle: v.muscle.trim() } : {}),
      ...(typeof v.equipment === "string" ? { equipment: v.equipment } : {}),
      ...(v.supersetWith === true ? { supersetWith: true } : {}),
    };
    return ex;
  };

  const routines = cleanEach(o.routines, (r, i): Routine | null => {
    if (!isObj(r)) return null;
    const exercises = cleanEach(r.exercises, (e) => looseExercise(e));
    return {
      id: typeof r.id === "string" && r.id ? r.id
        : typeof r.id === "number" ? String(r.id) : `routine-${i + 1}`,
      name: looseName(r.name, `训练日 ${i + 1}`),
      weekday: looseInt(r.weekday, 1, 1, 7),
      letter: typeof r.letter === "string" && r.letter
        ? r.letter : String.fromCharCode(65 + (i % 26)),
      exercises: sanitizeSupersets(exercises),
    };
  });

  const looseSet = (v: unknown): SetEntry | null => {
    if (!isObj(v)) return null;
    let pr: PR | null = null;
    if (isObj(v.pr) && typeof v.pr.type === "string" && v.pr.type.trim()
      && (typeof v.pr.value === "string" || typeof v.pr.value === "number")) {
      pr = { type: v.pr.type.trim(), value: String(v.pr.value) };
    } else if (v.pr !== undefined && v.pr !== null) fixed++;
    return {
      weight: looseNum(v.weight, 0, 0, 9999),
      reps: looseInt(v.reps, 0, 0, 999),
      rir: looseInt(v.rir, 3, 0, 10),
      warmup: v.warmup === true,
      done: v.done === true,
      pr,
      ...(v.painLevel !== undefined
        ? { painLevel: looseInt(v.painLevel, 0, 0, 10) } : {}),
    };
  };

  const looseEntry = (v: unknown): SessionEntry | null => {
    if (!isObj(v) || typeof v.name !== "string" || !v.name.trim()) return null;
    if (!Array.isArray(v.sets)) return null;
    const name = v.name.trim();
    return {
      exId: typeof v.exId === "string" && v.exId ? v.exId
        : typeof v.exId === "number" ? String(v.exId) : `imp-${name}`,
      name,
      sets: cleanEach(v.sets, (s) => looseSet(s)),
      ...(v.supersetWith === true ? { supersetWith: true } : {}),
      ...(typeof v.muscle === "string" && v.muscle.trim() ? { muscle: v.muscle.trim() } : {}),
      ...(typeof v.note === "string" ? { note: v.note } : {}),
    };
  };

  const sessions = cleanEach(o.sessions, (s, i): Session | null => {
    if (!isObj(s) || !isValidDateStr(s.date) || !Array.isArray(s.entries)) return null;
    return {
      id: looseId(s.id, i + 1),
      date: s.date,
      name: looseName(s.name, "训练"),
      routineId: typeof s.routineId === "string" ? s.routineId : "",
      entries: cleanEach(s.entries, (e) => looseEntry(e)),
    };
  });

  const weighIns = cleanEach(o.weighIns, (w, i): WeighIn | null => {
    if (!isObj(w) || !isValidDateStr(w.date)) return null;
    if (typeof w.weight !== "number" || !Number.isFinite(w.weight)) return null;
    return { id: looseId(w.id, i + 1), date: w.date, weight: looseNum(w.weight, 60, 1, 500) };
  });

  const food = cleanEach(o.food, (f, i): FoodEntry | null => {
    if (!isObj(f) || !isValidDateStr(f.date)) return null;
    return {
      id: looseId(f.id, i + 1),
      date: f.date,
      name: looseName(f.name, "一餐"),
      protein: looseNum(f.protein, 0, STATE_LIMITS.mealProtein.min, STATE_LIMITS.mealProtein.max),
      ...(f.kcal !== undefined ? { kcal: looseInt(f.kcal, 0, 0, 10000) } : {}),
    };
  });

  const measurements = cleanEach(o.measurements, (m, i): Measurement | null => {
    if (!isObj(m) || !isValidDateStr(m.date)) return null;
    const item: Measurement = { id: looseId(m.id, i + 1), date: m.date };
    for (const k of ["waist", "arm", "chest", "thigh"] as const) {
      if (m[k] === undefined) continue;
      const n = typeof m[k] === "number" ? m[k] : Number(m[k]);
      // 0/负数视为没填该项，剔字段不剔整条；过大 clamp
      if (!Number.isFinite(n) || n <= 0) { fixed++; continue; }
      item[k] = looseNum(n, 0, 1, 300);
    }
    return item;
  });

  // active 半截/空动作：只清进行中训练，绝不清历史账本
  let active: ActiveWorkout | null = null;
  if (o.active !== undefined && o.active !== null) {
    const a = o.active;
    if (isObj(a) && isValidDateStr(a.date) && Array.isArray(a.entries)
      && typeof a.startedAt === "number" && Number.isFinite(a.startedAt) && a.startedAt > 0) {
      const entries = cleanEach(a.entries, (e): ActiveEntry | null => {
        const entry = looseEntry(e);
        if (!entry || !isObj(e)) return null;
        const repsMin = looseInt(e.repsMin, 6, 1, 999);
        const repsMax = looseInt(e.repsMax, 10, 1, 999);
        const sug = isObj(e.suggestion) ? e.suggestion : {};
        const kind = (SUGGESTION_KINDS as readonly unknown[]).includes(sug.kind)
          ? (sug.kind as Suggestion["kind"]) : "hold";
        return {
          ...entry,
          note: typeof e.note === "string" ? e.note : "",
          repsMin: Math.min(repsMin, repsMax),
          repsMax: Math.max(repsMin, repsMax),
          inc: looseNum(e.inc, 2.5, 0, 50),
          suggestion: {
            weight: looseNum(sug.weight, entry.sets[0]?.weight ?? 0, 0, 9999),
            reps: looseInt(sug.reps, entry.sets[0]?.reps ?? 8, 0, 999),
            kind,
            reason: typeof sug.reason === "string" ? sug.reason : "",
          },
        };
      });
      if (entries.length) {
        active = {
          routineId: typeof a.routineId === "string" ? a.routineId : "",
          name: looseName(a.name, "训练"),
          date: a.date,
          startedAt: a.startedAt,
          entries: sanitizeSupersets(entries),
        };
      } else { dropped++; fixed++; }
    } else { dropped++; fixed++; }
  }

  const state: AppState = {
    version: APP_VERSION,
    settings,
    routines,
    weighIns,
    sessions,
    food,
    progressPhotos: cleanEach(o.progressPhotos, (ph, i) => {
      try { return cleanProgressPhoto(ph, i); } catch { return null; }
    }),
    customExercises: cleanEach(o.customExercises, (e, i) => {
      try { return cleanCustomExercise(e, i); } catch { return null; }
    }),
    measurements,
    coachMemories: cleanEach(o.coachMemories, (m, i) => {
      try { return cleanCoachMemory(m, i); } catch { return null; }
    }),
    active,
  };
  return { ok: true, state, droppedCount: dropped, fixedCount: fixed };
}

/** 写入落盘前清洗：任何 UI 入口写出的越界值都在这里收敛，保证重启读得回。 */
export function sanitizeStateForWrite(state: AppState): AppState {
  return loadLocalStateLoose(state).state;
}

/**
 * 计划采用前清洗（模板/导入/动作库/超级组共用门禁）：
 * 数值 clamp、次数区间纠正、超级组标记清理；结构彻底坏返回 null。
 * 空动作训练日保留（计划可先建后加动作，开练入口另行拦截）。
 */
export function sanitizeRoutines(routines: unknown): Routine[] | null {
  if (!Array.isArray(routines)) return null;
  const loose = loadLocalStateLoose({ routines });
  return loose.ok ? loose.state.routines : null;
}
