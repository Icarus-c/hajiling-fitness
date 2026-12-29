import { afterEach, describe, expect, it } from "vitest";
import {
  loadLocalStateLoose, sanitizeRoutines, sanitizeStateForWrite, validateBackup,
} from "../src/core/backup";
import { produce } from "../src/core/draft";
import { looksLikeOpenGym, parseOpenGym, toOpenGymPlan } from "../src/core/opengym";
import { parsePlanImport } from "../src/core/planImport";
import { seedState } from "../src/core/seed";
import { LocalStorageRepository, currentMainStateRaw, corruptBackupRaw, CORRUPT_KEY } from "../src/data/repository";
import { effectiveProteinTarget, historyFor, suggest } from "../src/core/logic";
import { exerciseProgress, prList, weeklyVolume } from "../src/core/stats";
import { coachAdvice, weekReview } from "../src/core/coach";
import { planWorkoutReminders } from "../src/core/reminder";
import { muscleOfExercise } from "../src/core/muscle";
import { catalogByName, catalogToExerciseDef, exerciseHistorySummary } from "../src/core/exercises";
import { cooldownPlan, dayMuscles, rampSets, warmupPlan } from "../src/core/warmup";
import { e1rmTrend, parseSmartAdd } from "../src/core/p2";
import { profileMonths } from "../src/core/profile";
import { isStaleManifest } from "../src/core/update";
import type { AppState, Session, SetEntry } from "../src/core/types";

const set = (weight: number, reps: number, extra: Partial<SetEntry> = {}): SetEntry => ({
  weight, reps, rir: 3, warmup: false, done: true, pr: null, ...extra,
});
const session = (
  id: number, date: string,
  entries: { exId: string; name: string; sets: SetEntry[] }[],
): Session => ({ id, date, name: "全身 A", routineId: "r", entries });

describe("P0-1 宽容修复：单条越界不整本清空", () => {
  it("食物/围度/体重/计划越界 clamp，坏日期只剔单条，其余保留", () => {
    const s = seedState();
    s.food = [
      { id: 1, date: "2027-01-01", name: "大餐", protein: 3500, kcal: 20000 },
      { id: 2, date: "", name: "坏日期", protein: 10 },
    ];
    s.measurements = [{ id: 1, date: "2027-01-01", waist: 350 }];
    s.weighIns = [{ id: 1, date: "2027-01-01", weight: 600 }];
    s.routines = [{
      id: "a", name: "A", weekday: 1, letter: "A",
      exercises: [{
        exId: "x", name: "深蹲", sets: 100, reps: 8, repsMin: 15, repsMax: 5,
        inc: 2.5, startWeight: 10000, note: "",
      }],
    }];
    s.sessions = [session(1, "2027-01-01", [
      { exId: "x", name: "深蹲", sets: [set(10000, 8)] },
    ])];
    const loose = loadLocalStateLoose(s);
    expect(loose.ok).toBe(true);
    expect(loose.droppedCount).toBe(1);
    expect(loose.state.food).toHaveLength(1);
    expect(loose.state.food[0].protein).toBe(1000);
    expect(loose.state.food[0].kcal).toBe(10000);
    expect(loose.state.measurements?.[0].waist).toBe(300);
    expect(loose.state.weighIns[0].weight).toBe(500);
    expect(loose.state.routines[0].exercises[0].sets).toBe(50);
    expect(loose.state.routines[0].exercises[0].startWeight).toBe(9999);
    expect(loose.state.routines[0].exercises[0].repsMin).toBe(5);
    expect(loose.state.sessions).toHaveLength(1);
    expect(validateBackup(loose.state).ok).toBe(true);
  });

  it("空 active 只清 active，历史保留；settings 越界逐字段 clamp", () => {
    const s = seedState();
    s.settings = { heightCm: 500, targetWeight: -50, proteinTarget: 9999, restSec: 150 };
    s.sessions = [session(1, "2027-01-01", [
      { exId: "x", name: "深蹲", sets: [set(40, 8)] },
    ])];
    s.active = {
      routineId: "a", name: "A", date: "2027-01-02", startedAt: 1, entries: [],
    };
    const loose = loadLocalStateLoose(s);
    expect(loose.state.active).toBeNull();
    expect(loose.state.sessions).toHaveLength(1);
    expect(loose.state.settings.heightCm).toBe(250);
    expect(loose.state.settings.targetWeight).toBe(0);
    expect(loose.state.settings.proteinTarget).toBe(500);
  });

  it("写入清洗后必过严格校验（往返不丢）", () => {
    const s = seedState();
    s.food = [{ id: 1, date: "2027-01-01", name: "x", protein: 3500 }];
    const cleaned = sanitizeStateForWrite(s);
    expect(validateBackup(cleaned).ok).toBe(true);
    expect(sanitizeRoutines(null)).toBeNull();
    expect(sanitizeRoutines([{ id: "a", name: "A", weekday: 9, letter: "A", exercises: [] }])?.[0].weekday).toBe(7);
  });
});

