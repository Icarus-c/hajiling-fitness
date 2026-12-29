import { MUSCLE_BY_ID, muscleOfExercise, type MuscleId } from "./muscle";
import type { ExerciseDef } from "./types";

/**
 * 超级组：相邻两动作绑成一组连做。
 * 数据标记：前一动作 `supersetWith: true` 表示「与下一个动作组成超级组」，
 * 后一动作本身不打标记。旧数据没有该字段 = 无超级组，向后兼容。
 * 只允许成对：不允许三连（A-B、B-C 同时标记），最后一个动作不能标记。
 */

export interface SupersetEntryLike {
  supersetWith?: boolean;
  sets: { warmup: boolean; done: boolean }[];
}

/** 清理非法标记：末尾标记、三连标记一律去掉。返回新数组（浅拷贝改动项）。 */
export function sanitizeSupersets<T extends { supersetWith?: boolean }>(list: T[]): T[] {
  return list.map((e, i) => {
    const valid = !!e.supersetWith && i < list.length - 1 && !(i > 0 && list[i - 1].supersetWith);
    if (!!e.supersetWith === valid) return e;
    const copy = { ...e };
    if (valid) copy.supersetWith = true;
    else delete copy.supersetWith;
    return copy;
  });
}

/**
 * 重排后按「搭档身份」保留超级组：原配对的两个动作在新顺序里仍相邻
 * （且顺序不变）才继续绑；搭档被挪走/拆开的标记清掉，绝不误绑新邻居。
 * moveEntryToEnd（器械被占挪末尾）等重排场景共用。
 */
export function preserveSupersetPairs<T extends { supersetWith?: boolean }>(
  original: T[], reordered: T[],
): T[] {
  const partnerOf = new Map<T, T>();
  original.forEach((e, i) => {
    if (e.supersetWith && i < original.length - 1) partnerOf.set(e, original[i + 1]);
  });
  return sanitizeSupersets(reordered.map((e, i) => {
    const partner = partnerOf.get(e);
    const keep = !!partner && reordered[i + 1] === partner;
    if (!!e.supersetWith === keep) return e;
    const copy = { ...e };
    if (keep) copy.supersetWith = true;
    else delete copy.supersetWith;
    return copy;
  }));
}

/** 某位置在超级组中的角色：first=A1、second=A2、null=不在超级组。 */
export function supersetRole(
  list: { supersetWith?: boolean }[], index: number,
): "first" | "second" | null {
  if (index < 0 || index >= list.length) return null;
  if (list[index].supersetWith && index < list.length - 1) return "first";
  if (index > 0 && list[index - 1].supersetWith) return "second";
  return null;
}

/** 卡片标记文案，如「超级组 A1」「超级组 B2」；不在超级组返回 null。 */
export function supersetLabel(
  list: { supersetWith?: boolean }[], index: number,
): string | null {
  const role = supersetRole(list, index);
  if (!role) return null;
  const pairStart = role === "first" ? index : index - 1;
  let pairNo = 0;
  for (let i = 0; i <= pairStart; i++) if (list[i].supersetWith) pairNo++;
  const letter = String.fromCharCode(64 + Math.min(26, pairNo));
  return `超级组 ${letter}${role === "first" ? 1 : 2}`;
}

/** 切换第 index 个动作与下一个的超级组绑定；非法位置原样返回。 */
export function toggleSuperset(exercises: ExerciseDef[], index: number): ExerciseDef[] {
  if (index < 0 || index >= exercises.length - 1) return exercises;
  const turningOn = !exercises[index].supersetWith;
  if (turningOn) {
    // 相邻已有绑定时不许三连：前一个已绑本动作、或下一个已绑再下一个
    if (index > 0 && exercises[index - 1].supersetWith) return exercises;
    if (exercises[index + 1].supersetWith) return exercises;
  }
  const next = exercises.map((e, i) => {
    if (i !== index) return e;
    const copy = { ...e };
    if (turningOn) copy.supersetWith = true;
    else delete copy.supersetWith;
    return copy;
  });
  return sanitizeSupersets(next);
}

function hasUndoneWork(e: SupersetEntryLike): boolean {
  return e.sets.some((s) => !s.warmup && !s.done);
}

export interface AfterSetDecision {
  /** 是否开始组间休息 */
  rest: boolean;
  /** 打卡后自动切到的动作下标；null=留在当前卡 */
  nextIndex: number | null;
}

