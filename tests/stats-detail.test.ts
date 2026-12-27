import { describe, expect, it } from "vitest";
import {
  STAT_RANGES, e1rmExerciseNames, frequencyHeatmap, isRecentDate,
  movingAverage, muscleShare, pctChange, prList, prMuscles, prView,
  trainingStreak, volumeTrend, weekdayDistribution,
} from "../src/core/stats";
import type { Session } from "../src/core/types";

/** 模块④数据分析补全：范围/均线环比/肌群占比/streak/星期/PR/e1RM 全名单。 */

// 2026-12-21 是周一；今天取 2026-12-25（周五），本周 = 12-21 起
const TODAY = new Date(2026, 11, 25);

let seq = 0;
function session(
  date: string,
  entries: [string, [number, number][]][],
): Session {
  return {
    id: ++seq, date, name: "全身A", routineId: "r1",
    entries: entries.map(([name, sets]) => ({
      exId: name, name,
      sets: sets.map(([weight, reps]) => ({
        weight, reps, rir: 2, warmup: false, done: true, pr: null,
      })),
    })),
  };
}

describe("时间范围与容量趋势", () => {
  // 每周一容量 100→500 递增：11-23 / 11-30 / 12-07 / 12-14 / 12-21
  const SESSIONS = [
    session("2026-11-23", [["杠铃深蹲", [[10, 10]]]]),
    session("2026-11-30", [["杠铃深蹲", [[20, 10]]]]),
    session("2026-12-07", [["杠铃深蹲", [[30, 10]]]]),
    session("2026-12-14", [["杠铃深蹲", [[40, 10]]]]),
    session("2026-12-21", [["杠铃深蹲", [[50, 10]]]]),
  ];

  it("可选范围 4/12/26 周，容量与热力列数随之变化", () => {
    expect([...STAT_RANGES]).toEqual([4, 12, 26]);
    for (const r of STAT_RANGES) {
      expect(volumeTrend(SESSIONS, r, TODAY)).toHaveLength(r);
      expect(frequencyHeatmap(SESSIONS, r, TODAY)).toHaveLength(r);
    }
    expect(volumeTrend(SESSIONS, 4, TODAY)[0].start).toBe("2026-11-30");
    expect(volumeTrend(SESSIONS, 26, TODAY)[25].start).toBe("2026-12-21");
  });

  it("4 周移动平均往范围外垫底，逐周环比", () => {
    const weeks = volumeTrend(SESSIONS, 4, TODAY);
    expect(weeks.map((w) => w.volume)).toEqual([200, 300, 400, 500]);
    // 首周均线含范围外的 11-23（100）与更早两个空周：(0+0+100+200)/4
    expect(weeks[0].ma4).toBe(75);
    expect(weeks[3].ma4).toBe((200 + 300 + 400 + 500) / 4);
    expect(weeks[0].changePct).toBe(100); // 200 对上周 100
    expect(weeks[3].changePct).toBe(25); // 500 对上周 400
  });

  it("movingAverage / pctChange 边界", () => {
    expect(movingAverage([10, 20, 30, 40, 50], 4))
      .toEqual([null, null, null, 25, 35]);
    expect(movingAverage([5, 7], 1)).toEqual([5, 7]);
    expect(movingAverage([], 4)).toEqual([]);
    expect(pctChange(150, 100)).toBe(50);
    expect(pctChange(80, 100)).toBe(-20);
    expect(pctChange(100, 0)).toBeNull(); // 上周为 0 不报无穷大
    expect(pctChange(0, 0)).toBeNull();
    const empty = volumeTrend([], 4, TODAY);
    expect(empty.every((w) => w.volume === 0 && w.changePct === null)).toBe(true);
  });
});

