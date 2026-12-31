import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  bilibiliSearchUrl, catalogByName, equipmentSetupTips, EXERCISE_CATALOG,
  exerciseHistorySummary, LEVEL_ORDER, MOVEMENT_PATTERNS, PATTERN_BY_NAME,
  relatedExercises,
} from "../src/core/exercises";
import { MUSCLE_BY_ID, muscleOfExercise, type MuscleId } from "../src/core/muscle";
import type { Session } from "../src/core/types";

const EQUIPMENT = ["杠铃", "哑铃", "器械", "绳索", "徒手"];
const LEVELS = ["入门", "进阶", "挑战"];

describe("动作库扩容到 100+", () => {
  it("总数 ≥100 且名称不重复", () => {
    expect(EXERCISE_CATALOG.length).toBeGreaterThanOrEqual(100);
    expect(new Set(EXERCISE_CATALOG.map((e) => e.name)).size)
      .toBe(EXERCISE_CATALOG.length);
  });

  it("PATTERN_BY_NAME 全标注：与目录一一对应且模式合法", () => {
    expect(Object.keys(PATTERN_BY_NAME).sort())
      .toEqual(EXERCISE_CATALOG.map((e) => e.name).sort());
    for (const e of EXERCISE_CATALOG) {
      expect(PATTERN_BY_NAME[e.name], e.name).toBe(e.pattern);
      expect(MOVEMENT_PATTERNS, e.name).toContain(e.pattern);
    }
  });

  it("32 个曾错位动作各有专属场景模式（2026-12-31 补场景回归）", () => {
    const want: Record<string, string> = {
      哑铃前平举: "frontraise", 绳索前平举: "frontraise",
      直臂下压: "straightarm", 北欧腿弯举: "nordic", 蚌式开合: "clamshell",
      站姿绳索髋外展: "cableabduction", 绳索卷腹: "cablecrunch",
      悬垂举腿: "legraise", 平板支撑: "plank", 死虫式: "deadbug",
      反向卷腹: "reversecrunch", 俄罗斯转体: "russiantwist",
      侧平板支撑: "sideplank", 握力器捏握: "gripper",
      哑铃腕弯举: "wristcurl", 杠铃卷腕: "wristcurl",
      过头臂屈伸: "overheadext", 绳索过头臂屈伸: "overheadext",
      杠铃法式臂屈伸: "frenchpress", 俯身哑铃臂屈伸: "tricepkickback",
      凳上臂屈伸: "benchdip", 反向飞鸟: "revflymachine",
      绳索后束飞鸟: "cablerearfly", 单臂绳索后束飞鸟: "cablerearfly",
      蝴蝶机夹胸: "pecdeck", 坐姿提踵: "seatedcalf",
      腿举机提踵: "legpresscalf", 哥萨克深蹲: "cossack",
      牧师凳弯举: "preacher", 坐姿绳索划船: "seatedrow",
      胸托划船: "chestrow", 器械划船: "chestrow",
    };
    expect(Object.keys(want)).toHaveLength(32);
    for (const [name, pat] of Object.entries(want)) {
      expect(catalogByName(name)!.pattern, name).toBe(pat);
    }
    // 每个模式至少被一个动作使用（无死场景）
    for (const pat of MOVEMENT_PATTERNS) {
      expect(EXERCISE_CATALOG.some((e) => e.pattern === pat), pat).toBe(true);
    }
  });

  it("每行字段完整：肌群/器械/难度/要点/错误/替代/组次/起始重", () => {
    for (const e of EXERCISE_CATALOG) {
      expect(MUSCLE_BY_ID[e.muscle], e.name).toBeTruthy();
      expect(e.muscle, e.name).not.toBe("other");
      expect(EQUIPMENT, e.name).toContain(e.equipment);
      expect(LEVELS, e.name).toContain(e.level);
      expect(e.cue.length, e.name).toBeGreaterThan(8);
      expect(e.mistake.length, e.name).toBeGreaterThan(6);
      expect(e.alternatives.length, e.name).toBeGreaterThanOrEqual(2);
      expect(e.alternatives, e.name).not.toContain(e.name);
      for (const alt of e.alternatives) expect(catalogByName(alt), alt).toBeTruthy();
      expect(e.sets, e.name).toBeGreaterThanOrEqual(2);
      expect(e.sets, e.name).toBeLessThanOrEqual(5);
      expect(e.repsMin, e.name).toBeGreaterThan(0);
      expect(e.repsMax, e.name).toBeGreaterThanOrEqual(e.repsMin);
      expect(e.inc, e.name).toBeGreaterThanOrEqual(0);
      expect(e.startWeight, e.name).toBeGreaterThanOrEqual(0);
      // 有起始重就必须有递增步长，否则加入计划后没法递进
      if (e.startWeight > 0) expect(e.inc, e.name).toBeGreaterThan(0);
    }
  });

  it("muscleOfExercise 映射与目录肌群一致（关键词冲突已避开）", () => {
    for (const e of EXERCISE_CATALOG) {
      expect(muscleOfExercise(e.name), e.name).toBe(e.muscle);
    }
    // 易冲突命名回归：俯身飞鸟归后束不归胸、北欧腿弯举归腘绳、侧平板归腹
    expect(muscleOfExercise("哑铃俯身飞鸟")).toBe("rearDelt");
    expect(muscleOfExercise("北欧腿弯举")).toBe("hamstrings");
    expect(muscleOfExercise("侧平板支撑")).toBe("abs");
    expect(muscleOfExercise("蝴蝶机夹胸")).toBe("chest");
    expect(muscleOfExercise("单臂绳索后束飞鸟")).toBe("rearDelt");
  });

  it("每个肌群都有入门与挑战档（进阶/退阶推导有落点）", () => {
    for (const id of Object.keys(MUSCLE_BY_ID) as MuscleId[]) {
      if (id === "other") continue;
      const rows = EXERCISE_CATALOG.filter((e) => e.muscle === id);
      expect(rows.length, id).toBeGreaterThanOrEqual(4);
      expect(rows.some((e) => e.level === "入门"), id).toBe(true);
      expect(rows.some((e) => e.level === "挑战"), id).toBe(true);
    }
  });
});

