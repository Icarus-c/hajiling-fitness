import { describe, expect, it } from "vitest";
import { looksLikeBackup, validateBackup } from "../src/core/backup";
import { seedState } from "../src/core/seed";
import type { AppState } from "../src/core/types";

function fullBackup(): AppState {
  const s = seedState();
  s.settings = { heightCm: 180, targetWeight: 65.2, proteinTarget: 105, restSec: 150 };
  s.routines = [{
    id: "a", name: "全身A", weekday: 1, letter: "A",
    exercises: [{
      exId: "0043", name: "杠铃深蹲", sets: 3, reps: 8,
      repsMin: 6, repsMax: 10, inc: 2.5, startWeight: 40, note: "",
    }],
  }];
  s.weighIns = [{ id: 1, date: "2026-12-25", weight: 55.2 }];
  s.food = [{ id: 2, date: "2026-12-25", name: "鸡胸", protein: 40 }];
  s.sessions = [{
    id: 3, date: "2026-12-24", name: "全身A", routineId: "a",
    entries: [{
      exId: "0043", name: "杠铃深蹲",
      sets: [{ weight: 40, reps: 8, rir: 3, warmup: false, done: true, pr: null }],
    }],
  }];
  return s;
}

describe("完整备份校验", () => {
  it("完整备份原样通过", () => {
    const r = validateBackup(fullBackup());
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.state.routines[0].exercises[0].name).toBe("杠铃深蹲");
      expect(r.state.food[0].protein).toBe(40);
      expect(r.state.sessions[0].entries[0].sets[0].weight).toBe(40);
    }
  });

  it("缺字段补默认：旧备份只有 routines 也能导", () => {
    const r = validateBackup({ routines: fullBackup().routines });
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.state.settings.restSec).toBe(150);
      expect(r.state.food).toEqual([]);
      expect(r.state.sessions).toEqual([]);
      expect(r.state.active).toBeNull();
    }
  });

  it("food:null 明确拒绝并指出位置", () => {
    const bad = { ...fullBackup(), food: null };
    const r = validateBackup(bad);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error).toContain("food");
  });

  it("sessions 缺 entries 拒绝", () => {
    const bad = fullBackup() as unknown as Record<string, unknown>;
    bad.sessions = [{ id: 1, date: "2026-12-24", name: "全身A", routineId: "a" }];
    const r = validateBackup(bad);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error).toContain("entries");
  });

  it("active 半截拒绝（缺 entries / 缺 startedAt）", () => {
    const a = validateBackup({ ...fullBackup(), active: { name: "全身A" } });
    expect(a.ok).toBe(false);
    const b = validateBackup({
      ...fullBackup(),
      active: {
        routineId: "a", name: "全身A", date: "2026-12-25",
        entries: [{
          exId: "0043", name: "杠铃深蹲", note: "", repsMin: 6, repsMax: 10, inc: 2.5,
          suggestion: { weight: 40, reps: 8, kind: "hold", reason: "" },
          sets: [{ weight: 40, reps: 8, rir: 3, warmup: false, done: false, pr: null }],
        }],
      },
    });
    expect(b.ok).toBe(false);
    if (!b.ok) expect(b.error).toContain("startedAt");
  });

  it("active 完整可导，active:null 合法", () => {
    const s = fullBackup();
    s.active = {
      routineId: "a", name: "全身A", date: "2026-12-25", startedAt: 1766700000000,
      entries: [{
        exId: "0043", name: "杠铃深蹲", note: "", repsMin: 6, repsMax: 10, inc: 2.5,
        suggestion: { weight: 42.5, reps: 8, kind: "add", reason: "上次全达标" },
        sets: [{ weight: 42.5, reps: 8, rir: 3, warmup: false, done: false, pr: null }],
      }],
    };
    expect(validateBackup(s).ok).toBe(true);
    expect(validateBackup({ ...fullBackup(), active: null }).ok).toBe(true);
  });

  it("类型坏拒绝：settings 字段是字符串、weekday 越界、日期不存在", () => {
    expect(validateBackup({ settings: { restSec: "150" } }).ok).toBe(false);
    const r = fullBackup();
    r.routines[0].weekday = 9;
    expect(validateBackup(r).ok).toBe(false);
    const w = fullBackup();
    w.weighIns[0].date = "2026-02-30";
    expect(validateBackup(w).ok).toBe(false);
  });

  it("未知字段丢弃，不带进账本", () => {
    const r = validateBackup({ ...fullBackup(), evil: "<script>", prefs: { zhipuKey: "x" } });
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect("evil" in r.state).toBe(false);
      expect(JSON.stringify(r.state)).not.toContain("zhipuKey");
    }
  });

  it("根不是对象拒绝", () => {
    expect(validateBackup(null).ok).toBe(false);
    expect(validateBackup([1, 2]).ok).toBe(false);
    expect(validateBackup("x").ok).toBe(false);
  });

  it("looksLikeBackup：账本字段认备份，openGym week 不认，简单计划不认", () => {
    expect(looksLikeBackup({ settings: {}, routines: [] })).toBe(false); // 单独 settings 不误判备份
    expect(looksLikeBackup({ settings: {}, sessions: [] })).toBe(true);
    expect(looksLikeBackup({ sessions: [] })).toBe(true);
    expect(looksLikeBackup({ week: { 1: ["a"] }, routines: [] })).toBe(false);
    expect(looksLikeBackup({ routines: [{ name: "全身A", weekday: 1, exercises: [] }] })).toBe(false);
  });
});
