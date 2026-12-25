import { describe, expect, it } from "vitest";
import { suggest } from "../src/core/logic";
import { coachReport } from "../src/core/coach";
import { backupReminder, daysBetween } from "../src/core/backupReminder";
import { SEED_ROUTINES, seedState } from "../src/core/seed";
import type { AppState, Session, SetEntry } from "../src/core/types";

const squat = SEED_ROUTINES[0].exercises[0]; // 6-10 次 inc2.5

function set(weight: number, reps: number, rir: number): SetEntry {
  return { weight, reps, rir, warmup: false, done: true, pr: null };
}
function session(date: string, sets: SetEntry[]): Session {
  return {
    id: 1, date, name: "全身 A", routineId: SEED_ROUTINES[0].id,
    entries: [{ exId: squat.exId, name: squat.name, sets }],
  };
}

describe("RIR 接入双重递进", () => {
  it("全满 + RIR≥2 → 加重，理由带 RIR", () => {
    const s = suggest(squat, [session("2027-01-04", [set(20, 10, 3), set(20, 10, 2), set(20, 10, 2)])], 55.2);
    expect(s.kind).toBe("add");
    expect(s.weight).toBe(22.5);
    expect(s.reason).toContain("RIR 2");
  });
  it("全满 + RIR 1 → 不加重稳住", () => {
    const s = suggest(squat, [session("2027-01-04", [set(20, 10, 2), set(20, 10, 1), set(20, 10, 1)])], 55.2);
    expect(s.kind).toBe("hold");
    expect(s.weight).toBe(20);
    expect(s.reps).toBe(10);
    expect(s.reason).toContain("RIR 1");
  });
  it("全满 + RIR 0 力竭 → 退一档不加重", () => {
    const s = suggest(squat, [session("2027-01-04", [set(20, 10, 1), set(20, 10, 0), set(20, 10, 0)])], 55.2);
    expect(s.weight).toBe(17.5);
    expect(s.reason).toContain("力竭");
  });
  it("达下限未全满 + RIR 0 → 次数也不推", () => {
    const s = suggest(squat, [session("2027-01-04", [set(20, 8, 1), set(20, 8, 0), set(20, 7, 0)])], 55.2);
    expect(s.kind).toBe("hold");
    expect(s.weight).toBe(20);
    expect(s.reps).toBe(7);
  });
  it("达下限未全满 + RIR 1 → 只推次数", () => {
    const s = suggest(squat, [session("2027-01-04", [set(20, 9, 2), set(20, 8, 1), set(20, 8, 1)])], 55.2);
    expect(s.kind).toBe("reps");
    expect(s.weight).toBe(20);
    expect(s.reps).toBe(9);
    expect(s.reason).toContain("不加重");
  });
});

function stateWith(target: number, weights: [string, number][]): AppState {
  const s = seedState();
  s.routines = JSON.parse(JSON.stringify(SEED_ROUTINES)) as AppState["routines"];
  s.settings = { heightCm: 180, targetWeight: target, proteinTarget: 105, restSec: 150 };
  s.weighIns = weights.map(([date, weight], i) => ({ id: i + 1, date, weight }));
  s.food = [{ id: 1, date: "2027-01-05", name: "面", protein: 50 }];
  return s;
}
const NOW = new Date(2027, 0, 6, 20, 0); // 本周一 2027-01-04

describe("教练认方向", () => {
  it("减脂：体重没降不劝加餐，劝做实缺口", () => {
    const s = stateWith(70, [["2026-12-29", 80], ["2027-01-05", 80.2]]);
    const r = coachReport(s, NOW);
    expect(r.review.direction).toBe("cut");
    const text = r.advice.join("");
    expect(text).toContain("缺口");
    expect(text).not.toContain("再加一餐");
    expect(text).not.toContain("一盒牛奶");
  });
  it("减脂：降太快劝收小缺口保肌肉", () => {
    const s = stateWith(70, [["2026-12-29", 80], ["2027-01-05", 78.9]]);
    expect(coachReport(s, NOW).advice.join("")).toContain("太快");
  });
  it("增肌：没涨劝加餐", () => {
    const s = stateWith(65.2, [["2026-12-29", 55.2], ["2027-01-05", 55.2]]);
    const r = coachReport(s, NOW);
    expect(r.review.direction).toBe("gain");
    expect(r.advice.join("")).toContain("再加一餐");
  });
  it("维持：周均稳住说吃平", () => {
    const s = stateWith(60, [["2026-12-29", 60], ["2027-01-05", 60.1]]);
    const r = coachReport(s, NOW);
    expect(r.review.direction).toBe("maintain");
    expect(r.advice.join("")).toContain("维持");
  });
});

describe("备份提醒", () => {
  const base = () => {
    const s = seedState();
    s.weighIns = [{ id: 1, date: "2026-12-01", weight: 55.2 }];
    return s;
  };
  it("从未导出且记录超 30 天 → 提醒", () => {
    const r = backupReminder(base(), { lastBackupExportAt: "", backupSnoozeUntil: "" }, "2027-01-15");
    expect(r.show).toBe(true);
    expect(r.never).toBe(true);
    expect(r.days).toBe(45);
  });
  it("记录未超 30 天不提醒；无数据不提醒", () => {
    expect(backupReminder(base(), { lastBackupExportAt: "", backupSnoozeUntil: "" }, "2026-12-20").show).toBe(false);
    expect(backupReminder(seedState(), { lastBackupExportAt: "", backupSnoozeUntil: "" }, "2027-06-01").show).toBe(false);
  });
  it("导出后 30 天内清零，超 30 天再提醒", () => {
    const p = { lastBackupExportAt: "2027-01-01", backupSnoozeUntil: "" };
    expect(backupReminder(base(), p, "2027-01-31").show).toBe(false);
    expect(backupReminder(base(), p, "2027-02-01").show).toBe(true);
  });
  it("snooze 7 天内不提醒，到期恢复", () => {
    const p = { lastBackupExportAt: "2026-12-01", backupSnoozeUntil: "2027-01-22" };
    expect(backupReminder(base(), p, "2027-01-15").show).toBe(false);
    expect(backupReminder(base(), p, "2027-01-22").show).toBe(true);
  });
  it("坏日期回退不崩", () => {
    expect(daysBetween("2027-02-30", "2027-03-01")).toBeNull();
    expect(backupReminder(base(), { lastBackupExportAt: "x", backupSnoozeUntil: "y" }, "2027-01-15").show).toBe(true);
  });
});