describe("替代 / 进阶 / 退阶推导", () => {
  it("进阶档动作三行都有、同肌群、档位方向正确且不与替代重复", () => {
    const bench = catalogByName("杠铃卧推")!;
    const r = relatedExercises(bench);
    expect(r.alternatives.map((x) => x.name)).toEqual(bench.alternatives);
    expect(r.harder.length).toBeGreaterThan(0);
    expect(r.easier.length).toBeGreaterThan(0);
    for (const x of r.harder) {
      expect(x.muscle).toBe("chest");
      expect(LEVEL_ORDER[x.level]).toBeGreaterThan(LEVEL_ORDER[bench.level]);
    }
    for (const x of r.easier) {
      expect(x.muscle).toBe("chest");
      expect(LEVEL_ORDER[x.level]).toBeLessThan(LEVEL_ORDER[bench.level]);
    }
    const altNames = new Set(r.alternatives.map((x) => x.name));
    for (const x of [...r.harder, ...r.easier]) {
      expect(altNames.has(x.name), x.name).toBe(false);
      expect(x.name).not.toBe(bench.name);
    }
    // 胸部唯一的挑战档就是负重俯卧撑，进阶行必须能找到它
    expect(r.harder.map((x) => x.name)).toContain("负重俯卧撑");
    // 同模式（press）退阶排在前面
    expect(r.easier[0].pattern).toBe("press");
  });

  it("入门档无退阶、挑战档无进阶，另一方向非空", () => {
    const pushup = relatedExercises(catalogByName("俯卧撑")!);
    expect(pushup.easier).toEqual([]);
    expect(pushup.harder.length).toBeGreaterThan(0);
    const nordic = relatedExercises(catalogByName("北欧腿弯举")!);
    expect(nordic.harder).toEqual([]);
    expect(nordic.easier.length).toBeGreaterThan(0);
    expect(["legcurl", "legcurlseated"]).toContain(nordic.easier[0].pattern);
  });

  it("全目录推导不变量：同肌群、最多 3 个、结果确定", () => {
    for (const e of EXERCISE_CATALOG) {
      const r = relatedExercises(e);
      expect(r.harder.length, e.name).toBeLessThanOrEqual(3);
      expect(r.easier.length, e.name).toBeLessThanOrEqual(3);
      for (const x of [...r.harder, ...r.easier]) expect(x.muscle, e.name).toBe(e.muscle);
      if (e.level !== "挑战") expect(r.harder.length, e.name).toBeGreaterThan(0);
      if (e.level !== "入门") expect(r.easier.length, e.name).toBeGreaterThan(0);
      expect(relatedExercises(e)).toEqual(r);
    }
  });
});

