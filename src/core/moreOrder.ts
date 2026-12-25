/** 附录入口按使用频率排序：次数降序，同次数保持默认频率顺序。 */

export type MoreEntryId =
  | "library" | "stats" | "muscle" | "tools"
  | "photos" | "superset" | "utility" | "web";

/** 默认顺序（按预估使用频率/重要性） */
export const MORE_DEFAULT_ORDER: MoreEntryId[] = [
  "library", "stats", "muscle", "tools",
  "photos", "superset", "utility", "web",
];

export type MoreUseCounts = Partial<Record<MoreEntryId, number>>;

/** 清洗存下来的计数：只留已知入口的非负有限数，取整。 */
export function sanitizeMoreCounts(raw: unknown): MoreUseCounts {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
  const o = raw as Record<string, unknown>;
  const out: MoreUseCounts = {};
  for (const id of MORE_DEFAULT_ORDER) {
    const v = o[id];
    if (typeof v === "number" && Number.isFinite(v) && v > 0) {
      out[id] = Math.floor(v);
    }
  }
  return out;
}

/** 点击一次后的新计数（不改原对象）。 */
export function bumpMoreCount(counts: MoreUseCounts, id: MoreEntryId): MoreUseCounts {
  return { ...counts, [id]: (counts[id] ?? 0) + 1 };
}

/**
 * 排序：enabled 关 → 默认顺序；开 → 次数降序，
 * 同次数按默认顺序（稳定，不抖动）。
 */
export function sortMoreEntries(
  counts: MoreUseCounts,
  enabled: boolean,
): MoreEntryId[] {
  if (!enabled) return [...MORE_DEFAULT_ORDER];
  return [...MORE_DEFAULT_ORDER].sort((a, b) => {
    const diff = (counts[b] ?? 0) - (counts[a] ?? 0);
    if (diff !== 0) return diff;
    return MORE_DEFAULT_ORDER.indexOf(a) - MORE_DEFAULT_ORDER.indexOf(b);
  });
}
