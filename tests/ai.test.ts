import { describe, expect, it } from "vitest";
import { normalizeCustomEndpoint, parseMealJson, testAiConnection } from "../src/core/ai";

describe("拍照识别 JSON 解析", () => {
  it("标准 JSON", () => {
    expect(parseMealJson('{"name":"鸡胸肉饭","protein":42,"note":"鸡胸约150g"}'))
      .toEqual({ name: "鸡胸肉饭", protein: 42, note: "鸡胸约150g" });
  });
  it("容忍代码块和前后废话，克数取整", () => {
    const r = parseMealJson('```json\n{"name":"鸡蛋牛奶","protein":14.6,"note":""}\n```');
    expect(r.protein).toBe(15);
    expect(r.name).toBe("鸡蛋牛奶");
  });
  it("没 JSON / 克数不合法就抛错", () => {
    expect(() => parseMealJson("看不出来")).toThrow();
    expect(() => parseMealJson('{"name":"x","protein":0}')).toThrow();
    expect(() => parseMealJson('{"name":"x","protein":"多"}')).toThrow();
  });
});

describe("自定义接口地址补全", () => {
  it("填到 /v1 自动补 /chat/completions", () => {
    expect(normalizeCustomEndpoint("https://api.example.com/v1"))
      .toBe("https://api.example.com/v1/chat/completions");
  });
  it("完整地址不重复补，尾斜杠去掉", () => {
    expect(normalizeCustomEndpoint("https://api.example.com/v1/chat/completions"))
      .toBe("https://api.example.com/v1/chat/completions");
    expect(normalizeCustomEndpoint("https://api.example.com/v1/"))
      .toBe("https://api.example.com/v1/chat/completions");
    expect(normalizeCustomEndpoint("  https://api.example.com/v1///  "))
      .toBe("https://api.example.com/v1/chat/completions");
  });
  it("没填返回空串", () => {
    expect(normalizeCustomEndpoint("")).toBe("");
    expect(normalizeCustomEndpoint("   ")).toBe("");
  });
  it("自定义没填地址/模型时报错提示去设置补全，不发请求", async () => {
    await expect(testAiConnection("custom", "k", "m", "")).rejects.toThrow("接口地址");
    await expect(testAiConnection("custom", "k", "  ", "https://api.example.com/v1"))
      .rejects.toThrow("模型名");
  });
});