describe("P0-2 draft 两缺陷", () => {
  it("普通中间容器嵌套代理不进状态树（structuredClone 可用）", () => {
    const base = {
      active: { entries: [{ name: "深蹲", sets: [{ v: 10 }] }] },
      sessions: [] as { entries: { name: string; sets: { v: number }[] }[] }[],
    };
    const next = produce(base, (d) => {
      const s = {
        entries: d.active.entries.map((e) => ({ ...e, sets: e.sets })),
      };
      d.sessions.push(s);
    });
    expect(() => structuredClone(next)).not.toThrow();
    expect(next.sessions[0].entries[0].sets[0].v).toBe(10);
  });

  it("d.a = d.b 后改 d.a 不落到 d.b", () => {
    const next = produce(
      { a: { items: [{ v: 1 }] }, b: { items: [{ v: 2 }] } },
      (d) => { d.a = d.b; d.a.items[0].v = 42; },
    );
    expect(next.a.items[0].v).toBe(42);
    expect(next.b.items[0].v).toBe(2);
  });

  it("splice 后改剩余元素不污染原树", () => {
    const base = { list: [{ v: 1 }, { v: 2 }, { v: 3 }] };
    const next = produce(base, (d) => {
      d.list.splice(0, 1);
      d.list[0].v = 99;
    });
    expect(next.list.map((x) => x.v)).toEqual([99, 3]);
    expect(base.list.map((x) => x.v)).toEqual([1, 2, 3]);
  });

  it("经新容器路径改嵌套对象不丢修改", () => {
    const base = { active: { sets: [{ v: 1 }] }, log: [] as { items: { v: number }[] }[] };
    const next = produce(base, (d) => {
      d.log.push({ items: d.active.sets });
      d.log[0].items[0].v = 9;
    });
    expect(next.log[0].items[0].v).toBe(9);
    expect(() => structuredClone(next)).not.toThrow();
  });
});

describe("P0-3 当前账本与隔离原文分开读", () => {
  afterEach(() => { delete (globalThis as Record<string, unknown>).localStorage; });
  it("有旧隔离原文时 currentMainStateRaw 仍读当前账本，隔离不被覆盖", () => {
    const map = new Map<string, string>([
      [CORRUPT_KEY, "OLD_CORRUPT"],
      ["hajiling-fitness-v1", "CURRENT_MAIN"],
    ]);
    (globalThis as Record<string, unknown>).localStorage = {
      getItem: (k: string) => map.get(k) ?? null,
      setItem: (k: string, v: string) => { map.set(k, v); },
      removeItem: (k: string) => { map.delete(k); },
    };
    expect(currentMainStateRaw()).toBe("CURRENT_MAIN");
    expect(corruptBackupRaw()).toBe("OLD_CORRUPT");
    map.set("hajiling-fitness-v1", "{bad json");
    new LocalStorageRepository().load();
    expect(map.get(CORRUPT_KEY)).toBe("OLD_CORRUPT");
  });
});

