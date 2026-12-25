import { describe, expect, it } from "vitest";
import { suggest } from "../src/core/logic";
import { coachReport } from "../src/core/coach";
import { validateBackup } from "../src/core/backup";
import { clampPain, maxPain, painKind } from "../src/core/pain";
import { inferredGoal, resolveGoal } from "../src/core/goal";
import { effectiveKcalTarget, kcalDirection } from "../src/core/calories";
import { SEED_ROUTINES, seedState } from "../src/core/seed";
import type { AppState, Session, SetEntry } from "../src/core/types";

const squat = SEED_ROUTINES[0].exercises[0];

function set(weight: number, reps: number, painLevel?: number): SetEntry {
  return { weight, reps, rir: 3, warmup: false, done: true, pr: null, painLevel };
}
function session(sets: SetEntry[]): Session {
  return {
    id: 1, date: "2027-01-04", name: "全身 A", routineId: SEED_ROUTINES[0].id,
    entries: [{ exId: squat.exId, name: squat.name, sets }],
  };
}
function stateWith(bw: number, target: number, goal?: AppState["settings"]["goal"]): AppState {
  const s = seedState();
  s.settings = { ...s.settings, targetWeight: target, goal };
  s.weighIns = bw > 0 ? [{ id: 1, date: "2027-01-01", weight: bw }] : [];
  return s;
}

describe("疼痛记录", () => {
  it("clampPain 钳制 0–10，坏值归 0", () => {
    expect(clampPain(12)).toBe(10);
    expect(clampPain(-3)).toBe(0);
    expect(clampPain(undefined)).toBe(0);
    expect(painKind(5)).toBe("high");
    expect(painKind(3)).toBe("mild");
    expect(painKind(2)).toBe("none");
  });
  it("maxPain 只看已打卡正式组，旧记录无字段为 0", () => {
    expect(maxPain([set(20, 10), set(20, 10, 6)])).toBe(6);
    expect(maxPain([{ ...set(20, 10, 9), warmup: true }])).toBe(0);
  });
  it("疼痛≥5 不加重，降重约 10% 并建议换动作", () => {
    const s = suggest(squat, [session([set(20, 10, 0), set(20, 10, 7)])], 55.2);
    expect(s.kind).toBe("deload");
    expect(s.weight).toBeLessThan(20);
    expect(s.reason).toContain("7/10");
    expect(s.reason).toContain("换");
  });
  it("疼痛 3–4 全满也不加重，先稳住", () => {
    const s = suggest(squat, [session([set(20, 10, 4), set(20, 10, 0)])], 55.2);
    expect(s.kind).toBe("hold");
    expect(s.weight).toBe(20);
  });
  it("教练页疼痛诊断置顶并提示", () => {
    const s = stateWith(55.2, 65.2);
    s.routines = SEED_ROUTINES;
    s.sessions = [session([set(20, 10, 8)])];
    const r = coachReport(s, new Date("2027-01-06T12:00:00"));
    expect(r.diagnoses[0].kind).toBe("pain");
    expect(r.advice[0]).toContain("疼痛");
  });
  it("备份 painLevel 兼容：旧无字段可导，坏值拒绝", () => {
    const old = validateBackup({ sessions: [session([set(20, 10)])] });
    expect(old.ok).toBe(true);
    const good = validateBackup({ sessions: [session([set(20, 10, 6)])] });
    expect(good.ok && good.state.sessions[0].entries[0].sets[0].painLevel).toBe(6);
    const bad = validateBackup({ sessions: [session([set(20, 10, 99)])] });
    expect(bad.ok).toBe(false);
  });
});

describe("目标入模", () => {
  it("显式目标优先于目标体重推断", () => {
    const s = stateWith(60, 70, "lose"); // 目标体重更重，但显式减脂
    expect(resolveGoal(s)).toBe("lose");
    expect(kcalDirection(s)).toBe("cut");
    expect(effectiveKcalTarget(s)).toBeLessThan(60 * 33);
  });
  it("无显式目标回退推断，旧用户不崩", () => {
    expect(resolveGoal(stateWith(55.2, 65.2))).toBe("gain");
    expect(resolveGoal(stateWith(70, 60))).toBe("lose");
    expect(resolveGoal(stateWith(60, 60.3))).toBe("maintain");
    expect(inferredGoal(stateWith(0, 65))).toBeNull();
    expect(resolveGoal(stateWith(0, 65, "gain"))).toBe("gain");
  });
  it("备份 goal 兼容：旧无字段可导，坏值拒绝", () => {
    const old = validateBackup({ settings: { targetWeight: 65 } });
    expect(old.ok).toBe(true);
    const good = validateBackup({ settings: { goal: "lose" } });
    expect(good.ok && good.state.settings.goal).toBe("lose");
    const bad = validateBackup({ settings: { goal: "bulk" } });
    expect(bad.ok).toBe(false);
  });
});
