import { describe, expect, it } from "vitest";
import {
  detectPR, epley1RM, isTrainingDay, nextRoutine, plateCalc, suggest,
} from "../src/core/logic";
import { SEED_ROUTINES } from "../src/core/seed";
import type { Session, SetEntry } from "../src/core/types";

const squat = SEED_ROUTINES[0].exercises[0]; // 杠铃深蹲 3组 6-10次 inc2.5 起始20

function set(weight: number, reps: number, extra: Partial<SetEntry> = {}): SetEntry {
  return { weight, reps, rir: 3, warmup: false, done: true, pr: null, ...extra };
}

function session(date: string, sets: SetEntry[]): Session {
  return {
    id: 1, date, name: "全身 A", routineId: SEED_ROUTINES[0].id,
    entries: [{ exId: squat.exId, name: squat.name, sets }],
  };
}

describe("epley1RM", () => {
  it("20kg×9 ≈ 26kg", () => {
    expect(epley1RM(20, 9)).toBe(26);
  });
  it("零值返回 0", () => {
    expect(epley1RM(0, 10)).toBe(0);
    expect(epley1RM(60, 0)).toBe(0);
  });
});

describe("plateCalc", () => {
  it("60kg 空杆20 → 每边 20", () => {
    const r = plateCalc(60, 20);
    expect(r.perSide).toEqual([20]);
    expect(r.achievable).toBe(60);
    expect(r.remainder).toBe(0);
  });
  it("凑不齐时明说实际总重", () => {
    const r = plateCalc(61, 20);
    expect(r.achievable).toBeLessThan(61);
    expect(r.remainder).toBeGreaterThan(0);
  });
  it("目标低于空杆", () => {
    const r = plateCalc(15, 20);
    expect(r.perSide).toEqual([]);
    expect(r.achievable).toBe(20);
  });
});

describe("suggest 双重递进", () => {
  it("首次：起始重量 + 理由", () => {
    const s = suggest(squat, [], 55.2);
    expect(s.kind).toBe("first");
    expect(s.weight).toBe(20);
    expect(s.reason).toContain("按计划起始重量");
    expect(s.reason).not.toContain("按你");
  });

  it("全满上限 → 加重，次数回下限", () => {
    const s = suggest(squat, [session("2027-01-04", [set(20, 10), set(20, 10), set(20, 10)])], 55.2);
    expect(s.kind).toBe("add");
    expect(s.weight).toBe(22.5);
    expect(s.reps).toBe(6);
  });

  it("达下限未全满 → 重量不变，次数+1", () => {
    const s = suggest(squat, [session("2027-01-04", [set(20, 9), set(20, 8), set(20, 8)])], 55.2);
    expect(s.kind).toBe("reps");
    expect(s.weight).toBe(20);
    expect(s.reps).toBe(9);
  });

  it("一组没到下限 → 不加重量，先做满下限", () => {
    const s = suggest(squat, [session("2027-01-04", [set(20, 8), set(20, 7), set(20, 5)])], 55.2);
    expect(s.kind).toBe("hold");
    expect(s.weight).toBe(20);
    expect(s.reps).toBe(6);
  });

  it("连续两次没到下限 → 减载约10%", () => {
    const s = suggest(squat, [
      session("2027-01-08", [set(30, 6), set(30, 5), set(30, 5)]),
      session("2027-01-04", [set(30, 6), set(30, 6), set(30, 5)]),
    ], 56);
    expect(s.kind).toBe("deload");
    expect(s.weight).toBe(27.5); // 30*0.9=27 → 按2.5取整 27.5
  });

  it("热身组不计入递进", () => {
    const s = suggest(squat, [
      session("2027-01-04", [
        set(10, 8, { warmup: true }),
        set(20, 10), set(20, 10), set(20, 10),
      ]),
    ], 55.2);
    expect(s.kind).toBe("add");
  });
});

describe("detectPR", () => {
  const hist = [session("2027-01-04", [set(20, 10), set(20, 10), set(20, 10)])];
  it("重量 PR", () => {
    expect(detectPR(squat, set(22.5, 6), hist)).toEqual({ type: "重量 PR", value: "22.5kg" });
  });
  it("无历史不判 PR", () => {
    expect(detectPR(squat, set(20, 10), [])).toBeNull();
  });
  it("热身组不判 PR", () => {
    expect(detectPR(squat, set(30, 5, { warmup: true }), hist)).toBeNull();
  });
  it("没超过不判 PR", () => {
    expect(detectPR(squat, set(20, 8), hist)).toBeNull();
  });
});

describe("nextRoutine / isTrainingDay", () => {
  it("周四 → 下一次周五全身C", () => {
    const thu = new Date(2026, 11, 24); // 2026-12-24 周四
    expect(isTrainingDay(SEED_ROUTINES, thu)).toBe(false);
    expect(nextRoutine(SEED_ROUTINES, thu)?.letter).toBe("C");
  });
  it("周一 → 全身A 且是训练日", () => {
    const mon = new Date(2026, 11, 21); // 2026-12-21 周一
    expect(isTrainingDay(SEED_ROUTINES, mon)).toBe(true);
    expect(nextRoutine(SEED_ROUTINES, mon)?.letter).toBe("A");
  });
  it("周六 → 下周一全身A", () => {
    const sat = new Date(2026, 11, 26);
    expect(nextRoutine(SEED_ROUTINES, sat)?.letter).toBe("A");
  });
});
