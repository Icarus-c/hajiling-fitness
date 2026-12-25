import { describe, expect, it } from "vitest";
import {
  applyToggleSet, buildActiveWorkout, collectPRs, doneSetCount,
  firstUndoneWorkSet, incompleteEntries, insertAddedSet, makeAddedSet,
  moveEntryToEnd, nextUntrainedIndex, sessionFromActive, trainedExerciseNames,
} from "../src/core/workoutMachine";
import type { Routine } from "../src/core/types";

const routine: Routine = {
  id: "r1", name: "全身 A", weekday: 1, letter: "A",
  exercises: [
    {
      exId: "squat", name: "杠铃深蹲", sets: 3, reps: 8, repsMin: 6, repsMax: 10,
      inc: 2.5, startWeight: 40, note: "",
    },
    {
      exId: "bench", name: "杠铃卧推", sets: 2, reps: 8, repsMin: 6, repsMax: 10,
      inc: 2.5, startWeight: 30, note: "", supersetWith: true,
    },
    {
      exId: "row", name: "杠铃划船", sets: 2, reps: 10, repsMin: 8, repsMax: 12,
      inc: 2.5, startWeight: 30, note: "",
    },
  ],
};

const build = () => buildActiveWorkout(routine, [], 55.2, "2026-12-26", 1000);

describe("buildActiveWorkout", () => {
  it("按计划建账：建议预填、组数、超级组标记保留", () => {
    const a = build();
    expect(a.routineId).toBe("r1");
    expect(a.entries).toHaveLength(3);
    expect(a.entries[0].sets).toHaveLength(3);
    expect(a.entries[0].sets[0]).toMatchObject({
      weight: 40, reps: 8, rir: 3, warmup: false, done: false, pr: null,
    });
    expect(a.entries[1].supersetWith).toBe(true);
    expect(a.entries[2].supersetWith).toBeUndefined();
  });

  it("末尾动作的孤儿超级组标记被清掉", () => {
    const r: Routine = {
      ...routine,
      exercises: routine.exercises.map((e, i) =>
        i === 2 ? { ...e, supersetWith: true } : e),
    };
    const a = buildActiveWorkout(r, [], 0, "2026-12-26", 1);
    expect(a.entries[2].supersetWith).toBeUndefined();
  });
});

describe("applyToggleSet", () => {
  it("打卡后后续预填组带入实际值；全打完给动作完成提示", () => {
    const a = build();
    a.entries[0].sets[0].weight = 42.5;
    a.entries[0].sets[0].reps = 9;
    const out = applyToggleSet(a, [routine], [], 0, 0);
    expect(out.nowDone).toBe(true);
    expect(a.entries[0].sets[1].weight).toBe(42.5);
    expect(a.entries[0].sets[1].reps).toBe(9);
    expect(out.exerciseDoneMsg).toBeNull();
    applyToggleSet(a, [routine], [], 0, 1);
    const last = applyToggleSet(a, [routine], [], 0, 2);
    expect(last.exerciseDoneMsg).toContain("杠铃深蹲");
  });

  it("取消打卡清 PR", () => {
    const a = build();
    a.entries[0].sets[0].done = true;
    a.entries[0].sets[0].pr = { type: "重量", value: "40kg" };
    const out = applyToggleSet(a, [routine], [], 0, 0);
    expect(out.nowDone).toBe(false);
    expect(a.entries[0].sets[0].pr).toBeNull();
  });

  it("热身组打卡不触发动作完成提示", () => {
    const a = build();
    insertAddedSet(a.entries[0], true);
    a.entries[0].sets.forEach((s, i) => { if (i > 0) s.done = true; });
    const out = applyToggleSet(a, [routine], [], 0, 0);
    expect(out.exerciseDoneMsg).toBeNull();
  });
});

describe("加组", () => {
  it("热身组半重取整到 0.5、8 次；正式组按建议", () => {
    const a = build();
    expect(makeAddedSet(a.entries[0], true)).toMatchObject({
      weight: 20, reps: 8, rir: 5, warmup: true,
    });
    expect(makeAddedSet(a.entries[0], false)).toMatchObject({
      weight: 40, reps: 8, rir: 3, warmup: false,
    });
  });

  it("热身组插到正式组前，正式组追加末尾", () => {
    const a = build();
    insertAddedSet(a.entries[0], true);
    expect(a.entries[0].sets[0].warmup).toBe(true);
    expect(a.entries[0].sets).toHaveLength(4);
    insertAddedSet(a.entries[0], false);
    expect(a.entries[0].sets[4].warmup).toBe(false);
  });
});

describe("推进与重排", () => {
  it("nextUntrainedIndex 跳过已打满动作", () => {
    const a = build();
    a.entries[1].sets.forEach((s) => { s.done = true; });
    expect(nextUntrainedIndex(a.entries, 0)).toBe(2);
    a.entries[2].sets.forEach((s) => { s.done = true; });
    expect(nextUntrainedIndex(a.entries, 0)).toBe(-1);
  });

  it("moveEntryToEnd 挪到最后且清失效超级组", () => {
    const a = build();
    const moved = moveEntryToEnd(a.entries, 1);
    expect(moved.map((e) => e.name)).toEqual(["杠铃深蹲", "杠铃划船", "杠铃卧推"]);
    // 卧推挪到末尾，原超级组标记失效
    expect(moved[2].supersetWith).toBeUndefined();
    // 原数组不变
    expect(a.entries[1].name).toBe("杠铃卧推");
  });

  it("firstUndoneWorkSet 跳过热身与已打卡", () => {
    const a = build();
    insertAddedSet(a.entries[0], true);
    a.entries[0].sets[1].done = true;
    expect(firstUndoneWorkSet(a.entries[0])).toBe(2);
    a.entries[0].sets.forEach((s) => { s.done = true; });
    expect(firstUndoneWorkSet(a.entries[0])).toBe(-1);
  });
});

describe("结束检查与记账", () => {
  it("incompleteEntries 只列没打满的", () => {
    const a = build();
    a.entries[0].sets.forEach((s) => { s.done = true; });
    a.entries[1].sets[0].done = true;
    expect(incompleteEntries(a)).toEqual([
      { i: 1, name: "杠铃卧推", dw: 1, total: 2 },
      { i: 2, name: "杠铃划船", dw: 0, total: 2 },
    ]);
  });

  it("doneSetCount / collectPRs / trainedExerciseNames", () => {
    const a = build();
    insertAddedSet(a.entries[0], true);
    a.entries[0].sets[0].done = true; // 热身
    a.entries[0].sets[1].done = true;
    a.entries[0].sets[1].pr = { type: "重量", value: "40kg" };
    expect(doneSetCount(a)).toBe(2);
    expect(collectPRs(a)).toEqual(["杠铃深蹲 重量 40kg"]);
    expect(trainedExerciseNames(a)).toEqual(["杠铃深蹲"]);
  });

  it("sessionFromActive 只留账本字段、保留超级组标记", () => {
    const a = build();
    const s = sessionFromActive(a, 99);
    expect(s).toMatchObject({ id: 99, date: "2026-12-26", name: "全身 A", routineId: "r1" });
    expect(s.entries[1].supersetWith).toBe(true);
    expect(s.entries[0]).not.toHaveProperty("suggestion");
    expect(s.entries[0]).not.toHaveProperty("note");
  });
});
