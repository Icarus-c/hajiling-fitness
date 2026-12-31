import { describe, expect, it } from "vitest";
import {
  bilibiliSearchUrl, EXERCISE_CATALOG, catalogByName, catalogToExerciseDef,
  filterCatalog, MOVEMENT_PATTERNS, PATTERN_LABELS,
} from "../src/core/exercises";
import { MUSCLE_BY_ID, muscleOfExercise } from "../src/core/muscle";
import { parseOpenGym, toOpenGymPlan } from "../src/core/opengym";
import { parsePlanImport } from "../src/core/planImport";
import {
  exerciseProgress, frequencyHeatmap, prList, statsOverview,
  trainedExerciseNames, weeklyVolume,
} from "../src/core/stats";
import {
  decideAfterSet, sanitizeSupersets, supersetLabel, supersetRole, toggleSuperset,
} from "../src/core/superset";
import type { AppState, ExerciseDef, Session } from "../src/core/types";

describe("动作库目录", () => {
  it("至少 60 个动作，名称不重复", () => {
    expect(EXERCISE_CATALOG.length).toBeGreaterThanOrEqual(60);
    expect(new Set(EXERCISE_CATALOG.map((e) => e.name)).size).toBe(EXERCISE_CATALOG.length);
  });
  it("肌群合法且与 muscleOfExercise 映射一致", () => {
    for (const e of EXERCISE_CATALOG) {
      expect(MUSCLE_BY_ID[e.muscle], e.name).toBeTruthy();
      expect(e.muscle, e.name).not.toBe("other");
      expect(muscleOfExercise(e.name), e.name).toBe(e.muscle);
    }
  });
  it("每个肌群都有动作，替代动作都在目录内", () => {
    for (const id of Object.keys(MUSCLE_BY_ID)) {
      if (id === "other") continue;
      expect(EXERCISE_CATALOG.some((e) => e.muscle === id), id).toBe(true);
    }
    for (const e of EXERCISE_CATALOG) {
      expect(e.cue.length, e.name).toBeGreaterThan(4);
      expect(e.mistake.length, e.name).toBeGreaterThan(4);
      for (const alt of e.alternatives) expect(catalogByName(alt), alt).toBeTruthy();
    }
  });
  it("筛选与搜索", () => {
    const name = (id: keyof typeof MUSCLE_BY_ID) => MUSCLE_BY_ID[id].name;
    expect(filterCatalog("chest", "", name).every((e) => e.muscle === "chest")).toBe(true);
    expect(filterCatalog("all", "深蹲", name).map((e) => e.name)).toContain("杠铃深蹲");
    expect(filterCatalog("all", "绳索", name).length).toBeGreaterThan(3);
    expect(filterCatalog("back", "深蹲", name)).toHaveLength(0);
  });
  it("每个动作都有合法演示模式，且模式都有中文名", () => {
    for (const e of EXERCISE_CATALOG) {
      expect(MOVEMENT_PATTERNS, e.name).toContain(e.pattern);
    }
    for (const p of MOVEMENT_PATTERNS) {
      expect(PATTERN_LABELS[p].length, p).toBeGreaterThan(1);
      expect(
        EXERCISE_CATALOG.some((e) => e.pattern === p), p,
      ).toBe(true);
    }
    expect(catalogByName("杠铃深蹲")!.pattern).toBe("squat");
    expect(catalogByName("罗马尼亚硬拉")!.pattern).toBe("hinge");
    expect(catalogByName("臀推")!.pattern).toBe("hipthrust");
    expect(catalogByName("臀桥")!.pattern).toBe("glutebridge");
    expect(catalogByName("俯卧撑")!.pattern).toBe("pushup");
    expect(catalogByName("引体向上")!.pattern).toBe("pullup");
    expect(catalogByName("双杠臂屈伸")!.pattern).toBe("dip");
    expect(catalogByName("器械腿弯举")!.pattern).toBe("legcurl");
    expect(catalogByName("坐姿腿弯举")!.pattern).toBe("legcurlseated");
    expect(catalogByName("反向飞鸟")!.pattern).toBe("revflymachine");
    expect(catalogByName("面拉")!.pattern).toBe("facepull");
    expect(catalogByName("山羊挺身")!.pattern).toBe("hyperext");
    expect(catalogByName("绳索夹胸")!.pattern).toBe("cablefly");
    expect(catalogByName("农夫行走")!.pattern).toBe("carry");
    expect(catalogByName("高位下拉")!.pattern).toBe("pulldown");
    expect(catalogByName("哑铃飞鸟")!.pattern).toBe("fly");
  });
  it("B站教学搜索链接编码正确", () => {
    expect(bilibiliSearchUrl("杠铃深蹲")).toBe(
      "https://search.bilibili.com/all?keyword="
      + encodeURIComponent("杠铃深蹲 教学"),
    );
    expect(bilibiliSearchUrl("T杠划船")).toContain("T%E6%9D%A0");
    expect(bilibiliSearchUrl("a&b")).not.toContain("&b");
  });
  it("转计划动作定义字段完整", () => {
    const def = catalogToExerciseDef(catalogByName("杠铃深蹲")!);
    expect(def).toMatchObject({ name: "杠铃深蹲", sets: 3, repsMin: 6, repsMax: 10 });
    expect(def.exId).toBe("lib-杠铃深蹲");
  });
});

