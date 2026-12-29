import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  entryMatchesAliases, exerciseAliases, latestWeightOf, recomputeAllPRs, suggest,
} from "../src/core/logic";
import {
  e1rmExerciseNames, exerciseProgress, prList, statsOverview, trainedExerciseNames,
} from "../src/core/stats";
import { exerciseHistorySummary } from "../src/core/exercises";
import { aiCoachPrompt, filterAiCoachOutput, latestWeight } from "../src/core/coach";
import { SEED_ROUTINES, seedState } from "../src/core/seed";
import type { ExerciseDef, Session, SetEntry } from "../src/core/types";

/** 逻辑统计批：P1-02 / P2-08~13 / P2-21~22 回归。 */

function set(weight: number, reps: number, extra: Partial<SetEntry> = {}): SetEntry {
  return { weight, reps, rir: 3, warmup: false, done: true, pr: null, ...extra };
}
function session(
  id: number, date: string, exId: string, name: string, sets: SetEntry[],
): Session {
  return { id, date, name: "全身A", routineId: "r1", entries: [{ exId, name, sets }] };
}
const def = (extra: Partial<ExerciseDef> = {}): ExerciseDef => ({
  exId: "x", name: "杠铃深蹲", sets: 3, reps: 8, repsMin: 6, repsMax: 10,
  inc: 2.5, startWeight: 20, note: "", ...extra,
});

describe("P1-02/P2-12 疼痛/卡住/RIR0 降重不反加", () => {
  it("0 负重疼痛保持 0，不反加一档", () => {
    const s = suggest(def({ inc: 0, startWeight: 0 }),
      [session(1, "2026-12-20", "x", "杠铃深蹲", [set(0, 10, { painLevel: 8 })])], 55);
    expect(s.kind).toBe("deload");
    expect(s.weight).toBe(0);
  });
  it("疼痛按疼的那组负荷降重，不拼全场最高", () => {
    const s = suggest(def(),
      [session(1, "2026-12-20", "x", "杠铃深蹲",
        [set(100, 6), set(60, 6, { painLevel: 8 })])], 55);
    expect(s.weight).toBe(55); // 60×0.9 按 2.5 取整，不是 100×0.9=90
    expect(s.reason).toContain("疼的那组 60kg");
  });
  it("轻微疼痛全满按疼组负荷稳住，不回到最高重", () => {
    const s = suggest(def(),
      [session(1, "2026-12-20", "x", "杠铃深蹲",
        [set(100, 10), set(60, 10, { painLevel: 4 })])], 55);
    expect(s.kind).toBe("hold");
    expect(s.weight).toBe(60);
  });
  it("卡住 0 负重保持 0；小负荷取整不高于原负荷", () => {
    const stuck = suggest(def({ inc: 0, startWeight: 0 }), [
      session(2, "2026-12-22", "x", "杠铃深蹲", [set(0, 5), set(0, 5)]),
      session(1, "2026-12-20", "x", "杠铃深蹲", [set(0, 5), set(0, 4)]),
    ], 55);
    expect(stuck.kind).toBe("deload");
    expect(stuck.weight).toBe(0);
    const small = suggest(def(), [
      session(2, "2026-12-22", "x", "杠铃深蹲", [set(2.5, 5), set(2.5, 5)]),
      session(1, "2026-12-20", "x", "杠铃深蹲", [set(2.5, 5), set(2.5, 4)]),
    ], 55);
    expect(small.weight).toBeLessThanOrEqual(2.5);
  });
  it("RIR0 全满退档不反加：0 保持 0，不足一档退到 0", () => {
    const bw = suggest(def({ inc: 0, startWeight: 0 }),
      [session(1, "2026-12-20", "x", "杠铃深蹲", [set(0, 10, { rir: 0 })])], 55);
    expect(bw.weight).toBe(0);
    const light = suggest(def(),
      [session(1, "2026-12-20", "x", "杠铃深蹲", [set(2, 10, { rir: 0 })])], 55);
    expect(light.weight).toBe(0);
  });
});