/**
 * 正式组打卡后的判定：
 * - 不在超级组：照常休息，留在当前卡。
 * - A1 打卡且 A2 还有未打卡正式组：不休息，直接切 A2 连做。
 * - A2 打卡且 A1 还有未打卡正式组：休息，切回 A1 等下一轮。
 * - 搭档已全部打完：照常休息，留在当前卡。
 */
export function decideAfterSet(
  entries: SupersetEntryLike[], index: number,
): AfterSetDecision {
  const role = supersetRole(entries, index);
  if (role === "first" && hasUndoneWork(entries[index + 1])) {
    return { rest: false, nextIndex: index + 1 };
  }
  if (role === "second" && hasUndoneWork(entries[index - 1])) {
    return { rest: true, nextIndex: index - 1 };
  }
  return { rest: true, nextIndex: null };
}

/* ================= 排序（拖拽 / 上下移） ================= */

/**
 * 按新顺序重排动作。超级组按「搭档身份」保留：原配对的两个动作重排后仍
 * 相邻（且顺序不变）才继续绑；被拆开的配对自动解开，不会误绑到新邻居。
 * 最后再 sanitize 兜底，绝不三连、末尾不留标记。
 */
function applyOrder(exercises: ExerciseDef[], order: number[]): ExerciseDef[] {
  const pos = new Map(order.map((orig, i) => [orig, i]));
  const keepFirst = new Set<number>();
  exercises.forEach((e, i) => {
    if (e.supersetWith && i < exercises.length - 1
      && pos.get(i + 1) === (pos.get(i) ?? -2) + 1) keepFirst.add(i);
  });
  const next = order.map((orig) => {
    const e = exercises[orig];
    if (!!e.supersetWith === keepFirst.has(orig)) return e;
    const copy = { ...e };
    if (keepFirst.has(orig)) copy.supersetWith = true;
    else delete copy.supersetWith;
    return copy;
  });
  return sanitizeSupersets(next);
}

/** 把 from 处动作移到 to 处（拖拽落点 / 上下移共用）；越界或原地不动原样返回。 */
export function moveExercise(
  exercises: ExerciseDef[], from: number, to: number,
): ExerciseDef[] {
  const n = exercises.length;
  if (from < 0 || from >= n || to < 0 || to >= n || from === to) return exercises;
  const order = exercises.map((_, i) => i);
  order.splice(to, 0, order.splice(from, 1)[0]);
  return applyOrder(exercises, order);
}

/** 当前超级组对数（UI 提示「拆开了几组」用）。 */
export function supersetPairCount(list: { supersetWith?: boolean }[]): number {
  return list.filter((e, i) => e.supersetWith && i < list.length - 1).length;
}

/* ================= 拮抗配对推荐 ================= */

/**
 * 拮抗肌群表：对侧肌群连做互不抢力、泵感好，是超级组经典配法。
 * 只收有明确拮抗关系的四对；侧束/小腿/腹等无对应拮抗肌群，不硬凑。
 */
export const ANTAGONIST: Partial<Record<MuscleId, MuscleId[]>> = {
  chest: ["back"],
  back: ["chest"],
  biceps: ["triceps"],
  triceps: ["biceps"],
  quads: ["hamstrings"],
  hamstrings: ["quads"],
  frontDelt: ["rearDelt"],
  rearDelt: ["frontDelt"],
};

/** 肌群短名（推荐文案用，如「胸 ↔ 背」）。 */
export const MUSCLE_SHORT: Record<MuscleId, string> = {
  chest: "胸", back: "背", frontDelt: "前束", sideDelt: "中束",
  rearDelt: "后束", biceps: "二头", triceps: "三头", forearms: "前臂",
  abs: "腹", quads: "股四", hamstrings: "腘绳", glutes: "臀",
  calves: "小腿", traps: "斜方", other: "其他",
};

/** 动作主肌群：自定义动作带 muscle 字段时优先用它，否则按名称推断。 */
export function exerciseMuscle(e: ExerciseDef): MuscleId {
  if (e.muscle && e.muscle in MUSCLE_BY_ID) return e.muscle as MuscleId;
  return muscleOfExercise(e.name);
}

export interface AntagonistSuggestion {
  /** 两个动作下标，a < b */
  a: number;
  b: number;
  muscleA: MuscleId;
  muscleB: MuscleId;
  /** 是否已经相邻（相邻可直接绑，不相邻一键绑会先把 b 挪到 a 后面） */
  adjacent: boolean;
  /** 文案，如「胸 ↔ 背」 */
  reason: string;
}

/**
 * 当前计划内可配对的拮抗建议：只看还没绑超级组的动作；
 * 每个动作最多出现一次（贪心匹配，距离近的优先，相邻的排最前）。
 */
