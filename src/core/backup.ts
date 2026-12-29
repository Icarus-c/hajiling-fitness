import { APP_VERSION, seedState } from "./seed";
import { PHOTO_DIR } from "./photos";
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

/** 自动修复逐条报告：导入清洗/本地宽容修复共用，设置页可直接展示。 */
export interface RepairEntry {
  kind: "dropped" | "fixed" | "merged" | "reassigned" | "warning";
  /** 出问题的位置，如 food[2].protein、weighIns[1].id */
  path: string;
  /** 人话说明（UI 直接可读） */
  message: string;
}

export interface BackupVersionInfo {
  /** 备份里写的版本；缺失为 null（旧备份） */
  version: string | null;
  /** 能否按 x.y.z 解析 */
  parseable: boolean;
  /** 是否比当前 App 版本新（新版独有字段导入时可能丢失） */
  newerThanApp: boolean;
}

export type BackupValidation =
  | {
      ok: true; state: AppState;
      /** 导入时自动修复明细（去重/重分配 id/同日合并等），无修复为空数组 */
      repairs: RepairEntry[];
      /** 非致命警告（新版备份/版本无法识别等），调用方应提示用户 */
      warnings: string[];
      version: BackupVersionInfo;
    }
  | { ok: false; error: string };

const VERSION_RE = /^v?(\d+)\.(\d+)\.(\d+)(?:[-+].*)?$/;

function parseVersion(v: unknown): [number, number, number] | null {
  if (typeof v !== "string") return null;
  const m = VERSION_RE.exec(v.trim());
  return m ? [Number(m[1]), Number(m[2]), Number(m[3])] : null;
}

/** 备份版本判断：缺失=旧备份放行；比当前新=警告（调用方确认后再导）。 */
export function backupVersionInfo(input: unknown): BackupVersionInfo {
  const raw = isObj(input) ? input.version : undefined;
  if (raw === undefined) return { version: null, parseable: false, newerThanApp: false };
  const parsed = parseVersion(raw);
  const app = parseVersion(APP_VERSION) ?? [0, 0, 0];
  const newer = parsed !== null
    && (parsed[0] > app[0]
      || (parsed[0] === app[0] && parsed[1] > app[1])
      || (parsed[0] === app[0] && parsed[1] === app[1] && parsed[2] > app[2]));
  return {
    version: typeof raw === "string" ? raw : String(raw),
    parseable: parsed !== null,
    newerThanApp: newer,
  };
}

/* 最近一次自动修复报告（本地加载/导入清洗时记录，设置页展示用）。
 * 落盘清洗（sanitizeStateForWrite）不记录，免得每次保存把启动报告冲掉。 */
let lastRepairReport: RepairEntry[] = [];
export function recordRepairReport(report: RepairEntry[]): void {
  lastRepairReport = report.slice();
}
export function getLastRepairReport(): RepairEntry[] {
  return lastRepairReport.slice();
}
const REPAIR_KIND_LABEL: Record<RepairEntry["kind"], string> = {
  dropped: "剔除", fixed: "修正", merged: "合并", reassigned: "重分配", warning: "提醒",
};
/** 报告转 UI 可读行：[修正] food[2].protein … */
export function formatRepairReport(report: RepairEntry[]): string[] {
  return report.map((r) => `[${REPAIR_KIND_LABEL[r.kind]}] ${r.path} ${r.message}`);
}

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

/**
 * 业务 id 原始值：缺失用 fallback；给了但不是正整数（负数/小数/字符串等）
 * 不整本拒绝，留 NaN 哨兵给 normalizeState 重分配并逐条报告（P2-02）。
 */
