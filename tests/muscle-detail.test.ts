import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  doneContributions, emptyCounts, heatLevel, muscleDetail,
  plannedContributions, weakMuscles, weekComparison,
} from "../src/core/muscle";
import type { Routine, Session } from "../src/core/types";

const session = (
  date: string,
  entries: [string, [boolean, boolean][]][],
): Session => ({
  id: 1, date, name: "A", routineId: "a",
  entries: entries.map(([name, sets], i) => ({
    exId: String(i), name,
    sets: sets.map(([done, warmup]) => ({ weight: 20, reps: 8, rir: 2, warmup, done, pr: null })),
  })),
});
const done = (n: number): [boolean, boolean][] =>
  Array.from({ length: n }, () => [true, false] as [boolean, boolean]);

describe("朱砂色阶 heatLevel", () => {
  it("按占目标下限比例分五档，边界含下限", () => {
    expect(heatLevel(0, [10, 20])).toBe(0);
    expect(heatLevel(3, [10, 20])).toBe(1); // 30%
    expect(heatLevel(4, [10, 20])).toBe(2); // 40% 边界
    expect(heatLevel(6, [10, 20])).toBe(2);
    expect(heatLevel(7, [10, 20])).toBe(3); // 70% 边界
    expect(heatLevel(9, [10, 20])).toBe(3);
    expect(heatLevel(10, [10, 20])).toBe(4); // 达下限
    expect(heatLevel(25, [10, 20])).toBe(4); // 超上限仍最高档
  });
  it("无目标：有组数 2 档、无组数 0 档", () => {
    expect(heatLevel(0, null)).toBe(0);
    expect(heatLevel(5, null)).toBe(2);
  });
});

describe("肌群详情 muscleDetail", () => {
  it("未达下限：gap 为差额，delta 为本周减上周", () => {
    const d = muscleDetail("chest", 6, 6, 9);
    expect(d.def.name).toBe("胸部");
    expect(d.gap).toBe(4);
    expect(d.status).toBe("below");
    expect(d.delta).toBe(-3);
  });
  it("在范围内 / 超上限 / 无目标", () => {
    expect(muscleDetail("chest", 10, 10, 10).status).toBe("in");
    expect(muscleDetail("chest", 20, 20, 10).status).toBe("in");
    expect(muscleDetail("chest", 21, 21, 10).status).toBe("above");
    expect(muscleDetail("chest", 21, 21, 10).gap).toBe(0);
    const other = muscleDetail("other", 3, 3, 1);
    expect(other.status).toBe("none");
    expect(other.gap).toBe(0);
    expect(other.delta).toBe(2);
  });
  it("当前口径与周对比可不同（计划口径看详情）", () => {
    const d = muscleDetail("back", 12, 4, 8); // 计划 12 组，本周只完成 4
    expect(d.count).toBe(12);
    expect(d.status).toBe("in");
    expect(d.thisWeek).toBe(4);
    expect(d.delta).toBe(-4);
  });
});

describe("贡献动作排行", () => {
  const range = { start: "2026-12-21", end: "2026-12-27" };
  it("已完成：同名跨日合并，只数 done 非热身，只算本肌群与本周期内", () => {
    const rows = doneContributions([
      session("2026-12-21", [["杠铃卧推", [[true, true], ...done(3)]], ["杠铃深蹲", done(3)]]),
      session("2026-12-24", [["杠铃卧推", done(2)], ["上斜杠铃卧推", done(3)], ["绳索夹胸", [[false, false]]]]),
      session("2026-12-20", [["杠铃卧推", done(4)]]), // 上周不算
    ], range, "chest");
    expect(rows).toEqual([
      { name: "杠铃卧推", sets: 5 },
      { name: "上斜杠铃卧推", sets: 3 },
    ]);
  });
  it("已完成：无记录为空数组；组数相同按名称稳定排序", () => {
    expect(doneContributions([], range, "calves")).toEqual([]);
    const rows = doneContributions([
      session("2026-12-22", [["绳索夹胸", done(2)], ["杠铃卧推", done(2)]]),
    ], range, "chest");
    expect(rows.map((r) => r.sets)).toEqual([2, 2]);
    expect(rows.map((r) => r.name)).toEqual([...rows.map((r) => r.name)].sort());
  });
  it("计划：跨训练日同名合并，只算本肌群，sets<=0 不计", () => {
    const routines: Routine[] = [
      { id: "a", name: "A", weekday: 1, letter: "A", exercises: [
        { exId: "1", name: "杠铃深蹲", sets: 3, reps: 8, repsMin: 6, repsMax: 10, inc: 2.5, startWeight: 20, note: "" },
        { exId: "2", name: "杠铃卧推", sets: 3, reps: 8, repsMin: 6, repsMax: 10, inc: 2.5, startWeight: 20, note: "" },
      ]},
      { id: "c", name: "C", weekday: 5, letter: "C", exercises: [
        { exId: "1", name: "杠铃深蹲", sets: 3, reps: 8, repsMin: 6, repsMax: 10, inc: 2.5, startWeight: 20, note: "" },
        { exId: "3", name: "器械腿屈伸", sets: 2, reps: 12, repsMin: 10, repsMax: 15, inc: 5, startWeight: 20, note: "" },
        { exId: "4", name: "哈克深蹲", sets: 0, reps: 8, repsMin: 6, repsMax: 10, inc: 2.5, startWeight: 20, note: "" },
      ]},
    ];
    expect(plannedContributions(routines, "quads")).toEqual([
      { name: "杠铃深蹲", sets: 6 },
      { name: "器械腿屈伸", sets: 2 },
    ]);
    expect(plannedContributions(routines, "calves")).toEqual([]);
  });
});

