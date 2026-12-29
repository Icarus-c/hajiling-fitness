import { describe, expect, it } from "vitest";
import { effectiveProteinTarget, nextRoutine } from "../src/core/logic";
import { parsePlanImport } from "../src/core/planImport";
import { seedState } from "../src/core/seed";
import {
  applyFocus, focusOptions, recommendNovice, templateRoutines, templatesOf,
  TEMPLATES, type Focus,
} from "../src/core/templates";

describe("空白新人种子", () => {
  it("无计划无体重，目标未填，休息 150", () => {
    const s = seedState();
    expect(s.routines).toEqual([]);
    expect(s.weighIns).toEqual([]);
    expect(s.settings).toEqual({
      heightCm: 0, targetWeight: 0, proteinTarget: 0, kcalTarget: 0, restSec: 150, planMode: "weekday",
    });
    expect(nextRoutine(s.routines, new Date())).toBeNull();
  });
  it("蛋白质目标：未设按体重×目标系数，没体重为 0，手动优先", () => {
    const s = seedState();
    expect(effectiveProteinTarget(s)).toBe(0);
    s.weighIns = [{ id: 1, date: "2027-01-01", weight: 60 }];
    s.settings.goal = "gain";
    expect(effectiveProteinTarget(s)).toBe(108); // 增肌 ×1.8
    s.settings.goal = "lose";
    expect(effectiveProteinTarget(s)).toBe(120); // 减脂 ×2.0
    s.settings.goal = "maintain";
    expect(effectiveProteinTarget(s)).toBe(96); // 维持 ×1.6
    s.settings.proteinTarget = 120;
    expect(effectiveProteinTarget(s)).toBe(120);
  });
});

describe("双模板库", () => {
  it("新手 4 套老手 4 套，动作非空、weekday 合法", () => {
    expect(templatesOf("novice")).toHaveLength(4);
    expect(templatesOf("veteran")).toHaveLength(4);
    for (const t of TEMPLATES) {
      expect(t.routines.length).toBeGreaterThan(0);
      for (const r of t.routines) {
        expect(r.weekday).toBeGreaterThanOrEqual(1);
        expect(r.weekday).toBeLessThanOrEqual(7);
        expect(r.exercises.length).toBeGreaterThan(0);
        for (const e of r.exercises) {
          expect(e.sets).toBeGreaterThan(0);
          expect(e.repsMax).toBeGreaterThanOrEqual(e.repsMin);
        }
      }
    }
  });
  it("新手 1–6 天推荐真匹配：训练日数与文案天数一致", () => {
    for (const d of [1, 2, 3, 4, 5, 6]) {
      const t = recommendNovice(d);
      expect(t.routines).toHaveLength(d);
      expect(t.daysLabel).toBe(`每周 ${d} 天`);
      const weekdays = t.routines.map((r) => r.weekday);
      expect(new Set(weekdays).size).toBe(d);
    }
    expect(recommendNovice(2).id).toBe("novice-ab");
    expect(recommendNovice(3).id).toBe("novice-abc");
    expect(recommendNovice(4).id).toBe("novice-upper-lower");
    expect(recommendNovice(5).audience).toContain("新手不建议");
    expect(recommendNovice(6).audience).toContain("新手不建议");
    expect(recommendNovice(6).name).toContain("进阶");
  });
  it("强化变体：七个方向，叠加对应部位动作且不污染模板", () => {
    expect(focusOptions("male")).toHaveLength(7);
    expect(focusOptions("female")).toHaveLength(6);
    expect(focusOptions("female").some((o) => o.id === "chest")).toBe(false);
    const base = recommendNovice(3);
    const baseCount = base.routines.reduce((n, r) => n + r.exercises.length, 0);
    const cases: [Focus, string[]][] = [
      ["shoulder", ["哑铃侧平举", "面拉", "哑铃推举"]],
      ["chest", ["哑铃飞鸟", "绳索夹胸", "双杠臂屈伸"]],
      ["back", ["直臂下压", "哑铃划船", "高位下拉"]],
      ["arms", ["杠铃弯举", "绳索下压", "哑铃弯举"]],
      ["abs", ["绳索卷腹", "悬垂举腿", "平板支撑"]],
      ["legs", ["腿举机", "器械腿弯举", "站姿提踵"]],
    ];
    for (const [focus, pool] of cases) {
      const out = applyFocus(base, focus, "male");
      const names = out.flatMap((r) => r.exercises.map((e) => e.name));
      const added = out.reduce((n, r) => n + r.exercises.length, 0) - baseCount;
      expect(added).toBeGreaterThanOrEqual(1);
      expect(names.some((n) => pool.includes(n))).toBe(true);
      // 同一训练日不重复同名动作
      for (const r of out) {
        const ns = r.exercises.map((e) => e.name);
        expect(new Set(ns).size).toBe(ns.length);
      }
    }
    expect(applyFocus(base, "none", "male")
      .reduce((n, r) => n + r.exercises.length, 0)).toBe(baseCount);
    // 模板本体不被污染
    expect(base.routines.reduce((n, r) => n + r.exercises.length, 0)).toBe(baseCount);
  });
  it("女性：胸强化不加动作，胸孤立组数减少、卧推保留", () => {
    const bro = TEMPLATES.find((t) => t.id === "vet-bro")!;
    const out = applyFocus(bro, "chest", "female");
    const names = out.flatMap((r) => r.exercises.map((e) => e.name));
    expect(names).toContain("杠铃卧推");
    expect(names).not.toContain("哑铃飞鸟");
    const fly = out.flatMap((r) => r.exercises).find((e) => e.name === "绳索夹胸")!;
    expect(fly.sets).toBeLessThanOrEqual(2);
  });
  it("采用模板深拷贝，改副本不污染模板", () => {
    const copy = templateRoutines(TEMPLATES[0]);
    copy[0].exercises[0].sets = 99;
    expect(TEMPLATES[0].routines[0].exercises[0].sets).not.toBe(99);
  });
});