describe("器械设置提示", () => {
  it("每个动作至少 3 条且非空", () => {
    for (const e of EXERCISE_CATALOG) {
      const tips = equipmentSetupTips(e);
      expect(tips.length, e.name).toBeGreaterThanOrEqual(3);
      for (const tip of tips) expect(tip.length, e.name).toBeGreaterThan(10);
    }
  });

  it("按器械类型给具体调法", () => {
    const join = (name: string) => equipmentSetupTips(catalogByName(name)!).join("");
    expect(join("杠铃深蹲")).toContain("卡扣");
    expect(join("杠铃深蹲")).toContain("护杠");
    expect(join("罗马尼亚硬拉")).toContain("大直径片");
    expect(join("哑铃卧推")).toContain("单只");
    expect(join("器械推胸")).toContain("插销");
    expect(join("器械推胸")).toContain("转轴");
    expect(join("直臂下压")).toContain("滑轮调到最高位");
    expect(join("面拉")).toContain("眉心高度");
    expect(join("绳索侧平举")).toContain("滑轮调到最低位");
    expect(join("俯卧撑")).toContain("退一档");
  });

  it("特殊动作有专属调法", () => {
    const join = (name: string) => equipmentSetupTips(catalogByName(name)!).join("");
    expect(join("史密斯臀推")).toContain("限位销");
    expect(join("蝴蝶机夹胸")).toContain("把手与胸同高");
    expect(join("倒蹬机")).toContain("尾骨");
    expect(join("北欧腿弯举")).toContain("脚踝");
    expect(join("保加利亚分腿蹲")).toContain("凳高");
    expect(join("负重俯卧撑")).toContain("腰带挂片");
    expect(join("负重农夫行走")).toContain("直道");
  });
});

function session(
  date: string, entries: [string, [number, number, boolean?, boolean?][]][],
): Session {
  return {
    id: Date.parse(date), date, name: "全身A", routineId: "r1",
    entries: entries.map(([name, sets]) => ({
      exId: name, name,
      sets: sets.map(([weight, reps, done = true, warmup = false]) => ({
        weight, reps, rir: 2, warmup, done, pr: null,
      })),
    })),
  };
}