describe("本周 vs 上周 weekComparison", () => {
  it("差值正确，涨最多排前，差值相同按肌群顺序", () => {
    const thisWeek = emptyCounts();
    const lastWeek = emptyCounts();
    thisWeek.chest = 12; lastWeek.chest = 8; // +4
    thisWeek.back = 6; lastWeek.back = 10; // -4
    thisWeek.quads = 9; lastWeek.quads = 9; // 0
    thisWeek.biceps = 8; lastWeek.biceps = 4; // +4，与胸同差值，胸在前
    const rows = weekComparison(thisWeek, lastWeek);
    expect(rows[0]).toMatchObject({ def: { id: "chest" }, thisWeek: 12, lastWeek: 8, delta: 4 });
    expect(rows[1]).toMatchObject({ def: { id: "biceps" }, delta: 4 });
    expect(rows.at(-1)).toMatchObject({ def: { id: "back" }, delta: -4 });
    expect(rows.find((r) => r.def.id === "quads")?.delta).toBe(0);
    expect(rows).toHaveLength(14); // 其他两周都为 0，不出现
  });
  it("其他任一周有组数才出现", () => {
    const thisWeek = emptyCounts();
    const lastWeek = emptyCounts();
    lastWeek.other = 2;
    const rows = weekComparison(thisWeek, lastWeek);
    expect(rows).toHaveLength(15);
    expect(rows.find((r) => r.def.id === "other")?.delta).toBe(-2);
  });
});

describe("弱项提示 weakMuscles", () => {
  it("只列低于下限者，按缺口从大到小，带建议方向", () => {
    const counts = emptyCounts();
    counts.chest = 2; // 下限 10，差 8
    counts.back = 10; // 达标，不列
    counts.quads = 8; // 达标，不列
    counts.calves = 0; // 下限 6，差 6
    counts.other = 0; // 无目标，不列
    const weak = weakMuscles(counts);
    expect(weak[0]).toMatchObject({ def: { id: "chest" }, count: 2, gap: 8 });
    expect(weak[0].suggestion).toContain("卧推");
    expect(weak.some((w) => w.def.id === "back")).toBe(false);
    expect(weak.some((w) => w.def.id === "other")).toBe(false);
    const gaps = weak.map((w) => w.gap);
    expect(gaps).toEqual([...gaps].sort((a, b) => b - a));
    expect(weak.every((w) => w.suggestion.length > 0)).toBe(true);
  });
  it("缺口相同时完成比例低的在前；全部达标为空", () => {
    const counts = emptyCounts();
    // 全部先填到达标，再挖两个同缺口：胸 6/10 差 4（60%），小腿 2/6 差 4（33%）
    for (const id of Object.keys(counts) as (keyof typeof counts)[]) counts[id] = 20;
    counts.chest = 6;
    counts.calves = 2;
    counts.other = 0;
    expect(weakMuscles(counts).map((w) => w.def.id)).toEqual(["calves", "chest"]);

    const full = emptyCounts();
    for (const id of Object.keys(full) as (keyof typeof full)[]) full[id] = 20;
    full.other = 0;
    expect(weakMuscles(full)).toEqual([]);
  });
});

describe("肌肉页窄屏排版（真机截图回归）", () => {
  const read = (path: string) =>
    readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

  it("恢复状态等中文详情值不吃 mono 字距、不 nowrap 溢出", () => {
    const css = read("src/styles/10-muscle-detail.css");
    expect(css).toContain("grid-template-columns:repeat(2,minmax(0,1fr))");
    expect(css).toMatch(/\.mdstat b\{[^}]*letter-spacing:0/);
    expect(css).toMatch(/\.mdstat b\{[^}]*overflow-wrap:anywhere/);
    expect(css).not.toMatch(/\.mdstat b\{[^}]*white-space:nowrap/);
    expect(css).toMatch(/\.mdweakgap\{[^}]*letter-spacing:0/);
  });

  it("每肌群组数区间不折行（0 / 10-20 不拆第二行）", () => {
    const css = read("src/styles/08-appendix.css");
    expect(css).toMatch(/\.musclecount\{[^}]*letter-spacing:0/);
    expect(css).toMatch(/\.musclecount\{[^}]*white-space:nowrap/);
    expect(css).toMatch(/\.musclebar\{[^}]*min-width:36px/);
  });
});
