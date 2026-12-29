/**
 * 训练页重量/次数输入的纯逻辑。
 *
 * 输入框本地保留原始文本（"62."、"" 这类中间态不提交、不重建 DOM），
 * 只有解析出合法数值才写回 store；外部值（建议刷新/岛打卡/导入等）
 * 在未聚焦时同步进来，聚焦编辑中不抢用户正在打的字。
 */

export type SetInputKind = "weight" | "reps";

/** 数值转输入框文本：62.5 -> "62.5"，60 -> "60"（不带无意义尾零）。 */
export function formatSetInput(value: number): string {
  if (!Number.isFinite(value)) return "0";
  return String(Math.round(value * 100) / 100);
}

/**
 * 解析输入文本。合法返回数值，中间态/非法返回 null（调用方保留文本、不写盘）。
 * - 重量：非负小数，逗号小数点也认（"62,5" -> 62.5），"62." 是中间态不提交
 * - 次数：非负整数，小数不认
 */
export function parseSetInput(text: string, kind: SetInputKind): number | null {
  const s = text.trim().replace(",", ".");
  if (isSetInputDraft(s)) return null;
  if (kind === "reps") {
    if (!/^\d+$/.test(s)) return null;
    const v = Number(s);
    return Number.isSafeInteger(v) && v <= 999 ? v : null;
  }
  if (!/^\d+(\.\d+)?$/.test(s)) return null;
  const v = Number(s);
  return Number.isFinite(v) && v <= 9999 ? Math.round(v * 100) / 100 : null;
}

/** 是否为可继续打字的中间态（空、"62."、"."），失焦时回退外部值。 */
export function isSetInputDraft(text: string): boolean {
  const s = text.trim().replace(",", ".");
  return s === "" || s === "." || /^\d+\.$/.test(s);
}

/**
 * 外部值变化时要不要同步进输入框：
 * 未聚焦必同步；聚焦中只有外部值与自己最后提交值一致（即这次变化
 * 就是自己打字引起的回声）才不抢字——其实回声也不用同步，
 * 本地文本已经是用户打的样子。外部真改了值（建议刷新）且用户
 * 没在编辑才同步。所以规则就是：聚焦中永不同步。
 */
export function shouldSyncSetInput(focused: boolean): boolean {
  return !focused;
}

/**
 * 打卡后把实际重量/次数带给后面还没打、且仍是建议预填值的正式组：
 * 改了第一组重量打卡，后面几组自动跟上；用户预先改过的组不覆盖。
 */
export function carryForwardSets<T extends {
  weight: number; reps: number; warmup: boolean; done: boolean;
}>(sets: T[], doneIndex: number, suggestion: { weight: number; reps: number }): T[] {
  const done = sets[doneIndex];
  if (!done || done.warmup) return sets;
  return sets.map((s, i) => {
    if (i <= doneIndex || s.done || s.warmup) return s;
    if (s.weight !== suggestion.weight || s.reps !== suggestion.reps) return s;
    return { ...s, weight: done.weight, reps: done.reps };
  });
}
