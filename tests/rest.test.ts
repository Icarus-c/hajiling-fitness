import { describe, expect, it } from "vitest";
import {
  restAdviceForExercise, restSecondsForExercise, resolveRest,
} from "../src/core/rest";
import { parsePrefs } from "../src/core/prefs";

/** 他的 A/B/C 计划 16 个动作（含重复）期望休息秒数。 */
const PLAN16: [string, number][] = [
  // A
  ["杠铃深蹲", 180], ["杠铃卧推", 150], ["杠铃划船", 150],
  ["哑铃站姿推举", 150], ["器械腿弯举", 90],
  // B
  ["罗马尼亚硬拉", 180], ["高位下拉", 150], ["上斜杠铃卧推", 150],
  ["腿举机", 180], ["哑铃侧平举", 90],
  // C
  ["杠铃深蹲", 180], ["杠铃卧推", 150], ["坐姿绳索划船", 150],
  ["哑铃站姿推举", 150], ["绳索下压", 90], ["杠铃弯举", 90],
];

describe("restSecondsForExercise", () => {
  it("计划 16 动作：大复合180/一般复合150/孤立90", () => {
    expect(PLAN16).toHaveLength(16);
    for (const [name, sec] of PLAN16) {
      expect(restSecondsForExercise(name, 150), name).toBe(sec);
    }
  });

  it("未知动作走全局 fallback，坏 fallback 回退150", () => {
    expect(restSecondsForExercise("自创神秘动作", 120)).toBe(120);
    expect(restSecondsForExercise("", 105)).toBe(105);
    expect(restSecondsForExercise("自创神秘动作", 0)).toBe(150);
    expect(restSecondsForExercise("自创神秘动作", Number.NaN)).toBe(150);
  });

  it("库外动作按关键词判定，孤立词优先于复合词", () => {
    expect(restSecondsForExercise("史密斯机深蹲变式", 150)).toBe(180);
    expect(restSecondsForExercise("宽握高位下拉", 150)).toBe(150);
    expect(restSecondsForExercise("单臂绳索侧平举", 150)).toBe(90);
    // 直臂下压库内模式归下拉类，个例覆盖为孤立；库外变式按孤立词判定
    expect(restSecondsForExercise("直臂下压", 150)).toBe(90);
    expect(restSecondsForExercise("绳索直臂下压变式", 150)).toBe(90);
  });

  it("建议文案带类型与秒数", () => {
    expect(restAdviceForExercise("杠铃深蹲", 150).label).toBe("复合动作 · 建议歇 180 秒");
    expect(restAdviceForExercise("哑铃侧平举", 150).label).toBe("孤立动作 · 建议歇 90 秒");
    expect(restAdviceForExercise("自创神秘动作", 120).label).toBe("按全局设置歇 120 秒");
    expect(restAdviceForExercise("杠铃卧推", 150).kind).toBe("compound");
    expect(restAdviceForExercise("杠铃弯举", 150).kind).toBe("isolation");
    expect(restAdviceForExercise("自创神秘动作", 150).kind).toBe("fallback");
  });
});

describe("resolveRest", () => {
  it("自动开走建议值并带文案", () => {
    expect(resolveRest("杠铃深蹲", 150, true))
      .toEqual({ seconds: 180, label: "复合动作 · 建议歇 180 秒" });
    expect(resolveRest("绳索下压", 150, true).seconds).toBe(90);
  });

  it("自动关走全局秒数且无文案", () => {
    expect(resolveRest("杠铃深蹲", 120, false)).toEqual({ seconds: 120, label: null });
    expect(resolveRest("绳索下压", 120, false)).toEqual({ seconds: 120, label: null });
  });
});

describe("prefs autoRest", () => {
  it("默认开，旧数据无字段回退开，显式关保留，坏值回退开", () => {
    expect(parsePrefs(null).autoRest).toBe(true);
    expect(parsePrefs("{}").autoRest).toBe(true);
    expect(parsePrefs('{"autoRest":false}').autoRest).toBe(false);
    expect(parsePrefs('{"autoRest":"yes"}').autoRest).toBe(true);
  });
});