function ex(name: string, supersetWith = false): ExerciseDef {
  return {
    exId: name, name, sets: 3, reps: 10, repsMin: 8, repsMax: 12,
    inc: 2.5, startWeight: 20, note: "",
    ...(supersetWith ? { supersetWith: true } : {}),
  };
}
const entry = (supersetWith: boolean, doneCount: number, total = 3) => ({
  ...(supersetWith ? { supersetWith: true } : {}),
  sets: Array.from({ length: total }, (_, i) => ({ warmup: false, done: i < doneCount })),
});

describe("超级组逻辑", () => {
  it("角色与标记 A1/A2、B1/B2", () => {
    const list = [ex("a", true), ex("b"), ex("c"), ex("d", true), ex("e")];
    expect(supersetRole(list, 0)).toBe("first");
    expect(supersetRole(list, 1)).toBe("second");
    expect(supersetRole(list, 2)).toBeNull();
    expect(supersetLabel(list, 0)).toBe("超级组 A1");
    expect(supersetLabel(list, 1)).toBe("超级组 A2");
    expect(supersetLabel(list, 3)).toBe("超级组 B1");
    expect(supersetLabel(list, 4)).toBe("超级组 B2");
    expect(supersetLabel(list, 2)).toBeNull();
  });
  it("sanitize 去掉末尾与三连标记", () => {
    const list = [ex("a", true), ex("b", true), ex("c"), ex("d", true)];
    const out = sanitizeSupersets(list);
    expect(out.map((e) => !!e.supersetWith)).toEqual([true, false, false, false]);
  });
  it("toggle 绑定/解开，相邻已绑不许三连", () => {
    let list = [ex("a"), ex("b"), ex("c")];
    list = toggleSuperset(list, 0);
    expect(list[0].supersetWith).toBe(true);
    expect(toggleSuperset(list, 1)).toEqual(list); // b 已是 A2
    list = toggleSuperset(list, 0);
    expect(list[0].supersetWith).toBeUndefined();
    expect(toggleSuperset(list, 2)).toEqual(list); // 最后一个不能绑
  });
  it("打卡判定：A1 不休息切 A2，A2 休息切回 A1", () => {
    const entries = [entry(true, 1), entry(false, 0), entry(false, 0)];
    expect(decideAfterSet(entries, 0)).toEqual({ rest: false, nextIndex: 1 });
    const after = [entry(true, 1), entry(false, 1), entry(false, 0)];
    expect(decideAfterSet(after, 1)).toEqual({ rest: true, nextIndex: 0 });
    expect(decideAfterSet(after, 2)).toEqual({ rest: true, nextIndex: null });
  });
  it("搭档打完后照常休息不切换", () => {
    const entries = [entry(true, 2), entry(false, 3)];
    expect(decideAfterSet(entries, 0)).toEqual({ rest: true, nextIndex: null });
    const done2 = [entry(true, 3), entry(false, 2)];
    expect(decideAfterSet(done2, 1)).toEqual({ rest: true, nextIndex: null });
  });
});

describe("超级组导入导出不丢字段", () => {
  const state = {
    version: "0.3", settings: { heightCm: 180, targetWeight: 65.2, proteinTarget: 105, restSec: 150 },
    routines: [{
      id: "r1", name: "全身A", weekday: 1, letter: "A",
      exercises: [ex("杠铃深蹲"), ex("绳索下压", true), ex("杠铃弯举")],
    }],
    weighIns: [], sessions: [], food: [], active: null,
  } as AppState;
  it("openGym 导出再导入保留标记", () => {
    const parsed = parseOpenGym(toOpenGymPlan(state));
    expect(parsed.routines[0].exercises.map((e) => !!e.supersetWith))
      .toEqual([false, true, false]);
  });
  it("旧 openGym 文件无标记字段也能导入", () => {
    const parsed = parseOpenGym({
      week: { 1: ["r1"] },
      routines: [{ id: "r1", name: "A", ex: [{ id: "0043", sets: 3, reps: 8 }] }],
    });
    expect(parsed.routines[0].exercises[0].supersetWith).toBeUndefined();
  });
  it("简单计划格式 supersetWith 解析 + 非法清理", () => {
    const routines = parsePlanImport(JSON.stringify({
      routines: [{
        name: "全身A", weekday: 1,
        exercises: [
          { name: "绳索下压", sets: 2, reps: "10-15", supersetWith: true },
          { name: "杠铃弯举", sets: 2, reps: "8-12", supersetWith: true },
          { name: "哑铃侧平举", sets: 3, reps: "10-15", supersetWith: true },
        ],
      }],
    }));
    expect(routines[0].exercises.map((e) => !!e.supersetWith))
      .toEqual([true, false, false]);
  });
  it("完整备份 JSON 往返保留标记", () => {
    const back = JSON.parse(JSON.stringify(state)) as AppState;
    expect(back.routines[0].exercises[1].supersetWith).toBe(true);
  });
});

