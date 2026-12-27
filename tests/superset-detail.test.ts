import { describe, expect, it } from "vitest";
import { MUSCLES } from "../src/core/muscle";
import {
  ANTAGONIST, MUSCLE_SHORT, SUPERSET_TEMPLATES_KEY, addSupersetTemplate,
  antagonistSuggestions, applySupersetTemplate, bindAntagonistPair,
  exerciseMuscle, loadSupersetTemplates, moveExercise,
  parseSupersetTemplates, removeSupersetTemplate, saveSupersetTemplates,
  supersetPairCount, supersetRole, templateFromExercises,
} from "../src/core/superset";
import type { ExerciseDef } from "../src/core/types";

function ex(name: string, supersetWith = false, muscle?: string): ExerciseDef {
  return {
    exId: name, name, sets: 3, reps: 10, repsMin: 8, repsMax: 12,
    inc: 2.5, startWeight: 20, note: "",
    ...(supersetWith ? { supersetWith: true } : {}),
    ...(muscle ? { muscle } : {}),
  };
}
const names = (list: ExerciseDef[]) => list.map((e) => e.name);
const flags = (list: ExerciseDef[]) => list.map((e) => !!e.supersetWith);

describe("moveExercise 排序", () => {
  it("基本重排：移到目标下标，其余相对顺序不变", () => {
    const list = [ex("A"), ex("B"), ex("C"), ex("D")];
    expect(names(moveExercise(list, 0, 2))).toEqual(["B", "C", "A", "D"]);
    expect(names(moveExercise(list, 3, 1))).toEqual(["A", "D", "B", "C"]);
    expect(names(moveExercise(list, 1, 2))).toEqual(["A", "C", "B", "D"]); // 下移一步
  });

  it("越界/原地不动原样返回同一引用", () => {
    const list = [ex("A"), ex("B")];
    expect(moveExercise(list, 0, 0)).toBe(list);
    expect(moveExercise(list, -1, 1)).toBe(list);
    expect(moveExercise(list, 0, 2)).toBe(list);
  });

  it("不拆散配对的移动保留超级组", () => {
    // A+B 已绑，把 D 挪到最前：A/B 仍相邻，继续绑
    const list = [ex("A", true), ex("B"), ex("C"), ex("D")];
    const out = moveExercise(list, 3, 0);
    expect(names(out)).toEqual(["D", "A", "B", "C"]);
    expect(flags(out)).toEqual([false, true, false, false]);
  });

  it("把 A2 拖走：配对解开，不误绑新邻居", () => {
    const list = [ex("A", true), ex("B"), ex("C")];
    const out = moveExercise(list, 1, 2);
    expect(names(out)).toEqual(["A", "C", "B"]);
    expect(flags(out)).toEqual([false, false, false]);
  });

  it("把别的动作插进 A1/A2 中间：配对解开", () => {
    const list = [ex("A", true), ex("B"), ex("C")];
    const out = moveExercise(list, 2, 1);
    expect(names(out)).toEqual(["A", "C", "B"]);
    expect(flags(out)).toEqual([false, false, false]);
  });

  it("A1/A2 互换顺序：解开而不是反绑到下一个", () => {
    const list = [ex("A", true), ex("B"), ex("C")];
    const out = moveExercise(list, 0, 1);
    expect(names(out)).toEqual(["B", "A", "C"]);
    expect(flags(out)).toEqual([false, false, false]);
  });

  it("两组超级组之间移动不产生三连", () => {
    const list = [ex("A", true), ex("B"), ex("C", true), ex("D"), ex("E")];
    const out = moveExercise(list, 4, 2); // E 插到 B/C 之间
    expect(names(out)).toEqual(["A", "B", "E", "C", "D"]);
    expect(flags(out)).toEqual([true, false, false, true, false]);
    expect(supersetPairCount(out)).toBe(2);
  });
});