function idNum(v: unknown, _path: string, fallback: number): number {
  if (v === undefined) return fallback;
  return typeof v === "number" && Number.isFinite(v) ? v : NaN;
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

/** 照片路径严格格式 progress-photos/{id}.jpg（id 正整数、无前导零）。 */
export const PHOTO_PATH_RE = new RegExp(`^${PHOTO_DIR}/([1-9]\\d*)\\.jpg$`);
export function isStrictPhotoPath(path: unknown): path is string {
  if (typeof path !== "string") return false;
  const m = PHOTO_PATH_RE.exec(path);
  return m !== null && Number.isSafeInteger(Number(m[1]));
}

/**
 * 进度照片元数据清洗（P1-01）：只认 progress-photos/{id}.jpg 且路径 id
 * 必须与 id 字段一致；绝对路径/.. /data: 内嵌图/别的目录一律拒绝，
 * 防备份把 base64 塞进账本或路径穿越到数据目录外、指向任意文件。
 */
function cleanProgressPhoto(v: unknown, i: number): ProgressPhoto {
  const path = `progressPhotos[${i}]`;
  const o = obj(v, path);
  const rel = o.path;
  const m = typeof rel === "string" ? PHOTO_PATH_RE.exec(rel) : null;
  if (!m || !Number.isSafeInteger(Number(m[1]))) {
    fail(`${path}.path`, `不是合法照片路径（要 ${PHOTO_DIR}/{id}.jpg）`);
  }
  const fileId = Number((m as RegExpExecArray)[1]);
  if (o.id !== undefined && o.id !== fileId) {
    fail(`${path}.id`, "与照片路径里的 id 不一致");
  }
  return {
    id: fileId,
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


/* ===== 归一化：id 唯一/正整数、照片唯一、同日体重围度合并 =====
 * 严格导入与宽容修复共用。只动 id/重复项，不改业务数值；
 * 每处改动逐条进 report，调用方提示用户、设置页可查。 */

function isValidBizId(id: number): boolean {
  return Number.isSafeInteger(id) && id > 0;
}

/** 数字 id：正整数且唯一；无效/重复的重分配（从现有最大值+1 起找空位）。 */
function fixNumericIds<T extends { id: number }>(
  items: T[], label: string, report: RepairEntry[],
): void {
  const used = new Set<number>();
  let max = 0;
  for (const it of items) {
    if (isValidBizId(it.id) && !used.has(it.id)) { used.add(it.id); max = Math.max(max, it.id); }
  }
  const seen = new Set<number>();
  let next = max + 1;
  const alloc = (): number => {
    while (next <= Number.MAX_SAFE_INTEGER && used.has(next)) next++;
    if (next > Number.MAX_SAFE_INTEGER) { // 极端：从 1 找空位
      next = 1;
      while (used.has(next)) next++;
    }
    const id = next++;
    used.add(id);
    return id;
  };
  items.forEach((it, i) => {
    if (isValidBizId(it.id) && !seen.has(it.id)) { seen.add(it.id); return; }
    const why = isValidBizId(it.id) ? `id ${it.id} 与前面重复` : `id ${String(it.id)} 不是正整数`;
    it.id = alloc();
    seen.add(it.id);
    report.push({
      kind: "reassigned", path: `${label}[${i}].id`,
      message: `${why}，已重分配为 ${it.id}`,
    });
  });
}

/** 字符串 id：非空且唯一；重复/为空的加 -2/-3 后缀重分配。 */
function fixStringIds<T>(
  items: T[], label: string, field: string,
  get: (it: T) => string, set: (it: T, id: string) => void,
  report: RepairEntry[],
): void {
  const used = new Set<string>();
  items.forEach((it, i) => {
    const id = get(it);
    if (id && !used.has(id)) { used.add(id); return; }
    const base = id || label.replace(/\[\d+\]$/, "").replace(/s$/, "") || "item";
    let n = 2;
    let candidate = `${base}-${n}`;
    while (used.has(candidate)) candidate = `${base}-${++n}`;
    set(it, candidate);
    used.add(candidate);
    report.push({
      kind: "reassigned", path: `${label}[${i}].${field}`,
      message: id ? `id「${id}」与前面重复，已重分配为「${candidate}」`
        : `id 为空，已重分配为「${candidate}」`,
    });
  });
}

/**
 * 归一化一份已清洗的 AppState（原地改，调用方传的都是新建对象）：
 * - 照片 id/path 唯一（P2-01）：重复的保留第一张，其余剔除
 *   （同 id 必同 path=同一文件，剔元数据不丢文件；不重分配，改 id 就对不上文件）
 * - 业务数字 id 正整数唯一、字符串 id 唯一（P2-02）
 * - 体重同日只留最后一条、围度同日逐字段合并后填的覆盖（P2-04）
 */
export function normalizeState(state: AppState, report: RepairEntry[]): AppState {
  // 照片唯一
  if (state.progressPhotos?.length) {
    const seenId = new Set<number>();
    const seenPath = new Set<string>();
    state.progressPhotos = state.progressPhotos.filter((ph, i) => {
      if (seenId.has(ph.id) || seenPath.has(ph.path)) {
        report.push({
          kind: "dropped", path: `progressPhotos[${i}]`,
          message: `照片 id/path（${ph.path}）与前面重复，已剔除重复元数据`,
        });
        return false;
      }
      seenId.add(ph.id);
      seenPath.add(ph.path);
      return true;
    });
  }
  // 体重同日：最后一条为准
  {
    const byDate = new Map<string, number>();
    const out: WeighIn[] = [];
    state.weighIns.forEach((w, i) => {
      const at = byDate.get(w.date);
      if (at === undefined) { byDate.set(w.date, out.length); out.push(w); return; }
      report.push({
        kind: "merged", path: `weighIns[${i}]`,
        message: `${w.date} 有多条体重，只保留最后一条 ${w.weight}kg`,
      });
      out[at] = w;
    });
    state.weighIns = out;
  }
  // 围度同日：逐字段合并，后出现的字段覆盖先前的，没填的字段保留
  if (state.measurements?.length) {
    const byDate = new Map<string, Measurement>();
    const out: Measurement[] = [];
    state.measurements.forEach((m, i) => {
      const prev = byDate.get(m.date);
      if (!prev) { byDate.set(m.date, m); out.push(m); return; }
      for (const k of ["waist", "arm", "chest", "thigh"] as const) {
        if (m[k] !== undefined) prev[k] = m[k];
      }
      report.push({
        kind: "merged", path: `measurements[${i}]`,
        message: `${m.date} 有多条围度，已逐字段合并（后填的覆盖，没填的保留）`,
      });
    });
    state.measurements = out;
  }
  fixNumericIds(state.sessions, "sessions", report);
  fixNumericIds(state.weighIns, "weighIns", report);
  fixNumericIds(state.food, "food", report);
  if (state.measurements) fixNumericIds(state.measurements, "measurements", report);
  if (state.coachMemories) fixNumericIds(state.coachMemories, "coachMemories", report);
  fixStringIds(state.routines, "routines", "id", (r) => r.id, (r, id) => { r.id = id; }, report);
  state.routines.forEach((r, i) => {
    fixStringIds(r.exercises, `routines[${i}].exercises`, "exId",
      (e) => e.exId, (e, id) => { e.exId = id; }, report);
  });
  if (state.customExercises) {
    fixStringIds(state.customExercises, "customExercises", "id",
      (e) => e.id, (e, id) => { e.id = id; }, report);
  }
  return state;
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
    if (o.version !== undefined && typeof o.version !== "string") {
      fail("version", "不是文字");
    }
    const version = backupVersionInfo(o);
    const warnings: string[] = [];
    if (version.newerThanApp) {
      warnings.push(
        `这份备份来自新版 v${version.version}（当前 v${APP_VERSION}），新版独有的字段导入时可能丢失`,
      );
    } else if (version.version !== null && !version.parseable) {
      warnings.push(`备份版本「${version.version}」无法识别，将按当前格式导入`);
    }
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
    const repairs: RepairEntry[] = [];
    normalizeState(state, repairs);
    if (repairs.length || warnings.length) {
      recordRepairReport([
        ...warnings.map((w): RepairEntry => ({ kind: "warning", path: "version", message: w })),
        ...repairs,
      ]);
    }
    return { ok: true, state, repairs, warnings, version };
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
  /** 逐条修复报告（剔除/修正/合并/重分配/版本提醒），UI 可直接展示 */
  report: RepairEntry[];
}

export function loadLocalStateLoose(
  input: unknown,
  opts?: { recordReport?: boolean },
): LooseLoadResult {
  if (!isObj(input)) {
    return { ok: false, state: seedState(), droppedCount: 0, fixedCount: 0, report: [] };
  }
  const o = input;
  const base = seedState();
  let dropped = 0;
  let fixed = 0;
  const report: RepairEntry[] = [];
  const note = (kind: RepairEntry["kind"], path: string, message: string) => {
    report.push({ kind, path, message });
  };

  // 版本提醒：本地账本比当前 App 新（装回旧版）不拒绝，但要让用户知道
  const version = backupVersionInfo(o);
  if (version.newerThanApp) {
    note("warning", "version",
      `这份账本来自新版 v${version.version}（当前 v${APP_VERSION}），新版独有的字段可能已丢失`);
  } else if (version.version !== null && !version.parseable) {
    note("warning", "version", `账本版本「${version.version}」无法识别，已按当前格式读取`);
  }

  const looseNum = (
    v: unknown, def: number, min: number, max: number, path: string,
  ): number => {
    if (v === undefined) return def; // 缺字段补默认不算修复
    const n = typeof v === "number" ? v : Number(v);
    if (!Number.isFinite(n)) {
      fixed++;
      note("fixed", path, `不是数字，已用默认值 ${def}`);
      return def;
    }
    const c = Math.min(max, Math.max(min, n));
    if (c !== n) {
      fixed++;
      note("fixed", path, `数值 ${n} 超出合理范围 ${min}–${max}，已修正为 ${c}`);
    }
    return c;
  };
  const looseInt = (
    v: unknown, def: number, min: number, max: number, path: string,
  ): number => {
    const n = looseNum(v, def, min, max, path);
    const r = Math.round(n);
    if (r !== n) {
      fixed++;
      note("fixed", path, `不是整数，已取整为 ${r}`);
    }
    return r;
  };
  // 无效 id 留 NaN 哨兵，normalizeState 统一重分配并报告（P2-02）
  const looseId = (v: unknown, fallback: number): number => {
    if (v === undefined) return fallback;
    return typeof v === "number" && Number.isFinite(v) ? v : NaN;
  };
  const looseName = (v: unknown, fallback: string, path: string): string => {
    if (typeof v === "string" && v.trim()) return v.trim();
    if (v !== undefined) {
      fixed++;
      note("fixed", path, `名称为空/不是文字，已用「${fallback}」`);
    }
    return fallback;
  };
  function cleanEach<T>(
    label: string, list: unknown, fn: (v: unknown, i: number, path: string) => T | null,
  ): T[] {
    if (!Array.isArray(list)) {
      if (list !== undefined) {
        fixed++;
        note("fixed", label, "不是数组，已按空列表处理");
      }
      return [];
    }
    const out: T[] = [];
    list.forEach((item, i) => {
      const path = `${label}[${i}]`;
      try {
        const v = fn(item, i, path);
        if (v === null) {
          dropped++;
          note("dropped", path, "记录损坏（日期/结构不对），已剔除这一条");
        } else out.push(v);
      } catch (e) {
        dropped++;
        note("dropped", path,
          `记录损坏，已剔除这一条${e instanceof Error ? `（${e.message}）` : ""}`);
      }
    });
    return out;
  }

  // settings 逐字段恢复，单个坏字段不拖垮其余
  const rawS = isObj(o.settings) ? o.settings : {};
  if (o.settings !== undefined && !isObj(o.settings)) {
    fixed++;
    note("fixed", "settings", "不是对象，已用默认设置");
  }
  if (rawS.goal !== undefined
    && rawS.goal !== "gain" && rawS.goal !== "lose" && rawS.goal !== "maintain") {
    fixed++;
    note("fixed", "settings.goal", "目标类型不对，已忽略（按目标体重推断）");
  }
  if (rawS.planMode !== undefined && rawS.planMode !== "rotation" && rawS.planMode !== "weekday") {
    fixed++;
    note("fixed", "settings.planMode", "计划模式不对，已忽略（按星期模式）");
  }
  const settings: Settings = {
    ...(rawS.goal === "gain" || rawS.goal === "lose" || rawS.goal === "maintain"
      ? { goal: rawS.goal } : {}),
    ...(rawS.planMode === "rotation" || rawS.planMode === "weekday"
      ? { planMode: rawS.planMode } : {}),
    heightCm: looseNum(rawS.heightCm, base.settings.heightCm, STATE_LIMITS.heightCm.min, STATE_LIMITS.heightCm.max, "settings.heightCm"),
    targetWeight: looseNum(rawS.targetWeight, 0, 0, 300, "settings.targetWeight"),
    proteinTarget: looseNum(rawS.proteinTarget, 0, 0, 500, "settings.proteinTarget"),
    kcalTarget: looseInt(rawS.kcalTarget, 0, 0, 10000, "settings.kcalTarget"),
    restSec: looseInt(rawS.restSec, base.settings.restSec, 1, 1800, "settings.restSec"),
  };

  const looseExercise = (v: unknown, path: string): ExerciseDef | null => {
    if (!isObj(v) || typeof v.name !== "string" || !v.name.trim()) return null;
    const name = v.name.trim();
    const reps = looseInt(v.reps, 8, 1, 999, `${path}.reps`);
    const repsMin = looseInt(v.repsMin, Math.max(1, reps - 2), 1, 999, `${path}.repsMin`);
    const repsMax = looseInt(v.repsMax, reps + 2, 1, 999, `${path}.repsMax`);
    if (repsMin > repsMax) {
      fixed++;
      note("fixed", path, `次数下限 ${repsMin} 大于上限 ${repsMax}，已互换`);
    }
    const ex: ExerciseDef = {
      exId: typeof v.exId === "string" && v.exId ? v.exId
        : typeof v.exId === "number" ? String(v.exId) : `imp-${name}`,
      name,
      sets: looseInt(v.sets, 3, 1, 50, `${path}.sets`),
      reps,
      repsMin: Math.min(repsMin, repsMax),
      repsMax: Math.max(repsMin, repsMax),
      inc: looseNum(v.inc, 2.5, 0, 50, `${path}.inc`),
      startWeight: looseNum(v.startWeight, 20, 0, 9999, `${path}.startWeight`),
      note: typeof v.note === "string" ? v.note : "",
      ...(typeof v.muscle === "string" && v.muscle.trim() ? { muscle: v.muscle.trim() } : {}),
      ...(typeof v.equipment === "string" ? { equipment: v.equipment } : {}),
      ...(v.supersetWith === true ? { supersetWith: true } : {}),
    };
    return ex;
  };

  const routines = cleanEach("routines", o.routines, (r, i, path): Routine | null => {
    if (!isObj(r)) return null;
    const exercises = cleanEach(`${path}.exercises`, r.exercises,
      (e, _j, ePath) => looseExercise(e, ePath));
    return {
      id: typeof r.id === "string" && r.id ? r.id
        : typeof r.id === "number" ? String(r.id) : `routine-${i + 1}`,
      name: looseName(r.name, `训练日 ${i + 1}`, `${path}.name`),
      weekday: looseInt(r.weekday, 1, 1, 7, `${path}.weekday`),
      letter: typeof r.letter === "string" && r.letter
        ? r.letter : String.fromCharCode(65 + (i % 26)),
      exercises: sanitizeSupersets(exercises),
    };
  });

  const looseSet = (v: unknown, path: string): SetEntry | null => {
    if (!isObj(v)) return null;
    let pr: PR | null = null;
    if (isObj(v.pr) && typeof v.pr.type === "string" && v.pr.type.trim()
      && (typeof v.pr.value === "string" || typeof v.pr.value === "number")) {
      pr = { type: v.pr.type.trim(), value: String(v.pr.value) };
    } else if (v.pr !== undefined && v.pr !== null) {
      fixed++;
      note("fixed", `${path}.pr`, "纪录标记损坏，已清除");
    }
    return {
      weight: looseNum(v.weight, 0, 0, 9999, `${path}.weight`),
      reps: looseInt(v.reps, 0, 0, 999, `${path}.reps`),
      rir: looseInt(v.rir, 3, 0, 10, `${path}.rir`),
      warmup: v.warmup === true,
      done: v.done === true,
      pr,
      ...(v.painLevel !== undefined
        ? { painLevel: looseInt(v.painLevel, 0, 0, 10, `${path}.painLevel`) } : {}),
    };
  };

  const looseEntry = (v: unknown, path: string): SessionEntry | null => {
    if (!isObj(v) || typeof v.name !== "string" || !v.name.trim()) return null;
    if (!Array.isArray(v.sets)) return null;
    const name = v.name.trim();
    return {
      exId: typeof v.exId === "string" && v.exId ? v.exId
        : typeof v.exId === "number" ? String(v.exId) : `imp-${name}`,
      name,
      sets: cleanEach(`${path}.sets`, v.sets, (s, _j, sPath) => looseSet(s, sPath)),
      ...(v.supersetWith === true ? { supersetWith: true } : {}),
      ...(typeof v.muscle === "string" && v.muscle.trim() ? { muscle: v.muscle.trim() } : {}),
      ...(typeof v.note === "string" ? { note: v.note } : {}),
    };
  };

  const sessions = cleanEach("sessions", o.sessions, (s, i, path): Session | null => {
    if (!isObj(s) || !isValidDateStr(s.date) || !Array.isArray(s.entries)) return null;
    return {
      id: looseId(s.id, i + 1),
      date: s.date,
      name: looseName(s.name, "训练", `${path}.name`),
      routineId: typeof s.routineId === "string" ? s.routineId : "",
      entries: cleanEach(`${path}.entries`, s.entries,
        (e, _j, ePath) => looseEntry(e, ePath)),
    };
  });

  const weighIns = cleanEach("weighIns", o.weighIns, (w, i, path): WeighIn | null => {
    if (!isObj(w) || !isValidDateStr(w.date)) return null;
    if (typeof w.weight !== "number" || !Number.isFinite(w.weight)) return null;
    return {
      id: looseId(w.id, i + 1), date: w.date,
      weight: looseNum(w.weight, 60, 1, 500, `${path}.weight`),
    };
  });

  const food = cleanEach("food", o.food, (f, i, path): FoodEntry | null => {
    if (!isObj(f) || !isValidDateStr(f.date)) return null;
    return {
      id: looseId(f.id, i + 1),
      date: f.date,
      name: looseName(f.name, "一餐", `${path}.name`),
      protein: looseNum(f.protein, 0, STATE_LIMITS.mealProtein.min, STATE_LIMITS.mealProtein.max, `${path}.protein`),
      ...(f.kcal !== undefined ? { kcal: looseInt(f.kcal, 0, 0, 10000, `${path}.kcal`) } : {}),
    };
  });

  const measurements = cleanEach("measurements", o.measurements, (m, i, path): Measurement | null => {
    if (!isObj(m) || !isValidDateStr(m.date)) return null;
    const item: Measurement = { id: looseId(m.id, i + 1), date: m.date };
    for (const k of ["waist", "arm", "chest", "thigh"] as const) {
      if (m[k] === undefined) continue;
      const n = typeof m[k] === "number" ? m[k] : Number(m[k]);
      // 0/负数视为没填该项，剔字段不剔整条；过大 clamp
      if (!Number.isFinite(n) || n <= 0) {
        fixed++;
        note("fixed", `${path}.${k}`, "围度数值无效，已忽略这一项");
        continue;
      }
      item[k] = looseNum(n, 0, 1, 300, `${path}.${k}`);
    }
    return item;
  });

  // active 半截/空动作：只清进行中训练，绝不清历史账本
  let active: ActiveWorkout | null = null;
  if (o.active !== undefined && o.active !== null) {
    const a = o.active;
    if (isObj(a) && isValidDateStr(a.date) && Array.isArray(a.entries)
      && typeof a.startedAt === "number" && Number.isFinite(a.startedAt) && a.startedAt > 0) {
      const entries = cleanEach("active.entries", a.entries, (e, _j, path): ActiveEntry | null => {
        const entry = looseEntry(e, path);
        if (!entry || !isObj(e)) return null;
        const repsMin = looseInt(e.repsMin, 6, 1, 999, `${path}.repsMin`);
        const repsMax = looseInt(e.repsMax, 10, 1, 999, `${path}.repsMax`);
        const sug = isObj(e.suggestion) ? e.suggestion : {};
        const kind = (SUGGESTION_KINDS as readonly unknown[]).includes(sug.kind)
          ? (sug.kind as Suggestion["kind"]) : "hold";
        return {
          ...entry,
          note: typeof e.note === "string" ? e.note : "",
          repsMin: Math.min(repsMin, repsMax),
          repsMax: Math.max(repsMin, repsMax),
          inc: looseNum(e.inc, 2.5, 0, 50, `${path}.inc`),
          suggestion: {
            weight: looseNum(sug.weight, entry.sets[0]?.weight ?? 0, 0, 9999, `${path}.suggestion.weight`),
            reps: looseInt(sug.reps, entry.sets[0]?.reps ?? 8, 0, 999, `${path}.suggestion.reps`),
            kind,
            reason: typeof sug.reason === "string" ? sug.reason : "",
          },
        };
      });
      if (entries.length) {
        active = {
          routineId: typeof a.routineId === "string" ? a.routineId : "",
          name: looseName(a.name, "训练", "active.name"),
          date: a.date,
          startedAt: a.startedAt,
          entries: sanitizeSupersets(entries),
        };
      } else {
        dropped++; fixed++;
        note("dropped", "active", "进行中训练没有可用动作，已清除（历史记录没动）");
      }
    } else {
      dropped++; fixed++;
      note("dropped", "active", "进行中训练数据不完整，已清除（历史记录没动）");
    }
  }

  const state: AppState = {
    version: APP_VERSION,
    settings,
    routines,
    weighIns,
    sessions,
    food,
    progressPhotos: cleanEach("progressPhotos", o.progressPhotos,
      (ph, i) => cleanProgressPhoto(ph, i)),
    customExercises: cleanEach("customExercises", o.customExercises,
      (e, i) => cleanCustomExercise(e, i)),
    measurements,
    coachMemories: cleanEach("coachMemories", o.coachMemories,
      (m, i) => cleanCoachMemory(m, i)),
    active,
  };
  // id 唯一/正整数、照片唯一、同日合并；改动计入 fixed 触发落盘回写
  const beforeNormalize = report.length;
  normalizeState(state, report);
  fixed += report.length - beforeNormalize;
  if (opts?.recordReport !== false && report.length) recordRepairReport(report);
  return { ok: true, state, droppedCount: dropped, fixedCount: fixed, report };
}

/** 写入落盘前清洗：任何 UI 入口写出的越界值都在这里收敛，保证重启读得回。 */
export function sanitizeStateForWrite(state: AppState): AppState {
  return loadLocalStateLoose(state, { recordReport: false }).state;
}

/**
 * 计划采用前清洗（模板/导入/动作库/超级组共用门禁）：
 * 数值 clamp、次数区间纠正、超级组标记清理；结构彻底坏返回 null。
 * 空动作训练日保留（计划可先建后加动作，开练入口另行拦截）。
 */
export function sanitizeRoutines(routines: unknown): Routine[] | null {
  if (!Array.isArray(routines)) return null;
  const loose = loadLocalStateLoose({ routines }, { recordReport: false });
  return loose.ok ? loose.state.routines : null;
}
