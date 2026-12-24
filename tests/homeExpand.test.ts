import { describe, expect, it } from "vitest";
import {
  proteinLast7Days, routineLedger, sessionPRs, sessionSummary,
  sessionsInMonth, trainingStreakWeeks, trendLabelIndexes, weekDayRows, weightTrend,
} from "../src/core/homeExpand";
import { SEED_ROUTINES } from "../src/core/seed";
import type { Session, SetEntry } from "../src/core/types";

const set = (weight: number, reps: number, extra: Partial<SetEntry> = {}): SetEntry => ({
  weight, reps, rir: 2, warmup: false, done: true, pr: null, ...extra,
});

const session = (id: number, date: string, entries: Session["entries"]): Session => ({
  id, date, name: "全身 A · 深蹲/卧推/划船", routineId: "r1", entries,
});

const squat = (sets: SetEntry[]) => ({ exId: "0043", name: "杠铃深蹲", sets });

describe("routineLedger 计划账本", () => {
  it("没练过：上次为 null，建议用起始重量", () => {
    const rows = routineLedger(SEED_ROUTINES[0], [], 55.2);
    expect(rows.length).toBe(5);
    expect(rows[0].name).toBe("杠铃深蹲");
    expect(rows[0].setsReps).toBe("3 组 × 6–10 次");
    expect(rows[0].last).toBeNull();
    expect(rows[0].suggestion).toBe("建议 20kg × 8");
    expect(rows[0].kind).toBe("first");
  });

  it("练过：带上次日期与重量×次数，建议按双重递进", () => {
    const s = session(1, "2026-12-21", [squat([set(20, 10), set(20, 10), set(20, 10)])]);
    const rows = routineLedger(SEED_ROUTINES[0], [s], 55.2);
    expect(rows[0].last).toBe("上次 12-21 · 20kg × 10/10/10");
    expect(rows[0].suggestion).toBe("建议 22.5kg × 6"); // 全满上限 +2.5kg
    expect(rows[0].kind).toBe("add");
  });
});

describe("weightTrend 体重趋势坐标", () => {
  const ins = [
    { id: 1, date: "2026-12-02", weight: 55.2 },
    { id: 2, date: "2026-12-16", weight: 56.0 },
    { id: 3, date: "2026-12-25", weight: 56.8 },
  ];

  it("点按日期升序，x 递增、体重涨 y 变小，目标线在图内偏上", () => {
    const t = weightTrend(ins, 65.2, 320, 150, 14);
    expect(t.points.map((p) => p.weight)).toEqual([55.2, 56.0, 56.8]);
    expect(t.points[0].x).toBe(14);
    expect(t.points[2].x).toBe(306);
    expect(t.points[2].y).toBeLessThan(t.points[0].y);
    expect(t.targetY).toBeGreaterThanOrEqual(14);
    expect(t.targetY).toBeLessThan(t.points[2].y); // 目标比当前重，线在上方
  });

  it("只有一个点时横向居中；无记录时点为空但目标线仍在", () => {
    const one = weightTrend([ins[0]], 65.2);
    expect(one.points.length).toBe(1);
    expect(one.points[0].x).toBe(160);
    const none = weightTrend([], 65.2);
    expect(none.points).toEqual([]);
    expect(none.targetY).toBeGreaterThan(0);
  });

  it("数值小字标注：点少全标（含单点），点多只标首/末/最高/最低", () => {
    expect([...trendLabelIndexes(weightTrend(ins, 65.2).points)]).toEqual([0, 1, 2]);
    expect([...trendLabelIndexes(weightTrend([ins[0]], 65.2).points)]).toEqual([0]);
    const many = Array.from({ length: 12 }, (_, i) => ({
      id: i + 1, date: `2027-01-${String(i + 1).padStart(2, "0")}`,
      weight: [55, 56, 57, 58, 59, 54, 57, 58, 59, 60, 61, 60][i],
    }));
    // 首 0、末 11、最高 61 在 10、最低 54 在 5
    expect([...trendLabelIndexes(weightTrend(many, 65.2).points)].sort((a, b) => a - b))
      .toEqual([0, 5, 10, 11]);
  });
});

