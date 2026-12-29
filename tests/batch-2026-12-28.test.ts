import { describe, expect, it } from "vitest";
import { detectPR } from "../src/core/logic";
import { applyToggleSet, buildActiveWorkout, collectPRs } from "../src/core/workoutMachine";
import { prList } from "../src/core/stats";
import { customEndpointError } from "../src/core/ai";
import { muscleRecovery } from "../src/core/muscle";
import { aiWeeklyReportPrompt, stagnationOf } from "../src/core/coach";
import {
  decryptBackupText, encryptBackupText, validateEncryptedEnvelope,
} from "../src/core/backupCrypto";
import { seedState } from "../src/core/seed";
import type { ExerciseDef, Routine, Session, SetEntry } from "../src/core/types";

const set = (weight: number, reps: number, extra: Partial<SetEntry> = {}): SetEntry => ({
  weight, reps, rir: 3, warmup: false, done: true, pr: null, ...extra,
});
const session = (
  id: number, date: string, name: string, sets: SetEntry[], exId = name,
): Session => ({
  id, date, name: "全身 A", routineId: "r1",
  entries: [{ exId, name, sets }],
});
const pullup: ExerciseDef = {
  exId: "pullup", name: "引体向上", sets: 3, reps: 8, repsMin: 5, repsMax: 12,
  inc: 2.5, startWeight: 0, note: "",
};

describe("徒手次数 PR", () => {
  const hist = [session(1, "2027-01-04", "引体向上", [set(0, 8), set(0, 7)], "pullup")];
  it("次数超过历史判次数 PR", () => {
    expect(detectPR(pullup, set(0, 9), hist)).toEqual({ type: "次数 PR", value: "9次" });
  });
  it("没超过 / 无历史不判", () => {
    expect(detectPR(pullup, set(0, 8), hist)).toBeNull();
    expect(detectPR(pullup, set(0, 20), [])).toBeNull();
  });
  it("PR 榜收徒手动作并标 bodyweight", () => {
    const prs = prList([
      ...hist,
      session(2, "2027-01-11", "引体向上", [set(0, 10)], "pullup"),
      session(3, "2027-01-11", "杠铃深蹲", [set(60, 5)], "squat"),
    ], new Date(2027, 0, 12));
    const pu = prs.find((p) => p.name === "引体向上");
    expect(pu).toMatchObject({ bodyweight: true, maxReps: 10, maxRepsDate: "2027-01-11", recent: true });
    expect(prs.find((p) => p.name === "杠铃深蹲")?.bodyweight).toBe(false);
  });
});

describe("PR 本场去重", () => {
  const routine: Routine = {
    id: "r1", name: "全身 A", weekday: 1, letter: "A",
    exercises: [{
      exId: "squat", name: "杠铃深蹲", sets: 3, reps: 5, repsMin: 5, repsMax: 8,
      inc: 2.5, startWeight: 40, note: "",
    }],
  };
  const hist = [session(1, "2027-01-04", "杠铃深蹲", [set(40, 5)], "squat")];
  it("同场第二组同重量不再报，刷新高才报；清单只留最高一条", () => {
    const a = buildActiveWorkout(routine, hist, 55.2, "2027-01-11", 1000);
    a.entries[0].sets.forEach((s) => { s.weight = 42.5; s.reps = 5; });
    const first = applyToggleSet(a, [routine], hist, 0, 0);
    expect(first.prMsg).toContain("42.5kg");
    const second = applyToggleSet(a, [routine], hist, 0, 1);
    expect(second.prMsg).toBeNull();
    expect(a.entries[0].sets[1].pr).toBeNull();
    a.entries[0].sets[2].weight = 45;
    const third = applyToggleSet(a, [routine], hist, 0, 2);
    expect(third.prMsg).toContain("45kg");
    // 清单去重：同动作同类型只留最高
    a.entries[0].sets[1].pr = { type: "重量 PR", value: "42.5kg" };
    expect(collectPRs(a)).toEqual(["杠铃深蹲 重量 PR 45kg"]);
  });
});

