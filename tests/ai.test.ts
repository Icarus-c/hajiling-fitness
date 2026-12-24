import { describe, expect, it } from "vitest";
import { aiErrorMessage, normalizeAiResponse, normalizeCustomEndpoint, parseMealJson, testAiConnection } from "../src/core/ai";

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

describe("AI 错误报错具体化", () => {
  it("智谱/OpenAI 式 error.message 带状态码与错误码", () => {
    const body = JSON.stringify({ error: { code: "1211", message: "模型不存在" } });
    expect(aiErrorMessage(400, body)).toBe("AI 服务报错（HTTP 400）：模型不存在（1211）");
  });
  it("通义顶层 code/message", () => {
    const body = JSON.stringify({ code: "InvalidApiKey", message: "Invalid API-key provided." });
    expect(aiErrorMessage(401, body)).toContain("HTTP 401");
    expect(aiErrorMessage(401, body)).toContain("Invalid API-key provided.（InvalidApiKey）");
  });
  it("Gemini error.message/status", () => {
    const body = JSON.stringify({ error: { code: 400, message: "API key not valid", status: "INVALID_ARGUMENT" } });
    expect(aiErrorMessage(400, body)).toContain("API key not valid（INVALID_ARGUMENT）");
  });
  it("绝不回显 Key，非 JSON 按状态码提示", () => {
    const body = JSON.stringify({ error: { message: "bad key sk-secret123" } });
    const out = aiErrorMessage(401, body, "sk-secret123");
    expect(out).not.toContain("sk-secret123");
    expect(out).toContain("***");
    expect(aiErrorMessage(429, "<html>busy</html>")).toContain("HTTP 429");
    expect(aiErrorMessage(404, "")).toContain("接口地址或模型名");
  });
});

describe("响应归一化（CapacitorHttp/fetch）", () => {
  it("data 是已解析对象", () => {
    const r = normalizeAiResponse(200, { choices: [{ message: { content: "好" } }] });
    expect(r.ok).toBe(true);
    expect(r.json?.choices).toBeDefined();
    expect(r.bodyText).toContain("好");
  });
  it("data 是 JSON 字符串", () => {
    const r = normalizeAiResponse(200, '{"candidates":[]}');
    expect(r.ok).toBe(true);
    expect(r.json).toEqual({ candidates: [] });
  });
  it("错误体对象/字符串都喂得进 aiErrorMessage", () => {
    const obj = normalizeAiResponse(400, { error: { code: "1211", message: "模型不存在" } });
    expect(obj.ok).toBe(false);
    expect(aiErrorMessage(obj.status, obj.bodyText)).toContain("模型不存在（1211）");
    const str = normalizeAiResponse(401, '{"code":"InvalidApiKey","message":"bad"}');
    expect(aiErrorMessage(str.status, str.bodyText)).toContain("HTTP 401");
  });
  it("非 JSON 文本/空响应 json 为 null", () => {
    expect(normalizeAiResponse(502, "<html>bad gateway</html>").json).toBeNull();
    expect(normalizeAiResponse(500, null).bodyText).toBe("");
    expect(normalizeAiResponse(500, undefined).ok).toBe(false);
  });
});
