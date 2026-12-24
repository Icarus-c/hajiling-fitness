import { describe, expect, it } from "vitest";
import {
  doneCounts, muscleOfExercise, muscleRows, plannedCounts, weekRange,
} from "../src/core/muscle";
import type { Routine, Session } from "../src/core/types";

describe("动作→肌群映射", () => {
  it("模板库与常见动作", () => {
    expect(muscleOfExercise("杠铃卧推")).toBe("chest");
    expect(muscleOfExercise("上斜杠铃卧推")).toBe("chest");
    expect(muscleOfExercise("绳索夹胸")).toBe("chest");
    expect(muscleOfExercise("高位下拉")).toBe("back");
    expect(muscleOfExercise("杠铃划船")).toBe("back");
    expect(muscleOfExercise("直臂下压")).toBe("back");
    expect(muscleOfExercise("哑铃站姿推举")).toBe("frontDelt");
    expect(muscleOfExercise("器械推肩")).toBe("frontDelt");
    expect(muscleOfExercise("哑铃侧平举")).toBe("sideDelt");
    expect(muscleOfExercise("面拉")).toBe("rearDelt");
    expect(muscleOfExercise("杠铃弯举")).toBe("biceps");
    expect(muscleOfExercise("绳索下压")).toBe("triceps");
    expect(muscleOfExercise("双杠臂屈伸")).toBe("triceps");
    expect(muscleOfExercise("杠铃深蹲")).toBe("quads");
    expect(muscleOfExercise("腿举机")).toBe("quads");
    expect(muscleOfExercise("器械腿屈伸")).toBe("quads");
    expect(muscleOfExercise("器械腿弯举")).toBe("hamstrings");
    expect(muscleOfExercise("罗马尼亚硬拉")).toBe("hamstrings");
    expect(muscleOfExercise("臀推")).toBe("glutes");
    expect(muscleOfExercise("站姿提踵")).toBe("calves");
    expect(muscleOfExercise("绳索卷腹")).toBe("abs");
    expect(muscleOfExercise("悬垂举腿")).toBe("abs");
    expect(muscleOfExercise("平板支撑")).toBe("abs");
    expect(muscleOfExercise("腕弯举")).toBe("forearms");
  });
  it("未知动作归其他，不丢", () => {
    expect(muscleOfExercise("神秘动作X")).toBe("other");
    expect(muscleOfExercise("")).toBe("other");
  });
});

describe("周范围（周一起）", () => {
  it("2026-12-25 周五：本周 12-21~12-27，上周 12-14~12-20", () => {
    const fri = new Date(2026, 11, 25);
    expect(weekRange(0, fri)).toEqual({ start: "2026-12-21", end: "2026-12-27" });
    expect(weekRange(-1, fri)).toEqual({ start: "2026-12-14", end: "2026-12-20" });
  });
  it("周一当天与跨年", () => {
    expect(weekRange(0, new Date(2026, 11, 21)).start).toBe("2026-12-21");
    expect(weekRange(0, new Date(2027, 0, 1))).toEqual({ start: "2026-12-28", end: "2027-01-03" });
  });
});

const session = (date: string, name: string, sets: [boolean, boolean][]): Session => ({
  id: 1, date, name: "A", routineId: "a",
  entries: [{ exId: "1", name, sets: sets.map(([done, warmup]) => ({ weight: 20, reps: 8, rir: 2, warmup, done, pr: null })) }],
});

describe("已完成组数统计", () => {
  it("只数本周 done 非热身组", () => {
    const range = { start: "2026-12-21", end: "2026-12-27" };
    const counts = doneCounts([
      session("2026-12-21", "杠铃卧推", [[true, true], [true, false], [true, false], [false, false]]),
      session("2026-12-23", "杠铃深蹲", [[true, false], [true, false], [true, false]]),
      session("2026-12-20", "杠铃卧推", [[true, false], [true, false]]), // 上周不算
      session("2026-12-24", "神秘动作X", [[true, false]]),
    ], range);
    expect(counts.chest).toBe(2);
    expect(counts.quads).toBe(3);
    expect(counts.other).toBe(1);
    expect(counts.back).toBe(0);
  });
});

describe("已计划组数统计", () => {
  it("routines 全部训练日合计", () => {
    const routines: Routine[] = [
      { id: "a", name: "A", weekday: 1, letter: "A", exercises: [
        { exId: "1", name: "杠铃深蹲", sets: 3, reps: 8, repsMin: 6, repsMax: 10, inc: 2.5, startWeight: 20, note: "" },
        { exId: "2", name: "杠铃卧推", sets: 3, reps: 8, repsMin: 6, repsMax: 10, inc: 2.5, startWeight: 20, note: "" },
      ]},
      { id: "c", name: "C", weekday: 5, letter: "C", exercises: [
        { exId: "1", name: "杠铃深蹲", sets: 3, reps: 8, repsMin: 6, repsMax: 10, inc: 2.5, startWeight: 20, note: "" },
      ]},
    ];
    const counts = plannedCounts(routines);
    expect(counts.quads).toBe(6);
    expect(counts.chest).toBe(3);
  });
});

describe("列表行", () => {
  it("ratio 按目标下限封顶，其他为 0 时不出现", () => {
    const counts = plannedCounts([]);
    counts.chest = 15; // 下限 10 → ratio 1
    counts.back = 5; // 下限 10 → 0.5
    const rows = muscleRows(counts);
    expect(rows.find((r) => r.def.id === "chest")?.ratio).toBe(1);
    expect(rows.find((r) => r.def.id === "back")?.ratio).toBe(0.5);
    expect(rows.some((r) => r.def.id === "other")).toBe(false);
    counts.other = 2;
    expect(muscleRows(counts).at(-1)?.def.id).toBe("other");
  });
});