describe("拮抗配对推荐", () => {
  it("拮抗表对称，短名覆盖全部肌群", () => {
    for (const [m, opps] of Object.entries(ANTAGONIST)) {
      for (const o of opps ?? []) {
        expect(ANTAGONIST[o]).toContain(m);
      }
    }
    for (const m of MUSCLES) expect(MUSCLE_SHORT[m.id]).toBeTruthy();
  });

  it("exerciseMuscle：自定义 muscle 优先，非法值回退名称推断", () => {
    expect(exerciseMuscle(ex("神秘动作", false, "back"))).toBe("back");
    expect(exerciseMuscle(ex("杠铃卧推", false, "不存在"))).toBe("chest");
    expect(exerciseMuscle(ex("杠铃卧推"))).toBe("chest");
  });

  it("四对拮抗都能推荐：胸背/二头三头/股四腘绳/前束后束", () => {
    const list = [
      ex("杠铃卧推"), ex("杠铃划船"),
      ex("哑铃弯举"), ex("绳索下压"),
      ex("深蹲"), ex("罗马尼亚硬拉"),
      ex("哑铃推举"), ex("面拉"),
    ];
    const s = antagonistSuggestions(list);
    expect(s.map((x) => x.reason).sort()).toEqual(
      ["前束 ↔ 后束", "二头 ↔ 三头", "股四 ↔ 腘绳", "胸 ↔ 背"].sort());
    expect(s.every((x) => x.adjacent)).toBe(true);
  });

  it("已绑超级组的动作不参与推荐", () => {
    const list = [ex("杠铃卧推", true), ex("飞鸟"), ex("杠铃划船")];
    expect(antagonistSuggestions(list)).toEqual([]);
  });

  it("贪心匹配：每个动作最多出现一次，近的优先", () => {
    const list = [ex("杠铃卧推"), ex("杠铃划船"), ex("上斜卧推"), ex("高位下拉")];
    const s = antagonistSuggestions(list);
    expect(s).toHaveLength(2);
    const used = s.flatMap((x) => [x.a, x.b]);
    expect(new Set(used).size).toBe(4);
    expect(s[0]).toMatchObject({ a: 0, b: 1, adjacent: true });
  });

  it("不相邻也推荐，adjacent=false", () => {
    const list = [ex("杠铃卧推"), ex("深蹲"), ex("杠铃划船")];
    const s = antagonistSuggestions(list);
    expect(s).toHaveLength(1);
    expect(s[0]).toMatchObject({ a: 0, b: 2, adjacent: false, reason: "胸 ↔ 背" });
  });

  it("无拮抗关系不推荐（同肌群/其他）", () => {
    expect(antagonistSuggestions([ex("杠铃卧推"), ex("上斜卧推")])).toEqual([]);
    expect(antagonistSuggestions([ex("神秘动作甲"), ex("神秘动作乙")])).toEqual([]);
  });
});

