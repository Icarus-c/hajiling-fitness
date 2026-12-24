import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { parseOpenGym, toOpenGymPlan, type OpenGymFile } from "../src/core/opengym";
import { seedState } from "../src/core/seed";

// 用户真实 openGym 导出文件（在本机 workspace 里；推到 GitHub 后不存在则跳过这组）
const PLAN_PATH = resolve(process.cwd(), "../../../../../user/files/opengym-plan-2026-12-23_1_l856.json");
const BACKUP_PATH = resolve(process.cwd(), "../../../../../user/files/opengym-backup-2026-12-23_0_yxw6.json");
const hasRealFiles = existsSync(PLAN_PATH) && existsSync(BACKUP_PATH);

describe.skipIf(!hasRealFiles)("openGym 真实文件往返", () => {
  it("计划文件：3 个训练日、周一三五、16 个动作", () => {
    const json = JSON.parse(readFileSync(PLAN_PATH, "utf8")) as OpenGymFile;
    const parsed = parseOpenGym(json);
    expect(parsed.routines).toHaveLength(3);
    expect(parsed.routines.map((r) => r.weekday)).toEqual([1, 3, 5]);
    expect(parsed.routines.map((r) => r.letter)).toEqual(["A", "B", "C"]);
    const total = parsed.routines.reduce((n, r) => n + r.exercises.length, 0);
    expect(total).toBe(16);
    expect(parsed.routines[0].exercises[0].name).toBe("杠铃深蹲");
  });

  it("备份文件：目标65.2、休息150、体重55.2", () => {
    const json = JSON.parse(readFileSync(BACKUP_PATH, "utf8")) as OpenGymFile;
    const parsed = parseOpenGym(json);
    expect(parsed.targetWeight).toBe(65.2);
    expect(parsed.restSec).toBe(150);
    expect(parsed.weighIns.length).toBeGreaterThan(0);
    expect(parsed.weighIns[parsed.weighIns.length - 1].weight).toBe(55.2);
  });

  it("导入 → 导出 → 再导入，计划不丢", () => {
    const json = JSON.parse(readFileSync(BACKUP_PATH, "utf8")) as OpenGymFile;
    const first = parseOpenGym(json);
    const state = seedState();
    state.routines = first.routines;
    const exported = toOpenGymPlan(state);
    const second = parseOpenGym(exported);
    expect(second.routines.map((r) => r.weekday)).toEqual(
      first.routines.map((r) => r.weekday),
    );
    expect(second.routines.map((r) => r.name)).toEqual(first.routines.map((r) => r.name));
    expect(
      second.routines.flatMap((r) => r.exercises.map((e) => e.name)),
    ).toEqual(first.routines.flatMap((r) => r.exercises.map((e) => e.name)));
    expect(
      second.routines.flatMap((r) => r.exercises.map((e) => [e.sets, e.repsMin, e.repsMax, e.inc])),
    ).toEqual(
      first.routines.flatMap((r) => r.exercises.map((e) => [e.sets, e.repsMin, e.repsMax, e.inc])),
    );
  });
});

describe("openGym 解析容错", () => {
  it("非 openGym 文件报错", () => {
    expect(() => parseOpenGym({} as OpenGymFile)).toThrow("不是 openGym");
  });
  it("没有排进周计划报错", () => {
    expect(() => parseOpenGym({ routines: [], week: {} })).toThrow("没有排进周计划");
  });
});