describe("P1-1/P1-2 openGym 无损与格式识别", () => {
  it("导入/自定义/模板动作名往返不丢，同日多计划不覆盖", () => {
    const s = seedState();
    const ex = (exId: string, name: string) => ({
      exId, name, sets: 3, reps: 8, repsMin: 6, repsMax: 10,
      inc: 2.5, startWeight: 20, note: "",
    });
    s.routines = [
      { id: "r1", name: "推", weekday: 1, letter: "A", exercises: [ex("imp-杠铃深蹲", "杠铃深蹲"), ex("custom-1", "我的自定义推")] },
      { id: "r2", name: "拉", weekday: 1, letter: "B", exercises: [ex("tpl-器械推胸", "器械推胸")] },
    ];
    const back = parseOpenGym(toOpenGymPlan(s));
    expect(back.routines).toHaveLength(2);
    expect(back.routines.flatMap((r) => r.exercises.map((e) => e.name)))
      .toEqual(["杠铃深蹲", "我的自定义推", "器械推胸"]);
  });

  it("简易计划带 week 不误判 openGym；空动作训练日不导入成空壳", () => {
    expect(looksLikeOpenGym({
      week: { 1: ["a"] },
      routines: [{ name: "A", weekday: 1, exercises: [{ name: "深蹲" }] }],
    })).toBe(false);
    expect(looksLikeOpenGym({
      week: { 1: ["a"] },
      routines: [{ id: "a", name: "A", ex: [{ id: "0043" }] }],
    })).toBe(true);
    expect(() => parseOpenGym({
      week: { 1: ["a"] }, routines: [{ id: "a", name: "A", ex: [] }],
    })).toThrow("没有排进周计划");
  });

  it("openGym 异常 settings/体重被清洗", () => {
    const parsed = parseOpenGym({
      week: { 1: ["a"] },
      routines: [{ id: "a", name: "A", ex: [{ id: "0043", sets: 999 }] }],
      bodyweight: [{ d: "2027-01-01", w: 9999 }, { d: "坏", w: 60 }],
      targetW: -50, restSec: 99999, heightCm: 500,
    });
    expect(parsed.routines[0].exercises[0].sets).toBe(50);
    expect(parsed.weighIns).toHaveLength(1);
    expect(parsed.weighIns[0].weight).toBe(500);
    expect(parsed.targetWeight).toBeNull();
    expect(parsed.restSec).toBeNull();
    expect(parsed.heightCm).toBeNull();
  });
});

describe("P1-8 身份口径统一", () => {
  const sessions = [
    session(1, "2027-01-01", [{ exId: "tpl-杠铃深蹲", name: "杠铃深蹲", sets: [set(60, 5)] }]),
    session(2, "2027-01-08", [{ exId: "lib-杠铃深蹲", name: "杠铃深蹲", sets: [set(70, 5)] }]),
    session(3, "2027-01-15", [{ exId: "lib-杠铃深蹲", name: "深蹲（改名）", sets: [set(80, 5)] }]),
  ];
  it("PR 榜同名/改名合并一行", () => {
    const prs = prList(sessions, new Date(2027, 0, 20));
    expect(prs).toHaveLength(1);
    expect(prs[0].maxWeight).toBe(80);
    expect(prs[0].name).toBe("深蹲（改名）");
  });
  it("进步曲线/e1RM 趋势改名不断", () => {
    expect(exerciseProgress(sessions, "杠铃深蹲", new Date(2027, 0, 20)).map((p) => p.maxWeight))
      .toEqual([60, 70, 80]);
    expect(e1rmTrend(sessions, "杠铃深蹲", new Date(2027, 0, 20))).toHaveLength(3);
  });
  it("historyFor 跨 exId 同名互认", () => {
    const hist = historyFor(
      {
        exId: "imp-杠铃深蹲", name: "杠铃深蹲", sets: 3, reps: 8,
        repsMin: 6, repsMax: 10, inc: 2.5, startWeight: 40, note: "",
      },
      sessions,
    );
    expect(hist).toHaveLength(3);
  });
});