describe("proteinLast7Days 近 7 天蛋白质", () => {
  const now = new Date(2026, 11, 25); // 2026-12-25 周五
  const food = [
    { id: 1, date: "2026-12-25", name: "鸡蛋", protein: 18 },
    { id: 2, date: "2026-12-25", name: "牛奶", protein: 10 },
    { id: 3, date: "2026-12-23", name: "鸡胸", protein: 46 },
    { id: 4, date: "2026-12-10", name: "旧记录", protein: 99 },
  ];

  it("含今天共 7 天升序，没记为 0，窗口外不算", () => {
    const days = proteinLast7Days(food, now);
    expect(days.length).toBe(7);
    expect(days[0].date).toBe("2026-12-19");
    expect(days[6].date).toBe("2026-12-25");
    expect(days[6].isToday).toBe(true);
    expect(days[6].protein).toBe(28);
    expect(days[4].protein).toBe(46); // 12-23
    expect(days[5].protein).toBe(0); // 12-24 没记
    expect(days[6].weekday).toBe(5); // 周五
  });
});

describe("weekDayRows 本周逐日 / 连续周数 / 本月次数", () => {
  const now = new Date(2026, 11, 25); // 周五
  const sessions = [
    session(1, "2026-12-21", [squat([set(20, 8)])]), // 本周一已练
    session(2, "2026-12-14", [squat([set(20, 8)])]), // 上周一
    session(3, "2026-12-07", [squat([set(20, 8)])]), // 上上周一
    session(4, "2026-11-16", [squat([set(20, 8)])]), // 断档的更早
  ];

  it("周一到周日逐日：计划名、已练、今天、过去", () => {
    const rows = weekDayRows(SEED_ROUTINES, sessions, now);
    expect(rows.length).toBe(7);
    expect(rows[0].date).toBe("2026-12-21");
    expect(rows[0].planName).toContain("全身 A");
    expect(rows[0].done).toBe(true);
    expect(rows[1].planName).toBeNull(); // 周二休息
    expect(rows[2].planName).toContain("全身 B");
    expect(rows[2].done).toBe(false);
    expect(rows[2].isPast).toBe(true); // 周三已过未练
    expect(rows[4].isToday).toBe(true); // 周五
    expect(rows[4].planName).toContain("全身 C");
  });

  it("连续有训练 3 周（断档即停），本月已练 3 次", () => {
    expect(trainingStreakWeeks(sessions, now)).toBe(3);
    expect(sessionsInMonth(sessions, now)).toBe(3);
    expect(trainingStreakWeeks([], now)).toBe(0);
  });

  it("本周还没练时从上周起算连续周数", () => {
    const prevOnly = sessions.filter((s) => s.date < "2026-12-21");
    expect(trainingStreakWeeks(prevOnly, now)).toBe(2);
  });
});

describe("sessionSummary / sessionPRs 单次训练", () => {
  const prev = session(1, "2026-12-21", [
    squat([set(20, 8), set(20, 8)]),
    { exId: "0025", name: "杠铃卧推", sets: [set(20, 8)] },
  ]);
  const latest = session(2, "2026-12-25", [
    squat([set(10, 8, { warmup: true }), set(22.5, 8), set(22.5, 7), set(22.5, 0, { done: false })]),
    { exId: "0025", name: "杠铃卧推", sets: [set(20, 10), set(20, 9)] },
    { exId: "0027", name: "杠铃划船", sets: [set(20, 10)] },
  ]);

  it("总组数只算正式组，总容量 Σ重量×次数", () => {
    const sum = sessionSummary(latest);
    expect(sum.totalSets).toBe(5);
    expect(sum.totalVolume).toBe(Math.round(22.5 * 8 + 22.5 * 7 + 20 * 10 + 20 * 9 + 20 * 10));
    expect(sum.exerciseCount).toBe(3);
  });

  it("深蹲破历史最大重量标 PR，卧推同重量不标，首练划船不标", () => {
    const prs = sessionPRs(latest, [prev, latest]);
    expect(prs.has("0043")).toBe(true);
    expect(prs.has("0025")).toBe(false);
    expect(prs.has("0027")).toBe(false);
  });

  it("组上存了 pr 标记也认", () => {
    const s = session(3, "2026-12-25", [
      { exId: "0025", name: "杠铃卧推", sets: [set(20, 12, { pr: { type: "估算 1RM PR", value: "28kg" } })] },
    ]);
    expect(sessionPRs(s, [prev, s]).has("0025")).toBe(true);
  });
});