function session(date: string, entries: [string, [number, number][]][]): Session {
  return {
    id: Date.parse(date), date, name: "全身A", routineId: "r1",
    entries: entries.map(([name, sets]) => ({
      exId: name, name,
      sets: sets.map(([weight, reps]) => ({
        weight, reps, rir: 2, warmup: false, done: true, pr: null,
      })),
    })),
  };
}
// 2026-12-21 是周一；今天取 2026-12-25（周五）
const TODAY = new Date(2026, 11, 25);
const SESSIONS: Session[] = [
  session("2026-12-07", [["杠铃深蹲", [[40, 8], [40, 8]]]]),
  session("2026-12-14", [["杠铃深蹲", [[45, 8]]], ["杠铃卧推", [[30, 10]]]]),
  session("2026-12-21", [["杠铃深蹲", [[50, 6], [50, 6]]]]),
  session("2026-12-23", [["杠铃卧推", [[32.5, 8]]]]),
];

describe("数据分析统计", () => {
  it("总览：次数/组数/容量（热身与未打卡不计）", () => {
    const s = session("2026-12-24", [["杠铃深蹲", [[50, 5]]]]);
    s.entries[0].sets.push(
      { weight: 20, reps: 8, rir: 5, warmup: true, done: true, pr: null },
      { weight: 50, reps: 5, rir: 2, warmup: false, done: false, pr: null },
    );
    const o = statsOverview([...SESSIONS, s]);
    expect(o.sessions).toBe(5);
    expect(o.totalSets).toBe(2 + 2 + 2 + 1 + 1);
    expect(o.totalVolume).toBe(640 + 360 + 300 + 600 + 260 + 250);
    expect(o.firstDate).toBe("2026-12-07");
    expect(o.lastDate).toBe("2026-12-24");
    expect(statsOverview([])).toMatchObject({ sessions: 0, totalVolume: 0, firstDate: null });
  });
  it("周容量近12周，最后一周是本周", () => {
    const weeks = weeklyVolume(SESSIONS, 12, TODAY);
    expect(weeks).toHaveLength(12);
    expect(weeks[11].start).toBe("2026-12-21");
    expect(weeks[11].volume).toBe(600 + 260);
    expect(weeks[11].sessions).toBe(2);
    expect(weeks[10].volume).toBe(360 + 300);
    expect(weeks[0].volume).toBe(0);
  });
  it("动作名单与进步曲线", () => {
    expect(trainedExerciseNames(SESSIONS)).toEqual(["杠铃深蹲", "杠铃卧推"]);
    const pts = exerciseProgress(SESSIONS, "杠铃深蹲");
    expect(pts.map((p) => p.maxWeight)).toEqual([40, 45, 50]);
    expect(pts[2].volume).toBe(600);
    expect(pts[2].bestE1RM).toBe(60);
    expect(exerciseProgress(SESSIONS, "不存在")).toEqual([]);
  });
  it("频率热力 12列×7行，未来日期标记", () => {
    const cols = frequencyHeatmap(SESSIONS, 12, TODAY);
    expect(cols).toHaveLength(12);
    expect(cols.every((c) => c.length === 7)).toBe(true);
    const thisWeek = cols[11];
    expect(thisWeek[0]).toMatchObject({ date: "2026-12-21", count: 1, future: false });
    expect(thisWeek[2]).toMatchObject({ date: "2026-12-23", count: 1 });
    expect(thisWeek[4]).toMatchObject({ date: "2026-12-25", future: false });
    expect(thisWeek[5]).toMatchObject({ date: "2026-12-26", future: true });
  });
  it("PR 列表：最大重量与估算1RM及日期", () => {
    const prs = prList(SESSIONS);
    const squat = prs.find((p) => p.name === "杠铃深蹲")!;
    expect(squat).toMatchObject({
      maxWeight: 50, maxWeightDate: "2026-12-21", bestE1RM: 60,
    });
    const bench = prs.find((p) => p.name === "杠铃卧推")!;
    expect(bench.maxWeight).toBe(32.5);
    expect(prs[0].name).toBe("杠铃卧推"); // 最近达成在前
    expect(prList([])).toEqual([]);
  });
});