describe("个人历史汇总", () => {
  const sessions: Session[] = [
    session("2026-12-21", [["杠铃深蹲", [[50, 6], [50, 6], [20, 8, true, true]]]]),
    session("2026-12-07", [["杠铃深蹲", [[40, 8], [40, 8]]], ["杠铃卧推", [[30, 10]]]]),
    session("2026-12-14", [["杠铃深蹲", [[45, 8], [60, 1, false]]]]),
    session("2026-12-21", [["杠铃深蹲", [[52.5, 5]]]]),
  ];

  it("场次/组数/最大重PR/e1RM/最近记录（热身与未打卡不计）", () => {
    const h = exerciseHistorySummary(sessions, "杠铃深蹲");
    expect(h.sessions).toBe(4); // 12-21 两场分开算
    expect(h.totalSets).toBe(2 + 1 + 2 + 1);
    expect(h.maxWeight).toBe(52.5);
    expect(h.maxWeightDate).toBe("2026-12-21");
    // e1RM 最佳：52.5×5 → 61.3（Epley 四舍五入到 0.1）
    expect(h.bestE1RM).toBe(61.3);
    expect(h.bestE1RMDate).toBe("2026-12-21");
    expect(h.lastDate).toBe("2026-12-21");
    // 最近一场只取后练那场，不拼同日两场
    expect(h.lastSets).toEqual([{ weight: 52.5, reps: 5 }]);
    // 曲线点按日期合并、旧→新
    expect(h.points.map((p) => [p.date, p.maxWeight])).toEqual([
      ["2026-12-07", 40], ["2026-12-14", 45], ["2026-12-21", 52.5],
    ]);
  });

  it("没练过返回空汇总；徒手动作最大重为 0 但场次照数", () => {
    const none = exerciseHistorySummary(sessions, "北欧腿弯举");
    expect(none).toMatchObject({
      sessions: 0, totalSets: 0, maxWeight: 0, maxWeightDate: null,
      bestE1RM: 0, lastDate: null, lastSets: [], points: [],
    });
    const bw = exerciseHistorySummary(
      [session("2026-12-20", [["俯卧撑", [[0, 15], [0, 12]]]])], "俯卧撑",
    );
    expect(bw.sessions).toBe(1);
    expect(bw.maxWeight).toBe(0);
    expect(bw.lastSets).toEqual([{ weight: 0, reps: 15 }, { weight: 0, reps: 12 }]);
  });

  it("新动作 B站教学链接仍按名称编码", () => {
    expect(bilibiliSearchUrl("保加利亚分腿蹲")).toBe(
      "https://search.bilibili.com/all?keyword="
      + encodeURIComponent("保加利亚分腿蹲 教学"),
    );
  });
});

describe("09-library-detail.css", () => {
  const css = readFileSync(
    new URL("../src/styles/09-library-detail.css", import.meta.url), "utf8",
  );
  const library = readFileSync(
    new URL("../src/pages/Library.tsx", import.meta.url), "utf8",
  );

  it("朱砂唯一强调（3D 正误色走 token 例外）、走现有 CSS 变量", () => {
    expect(css).not.toMatch(/green|lime|#0f0\b/i);
    expect(css).toContain("var(--red)");
    expect(css).toContain("var(--ink)");
    expect(css).toContain("var(--muted)");
    expect(css).toContain("var(--line)");
    // 不写死十六进制颜色，深浅色靠 token 切换
    expect(css).not.toMatch(/#[0-9a-f]{3,8}\b/i);
  });

  it("CSS 里每个类都在 Library.tsx / Exercise3D.tsx 用到（无死类）", () => {
    const exercise3d = readFileSync(
      new URL("../src/components/Exercise3D.tsx", import.meta.url), "utf8",
    );
    const noComments = css.replace(/\/\*[\s\S]*?\*\//g, "");
    const classes = new Set(
      [...noComments.matchAll(/\.([a-zA-Z][\w-]*)/g)].map((m) => m[1]),
    );
    expect(classes.size).toBeGreaterThan(15);
    for (const c of classes) expect(library + exercise3d, c).toContain(c);
  });

  it("切下一个动作滚回该卡开头（点卡片/替代进阶退阶跳转都算，关闭不滚）", () => {
    expect(library).toContain("cardRefs");
    expect(library).toContain("node.offsetTop");
    expect(library).toContain("window.scrollTo");
    expect(library).toContain("if (!openName) return;");
  });

  it("详情页包含肌群小图/小人动画/B站链接/个人历史入口", () => {
    expect(library).toContain("MuscleMap");
    expect(library).toContain("ExerciseFigure");
    expect(library).toContain("openBilibiliSearch");
    expect(library).toContain("exerciseHistorySummary");
    expect(library).toContain("state.sessions");
    expect(library).toContain("equipmentSetupTips");
    expect(library).toContain("relatedExercises");
  });
});