export function antagonistSuggestions(
  exercises: ExerciseDef[],
): AntagonistSuggestion[] {
  const free = exercises
    .map((e, i) => ({ i, muscle: exerciseMuscle(e) }))
    .filter(({ i }) => supersetRole(exercises, i) === null);
  const candidates: AntagonistSuggestion[] = [];
  for (let x = 0; x < free.length; x++) {
    for (let y = x + 1; y < free.length; y++) {
      const A = free[x];
      const B = free[y];
      if (!ANTAGONIST[A.muscle]?.includes(B.muscle)) continue;
      candidates.push({
        a: A.i, b: B.i, muscleA: A.muscle, muscleB: B.muscle,
        adjacent: B.i === A.i + 1,
        reason: `${MUSCLE_SHORT[A.muscle]} ↔ ${MUSCLE_SHORT[B.muscle]}`,
      });
    }
  }
  candidates.sort((p, q) => (p.b - p.a) - (q.b - q.a) || p.a - q.a);
  const used = new Set<number>();
  return candidates.filter((c) => {
    if (used.has(c.a) || used.has(c.b)) return false;
    used.add(c.a);
    used.add(c.b);
    return true;
  });
}

/**
 * 一键绑拮抗对：不相邻时先把 b 自动挪到 a 正后方（其余动作相对顺序不变，
 * 被拆散的旧超级组按 applyOrder 规则解开），再绑定。任一已绑则原样返回。
 */
export function bindAntagonistPair(
  exercises: ExerciseDef[], a: number, b: number,
): ExerciseDef[] {
  const n = exercises.length;
  if (a < 0 || b < 0 || a >= n || b >= n || a === b) return exercises;
  if (supersetRole(exercises, a) !== null
    || supersetRole(exercises, b) !== null) return exercises;
  const [first, second] = a < b ? [a, b] : [b, a];
  let next = exercises;
  let at = first;
  if (second !== first + 1) {
    const order = exercises.map((_, i) => i).filter((i) => i !== second);
    order.splice(order.indexOf(first) + 1, 0, second);
    next = applyOrder(exercises, order);
    at = order.indexOf(first);
  }
  if (at < 0 || at >= next.length - 1) return exercises;
  return toggleSuperset(next, at);
}

/* ================= 编排模板（独立 localStorage 键） ================= */

/**
 * 超级组编排模板：存动作名顺序 + 配对（按名称匹配，跨计划/导入后仍可用）。
 * 独立键存放，不进 prefs/backup；解析全程容错，坏数据丢弃不崩。
 */
export const SUPERSET_TEMPLATES_KEY = "hajiling-fitness-superset-templates";

export interface SupersetTemplate {
  id: string;
  name: string;
  createdAt: number;
  /** 动作名顺序 */
  order: string[];
  /** 配对：[A1 动作名, A2 动作名] */
  pairs: [string, string][];
}

const MAX_TEMPLATES = 50;
const MAX_NAME = 40;

function cleanTemplate(raw: unknown): SupersetTemplate | null {
  if (!raw || typeof raw !== "object") return null;
  const o = raw as Record<string, unknown>;
  const name = typeof o.name === "string" ? o.name.trim().slice(0, MAX_NAME) : "";
  if (!name) return null;
  const order = Array.isArray(o.order)
    ? o.order.filter((x): x is string => typeof x === "string" && !!x.trim())
      .map((x) => x.trim()).slice(0, 100)
    : [];
  const pairs: [string, string][] = [];
  if (Array.isArray(o.pairs)) {
    for (const p of o.pairs.slice(0, 50)) {
      if (Array.isArray(p) && typeof p[0] === "string" && typeof p[1] === "string"
        && p[0].trim() && p[1].trim()) {
        pairs.push([p[0].trim(), p[1].trim()]);
      }
    }
  }
  if (!order.length && !pairs.length) return null;
  return {
    id: typeof o.id === "string" && o.id ? o.id : `ss-legacy-${name}`,
    name,
    createdAt: typeof o.createdAt === "number" && Number.isFinite(o.createdAt)
      ? o.createdAt : 0,
    order,
    pairs,
  };
}

/** 容错解析模板 JSON：非法 JSON / 非数组 / 坏条目一律安全降级。 */
export function parseSupersetTemplates(raw: string | null): SupersetTemplate[] {
  if (!raw) return [];
  let data: unknown;
  try { data = JSON.parse(raw); } catch { return []; }
  if (!Array.isArray(data)) return [];
  const seen = new Set<string>();
  const out: SupersetTemplate[] = [];
  for (const item of data) {
    const t = cleanTemplate(item);
    if (!t || seen.has(t.id)) continue;
    seen.add(t.id);
    out.push(t);
    if (out.length >= MAX_TEMPLATES) break;
  }
  return out;
}

