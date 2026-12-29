import { describe, expect, it } from "vitest";
import {
  MORE_DEFAULT_ORDER,
  bumpMoreCount,
  sanitizeMoreCounts,
  sortMoreEntries,
} from "../src/core/moreOrder";
import { parsePrefs } from "../src/core/prefs";

describe("附录按使用频率排序", () => {
  it("关开关 → 默认顺序，不管计数", () => {
    expect(sortMoreEntries({ web: 99 }, false)).toEqual(MORE_DEFAULT_ORDER);
  });

  it("无计数 → 默认顺序", () => {
    expect(sortMoreEntries({}, true)).toEqual(MORE_DEFAULT_ORDER);
  });

  it("次数降序，常用靠前", () => {
    const order = sortMoreEntries({ photos: 5, library: 2, web: 9 }, true);
    expect(order.slice(0, 3)).toEqual(["web", "photos", "library"]);
  });

  it("同次数保持默认顺序不抖动", () => {
    const order = sortMoreEntries({ superset: 3, tools: 3, photos: 3 }, true);
    expect(order.slice(0, 3)).toEqual(["tools", "photos", "superset"]);
    expect(order.slice(3)).toEqual(["library", "utility", "web"]);
  });

  it("数据分析/肌肉量统计不在附录（已挪快捷记录底部），旧计数清洗掉", () => {
    expect(MORE_DEFAULT_ORDER).not.toContain("stats");
    expect(MORE_DEFAULT_ORDER).not.toContain("muscle");
    expect(
      sanitizeMoreCounts({ stats: 9, muscle: 9, library: 2 }),
    ).toEqual({ library: 2 });
  });

  it("bump 计数不改原对象", () => {
    const before = { library: 1 };
    const after = bumpMoreCount(before, "library");
    expect(after.library).toBe(2);
    expect(before.library).toBe(1);
    expect(bumpMoreCount({}, "tools").tools).toBe(1);
  });

  it("清洗坏计数：未知入口/负数/非数丢弃，小数取整", () => {
    expect(
      sanitizeMoreCounts({ library: 3.9, photos: -1, superset: "x", hacker: 100, tools: 0 }),
    ).toEqual({ library: 3 });
    expect(sanitizeMoreCounts(null)).toEqual({});
    expect(sanitizeMoreCounts([1, 2])).toEqual({});
  });

  it("prefs 默认开、旧数据无字段回退、计数清洗", () => {
    const p = parsePrefs(JSON.stringify({ moreUseCounts: { photos: 4, bad: 9 } }));
    expect(p.moreSortByUse).toBe(true);
    expect(p.moreUseCounts).toEqual({ photos: 4 });
    expect(parsePrefs(JSON.stringify({ moreSortByUse: false })).moreSortByUse).toBe(false);
    expect(parsePrefs(null).moreUseCounts).toEqual({});
  });
});