describe("bindAntagonistPair 一键绑", () => {
  it("已相邻直接绑，顺序不变", () => {
    const list = [ex("杠铃卧推"), ex("杠铃划船"), ex("深蹲")];
    const out = bindAntagonistPair(list, 0, 1);
    expect(names(out)).toEqual(names(list));
    expect(flags(out)).toEqual([true, false, false]);
  });

  it("不相邻：自动把 b 挪到 a 后面再绑，其余相对顺序不变", () => {
    const list = [ex("杠铃卧推"), ex("深蹲"), ex("哑铃弯举"), ex("杠铃划船")];
    const out = bindAntagonistPair(list, 0, 3);
    expect(names(out)).toEqual(["杠铃卧推", "杠铃划船", "深蹲", "哑铃弯举"]);
    expect(flags(out)).toEqual([true, false, false, false]);
    expect(supersetRole(out, 0)).toBe("first");
    expect(supersetRole(out, 1)).toBe("second");
  });

  it("a>b 时按位置先后绑", () => {
    const list = [ex("杠铃划船"), ex("深蹲"), ex("杠铃卧推")];
    const out = bindAntagonistPair(list, 2, 0);
    expect(names(out)).toEqual(["杠铃划船", "杠铃卧推", "深蹲"]);
    expect(flags(out)).toEqual([true, false, false]);
  });

  it("任一已绑或越界原样返回", () => {
    const list = [ex("杠铃卧推", true), ex("飞鸟"), ex("杠铃划船")];
    expect(bindAntagonistPair(list, 0, 2)).toBe(list);
    expect(bindAntagonistPair(list, 1, 2)).toBe(list);
    expect(bindAntagonistPair(list, 0, 9)).toBe(list);
    expect(bindAntagonistPair(list, 1, 1)).toBe(list);
  });

  it("自动挪位拆散的旧超级组解开，不三连", () => {
    // 卧推(0) 与划船(3) 绑，挪位会把弯举+下压这对拆开？弯举在1、下压在2相邻保留
    const list = [ex("杠铃卧推"), ex("哑铃弯举", true), ex("绳索下压"), ex("杠铃划船")];
    const out = bindAntagonistPair(list, 0, 3);
    expect(names(out)).toEqual(["杠铃卧推", "杠铃划船", "哑铃弯举", "绳索下压"]);
    expect(flags(out)).toEqual([true, false, true, false]);
  });
});

describe("编排模板存取", () => {
  const plan = [ex("杠铃卧推", true), ex("杠铃划船"), ex("深蹲")];

  it("templateFromExercises 记录顺序与配对", () => {
    const t = templateFromExercises("推拉日", plan, 123, "id-1");
    expect(t).toEqual({
      id: "id-1", name: "推拉日", createdAt: 123,
      order: ["杠铃卧推", "杠铃划船", "深蹲"],
      pairs: [["杠铃卧推", "杠铃划船"]],
    });
  });

  it("addSupersetTemplate：置顶、同名覆盖保留 id、空名拒绝", () => {
    const first = addSupersetTemplate([], "推拉日", plan, 100)!;
    expect(first.list).toHaveLength(1);
    const second = addSupersetTemplate(first.list, "腿日", [ex("深蹲")], 200)!;
    expect(second.list.map((t) => t.name)).toEqual(["腿日", "推拉日"]);
    const updated = addSupersetTemplate(second.list, "推拉日", [ex("深蹲"), ex("腿举")], 300)!;
    expect(updated.list).toHaveLength(2);
    expect(updated.template.id).toBe(first.template.id);
    expect(updated.template.createdAt).toBe(100);
    expect(updated.template.order).toEqual(["深蹲", "腿举"]);
    expect(addSupersetTemplate([], "  ", plan)).toBeNull();
    expect(addSupersetTemplate([], "空", [])).toBeNull();
  });

  it("removeSupersetTemplate 按 id 删", () => {
    const { list, template } = addSupersetTemplate([], "推拉日", plan, 100)!;
    expect(removeSupersetTemplate(list, template.id)).toEqual([]);
    expect(removeSupersetTemplate(list, "不存在")).toHaveLength(1);
  });

  it("parseSupersetTemplates 容错：坏 JSON/非数组/坏条目/重复 id", () => {
    expect(parseSupersetTemplates(null)).toEqual([]);
    expect(parseSupersetTemplates("{oops")).toEqual([]);
    expect(parseSupersetTemplates('{"a":1}')).toEqual([]);
    const raw = JSON.stringify([
      { id: "a", name: " 好模板 ", createdAt: 5, order: ["卧推", 42, ""], pairs: [["卧推", "划船"], ["坏"], "x"] },
      { id: "a", name: "重复id", order: ["深蹲"], pairs: [] },
      { name: "", order: ["深蹲"], pairs: [] },
      { name: "无内容", order: [], pairs: [] },
      "垃圾",
      null,
    ]);
    const out = parseSupersetTemplates(raw);
    expect(out).toHaveLength(1);
    expect(out[0]).toEqual({
      id: "a", name: "好模板", createdAt: 5,
      order: ["卧推"], pairs: [["卧推", "划船"]],
    });
  });

  it("load/save 走独立键，存储抛错时安全降级", () => {
    expect(SUPERSET_TEMPLATES_KEY).toBe("hajiling-fitness-superset-templates");
    const store = new Map<string, string>();
    const fake = {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => { store.set(k, v); },
    };
    const { list } = addSupersetTemplate([], "推拉日", plan, 100)!;
    expect(saveSupersetTemplates(list, fake)).toBe(true);
    expect(store.has(SUPERSET_TEMPLATES_KEY)).toBe(true);
    expect(loadSupersetTemplates(fake)).toEqual(list);

    const broken = {
      getItem: () => { throw new Error("denied"); },
      setItem: () => { throw new Error("full"); },
    };
    expect(loadSupersetTemplates(broken)).toEqual([]);
    expect(saveSupersetTemplates(list, broken)).toBe(false);
    expect(loadSupersetTemplates(null)).toEqual([]);
    expect(saveSupersetTemplates(list, null)).toBe(false);
  });
});