describe("P1-9/P1-13/P1-15 教练与提醒", () => {
  it("蛋白质系数按目标", () => {
    const s = seedState();
    s.weighIns = [{ id: 1, date: "2027-01-01", weight: 60 }];
    s.settings.goal = "lose";
    expect(effectiveProteinTarget(s, new Date(2027, 0, 2))).toBe(120);
    s.settings.goal = "maintain";
    expect(effectiveProteinTarget(s, new Date(2027, 0, 2))).toBe(96);
  });

  it("疼痛+卡住+可加重建议都不被截断，轮换制不说星期节奏", () => {
    const s = seedState();
    s.settings.planMode = "rotation";
    s.routines = [{
      id: "a", name: "A", weekday: 1, letter: "A",
      exercises: [{
        exId: "x", name: "深蹲", sets: 3, reps: 8, repsMin: 6, repsMax: 10,
        inc: 2.5, startWeight: 40, note: "",
      }],
    }];
    s.sessions = [session(1, "2026-12-30", [
      { exId: "x", name: "深蹲", sets: [set(40, 8)] },
    ])];
    const review = weekReview(s, new Date(2027, 0, 6));
    const diag = (kind: "pain" | "stuck" | "add", name: string) => ({
      exId: name, name, kind, label: "", reason: "",
      lastDate: null, lastSummary: null, stagnation: null,
    });
    const advice = coachAdvice(s, review, [
      diag("pain", "深蹲"), diag("stuck", "卧推"), diag("add", "划船"),
    ], new Date(2027, 0, 6));
    expect(advice.join()).toContain("疼痛明显");
    expect(advice.join()).toContain("卡住");
    expect(advice.join()).toContain("可以加重");
    expect(advice.join()).toContain("A/B/C");
    expect(advice.join()).not.toContain("周一的节奏");
  });

  it("轮换提醒：今天时刻已过从明天起，不跳过明天", () => {
    const s = seedState();
    s.settings.planMode = "rotation";
    s.routines = [
      { id: "a", name: "全身A", weekday: 1, letter: "A", exercises: [] },
      { id: "b", name: "全身B", weekday: 3, letter: "B", exercises: [] },
    ];
    const plans = planWorkoutReminders(s, "17:00", new Date(2026, 11, 28, 18, 0));
    expect(plans[0].at.getDate()).toBe(29);
  });
});

describe("P1-10/P1-16 热身与肌群", () => {
  it("轻重量/非杠铃热身不重于正式组", () => {
    expect(rampSets(6, 20, false)).toEqual([{ weight: 2.5, reps: 8, label: "激活 50%" }]);
    expect(rampSets(16, 20, false)[0].weight).toBeLessThan(16);
    expect(rampSets(15)[0].weight).toBeLessThanOrEqual(15);
    const plan = warmupPlan(["哑铃侧平举"], { name: "哑铃侧平举", suggestedWeight: 6 });
    expect(plan[plan.length - 1].detail).not.toContain("20kg");
    expect(plan[plan.length - 1].detail).toContain("2.5kg");
  });
  it("自定义肌群字段优先于名称猜测", () => {
    expect(dayMuscles([{ name: "神秘动作", muscle: "chest" }])).toEqual(["chest"]);
    expect(cooldownPlan([{ name: "神秘动作", muscle: "chest" }])[0].muscle).toBe("chest");
  });
  it("坐姿哑铃弯举是二头，坐姿腿弯举是腿后侧；目录带 muscle/equipment", () => {
    expect(muscleOfExercise("坐姿哑铃弯举")).toBe("biceps");
    expect(muscleOfExercise("坐姿腿弯举")).toBe("hamstrings");
    const def = catalogToExerciseDef(catalogByName("杠铃深蹲")!);
    expect(def.muscle).toBeTruthy();
    expect(def.equipment).toBeTruthy();
  });
});

