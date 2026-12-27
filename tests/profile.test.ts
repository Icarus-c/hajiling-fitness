import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { buildProfile, liftKeyOf, profileMonths } from "../src/core/profile";
import { seedState } from "../src/core/seed";
import type { AppState, Session, SetEntry } from "../src/core/types";

const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
const set = (weight: number, reps: number, extra: Partial<SetEntry> = {}): SetEntry => ({
  weight, reps, rir: 3, warmup: false, done: true, pr: null, ...extra,
});
const session = (id: number, date: string, entries: [string, SetEntry[]][]): Session => ({
  id, date, name: "全身 A", routineId: "r1",
  entries: entries.map(([name, sets]) => ({ exId: name, name, sets })),
});

function stateWith(patch: Partial<AppState>): AppState {
  return { ...seedState(), ...patch };
}

describe("数字档案聚合", () => {
  const today = new Date(2026, 11, 28);
  const state = stateWith({
    settings: {
      heightCm: 180, targetWeight: 65.2, proteinTarget: 105, restSec: 150, goal: "gain",
    },
    weighIns: [
      { id: 1, date: "2026-11-02", weight: 55.2 },
      { id: 2, date: "2026-12-20", weight: 56.4 },
    ],
    measurements: [
      { id: 1, date: "2026-11-02", waist: 70, arm: 26 },
      { id: 2, date: "2026-12-20", waist: 71.5 },
    ],
    sessions: [
      session(1, "2026-11-04", [
        ["杠铃卧推", [set(40, 5), set(40, 5)]],
        ["上斜杠铃卧推", [set(50, 5)]],
        ["罗马尼亚硬拉", [set(80, 5)]],
      ]),
      session(2, "2026-12-02", [
        ["杠铃卧推", [set(42.5, 5)]],
        ["杠铃深蹲", [set(60, 5), set(20, 8, { warmup: true })]],
        ["引体向上", [set(0, 8), set(0, 6)]],
      ]),
    ],
  });

  it("身体：BMI/起始差/围度各取最近一次", () => {
    const p = buildProfile(state, today);
    expect(p.body).toMatchObject({
      heightCm: 180, weightKg: 56.4, bmi: 17.4,
      startWeightKg: 55.2, weightDeltaKg: 1.2,
    });
    expect(p.body.measurements).toEqual([
      { key: "waist", label: "腰围", value: 71.5, date: "2026-12-20" },
      { key: "arm", label: "臂围", value: 26, date: "2026-11-02" },
    ]);
  });

  it("力量：四大项标准名优先，变式不冒充；引体徒手次数", () => {
    const p = buildProfile(state, today);
    const bench = p.lifts.find((l) => l.key === "bench")!;
    expect(bench.exerciseName).toBe("杠铃卧推");
    expect(bench.pr?.maxWeight).toBe(42.5);
    expect(p.lifts.find((l) => l.key === "deadlift")?.pr).toBeNull();
    const pullup = p.lifts.find((l) => l.key === "pullup")!;
    expect(pullup.pr).toMatchObject({ bodyweight: true, maxReps: 8 });
    expect(liftKeyOf("上斜哑铃卧推")).toBeNull();
    expect(liftKeyOf("保加利亚分腿蹲")).toBeNull();
    expect(liftKeyOf("高位下拉")).toBeNull();
  });

  it("总量与目标复用现有口径", () => {
    const p = buildProfile(state, today);
    expect(p.totals.sessions).toBe(2);
    expect(p.totals.totalSets).toBe(8);
    expect(p.goal.goalLabel).toBe("增肌");
    expect(p.goal.proteinTarget).toBe(105);
    expect(p.goal.kcalTarget).toBeGreaterThan(0);
    expect(p.hasAnyData).toBe(true);
  });

  it("每月变化：月末体重与力量差，空月不编数", () => {
    const months = profileMonths(state, 3, today);
    expect(months.map((m) => m.month)).toEqual(["2026-10", "2026-11", "2026-12"]);
    expect(months[0]).toMatchObject({ sessions: 0, weightKg: null, lifts: { bench: null } });
    expect(months[1].weightKg).toBe(55.2);
    expect(months[2].weightKg).toBe(56.4);
    expect(months[2].weightDeltaKg).toBe(1.2);
    expect(months[2].lifts.bench).toBe(49.6);
    expect(months[2].liftDeltas.bench).toBe(2.9);
    expect(months[2].lifts.pullup).toBe(8);
  });

  it("空白账本不崩，各项为空", () => {
    const p = buildProfile(seedState(), today);
    expect(p.hasAnyData).toBe(false);
    expect(p.body.bmi).toBeNull();
    expect(p.lifts.every((l) => l.pr === null)).toBe(true);
    expect(p.months).toHaveLength(6);
  });
});

describe("数字档案入口固定首页最开头，无开关", () => {
  it("首页第一位是档案入口，App 已接路由", () => {
    const home = read("src/pages/Home.tsx");
    expect(home.indexOf("<ProfileEntry />")).toBeLessThan(home.indexOf("<BackupReminderBanner />"));
    expect(home).toContain('go("profile")');
    const app = read("src/App.tsx");
    expect(app).toContain('page === "profile" && <ProfilePage />');
    expect(app).toContain('profile: "数字档案"');
  });

  it("设置里没有档案开关，prefs 无 showProfile 字段", () => {
    expect(read("src/pages/Settings.tsx")).not.toContain("数字档案");
    expect(read("src/core/prefs.ts")).not.toContain("showProfile");
  });
});