describe("肌群占比", () => {
  const SESSIONS = [
    // 范围外（4 周范围从 11-30 起）不计
    session("2026-11-23", [["杠铃卧推", [[30, 8], [30, 8], [30, 8], [30, 8]]]]),
    session("2026-12-07", [
      ["杠铃卧推", [[30, 8], [30, 8]]],
      ["杠铃深蹲", [[50, 6], [50, 6]]],
    ]),
    session("2026-12-21", [
      ["杠铃卧推", [[32.5, 8], [32.5, 8]]],
      ["杠铃划船", [[40, 8], [40, 8]]],
    ]),
    // 未来日期不计
    session("2026-12-28", [["杠铃深蹲", [[60, 5], [60, 5], [60, 5], [60, 5]]]]),
  ];

  it("组数/周均/占比，周均按首场至今跨度（12-07→本周共 3 周）", () => {
    const data = muscleShare(SESSIONS, 4, TODAY);
    expect(data.totalSets).toBe(8);
    expect(data.spanWeeks).toBe(3);
    expect(data.rows.map((r) => r.id)).toEqual(["chest", "back", "quads"]);
    const chest = data.rows[0];
    expect(chest).toMatchObject({ name: "胸部", sets: 4, perWeek: 1.3, target: [10, 20] });
    expect(chest.share).toBeCloseTo(0.5);
    expect(data.rows.reduce((a, r) => a + r.share, 0)).toBeCloseTo(1);
  });

  it("热身/未打卡不计；无记录返回空", () => {
    const s = session("2026-12-21", [["杠铃卧推", [[30, 8]]]]);
    s.entries[0].sets.push(
      { weight: 20, reps: 8, rir: 5, warmup: true, done: true, pr: null },
      { weight: 30, reps: 8, rir: 2, warmup: false, done: false, pr: null },
    );
    expect(muscleShare([s], 12, TODAY).totalSets).toBe(1);
    expect(muscleShare([], 12, TODAY))
      .toMatchObject({ rows: [], totalSets: 0, spanWeeks: 0 });
  });
});

describe("连续周与本周进度", () => {
  const SESSIONS = [
    session("2026-12-07", [["杠铃深蹲", [[50, 6]]]]),
    session("2026-12-14", [["杠铃深蹲", [[50, 6]]]]),
    session("2026-12-21", [["杠铃深蹲", [[50, 6]]]]),
    session("2026-12-23", [["杠铃卧推", [[30, 8]]]]),
  ];

  it("streak 含本周，本周进度按目标场次", () => {
    const s = trainingStreak(SESSIONS, TODAY, 3);
    expect(s).toMatchObject({
      streakWeeks: 3, bestStreakWeeks: 3,
      thisWeekSessions: 2, weeklyGoal: 3, trainedThisWeek: true,
    });
    expect(s.progress).toBeCloseTo(2 / 3);
  });

  it("本周还没练不算断，从上周往前数", () => {
    const s = trainingStreak(SESSIONS.slice(0, 2), TODAY, 3);
    expect(s).toMatchObject({
      streakWeeks: 2, thisWeekSessions: 0, trainedThisWeek: false, progress: 0,
    });
  });

  it("断周即停；最长连练单独算；进度封顶、目标钳位", () => {
    const gapped = [
      session("2026-11-23", [["杠铃深蹲", [[50, 6]]]]),
      session("2026-11-30", [["杠铃深蹲", [[50, 6]]]]),
      session("2026-12-14", [["杠铃深蹲", [[50, 6]]]]),
      session("2026-12-21", [["杠铃深蹲", [[50, 6]]]]),
      session("2026-12-22", [["杠铃深蹲", [[50, 6]]]]),
      session("2026-12-23", [["杠铃深蹲", [[50, 6]]]]),
      session("2026-12-24", [["杠铃深蹲", [[50, 6]]]]),
    ];
    const s = trainingStreak(gapped, TODAY, 3);
    expect(s.streakWeeks).toBe(2); // 12-21 + 12-14，12-07 断
    expect(s.bestStreakWeeks).toBe(2);
    expect(s.progress).toBe(1); // 本周 4 场超目标封顶
    expect(trainingStreak(gapped, TODAY, 99).weeklyGoal).toBe(7);
    expect(trainingStreak([], TODAY)).toMatchObject({
      streakWeeks: 0, bestStreakWeeks: 0, thisWeekSessions: 0,
    });
  });
});