describe("P2-08 未来日期统一排除", () => {
  const today = new Date(2026, 11, 25);
  const sessions = [
    session(1, "2026-12-21", "x", "杠铃深蹲", [set(50, 5)]),
    session(2, "2026-12-28", "x", "杠铃深蹲", [set(200, 5)]),
    session(3, "2026-12-28", "y", "未来动作", [set(80, 5)]),
  ];
  it("exerciseProgress/e1rm/prList/statsOverview/动作名单不算未来", () => {
    expect(exerciseProgress(sessions, "杠铃深蹲", today).map((p) => p.maxWeight))
      .toEqual([50]);
    expect(e1rmExerciseNames(sessions, today)).toEqual(["杠铃深蹲"]);
    expect(trainedExerciseNames(sessions, today)).toEqual(["杠铃深蹲"]);
    const prs = prList(sessions, today);
    expect(prs).toHaveLength(1);
    expect(prs[0].maxWeight).toBe(50);
    expect(statsOverview(sessions, today)).toMatchObject({
      sessions: 1, totalSets: 1, lastDate: "2026-12-21",
    });
    expect(exerciseHistorySummary(sessions, "杠铃深蹲", today).sessions).toBe(1);
  });
  it("latestWeight 不取未来体重", () => {
    const s = seedState();
    s.weighIns = [
      { id: 1, date: "2026-12-20", weight: 55 },
      { id: 2, date: "2026-12-28", weight: 99 },
    ];
    expect(latestWeightOf(s, today)).toBe(55);
    expect(latestWeight(s, today)).toBe(55);
  });
});

describe("P2-09/P2-13 改名汇总别名一致、别名不传递闭包", () => {
  const sessions = [
    session(1, "2026-12-01", "tpl-杠铃深蹲", "杠铃深蹲", [set(60, 5)]),
    session(2, "2026-12-08", "lib-杠铃深蹲", "杠铃深蹲", [set(70, 5)]),
    session(3, "2026-12-15", "lib-杠铃深蹲", "深蹲（改名）", [set(80, 5)]),
  ];
  it("历史汇总与曲线同口径：按旧名数全三场，按新名与曲线同样只认一跳内", () => {
    const byOld = exerciseHistorySummary(sessions, "杠铃深蹲", new Date(2026, 11, 25));
    expect(byOld.sessions).toBe(3);
    expect(byOld.totalSets).toBe(3);
    expect(byOld.maxWeight).toBe(80);
    expect(byOld.lastSets).toEqual([{ weight: 80, reps: 5 }]);
    expect(byOld.points.map((p) => p.maxWeight)).toEqual([60, 70, 80]);
    // 一跳别名的取舍：新名锚点只认同 exId 的 lib 时代，
    // 但汇总场次与曲线点数一致，不再一边 exact name 一边别名对不上
    const byNew = exerciseHistorySummary(sessions, "深蹲（改名）", new Date(2026, 11, 25));
    expect(byNew.sessions).toBe(byNew.points.length);
    expect(byNew.maxWeight).toBe(80);
  });
  it("别名只扩一跳：链上第二跳不认", () => {
    const chain = [
      session(1, "2026-12-01", "id1", "动作A", [set(50, 5)]),
      session(2, "2026-12-02", "id2", "动作A", [set(60, 5)]),
      session(3, "2026-12-03", "id2", "动作B", [set(70, 5)]),
      session(4, "2026-12-04", "id3", "动作B", [set(80, 5)]),
      session(5, "2026-12-05", "id3", "动作C", [set(90, 5)]),
    ];
    const aliases = exerciseAliases({ exId: "id1", name: "动作A" }, chain);
    const entry = (exId: string, name: string) => ({ exId, name, sets: [] });
    expect(entryMatchesAliases(entry("id2", "动作B"), aliases)).toBe(true);
    expect(entryMatchesAliases(entry("id3", "动作B"), aliases)).toBe(false);
    expect(entryMatchesAliases(entry("id3", "动作C"), aliases)).toBe(false);
    // PR 榜不再把整条链并成一行
    expect(prList(chain, new Date(2026, 11, 25))).toHaveLength(2);
  });
});

