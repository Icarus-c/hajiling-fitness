import { describe, expect, it } from "vitest";
import { aiCoachPrompt, coachReport, diagnoseExercises, reviewText, weekReview } from "../src/core/coach";
import { SEED_ROUTINES, seedState } from "../src/core/seed";
import type { AppState, Session, SetEntry } from "../src/core/types";

function set(weight: number, reps: number): SetEntry {
  return { weight, reps, rir: 3, warmup: false, done: true, pr: null };
}

function session(date: string, exId: string, name: string, sets: SetEntry[]): Session {
  return {
    id: Math.random(), date, name: "全身 A", routineId: SEED_ROUTINES[0].id,
    entries: [{ exId, name, sets }],
  };
}

/** 已有用户状态：空白种子 + 全身三练计划 + 身体数据（种子本身已空白化）。 */
function userState(): AppState {
  const s = seedState();
  s.routines = JSON.parse(JSON.stringify(SEED_ROUTINES)) as AppState["routines"];
  s.settings = { heightCm: 180, targetWeight: 65.2, proteinTarget: 105, restSec: 150 };
  s.weighIns = [{ id: 1, date: "2026-12-02", weight: 55.2 }];
  return s;
}

// 2027-01-06 周三；本周一=2027-01-04
const NOW = new Date(2027, 0, 6, 20, 0);

describe("教练：无数据场景", () => {
  it("全部动作还没数据，建议先开练+记蛋白质", () => {
    const state = userState();
    const report = coachReport(state, NOW);
    expect(report.diagnoses.length).toBeGreaterThan(0);
    expect(report.diagnoses.every((d) => d.kind === "nodata")).toBe(true);
    expect(report.review.doneSessions).toBe(0);
    expect(report.advice.join("")).toContain("还没开练");
    expect(report.advice.length).toBeGreaterThanOrEqual(2);
    expect(report.advice.length).toBeLessThanOrEqual(4);
  });
});

describe("教练：卡住场景", () => {
  it("深蹲连续两次未达下限 → 卡住了，建议减载", () => {
    const state: AppState = userState();
    state.sessions = [
      session("2027-01-04", "0043", "杠铃深蹲", [set(30, 6), set(30, 5), set(30, 5)]),
      session("2026-12-30", "0043", "杠铃深蹲", [set(30, 6), set(30, 6), set(30, 5)]),
    ];
    const diag = diagnoseExercises(state, NOW).find((d) => d.name === "杠铃深蹲");
    expect(diag?.kind).toBe("stuck");
    expect(diag?.label).toBe("卡住了");
    expect(diag?.reason).toContain("降重");
    // 卡住的排在诊断列表最前
    expect(diagnoseExercises(state, NOW)[0].kind).toBe("stuck");
    const report = coachReport(state, NOW);
    expect(report.advice.join("")).toContain("减载");
  });
});

describe("教练：达标场景", () => {
  it("全满可加重；本周复盘数字正确", () => {
    const state: AppState = userState();
    state.sessions = [
      session("2027-01-04", "0043", "杠铃深蹲", [set(20, 10), set(20, 10), set(20, 10)]),
      session("2027-01-06", "0025", "杠铃卧推", [set(20, 8), set(20, 8), set(20, 8)]),
    ];
    state.food = [
      { id: 1, date: "2027-01-04", name: "鸡胸肉饭", protein: 110 },
      { id: 2, date: "2027-01-05", name: "蛋白粉+牛奶", protein: 105 },
      { id: 3, date: "2027-01-06", name: "牛肉面", protein: 60 },
    ];
    state.weighIns = [
      { id: 1, date: "2026-12-29", weight: 55.2 },
      { id: 2, date: "2026-12-31", weight: 55.4 },
      { id: 3, date: "2027-01-05", weight: 55.8 },
    ];
    const diag = diagnoseExercises(state, NOW).find((d) => d.name === "杠铃深蹲");
    expect(diag?.kind).toBe("add");
    expect(diag?.label).toBe("可加重");

    const r = weekReview(state, NOW);
    expect(r.doneSessions).toBe(2);
    expect(r.plannedSessions).toBe(3);
    expect(r.totalSets).toBe(6);
    expect(r.proteinDaysMet).toBe(2);
    expect(r.proteinDaysRecorded).toBe(3);
    expect(r.proteinDailyAvg).toBe(91.7);
    expect(r.weightWeekAvg).toBe(55.8);
    expect(r.weightPrevWeekAvg).toBe(55.3);
    expect(r.weightChange).toBe(0.5);
    expect(r.gapToTarget).toBe(9.4);
  });

  it("复盘文本含数据摘要、诊断与找哈基灵的话", () => {
    const state: AppState = userState();
    state.sessions = [
      session("2027-01-04", "0043", "杠铃深蹲", [set(20, 10), set(20, 10), set(20, 10)]),
    ];
    const text = reviewText(state, NOW);
    expect(text).toContain("健身周复盘");
    expect(text).toContain("杠铃深蹲【可加重】");
    expect(text).toContain("哈基灵，帮我复盘");
  });
});

describe("AI 教练提示词", () => {
  it("只发摘要：含身高目标与字数要求，不塞原始记录", () => {
    const s = userState();
    const prompt = aiCoachPrompt(s, new Date(2027, 0, 6));
    expect(prompt).toContain("300 字");
    expect(prompt).toContain(`${s.settings.heightCm}cm`);
    expect(prompt).toContain("目标");
    expect(prompt.length).toBeLessThan(1500);
  });
});