describe("星期分布", () => {
  it("周一到周日场次与占比，未来不计，今天标记", () => {
    const rows = weekdayDistribution([
      session("2026-12-14", [["杠铃深蹲", [[50, 6]]]]), // 周一
      session("2026-12-21", [["杠铃深蹲", [[50, 6]]]]), // 周一
      session("2026-12-23", [["杠铃卧推", [[30, 8]]]]), // 周三
      session("2026-12-20", [["杠铃划船", [[40, 8]]]]), // 周日
      session("2026-12-28", [["杠铃深蹲", [[50, 6]]]]), // 未来周一，不计
    ], TODAY);
    expect(rows).toHaveLength(7);
    expect(rows.map((r) => r.label)).toEqual(["一", "二", "三", "四", "五", "六", "日"]);
    expect(rows[0]).toMatchObject({ weekday: 1, sessions: 2 });
    expect(rows[0].share).toBeCloseTo(0.5);
    expect(rows[2].sessions).toBe(1);
    expect(rows[6].sessions).toBe(1);
    expect(rows[4]).toMatchObject({ label: "五", isToday: true });
    expect(weekdayDistribution([], TODAY).every((r) => r.share === 0)).toBe(true);
  });
});

describe("PR 增强", () => {
  const SESSIONS = [
    session("2026-11-01", [["杠铃卧推", [[40, 5]]]]), // 54 天前
    session("2026-11-24", [["杠铃划船", [[60, 5]]]]), // 31 天前
    session("2026-11-25", [["杠铃深蹲", [[80, 5]]]]), // 正好 30 天前
    session("2026-10-01", [["杠铃硬拉", [[100, 1]]]]), // 最大重量旧
    session("2026-12-20", [["杠铃硬拉", [[90, 10]]]]), // e1RM 新近刷新
  ];
  const prs = prList(SESSIONS, TODAY);
  const byName = (n: string) => prs.find((p) => p.name === n)!;

  it("近 30 天新 PR 标记（含正好 30 天，e1RM 刷新也算）", () => {
    expect(byName("杠铃深蹲")).toMatchObject({
      muscle: "quads", muscleName: "股四头肌", recent: true,
    });
    expect(byName("杠铃划船").recent).toBe(false); // 31 天
    expect(byName("杠铃卧推").recent).toBe(false);
    expect(byName("杠铃硬拉")).toMatchObject({
      maxWeight: 100, maxWeightDate: "2026-10-01", recent: true,
    });
    expect(isRecentDate("2026-12-25", TODAY)).toBe(true);
    expect(isRecentDate("2026-12-26", TODAY)).toBe(false); // 未来不算
    expect(isRecentDate("不是日期", TODAY)).toBe(false);
  });

  it("按肌群筛选与排序切换，不改原数组", () => {
    expect(prView(prs, "chest").map((p) => p.name)).toEqual(["杠铃卧推"]);
    expect(prView(prs, "all", "weight").map((p) => p.name))
      .toEqual(["杠铃硬拉", "杠铃深蹲", "杠铃划船", "杠铃卧推"]);
    expect(prView(prs, "all", "e1rm")[0].name).toBe("杠铃硬拉"); // 90×10→120
    expect(prView(prs, "all", "recent")[0].name).toBe("杠铃硬拉"); // 12-20 最近
    const before = prs.map((p) => p.name);
    prView(prs, "all", "weight");
    expect(prs.map((p) => p.name)).toEqual(before);
    expect(prMuscles(prs)).toEqual([
      { id: "chest", name: "胸部", count: 1 },
      { id: "back", name: "背部", count: 1 },
      { id: "quads", name: "股四头肌", count: 1 },
      { id: "hamstrings", name: "腘绳肌", count: 1 },
    ]);
  });
});

describe("e1RM 全部动作名单", () => {
  it("三大项优先、其余按场次；徒手零重量与纯热身不入选", () => {
    const warmOnly = session("2026-12-21", [["绳索夹胸", [[15, 12]]]]);
    warmOnly.entries[0].sets[0].warmup = true;
    const names = e1rmExerciseNames([
      session("2026-12-21", [["杠铃弯举", [[20, 10]]], ["俯卧撑", [[0, 15]]]]),
      session("2026-12-22", [["杠铃弯举", [[20, 10]]]]),
      session("2026-12-23", [
        ["杠铃弯举", [[22.5, 8]]],
        ["哑铃侧平举", [[8, 12]]],
        ["罗马尼亚硬拉", [[60, 8]]],
        ["杠铃卧推", [[40, 5]]],
        ["杠铃深蹲", [[60, 5]]],
      ]),
      warmOnly,
    ]);
    expect(names).toEqual([
      "杠铃深蹲", "杠铃卧推", "罗马尼亚硬拉", "杠铃弯举", "哑铃侧平举",
    ]);
    expect(e1rmExerciseNames([])).toEqual([]);
  });
});