describe("P2-10/P2-11 历史编辑 PR 全量重算与同日多场边界", () => {
  it("改早场重量后，后场 PR 跟着变（不留幽灵徽章）", () => {
    const sessions = [
      session(1, "2026-12-01", "x", "杠铃深蹲", [set(100, 5)]),
      session(2, "2026-12-08", "x", "杠铃深蹲", [set(90, 5)]),
    ];
    recomputeAllPRs(sessions);
    expect(sessions[0].entries[0].sets[0].pr).toBeNull(); // 第一次不算
    expect(sessions[1].entries[0].sets[0].pr).toBeNull();
    sessions[0].entries[0].sets[0].weight = 80; // 历史编辑改轻早场
    recomputeAllPRs(sessions);
    expect(sessions[1].entries[0].sets[0].pr)
      .toEqual({ type: "重量 PR", value: "90kg" });
    sessions[0].entries[0].sets[0].weight = 110; // 再改重，后场 PR 消失
    recomputeAllPRs(sessions);
    expect(sessions[1].entries[0].sets[0].pr).toBeNull();
  });
  it("同日多场按 id 先后比：第二场不越过第一场就不算 PR", () => {
    const later = session(2, "2026-12-20", "x", "杠铃深蹲", [set(90, 5)]);
    const earlier = session(1, "2026-12-20", "x", "杠铃深蹲", [set(100, 5)]);
    const base = session(0, "2026-12-13", "x", "杠铃深蹲", [set(80, 5)]);
    recomputeAllPRs([later, base, earlier]); // 数组乱序也按日期+id 重放
    expect(earlier.entries[0].sets[0].pr).toEqual({ type: "重量 PR", value: "100kg" });
    expect(later.entries[0].sets[0].pr).toBeNull();
    later.entries[0].sets[0].weight = 105;
    recomputeAllPRs([later, base, earlier]);
    expect(later.entries[0].sets[0].pr).toEqual({ type: "重量 PR", value: "105kg" });
  });
  it("热身/未打卡清 PR 且不进最好成绩；徒手比次数", () => {
    const sessions = [
      session(1, "2026-12-01", "p", "引体向上", [
        set(0, 10, { pr: { type: "次数 PR", value: "10次" } }),
        set(0, 20, { warmup: true, pr: { type: "次数 PR", value: "20次" } }),
        set(0, 18, { done: false, pr: { type: "次数 PR", value: "18次" } }),
      ]),
      session(2, "2026-12-08", "p", "引体向上", [set(0, 12)]),
    ];
    recomputeAllPRs(sessions);
    expect(sessions[0].entries[0].sets.map((s) => s.pr)).toEqual([null, null, null]);
    expect(sessions[1].entries[0].sets[0].pr)
      .toEqual({ type: "次数 PR", value: "12次" });
  });
  it("Tools 历史编辑走全量重算，不再只算被编辑那组", () => {
    const tools = readFileSync(new URL("../src/pages/Tools.tsx", import.meta.url), "utf8");
    expect(tools).toContain("recomputeAllPRs(draft.sessions)");
    expect(tools).not.toContain("recomputeSetPR");
  });
});

describe("P2-21/P2-22 AI 输出复核与发送告知", () => {
  const NOW = new Date(2027, 0, 6, 20, 0);
  function aiState(pain = 0) {
    const s = seedState();
    s.routines = JSON.parse(JSON.stringify(SEED_ROUTINES)) as typeof s.routines;
    s.settings = {
      heightCm: 180, targetWeight: 65.2, proteinTarget: 105, kcalTarget: 2100, restSec: 150,
    };
    s.weighIns = [{ id: 1, date: "2026-12-02", weight: 55.2 }];
    const squat = SEED_ROUTINES[0].exercises[0];
    s.sessions = [session(1, "2027-01-04", squat.exId, squat.name, [
      set(20, 10, pain ? { painLevel: pain } : {}),
      set(20, 10), set(20, 10),
    ])];
    return s;
  }
  it("提示词带硬约束与下次上限", () => {
    const prompt = aiCoachPrompt(aiState(), NOW);
    expect(prompt).toContain("硬约束");
    expect(prompt).toContain("下次上限 22.5kg");
    expect(prompt).toContain("不得建议加重");
  });
  it("展示过滤：超上限/另编营养目标/吃药/链接行去掉，合规行保留", () => {
    const out = filterAiCoachOutput([
      "杠铃深蹲下次用 30kg 做 6 次",
      "杠铃深蹲下次用 22.5kg 做 6 次",
      "蛋白质每天吃 300g",
      "蛋白质每天吃 105g，热量 2100大卡",
      "建议服用激素恢复",
      "参考 https://example.com/plan",
    ].join("\n"), aiState(), NOW);
    expect(out).not.toContain("30kg");
    expect(out).toContain("22.5kg");
    expect(out).not.toContain("300g");
    expect(out).toContain("105g");
    expect(out).not.toContain("激素");
    expect(out).not.toContain("example.com");
  });
  it("疼痛动作被建议加重整行过滤；全部违规给兜底文案", () => {
    const out = filterAiCoachOutput(
      "杠铃深蹲继续加重冲一冲\n杠铃深蹲别加重，降重做",
      aiState(8), NOW,
    );
    expect(out).not.toContain("继续加重");
    expect(out).toContain("别加重");
    expect(filterAiCoachOutput("杠铃深蹲继续加重", aiState(8), NOW))
      .toContain("没通过本地复核");
  });
  it("Coach/Settings/Food 发送告知写清发什么、不发什么", () => {
    const coach = readFileSync(new URL("../src/pages/Coach.tsx", import.meta.url), "utf8");
    expect(coach).toContain("filterAiCoachOutput");
    expect(coach).toContain("不发逐组原始记录、餐名明细和照片");
    const settings = readFileSync(
      new URL("../src/pages/Settings.tsx", import.meta.url), "utf8");
    expect(settings).toContain("不发逐组原始记录、餐名明细和照片");
    expect(settings).toContain("不发录音和训练记录");
    const food = readFileSync(new URL("../src/pages/Food.tsx", import.meta.url), "utf8");
    expect(food).toContain("不发训练记录和历史饮食");
  });
});
