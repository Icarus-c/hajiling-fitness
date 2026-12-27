import { describe, expect, it } from "vitest";
import {
  buildVoiceAiPrompt, parseVoiceAiJson, shouldUseVoiceAiFallback,
  voiceAiResultLabel,
} from "../src/core/voiceAi";
import { DEFAULT_PREFS, parsePrefs } from "../src/core/prefs";
import { pickVoiceAiSlot } from "../src/components/voiceAiFallback";

describe("语音 AI 兜底开关", () => {
  it("默认开，可关，坏值回退开", () => {
    expect(DEFAULT_PREFS.voiceAiFallback).toBe(true);
    expect(parsePrefs("{}").voiceAiFallback).toBe(true);
    expect(parsePrefs('{"voiceAiFallback":false}').voiceAiFallback).toBe(false);
    expect(parsePrefs('{"voiceAiFallback":"no"}').voiceAiFallback).toBe(true);
  });
});

describe("shouldUseVoiceAiFallback", () => {
  it("未知自然句送 AI，否定/黑名单不送", () => {
    expect(shouldUseVoiceAiFallback("这个重量我感觉还能再冲一下")).toBe(true);
    expect(shouldUseVoiceAiFallback("卧推上次做了几个呀")).toBe(true);
    expect(shouldUseVoiceAiFallback("不要打卡")).toBe(false);
    expect(shouldUseVoiceAiFallback("别加重量")).toBe(false);
    expect(shouldUseVoiceAiFallback("好")).toBe(false);
    expect(shouldUseVoiceAiFallback("")).toBe(false);
  });
});

describe("buildVoiceAiPrompt", () => {
  it("含原句、上下文、全部指令格式与 unknown 规则", () => {
    const p = buildVoiceAiPrompt("帮我把刚才那个再整一遍", {
      currentExercise: "杠铃卧推",
      exercises: ["杠铃卧推", "杠铃划船"],
    });
    expect(p).toContain("帮我把刚才那个再整一遍");
    expect(p).toContain("杠铃卧推");
    expect(p).toContain('"kind":"repeatLast"');
    expect(p).toContain('"kind":"smartAdd"');
    expect(p).toContain('"kind":"unknown"');
    expect(p).toContain("只返回一个 JSON");
  });
});

describe("parseVoiceAiJson", () => {
  it("合法指令（含代码块包裹）", () => {
    expect(parseVoiceAiJson('{"kind":"check"}'))
      .toEqual({ type: "command", cmd: { kind: "check" } });
    expect(parseVoiceAiJson('```json\n{"kind":"weightDelta","delta":-2.5}\n```'))
      .toEqual({ type: "command", cmd: { kind: "weightDelta", delta: -2.5 } });
    expect(parseVoiceAiJson('{"kind":"rest"}'))
      .toEqual({ type: "command", cmd: { kind: "rest" } });
    expect(parseVoiceAiJson('{"kind":"rest","seconds":9999}'))
      .toEqual({ type: "command", cmd: { kind: "rest", seconds: 600 } });
    expect(parseVoiceAiJson('{"kind":"queryLast","name":"杠铃卧推"}'))
      .toEqual({ type: "command", cmd: { kind: "queryLast", name: "杠铃卧推" } });
    expect(parseVoiceAiJson('{"kind":"adjustByInc","sign":-1}'))
      .toEqual({ type: "command", cmd: { kind: "adjustByInc", sign: -1 } });
  });
  it("合法 smartAdd", () => {
    expect(parseVoiceAiJson('{"kind":"smartAdd","name":"杠铃卧推","sets":3,"reps":8,"weight":60}'))
      .toEqual({ type: "smartAdd", smart: { name: "杠铃卧推", sets: 3, reps: 8, weight: 60 } });
  });
  it("unknown/坏 JSON/越界一律 null", () => {
    expect(parseVoiceAiJson('{"kind":"unknown"}')).toBeNull();
    expect(parseVoiceAiJson('{"kind":"deleteEverything"}')).toBeNull();
    expect(parseVoiceAiJson("不是 JSON")).toBeNull();
    expect(parseVoiceAiJson('{"kind":"weightDelta","delta":0}')).toBeNull();
    expect(parseVoiceAiJson('{"kind":"weightDelta","delta":500}')).toBeNull();
    expect(parseVoiceAiJson('{"kind":"correctReps","reps":2.5}')).toBeNull();
    expect(parseVoiceAiJson('{"kind":"adjustByInc","sign":2}')).toBeNull();
    expect(parseVoiceAiJson('{"kind":"smartAdd","name":"","sets":3,"reps":8,"weight":60}')).toBeNull();
    expect(parseVoiceAiJson('{"kind":"smartAdd","name":"卧推","sets":99,"reps":8,"weight":60}')).toBeNull();
  });
  it("确认文案", () => {
    expect(voiceAiResultLabel({ type: "command", cmd: { kind: "repeatLast" } }))
      .toContain("同上");
    expect(voiceAiResultLabel({
      type: "smartAdd", smart: { name: "杠铃卧推", sets: 3, reps: 8, weight: 60 },
    })).toContain("杠铃卧推");
  });
});

describe("pickVoiceAiSlot", () => {
  it("餐食优先，餐食没配用教练，都没配 null", () => {
    const base = { ...DEFAULT_PREFS };
    expect(pickVoiceAiSlot(base)).toBeNull();
    expect(pickVoiceAiSlot({ ...base, coachZhipuKeyCipher: "x" })?.scope).toBe("coach");
    expect(pickVoiceAiSlot({
      ...base, zhipuKeyCipher: "x", coachZhipuKeyCipher: "y",
    })?.scope).toBe("meal");
    // 自定义餐食缺地址视为没配完整，落到教练
    expect(pickVoiceAiSlot({
      ...base, provider: "custom", customKeyCipher: "x", coachZhipuKeyCipher: "y",
    })?.scope).toBe("coach");
  });
});