describe("applySupersetTemplate 应用模板", () => {
  it("按模板顺序重排并绑配对，模板外动作排后面", () => {
    const tpl = templateFromExercises("推拉日",
      [ex("杠铃卧推", true), ex("杠铃划船"), ex("深蹲")], 1, "t");
    const target = [ex("深蹲"), ex("提踵"), ex("杠铃划船"), ex("杠铃卧推")];
    const res = applySupersetTemplate(target, tpl);
    expect(names(res.exercises)).toEqual(["杠铃卧推", "杠铃划船", "深蹲", "提踵"]);
    expect(flags(res.exercises)).toEqual([true, false, false, false]);
    expect(res).toMatchObject({ matched: 3, pairsApplied: 1, pairsTotal: 1 });
  });

  it("清掉原有超级组标记再按模板绑", () => {
    const tpl = templateFromExercises("无配对", [ex("A"), ex("B")], 1, "t");
    const res = applySupersetTemplate([ex("B", true), ex("A")], tpl);
    expect(names(res.exercises)).toEqual(["A", "B"]);
    expect(flags(res.exercises)).toEqual([false, false]);
  });

  it("模板动作在计划里缺失：配对跳过并如实计数", () => {
    const tpl = templateFromExercises("推拉日",
      [ex("杠铃卧推", true), ex("杠铃划船")], 1, "t");
    const res = applySupersetTemplate([ex("杠铃卧推"), ex("深蹲")], tpl);
    expect(res).toMatchObject({ matched: 1, pairsApplied: 0, pairsTotal: 1 });
    expect(flags(res.exercises)).toEqual([false, false]);
  });

  it("模板配对重叠（A-B、B-C）不三连，第二对跳过", () => {
    const tpl = {
      id: "t", name: "重叠", createdAt: 1,
      order: ["A", "B", "C"], pairs: [["A", "B"], ["B", "C"]] as [string, string][],
    };
    const res = applySupersetTemplate([ex("A"), ex("B"), ex("C")], tpl);
    expect(flags(res.exercises)).toEqual([true, false, false]);
    expect(res.pairsApplied).toBe(1);
  });

  it("同名动作逐个消费，不重复匹配同一个", () => {
    const tpl = templateFromExercises("双弯举",
      [ex("哑铃弯举", true), ex("绳索下压"), ex("哑铃弯举")], 1, "t");
    const target = [ex("哑铃弯举"), ex("哑铃弯举"), ex("绳索下压")];
    const res = applySupersetTemplate(target, tpl);
    expect(names(res.exercises)).toEqual(["哑铃弯举", "绳索下压", "哑铃弯举"]);
    expect(res.matched).toBe(3);
    expect(flags(res.exercises)).toEqual([true, false, false]);
  });
});
