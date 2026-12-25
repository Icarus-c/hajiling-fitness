import { describe, expect, it } from "vitest";
import {
  formatSetInput, isSetInputDraft, parseSetInput, shouldSyncSetInput,
} from "../src/core/setInput";

describe("训练页重量/次数输入解析", () => {
  it("连续输入 62.5：中间态不提交，完整值才提交", () => {
    expect(parseSetInput("6", "weight")).toBe(6);
    expect(parseSetInput("62", "weight")).toBe(62);
    expect(parseSetInput("62.", "weight")).toBeNull();
    expect(parseSetInput("62.5", "weight")).toBe(62.5);
  });

  it("删空/非法不提交，失焦回退", () => {
    expect(parseSetInput("", "weight")).toBeNull();
    expect(parseSetInput("abc", "weight")).toBeNull();
    expect(parseSetInput("-5", "weight")).toBeNull();
    expect(isSetInputDraft("")).toBe(true);
    expect(isSetInputDraft("62.")).toBe(true);
    expect(isSetInputDraft("62.5")).toBe(false);
  });

  it("逗号小数点也认", () => {
    expect(parseSetInput("62,5", "weight")).toBe(62.5);
  });

  it("次数只认非负整数", () => {
    expect(parseSetInput("8", "reps")).toBe(8);
    expect(parseSetInput("0", "reps")).toBe(0);
    expect(parseSetInput("8.5", "reps")).toBeNull();
    expect(parseSetInput("", "reps")).toBeNull();
  });

  it("外部同步：聚焦编辑中不抢字，未聚焦同步建议刷新", () => {
    expect(shouldSyncSetInput(true)).toBe(false);
    expect(shouldSyncSetInput(false)).toBe(true);
  });

  it("格式化不带无意义尾零", () => {
    expect(formatSetInput(62.5)).toBe("62.5");
    expect(formatSetInput(60)).toBe("60");
    expect(formatSetInput(0)).toBe("0");
  });
});

import { carryForwardSets } from "../src/core/setInput";

describe("打卡后后续组带入实际值", () => {
  const mk = (weight: number, reps: number, done = false, warmup = false) =>
    ({ weight, reps, done, warmup });
  it("仍是建议预填的后续组跟上，用户改过的不覆盖", () => {
    const sets = [mk(62.5, 8, true), mk(60, 8), mk(55, 10), mk(60, 8, true), mk(30, 8, false, true)];
    const out = carryForwardSets(sets, 0, { weight: 60, reps: 8 });
    expect(out[1]).toEqual(mk(62.5, 8));
    expect(out[2]).toEqual(mk(55, 10));
    expect(out[3]).toEqual(mk(60, 8, true));
    expect(out[4]).toEqual(mk(30, 8, false, true));
  });
});