describe("自定义 AI 接口 HTTPS 校验", () => {
  it("https 放行，http 公网拒绝，localhost 放行", () => {
    expect(customEndpointError("https://api.example.com/v1")).toBeNull();
    expect(customEndpointError("http://api.example.com/v1")).toContain("https");
    expect(customEndpointError("http://localhost:11434/v1")).toBeNull();
    expect(customEndpointError("http://127.0.0.1:8080/v1")).toBeNull();
  });
  it("空 / 格式坏 / 带账号密码拒绝", () => {
    expect(customEndpointError("")).toContain("填自定义接口地址");
    expect(customEndpointError("api.example.com")).toContain("格式不对");
    expect(customEndpointError("https://user:pass@api.example.com/v1")).toContain("账号密码");
    expect(customEndpointError("ftp://api.example.com")).toContain("https");
  });
});

describe("肌群恢复状态", () => {
  it("今昨恢复中、2-4天可再练、5天+久未练、没练过", () => {
    const sessions = [
      session(1, "2027-01-10", "杠铃卧推", [set(40, 8), set(40, 8)], "bench"),
      session(2, "2027-01-08", "杠铃划船", [set(40, 8)], "row"),
      session(3, "2027-01-03", "杠铃深蹲", [set(60, 5)], "squat"),
    ];
    const rec = muscleRecovery(sessions, new Date(2027, 0, 11));
    const by = (id: string) => rec.find((r) => r.def.id === id);
    expect(by("chest")).toMatchObject({ status: "recovering", daysSince: 1, lastSets: 2 });
    expect(by("back")).toMatchObject({ status: "ready", daysSince: 3 });
    expect(by("quads")).toMatchObject({ status: "fresh", daysSince: 8 });
    expect(by("biceps")).toMatchObject({ status: "never", daysSince: null });
  });
});

describe("停滞提示", () => {
  const histOf = (rows: [string, number, number][]) => rows.map(([date, w, r]) => ({
    date,
    entry: { exId: "squat", name: "杠铃深蹲", sets: [set(w, r)] },
  }));
  it("≥4次跨≥3周且近3次没进步判停滞", () => {
    const hist = histOf([
      ["2027-02-01", 60, 5], ["2027-01-25", 60, 5],
      ["2027-01-18", 60, 5], ["2027-01-11", 60, 5],
    ]);
    expect(stagnationOf(hist)).toMatchObject({ sessions: 4 });
  });
  it("有进步 / 次数不够 / 跨度太短不判", () => {
    expect(stagnationOf(histOf([
      ["2027-02-01", 62.5, 5], ["2027-01-25", 60, 5],
      ["2027-01-18", 60, 5], ["2027-01-11", 60, 5],
    ]))).toBeNull();
    expect(stagnationOf(histOf([
      ["2027-02-01", 60, 5], ["2027-01-25", 60, 5], ["2027-01-18", 60, 5],
    ]))).toBeNull();
    expect(stagnationOf(histOf([
      ["2027-01-11", 60, 5], ["2027-01-09", 60, 5],
      ["2027-01-07", 60, 5], ["2027-01-05", 60, 5],
    ]))).toBeNull();
  });
});

describe("备份可选密码加密", () => {
  it("加密→信封识别→解密还原；错密码报错", async () => {
    const plain = JSON.stringify({ hello: "账本", n: 42 });
    const env = await encryptBackupText(plain, "secret123");
    expect(validateEncryptedEnvelope(env).ok).toBe(true);
    expect(env.ciphertext).not.toContain("账本");
    await expect(decryptBackupText(env, "secret123")).resolves.toBe(plain);
    await expect(decryptBackupText(env, "wrong-pass")).rejects.toThrow("密码不对");
  });
  it("短密码拒绝；普通备份不是加密信封", async () => {
    await expect(encryptBackupText("x", "123")).rejects.toThrow("至少 6 位");
    expect(validateEncryptedEnvelope({ routines: [] }).ok).toBe(false);
    expect(validateEncryptedEnvelope(null).ok).toBe(false);
  });
});

describe("AI 周报提示词", () => {
  it("四节结构 + 周期 + 摘要", () => {
    const prompt = aiWeeklyReportPrompt(seedState(), new Date(2027, 0, 11));
    expect(prompt).toContain("本周完成");
    expect(prompt).toContain("下周安排");
    expect(prompt).toContain("周报周期");
  });
});
