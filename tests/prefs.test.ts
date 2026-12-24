import { afterEach, describe, expect, it } from "vitest";
import {
  convertWeight, DEFAULT_PREFS, formatWeight, fromDisplayWeight, loadPrefs, parsePrefs,
  PREFS_KEY, providerKey, providerModel, savePrefs, updatePrefs,
} from "../src/core/prefs";

function stubStorage() {
  const map = new Map<string, string>();
  (globalThis as Record<string, unknown>).localStorage = {
    getItem: (k: string) => map.get(k) ?? null,
    setItem: (k: string, v: string) => { map.set(k, v); },
    removeItem: (k: string) => { map.delete(k); },
  };
  return map;
}

afterEach(() => {
  delete (globalThis as Record<string, unknown>).localStorage;
});

describe("prefs 默认值与容错", () => {
  it("没存过就是默认值", () => {
    expect(parsePrefs(null)).toEqual(DEFAULT_PREFS);
    expect(parsePrefs("")).toEqual(DEFAULT_PREFS);
  });
  it("坏 JSON 回退默认值，不抛错", () => {
    expect(parsePrefs("{坏了")).toEqual(DEFAULT_PREFS);
    expect(parsePrefs("42")).toEqual(DEFAULT_PREFS);
    expect(parsePrefs("[1,2]")).toEqual(DEFAULT_PREFS);
    expect(parsePrefs("null")).toEqual(DEFAULT_PREFS);
  });
  it("字段类型不对逐项回退，合法字段保留", () => {
    const p = parsePrefs(JSON.stringify({
      showQuote: false,
      vibration: "yes",
      keepAwake: true,
      workoutReminder: 1,
      unit: "lb",
      extra: "忽略",
    }));
    expect(p).toEqual({
      ...DEFAULT_PREFS,
      showQuote: false,
      vibration: true,
      keepAwake: true,
      workoutReminder: false,
      unit: "kg",
    });
  });
  it("AI 配置坏值回退：服务商默认智谱、模型默认、key 清空", () => {
    const p = parsePrefs(JSON.stringify({
      mealMode: "voice", provider: "openai",
      zhipuKey: 123, qwenModel: "  ", geminiModel: "",
    }));
    expect(p.mealMode).toBe("manual");
    expect(p.provider).toBe("zhipu");
    expect(p.zhipuKey).toBe("");
    expect(p.qwenModel).toBe("qwen-vl-max");
    expect(p.geminiModel).toBe("gemini-2.5-flash");
    expect(p.zhipuModel).toBe("glm-4v-flash");
  });
  it("AI 配置合法值保留，各服务商 key 独立", () => {
    const p = parsePrefs(JSON.stringify({
      mealMode: "photo", provider: "qwen",
      zhipuKey: " zk ", qwenKey: "qk", geminiKey: "gk",
      qwenModel: "qwen2.5-vl-72b-instruct",
    }));
    expect(p.mealMode).toBe("photo");
    expect(p.provider).toBe("qwen");
    expect(p.zhipuKey).toBe("zk");
    expect(p.qwenKey).toBe("qk");
    expect(p.geminiKey).toBe("gk");
    expect(p.qwenModel).toBe("qwen2.5-vl-72b-instruct");
  });
  it("自定义服务商合法保留，key/模型/地址独立存", () => {
    const p = parsePrefs(JSON.stringify({
      provider: "custom", customKey: " ck ", customModel: " my-vl ",
      customBaseUrl: " https://api.example.com/v1 ",
    }));
    expect(p.provider).toBe("custom");
    expect(p.customKey).toBe("ck");
    expect(p.customModel).toBe("my-vl");
    expect(p.customBaseUrl).toBe("https://api.example.com/v1");
    expect(providerKey(p)).toBe("ck");
    expect(providerModel(p)).toBe("my-vl");
  });
  it("自定义字段坏值回退为空，模型不回填假名", () => {
    const p = parsePrefs(JSON.stringify({
      provider: "custom", customKey: 42, customModel: null, customBaseUrl: ["x"],
    }));
    expect(p.provider).toBe("custom");
    expect(p.customKey).toBe("");
    expect(p.customModel).toBe("");
    expect(p.customBaseUrl).toBe("");
    expect(DEFAULT_PREFS.customModel).toBe("");
    expect(DEFAULT_PREFS.customBaseUrl).toBe("");
  });
  it("教练模式默认离线，ai 合法保留、坏值回退离线", () => {
    expect(DEFAULT_PREFS.coachMode).toBe("offline");
    expect(parsePrefs('{"coachMode":"ai"}').coachMode).toBe("ai");
    expect(parsePrefs('{"coachMode":"online"}').coachMode).toBe("offline");
    expect(parsePrefs('{"coachMode":1}').coachMode).toBe("offline");
    expect(parsePrefs("{}").coachMode).toBe("offline");
  });
  it("unit 只认 jin，其余都按 kg", () => {
    expect(parsePrefs('{"unit":"jin"}').unit).toBe("jin");
    expect(parsePrefs('{"unit":"kg"}').unit).toBe("kg");
  });
});

describe("prefs 读写", () => {
  it("save 后 load 读回同一份", () => {
    stubStorage();
    const prefs = { ...DEFAULT_PREFS, showQuote: false, unit: "jin" as const };
    savePrefs(prefs);
    expect(loadPrefs()).toEqual(prefs);
  });
  it("updatePrefs 合并更新并落盘", () => {
    const map = stubStorage();
    const next = updatePrefs({ keepAwake: true });
    expect(next.keepAwake).toBe(true);
    expect(next.vibration).toBe(true);
    expect(JSON.parse(map.get(PREFS_KEY)!).keepAwake).toBe(true);
    expect(loadPrefs().keepAwake).toBe(true);
  });
  it("没有 localStorage 时 load 给默认值、save 不抛错", () => {
    expect(loadPrefs()).toEqual(DEFAULT_PREFS);
    expect(() => savePrefs(DEFAULT_PREFS)).not.toThrow();
  });
});

describe("体重单位换算", () => {
  it("斤 = kg × 2，保留一位小数", () => {
    expect(convertWeight(55.2, "jin")).toBe(110.4);
    expect(convertWeight(65.2, "jin")).toBe(130.4);
    expect(convertWeight(55.25, "jin")).toBe(110.5);
    expect(convertWeight(55.2, "kg")).toBe(55.2);
  });
  it("输入值换回 kg 存储，往返不跳字", () => {
    expect(fromDisplayWeight(130.4, "jin")).toBe(65.2);
    expect(fromDisplayWeight(130.5, "jin")).toBe(65.25);
    expect(convertWeight(fromDisplayWeight(130.5, "jin"), "jin")).toBe(130.5);
    expect(fromDisplayWeight(65.2, "kg")).toBe(65.2);
  });
  it("formatWeight 带单位", () => {
    expect(formatWeight(55.2, "kg")).toBe("55.2 kg");
    expect(formatWeight(55.2, "jin")).toBe("110.4 斤");
  });
});
