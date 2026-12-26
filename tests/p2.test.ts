import { describe, expect, it } from "vitest";
import { validateBackup } from "../src/core/backup";
import {
  alternativesFor, coachMemoryAdvice, deloadAdvice, e1rmTrend,
  measurementTrend, milestones, moveExercise, nextRoutineForState,
  parseSmartAdd, weeklySummary,
} from "../src/core/p2";
import { planWorkoutReminders } from "../src/core/reminder";
import { seedState } from "../src/core/seed";
import type { Routine, Session } from "../src/core/types";

function session(date: string, routineId = "a", rir = 3, weight = 60): Session {
  return {
    id: Number(date.replaceAll("-", "")), date, name: "全身A", routineId,
    entries: [{
      exId: "bench", name: "杠铃卧推",
      sets: [0, 1, 2].map(() => ({
        weight, reps: 8, rir, warmup: false, done: true, pr: null,
      })),
    }],
  };
}
const routines: Routine[] = ["a", "b", "c"].map((id, i) => ({
  id, name: `全身${id.toUpperCase()}`, weekday: i * 2 + 1, letter: id.toUpperCase(),
  exercises: [],
}));

describe("P2 替代与自定义动作", () => {
  it("同肌群替代含目录与自定义，不含自己", () => {
    const alts = alternativesFor("杠铃卧推", [
      { id: "c1", name: "我的推胸机", muscle: "chest", equipment: "器械" },
      { id: "c2", name: "我的划船", muscle: "back", equipment: "绳索" },
    ]);
    expect(alts.some((a) => a.name === "哑铃卧推")).toBe(true);
    expect(alts.some((a) => a.name === "我的推胸机" && a.custom)).toBe(true);
    expect(alts.some((a) => a.name === "杠铃卧推")).toBe(false);
    expect(alts.some((a) => a.name === "我的划船")).toBe(false);
  });
});

describe("P2 围度/减载/轮换", () => {
  it("围度趋势只取有值日期并排序", () => {
    expect(measurementTrend([
      { id: 2, date: "2026-12-20", waist: 72 },
      { id: 1, date: "2026-12-01", waist: 70, arm: 28 },
    ], "waist")).toEqual([
      { date: "2026-12-01", value: 70 }, { date: "2026-12-20", value: 72 },
    ]);
  });
  it("连续四周高强度建议减载", () => {
    const sessions: Session[] = [];
    for (const monday of ["2026-11-30", "2026-12-07", "2026-12-14", "2026-12-21"]) {
      for (const off of [0, 2, 4]) {
        // 本地日期拼串，不用 toISOString（UTC 会把上海时区的周一推成周日）
        const d = new Date(`${monday}T00:00:00`); d.setDate(d.getDate() + off);
        const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
        sessions.push(session(key));
      }
    }
    const advice = deloadAdvice(sessions, new Date("2026-12-26T10:00:00"));
    expect(advice.shouldDeload).toBe(true);
    expect(advice.hardWeeks).toBeGreaterThanOrEqual(4);
  });
  it("低量周断开减载计数", () => {
    const advice = deloadAdvice([session("2026-12-21")], new Date("2026-12-26T10:00:00"));
    expect(advice.shouldDeload).toBe(false);
  });
  it("轮换制按上次接下一个", () => {
    const state = seedState();
    state.routines = routines;
    state.settings.planMode = "rotation";
    state.sessions = [session("2026-12-24", "b")];
    expect(nextRoutineForState(state, new Date("2026-12-26"))?.id).toBe("c");
    state.sessions = [];
    expect(nextRoutineForState(state)?.id).toBe("a");
  });
  it("轮换提醒隔天排且顺序推进", () => {
    const state = seedState();
    state.routines = routines;
    state.settings.planMode = "rotation";
    const plans = planWorkoutReminders(state, "17:00", new Date("2026-12-26T10:00:00"), 7);
    expect(plans.length).toBeGreaterThanOrEqual(3);
    expect(plans[0].body).toContain("全身A");
    expect(plans[1].body).toContain("全身B");
  });
});

describe("P2 智能添加/e1RM/里程碑/记忆/周总结", () => {
  it("解析多种一句话", () => {
    expect(parseSmartAdd("卧推 3×5 @80")).toEqual({ name: "卧推", sets: 3, reps: 5, weight: 80 });
    expect(parseSmartAdd("杠铃深蹲 80kg 3组 每组5次")).toEqual(
      { name: "杠铃深蹲", sets: 3, reps: 5, weight: 80 });
    expect(parseSmartAdd("今天练得不错")).toBeNull();
  });
  it("e1RM 趋势按日取最佳", () => {
    const trend = e1rmTrend([session("2026-12-01"), session("2026-12-08", "a", 3, 65)], "杠铃卧推");
    expect(trend).toHaveLength(2);
    expect(trend[1].e1rm).toBeGreaterThan(trend[0].e1rm);
  });
  it("里程碑与教练记忆文案", () => {
    const ms = milestones([session("2026-12-21")], new Date("2026-12-26"));
    expect(ms.find((m) => m.id === "first")?.unlocked).toBe(true);
    expect(ms.find((m) => m.id === "s10")?.unlocked).toBe(false);
    expect(coachMemoryAdvice([
      { id: 1, date: "2026-12-20", advice: ["加餐"], outcome: "skipped" },
    ], [])).toContain("没执行");
  });
  it("周总结与计划移动", () => {
    const state = seedState();
    state.sessions = [session("2026-12-22")];
    state.food = [{ id: 1, date: "2026-12-22", name: "饭", protein: 100 }];
    const sum = weeklySummary(state, new Date("2026-12-26T10:00:00"));
    expect(sum.sessions).toBe(1);
    expect(sum.proteinAvg).toBe(100);
    expect(moveExercise(["a", "b", "c"], 0, 2)).toEqual(["b", "c", "a"]);
  });
});

describe("P2 备份兼容", () => {
  it("旧备份无 P2 字段可导，新字段坏值拒绝", () => {
    const old = validateBackup({ settings: {}, routines: [], sessions: [], food: [] });
    expect(old.ok).toBe(true);
    if (old.ok) expect(old.state.customExercises).toEqual([]);
    const bad = validateBackup({ measurements: [{ date: "2026-12-01", waist: "粗" }] });
    expect(bad.ok).toBe(false);
    const good = validateBackup({
      settings: { planMode: "rotation" },
      customExercises: [{ id: "c1", name: "推胸", muscle: "chest", equipment: "器械" }],
      measurements: [{ id: 1, date: "2026-12-01", waist: 70 }],
      coachMemories: [{ id: 1, date: "2026-12-01", advice: ["吃够"], outcome: "followed" }],
    });
    expect(good.ok).toBe(true);
    if (good.ok) {
      expect(good.state.settings.planMode).toBe("rotation");
      expect(good.state.coachMemories?.[0].outcome).toBe("followed");
    }
  });
});