describe("计划导入新格式", () => {
  const json = JSON.stringify({
    routines: [{
      name: "全身A", weekday: 1,
      exercises: [{ name: "杠铃深蹲", sets: 3, reps: "6-10" }],
    }],
  });
  it("纯 JSON", () => {
    const r = parsePlanImport(json);
    expect(r).toHaveLength(1);
    expect(r[0].weekday).toBe(1);
    expect(r[0].exercises[0]).toMatchObject({
      name: "杠铃深蹲", sets: 3, repsMin: 6, repsMax: 10,
    });
  });
  it("带代码块", () => {
    const r = parsePlanImport("```json\n" + json + "\n```");
    expect(r[0].name).toBe("全身A");
  });
  it("带说明文字", () => {
    const r = parsePlanImport(`好的，这是你的计划：\n${json}\n希望对你有帮助！`);
    expect(r[0].exercises).toHaveLength(1);
  });
  it("中文星期 + reps 数字/带次 + ex 别名", () => {
    const r = parsePlanImport(JSON.stringify({
      routines: [{
        name: "推", weekday: "周三",
        ex: [
          { name: "杠铃卧推", sets: 4, reps: 8 },
          { name: "绳索下压", sets: 2, reps: "10-15次" },
        ],
      }],
    }));
    expect(r[0].weekday).toBe(3);
    expect(r[0].exercises[0]).toMatchObject({ repsMin: 8, repsMax: 8 });
    expect(r[0].exercises[1]).toMatchObject({ repsMin: 10, repsMax: 15 });
  });
  it("坏格式报错带原因", () => {
    expect(() => parsePlanImport("随便一段话")).toThrow();
    expect(() => parsePlanImport('{"routines":[]}')).toThrow("至少一个训练日");
    expect(() => parsePlanImport(JSON.stringify({
      routines: [{ name: "x", weekday: 9, exercises: [{ name: "深蹲" }] }],
    }))).toThrow("weekday");
    expect(() => parsePlanImport(JSON.stringify({
      routines: [{ name: "x", weekday: 1, exercises: [] }],
    }))).toThrow("没有动作");
  });
});
