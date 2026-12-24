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
