import { describe, expect, it } from "vitest";
import {
  parseReminderTime, planWorkoutReminders, weekdayOf,
} from "../src/core/reminder";
import { seedState } from "../src/core/seed";
import type { AppState } from "../src/core/types";

// 2026-12-28 是周一（本地时区构造，避免 UTC 偏移）
const MON_10AM = new Date(2026, 11, 28, 10, 0, 0);

function stateWithPlan(): AppState {
  const s = seedState();
  const mk = (id: string, name: string, weekday: number) => ({
    id, name, weekday, letter: id.toUpperCase(), exercises: [],
  });
  s.routines = [mk("a", "全身A", 1), mk("b", "全身B", 3), mk("c", "全身C", 5)];
  return s;
}

describe("训练日提醒排期", () => {
  it("weekday 口径周一=1", () => {
    expect(weekdayOf(MON_10AM)).toBe(1);
    expect(weekdayOf(new Date(2026, 11, 27))).toBe(7); // 周日
  });

  it("按计划星期排未来 21 天，时刻对", () => {
    const plans = planWorkoutReminders(stateWithPlan(), "17:00", MON_10AM);
    // 21 天内周一三五各 3 次
    expect(plans).toHaveLength(9);
    expect(plans[0].at.getTime()).toBe(new Date(2026, 11, 28, 17, 0).getTime());
    expect(plans[0].body).toContain("全身A");
    expect(plans[1].body).toContain("全身B");
    expect(plans.every((p) => p.at.getHours() === 17)).toBe(true);
  });

  it("今天提醒时刻已过不补发", () => {
    const plans = planWorkoutReminders(
      stateWithPlan(), "17:00", new Date(2026, 11, 28, 18, 0),
    );
    expect(plans[0].body).toContain("全身B");
  });

  it("今天已练跳过今天", () => {
    const s = stateWithPlan();
    s.sessions = [{
      id: 1, date: "2026-12-28", name: "全身A", routineId: "a", entries: [],
    }];
    const plans = planWorkoutReminders(s, "17:00", MON_10AM);
    expect(plans).toHaveLength(8);
    expect(plans[0].body).toContain("全身B");
  });

  it("正在训练中跳过今天", () => {
    const s = stateWithPlan();
    s.active = {
      routineId: "a", name: "全身A", date: "2026-12-28",
      startedAt: MON_10AM.getTime(), entries: [],
    };
    const plans = planWorkoutReminders(s, "17:00", MON_10AM);
    expect(plans[0].body).toContain("全身B");
  });

  it("同日多计划合并一条；无计划不排", () => {
    const s = stateWithPlan();
    s.routines.push({ id: "d", name: "加练", weekday: 1, letter: "D", exercises: [] });
    const plans = planWorkoutReminders(s, "17:00", MON_10AM);
    expect(plans[0].body).toContain("全身A");
    expect(plans[0].body).toContain("加练");
    expect(planWorkoutReminders(seedState(), "17:00", MON_10AM)).toEqual([]);
  });

  it("提醒时刻解析与坏值回退", () => {
    expect(parseReminderTime("07:30")).toEqual({ hour: 7, minute: 30 });
    expect(parseReminderTime("25:99")).toEqual({ hour: 17, minute: 0 });
    expect(parseReminderTime("")).toEqual({ hour: 17, minute: 0 });
  });
});
