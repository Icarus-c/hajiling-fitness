import { afterEach, describe, expect, it } from "vitest";
import {
  convertWeight, DEFAULT_PREFS, formatWeight, fromDisplayWeight, loadPrefs, parsePrefs,
  PREFS_KEY, storedProviderKey, providerModel, storedCoachProviderKey, coachProviderModel, savePrefs, updatePrefs,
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

describe("性别偏好", () => {
  it("默认未选，坏值回退，合法值保留", async () => {
    const { parsePrefs, DEFAULT_PREFS } = await import("../src/core/prefs");
    expect(DEFAULT_PREFS.gender).toBe("");
    expect(parsePrefs(JSON.stringify({ gender: "x" })).gender).toBe("");
    expect(parsePrefs(JSON.stringify({ gender: "female" })).gender).toBe("female");
    expect(parsePrefs(JSON.stringify({ gender: "male" })).gender).toBe("male");
  });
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
    expect(p.zhipuKeyCipher).toBe("");
    expect(p.qwenModel).toBe("qwen3-vl-plus");
    expect(p.geminiModel).toBe("gemini-2.5-flash");
    expect(p.zhipuModel).toBe("glm-4.6v-flash");
  });
  it("智谱旧默认模型自动升级，自填模型保留", () => {
    const p = parsePrefs(JSON.stringify({
      zhipuModel: "glm-4v-flash", coachZhipuModel: "glm-4v-flash",
    }));
    expect(p.zhipuModel).toBe("glm-4.6v-flash");
    expect(p.coachZhipuModel).toBe("glm-4.6v-flash");
    const custom = parsePrefs(JSON.stringify({ zhipuModel: "glm-4v-plus" }));
    expect(custom.zhipuModel).toBe("glm-4v-plus");
  });
  it("AI 配置合法值保留，各服务商 key 独立", () => {
    const p = parsePrefs(JSON.stringify({
      mealMode: "photo", provider: "qwen",
      zhipuKey: " zk ", qwenKey: "qk", geminiKey: "gk",
      qwenModel: "qwen2.5-vl-72b-instruct",
    }));
    expect(p.mealMode).toBe("photo");
    expect(p.provider).toBe("qwen");
    expect(p.zhipuKeyCipher).toBe("zk");
    expect(p.qwenKeyCipher).toBe("qk");
    expect(p.geminiKeyCipher).toBe("gk");
    expect(p.qwenModel).toBe("qwen2.5-vl-72b-instruct");
  });
  it("自定义服务商合法保留，key/模型/地址独立存", () => {
    const p = parsePrefs(JSON.stringify({
      provider: "custom", customKey: " ck ", customModel: " my-vl ",
      customBaseUrl: " https://api.example.com/v1 ",
    }));
    expect(p.provider).toBe("custom");
    expect(p.customKeyCipher).toBe("ck");
    expect(p.customModel).toBe("my-vl");
    expect(p.customBaseUrl).toBe("https://api.example.com/v1");
    expect(storedProviderKey(p)).toBe("ck");
    expect(providerModel(p)).toBe("my-vl");
  });
  it("自定义字段坏值回退为空，模型不回填假名", () => {
    const p = parsePrefs(JSON.stringify({
      provider: "custom", customKey: 42, customModel: null, customBaseUrl: ["x"],
    }));
    expect(p.provider).toBe("custom");
    expect(p.customKeyCipher).toBe("");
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
  it("耳机语音单开关：默认开，旧三开关任一关着迁移为关", () => {
    expect(DEFAULT_PREFS.earbudVoice).toBe(true);
    expect(parsePrefs("{}").earbudVoice).toBe(true);
    expect(parsePrefs('{"earbudVoice":false}').earbudVoice).toBe(false);
    expect(parsePrefs('{"earbudTakeover":false}').earbudVoice).toBe(false);
    expect(parsePrefs('{"voiceEnabled":false}').earbudVoice).toBe(false);
    expect(parsePrefs('{"musicPauseResume":false}').earbudVoice).toBe(true);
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
  it("Key 落盘键名沿用旧版、值是密文形态，内部 Cipher 名不进存档", () => {
    const map = stubStorage();
    savePrefs({ ...DEFAULT_PREFS, zhipuKeyCipher: "keystore:v1:abc", coachQwenKeyCipher: "keystore:v1:def" });
    const raw = JSON.parse(map.get(PREFS_KEY)!);
    expect(raw.zhipuKey).toBe("keystore:v1:abc");
    expect(raw.coachQwenKey).toBe("keystore:v1:def");
    expect(raw.zhipuKeyCipher).toBeUndefined();
    expect(loadPrefs().zhipuKeyCipher).toBe("keystore:v1:abc");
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
  it("教练侧配置与拍照侧互相独立", () => {
    const p = parsePrefs(JSON.stringify({
      provider: "zhipu", zhipuKey: "meal-key",
      coachProvider: "qwen", coachQwenKey: "coach-key", coachQwenModel: "qwen-max",
    }));
    expect(storedProviderKey(p)).toBe("meal-key");
    expect(storedCoachProviderKey(p)).toBe("coach-key");
    expect(coachProviderModel(p)).toBe("qwen-max");
    expect(p.coachZhipuKeyCipher).toBe("");
  });
  it("教练侧坏值回退：服务商智谱、模型默认、key 清空", () => {
    const p = parsePrefs(JSON.stringify({
      coachProvider: "openai", coachZhipuKey: 7, coachQwenModel: " ",
      coachCustomModel: null, coachCustomBaseUrl: ["x"],
    }));
    expect(p.coachProvider).toBe("zhipu");
    expect(p.coachZhipuKeyCipher).toBe("");
    expect(p.coachQwenModel).toBe("qwen3-vl-plus");
    expect(p.coachCustomModel).toBe("");
    expect(p.coachCustomBaseUrl).toBe("");
    expect(DEFAULT_PREFS.coachProvider).toBe("zhipu");
    expect(DEFAULT_PREFS.coachMode).toBe("offline");
  });
});

describe("prefs 节日主题与简洁模式", () => {
  it("默认节日主题开、简洁模式关", () => {
    expect(DEFAULT_PREFS.festivalTheme).toBe(true);
    expect(DEFAULT_PREFS.simpleMode).toBe(false);
    const p = parsePrefs(null);
    expect(p.festivalTheme).toBe(true);
    expect(p.simpleMode).toBe(false);
  });
  it("坏值逐项回退，合法值保留", () => {
    const p = parsePrefs(JSON.stringify({ festivalTheme: "off", simpleMode: 1 }));
    expect(p.festivalTheme).toBe(true);
    expect(p.simpleMode).toBe(false);
    const q = parsePrefs(JSON.stringify({ festivalTheme: false, simpleMode: true }));
    expect(q.festivalTheme).toBe(false);
    expect(q.simpleMode).toBe(true);
  });
});