type StorageLike = Pick<Storage, "getItem" | "setItem">;

function defaultStorage(): StorageLike | null {
  try {
    return typeof localStorage !== "undefined" ? localStorage : null;
  } catch { return null; }
}

export function loadSupersetTemplates(
  storage: StorageLike | null = defaultStorage(),
): SupersetTemplate[] {
  if (!storage) return [];
  try { return parseSupersetTemplates(storage.getItem(SUPERSET_TEMPLATES_KEY)); }
  catch { return []; }
}

/** 保存模板列表；存储不可用/写满返回 false（UI 提示，不抛错）。 */
export function saveSupersetTemplates(
  list: SupersetTemplate[],
  storage: StorageLike | null = defaultStorage(),
): boolean {
  if (!storage) return false;
  try {
    storage.setItem(SUPERSET_TEMPLATES_KEY,
      JSON.stringify(list.slice(0, MAX_TEMPLATES)));
    return true;
  } catch { return false; }
}

/** 从某计划当前编排生成模板（顺序 + 已绑配对）。 */
export function templateFromExercises(
  name: string, exercises: ExerciseDef[], now = Date.now(),
  id = `ss-${now}-${Math.random().toString(36).slice(2, 8)}`,
): SupersetTemplate {
  const pairs: [string, string][] = [];
  exercises.forEach((e, i) => {
    if (e.supersetWith && i < exercises.length - 1) {
      pairs.push([e.name, exercises[i + 1].name]);
    }
  });
  return {
    id, name: name.trim().slice(0, MAX_NAME), createdAt: now,
    order: exercises.map((e) => e.name), pairs,
  };
}

/**
 * 把编排存入模板列表：同名模板覆盖更新（保留原 id/创建时间），
 * 新模板置顶。名称为空或计划无动作返回 null。
 */
export function addSupersetTemplate(
  list: SupersetTemplate[], name: string, exercises: ExerciseDef[],
  now = Date.now(),
): { list: SupersetTemplate[]; template: SupersetTemplate } | null {
  if (!name.trim() || !exercises.length) return null;
  const existing = list.find((t) => t.name === name.trim());
  const template = templateFromExercises(
    name, exercises, existing?.createdAt ?? now, existing?.id);
  const rest = list.filter((t) => t.id !== template.id);
  return { list: [template, ...rest].slice(0, MAX_TEMPLATES), template };
}

export function removeSupersetTemplate(
  list: SupersetTemplate[], id: string,
): SupersetTemplate[] {
  return list.filter((t) => t.id !== id);
}

export interface ApplyTemplateResult {
  exercises: ExerciseDef[];
  /** 模板顺序里在计划中匹配到的动作数 */
  matched: number;
  /** 成功绑上的配对数 / 模板配对总数 */
  pairsApplied: number;
  pairsTotal: number;
}

/**
 * 把模板应用到计划：先按模板顺序重排（同名动作逐个消费，模板外动作
 * 保持相对顺序排在后面），清掉原有标记，再按模板配对逐对绑定
 * （配对成员重排后不相邻或已被占用则跳过该对）。不三连由 sanitize 兜底。
 */
export function applySupersetTemplate(
  exercises: ExerciseDef[], tpl: SupersetTemplate,
): ApplyTemplateResult {
  const pool = exercises.map((e, i) => ({ e, i, used: false }));
  const picked: ExerciseDef[] = [];
  for (const name of tpl.order) {
    const hit = pool.find((p) => !p.used && p.e.name === name);
    if (hit) { hit.used = true; picked.push(hit.e); }
  }
  const matched = picked.length;
  for (const p of pool) if (!p.used) picked.push(p.e);

  let next = picked.map((e) => {
    if (!e.supersetWith) return e;
    const copy = { ...e };
    delete copy.supersetWith;
    return copy;
  });
  let pairsApplied = 0;
  for (const [n1, n2] of tpl.pairs) {
    const at = next.findIndex((e, i) => e.name === n1
      && i < next.length - 1 && next[i + 1].name === n2
      && supersetRole(next, i) === null
      && supersetRole(next, i + 1) === null);
    if (at < 0) continue;
    next = toggleSuperset(next, at);
    if (next[at].supersetWith) pairsApplied++;
  }
  return {
    exercises: sanitizeSupersets(next),
    matched, pairsApplied, pairsTotal: tpl.pairs.length,
  };
}