describe("P2 数据口径/导入解析/update", () => {
  it("本周容量不含未来日期；教练周复盘同口径", () => {
    const today = new Date(2026, 11, 25); // 周五
    const sessions = [
      session(1, "2026-12-24", [{ exId: "x", name: "深蹲", sets: [set(50, 10)] }]),
      session(2, "2026-12-27", [{ exId: "x", name: "深蹲", sets: [set(50, 10)] }]),
    ];
    const weeks = weeklyVolume(sessions, 1, today);
    expect(weeks[0].sessions).toBe(1);
    expect(weeks[0].volume).toBe(500);
    const s = seedState();
    s.sessions = sessions;
    s.weighIns = [{ id: 1, date: "2026-12-27", weight: 99 }];
    expect(weekReview(s, today).doneSessions).toBe(1);
    expect(weekReview(s, today).weightWeekAvg).toBeNull();
  });

  it("同日多场最近记录取后练那场", () => {
    const h = exerciseHistorySummary([
      session(1, "2027-01-01", [{ exId: "x", name: "杠铃深蹲", sets: [set(40, 8)] }]),
      session(2, "2027-01-01", [{ exId: "x", name: "杠铃深蹲", sets: [set(60, 5)] }]),
    ], "杠铃深蹲", new Date(2027, 0, 2));
    expect(h.lastSets).toEqual([{ weight: 60, reps: 5 }]);
    expect(h.sessions).toBe(2);
  });

  it("parseSmartAdd 支持斤且不删动作名数字", () => {
    expect(parseSmartAdd("卧推 3组5次 160斤")).toEqual(
      { name: "卧推", sets: 3, reps: 5, weight: 80 },
    );
    expect(parseSmartAdd("卧推三组五次一百六十斤")?.weight).toBe(80);
    expect(parseSmartAdd("12kg哑铃弯举 3组10次")?.name).toContain("哑铃弯举");
  });

  it("RIR 坏值按默认 3 不误判力竭", () => {
    const ex = {
      exId: "x", name: "深蹲", sets: 3, reps: 8, repsMin: 6, repsMax: 10,
      inc: 2.5, startWeight: 40, note: "",
    };
    const hist = [session(1, "2027-01-01", [{
      exId: "x", name: "深蹲",
      sets: [set(40, 10, { rir: null as unknown as number })],
    }])];
    expect(suggest(ex, hist, 60).kind).toBe("add");
  });

  it("planImport 星期小数拒绝、组数重量 clamp、次数 0 回退", () => {
    expect(() => parsePlanImport(JSON.stringify({
      routines: [{ name: "A", weekday: 1.6, exercises: [{ name: "深蹲" }] }],
    }))).toThrow("weekday");
    const r = parsePlanImport(JSON.stringify({
      routines: [{
        name: "A", weekday: 1,
        exercises: [{ name: "深蹲", sets: 100, reps: 0, weight: 10000 }],
      }],
    }));
    expect(r[0].exercises[0].sets).toBe(50);
    expect(r[0].exercises[0].startWeight).toBe(9999);
    expect(r[0].exercises[0].repsMin).toBe(8);
  });

  it("引体跨月口径不同不算差值", () => {
    const s: AppState = seedState();
    s.sessions = [
      session(1, "2026-11-10", [{ exId: "p", name: "引体向上", sets: [set(0, 15)] }]),
      session(2, "2026-12-10", [{ exId: "p", name: "引体向上", sets: [set(20, 8)] }]),
    ];
    const months = profileMonths(s, 2, new Date(2026, 11, 28));
    expect(months[0].pullupUnit).toBe("次");
    expect(months[1].pullupUnit).toBe("kg");
    expect(months[1].liftDeltas.pullup).toBeNull();
  });

  it("update 清单比本地旧标记 stale", () => {
    expect(isStaleManifest(
      { version: "0.7.6", versionCode: 21, notes: "", apkUrl: "https://x.example/a.apk" },
      "0.7.6", 22,
    )).toBe(true);
    expect(isStaleManifest(
      { version: "0.7.6", versionCode: 22, notes: "", apkUrl: "https://x.example/a.apk" },
      "0.7.6", 22,
    )).toBe(false);
  });
});
