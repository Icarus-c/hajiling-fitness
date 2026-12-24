import { describe, expect, it } from "vitest";
import { dateStrOf, latestDataDate, shouldShowCoachBadge } from "../src/core/coachBadge";
import { seedState } from "../src/core/seed";
import { isThemeMode, resolveTheme } from "../src/core/theme";
import type { AppState } from "../src/core/types";

function stateWith(dates: { session?: string; food?: string; weigh?: string }): AppState {
  const s = seedState();
  s.sessions = dates.session
    ? [{ id: new Date(dates.session).getTime(), date: dates.session, name: "全身 A", routineId: "a", entries: [] }]
    : [];
  s.food = dates.food ? [{ id: new Date(dates.food).getTime() + 86400000, date: dates.food, name: "鸡蛋", protein: 6 }] : [];
  s.weighIns = dates.weigh ? [{ id: new Date(dates.weigh).getTime(), date: dates.weigh, weight: 56 }] : [];
  return s;
}

describe("主题模式解析", () => {
  it("显式模式不受系统影响", () => {
    expect(resolveTheme("light", true)).toBe("light");
    expect(resolveTheme("dark", false)).toBe("dark");
  });
  it("system 跟随系统偏好", () => {
    expect(resolveTheme("system", true)).toBe("dark");
    expect(resolveTheme("system", false)).toBe("light");
  });
  it("非法存值不认", () => {
    expect(isThemeMode("dark")).toBe(true);
    expect(isThemeMode("blue")).toBe(false);
    expect(isThemeMode(null)).toBe(false);
  });
});

describe("教练新建议徽章", () => {
  const seen = new Date(2027, 0, 6, 20, 0).getTime(); // 2027-01-06 晚看过

  it("从未看过教练页也不显示，有新建议才出现", () => {
    expect(shouldShowCoachBadge(stateWith({ session: "2027-01-08" }), null)).toBe(false);
    expect(shouldShowCoachBadge(stateWith({}), null)).toBe(false);
  });
  it("看过之后无新数据不显示", () => {
    expect(shouldShowCoachBadge(stateWith({ session: "2027-01-04" }), seen)).toBe(false);
    expect(shouldShowCoachBadge(stateWith({}), seen)).toBe(false);
  });
  it("看过之后新记的数据算新建议", () => {
    expect(shouldShowCoachBadge(stateWith({ food: "2027-01-06" }), seen)).toBe(true);
  });
  it("有晚于上次看的新数据就显示（训练/饮食/体重都算）", () => {
    expect(shouldShowCoachBadge(stateWith({ session: "2027-01-08" }), seen)).toBe(true);
    expect(shouldShowCoachBadge(stateWith({ food: "2027-01-07" }), seen)).toBe(true);
    expect(shouldShowCoachBadge(stateWith({ weigh: "2027-01-09" }), seen)).toBe(true);
  });
  it("latestDataDate 取三类数据里最晚的", () => {
    const s = stateWith({ session: "2027-01-04", food: "2027-01-08", weigh: "2027-01-05" });
    expect(latestDataDate(s)).toBe("2027-01-08");
    expect(latestDataDate(stateWith({}))).toBeNull();
  });
  it("dateStrOf 按本地日期", () => {
    expect(dateStrOf(new Date(2027, 0, 6, 23, 59).getTime())).toBe("2027-01-06");
  });
});
