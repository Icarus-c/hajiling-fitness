/**
 * 拍照识别一餐：智谱 GLM / 通义千问 / 自定义（OpenAI 兼容）/ Gemini。
 * 原生环境走 CapacitorHttp（绕 WebView CORS，智谱接口不带 CORS 头 fetch 会被拦），
 * 网页预览走 fetch。Key 只从本机 prefs 读、只发给所选服务商，绝不写日志。
 */
import { Capacitor, CapacitorHttp } from "@capacitor/core";
import type { AiProvider } from "./prefs";

/**
 * 自定义接口地址补全：容忍填到 /v1 或完整 /chat/completions，去掉尾斜杠。
 * 没填返回空串，调用处报错提示去设置补全。
 */
/**
 * 自定义接口地址校验：必须 https（Key 会以 Bearer 头发出，明文 http 等于裸奔）；
 * 仅本机回环（localhost/127.0.0.1/::1，本地模型调试）放行 http。
 * 返回 null=可用，字符串=给用户看的拒绝原因。
 */
export function customEndpointError(baseUrl: string): string | null {
  const u = baseUrl.trim();
  if (!u) return "先去设置 · AI 配置填自定义接口地址";
  let url: URL;
  try {
    url = new URL(u);
  } catch {
    return "自定义接口地址格式不对，要填完整地址，如 https://api.example.com/v1";
  }
  if (url.username || url.password) return "接口地址里别带账号密码，Key 填在下面 Key 框里";
  // query/hash 里常被塞 token，且拼 /chat/completions 时会拼到 ? 后面变成
  // 坏地址：一律拒绝，让用户填干净的 base 地址（Key 走 Key 框的 Bearer 头）。
  if (url.search || url.hash) {
    return "接口地址别带 ?参数 或 #锚点，只填到 /v1 这样的干净地址，Key 填在下面 Key 框里";
  }
  const loopback = url.hostname === "localhost" || url.hostname === "127.0.0.1"
    || url.hostname === "[::1]" || url.hostname === "::1";
  if (url.protocol === "https:") return null;
  if (url.protocol === "http:" && loopback) return null;
  return "自定义接口必须用 https 地址（http 会把 Key 明文发出去）；只有本机 localhost 调试可用 http";
}

export function normalizeCustomEndpoint(baseUrl: string): string {
  // 防御第二层：customEndpointError 已拒绝 query/hash，这里再剥掉，
  // 免得绕过校验的调用把 /chat/completions 拼进 ?参数 里发坏地址。
  const u = baseUrl.trim().split(/[?#]/)[0].replace(/\/+$/, "");
  if (!u) return "";
  return u.endsWith("/chat/completions") ? u : `${u}/chat/completions`;
}

const OPENAI_COMPAT: Partial<Record<AiProvider, string>> = {
  zhipu: "https://open.bigmodel.cn/api/paas/v4/chat/completions",
  qwen: "https://dashscope.aliyuncs.com/compatible-mode/v1/chat/completions",
};

export interface MealRecognition {
  name: string;
  protein: number;
  /** 热量估算 kcal；模型没给/给坏了为 undefined，不挡蛋白质入账 */
  kcal?: number;
  note: string;
}

const PROMPT =
  "这是我这一餐的照片。估算这餐的蛋白质总克数和总热量（千卡）。" +
  '只返回 JSON，不要任何其他文字：{"name":"食物名（简短中文）","protein":蛋白质克数数字,"kcal":热量千卡数字,"note":"估算依据一句话"}';


/**
 * 把服务商错误响应翻成具体报错：HTTP 状态码 + 服务端 message。
 * 兼容智谱/通义/自定义（OpenAI 式 error.message、通义顶层 code/message）
 * 与 Gemini（error.message/status）。绝不回显 Key（出现就打码），超长截断。
 */
export function aiErrorMessage(status: number, body: string, key = ""): string {
  let msg = "";
  try {
    const j = JSON.parse(body) as Record<string, unknown>;
    const err = j.error as Record<string, unknown> | string | undefined;
    if (err && typeof err === "object") {
      if (typeof err.message === "string") msg = err.message;
      const code = err.status ?? err.code;
      if (msg && code !== undefined && String(code) !== String(status)) {
        msg = `${msg}（${String(code)}）`;
      }
    } else if (typeof err === "string") {
      msg = err;
    }
    if (!msg && typeof j.message === "string") {
      msg = j.message;
      if (j.code !== undefined) msg = `${msg}（${String(j.code)}）`;
    }
    if (!msg && typeof j.msg === "string") msg = j.msg;
  } catch {
    /* 非 JSON 响应不硬凑，下面按状态码给提示 */
  }
  msg = msg.trim();
  if (key && msg.includes(key)) msg = msg.split(key).join("***");
  if (msg.length > 160) msg = `${msg.slice(0, 160)}…`;
  if (msg) return `AI 服务报错（HTTP ${status}）：${msg}`;
  if (status === 400) return "AI 服务报错（HTTP 400）：请求或模型名不对，去设置里检查一下";
  if (status === 401 || status === 403) return `AI 服务报错（HTTP ${status}）：Key 不对或没权限，去设置里检查一下`;
  if (status === 404) return "AI 服务报错（HTTP 404）：接口地址或模型名不对，去设置里检查一下";
  if (status === 429) return "AI 服务报错（HTTP 429）：免费额度用完了或太频繁，稍后再试";
  return `AI 服务报错（HTTP ${status}），稍后再试`;
}

/** 从模型返回文本里抠出 JSON 并校验（容忍代码块包裹）。 */
export function parseMealJson(text: string): MealRecognition {
  const m = text.match(/\{[\s\S]*\}/);
  if (!m) throw new Error("识别结果看不懂，手动填一下吧");
  let obj: unknown;
  try {
    obj = JSON.parse(m[0]);
  } catch {
    throw new Error("识别结果看不懂，手动填一下吧");
  }
  const o = obj as Record<string, unknown>;
  const protein = Number(o.protein);
  if (!Number.isFinite(protein) || protein <= 0 || protein > 500) {
    throw new Error("没估出蛋白质克数，手动填一下吧");
  }
  const kcalRaw = Number(o.kcal);
  const kcal = Number.isFinite(kcalRaw) && kcalRaw > 0 && kcalRaw <= 10000
    ? Math.round(kcalRaw)
    : undefined;
  return {
    name: typeof o.name === "string" && o.name.trim() ? o.name.trim() : "一餐",
    protein: Math.round(protein),
    ...(kcal !== undefined ? { kcal } : {}),
    note: typeof o.note === "string" ? o.note.trim() : "",
  };
}

export interface NormalizedAiResponse {
  ok: boolean;
  status: number;
  /** 解析好的 JSON 对象；解析不了为 null */
  json: Record<string, unknown> | null;
  /** 原始响应文本（错误时喂给 aiErrorMessage） */
  bodyText: string;
}

/**
 * 归一化响应：CapacitorHttp 的 data 可能是已解析对象、JSON 字符串或纯文本，
 * fetch 路径传进来的是文本。统一成 {ok,status,json,bodyText}。
 */
export function normalizeAiResponse(status: number, data: unknown): NormalizedAiResponse {
  let json: Record<string, unknown> | null = null;
  let bodyText = "";
  if (data !== null && typeof data === "object") {
    json = data as Record<string, unknown>;
    try { bodyText = JSON.stringify(data); } catch { bodyText = ""; }
  } else if (typeof data === "string") {
    bodyText = data;
    try {
      const parsed = JSON.parse(data) as unknown;
      if (parsed !== null && typeof parsed === "object") {
        json = parsed as Record<string, unknown>;
      }
    } catch { /* 非 JSON 文本，json 留 null */ }
  } else if (data !== undefined && data !== null) {
    bodyText = String(data);
  }
  return { ok: status >= 200 && status < 300, status, json, bodyText };
}

const AI_TIMEOUT_MS = 60_000;

/** POST JSON：原生走 CapacitorHttp 绕 CORS，网页走 fetch。网络层失败抛错由调用处翻译。 */
async function postJson(
  url: string,
  headers: Record<string, string>,
  payload: unknown,
): Promise<NormalizedAiResponse> {
  if (Capacitor.isNativePlatform()) {
    const res = await CapacitorHttp.request({
      method: "POST",
      url,
      headers,
      data: payload,
      connectTimeout: AI_TIMEOUT_MS,
      readTimeout: AI_TIMEOUT_MS,
    });
    return normalizeAiResponse(res.status, res.data);
  }
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), AI_TIMEOUT_MS);
  try {
    const res = await fetch(url, {
      method: "POST",
      headers,
      body: JSON.stringify(payload),
      signal: ctrl.signal,
    });
    return normalizeAiResponse(res.status, await res.text().catch(() => ""));
  } finally {
    clearTimeout(timer);
  }
}

async function generate(
  provider: AiProvider,
  key: string,
  model: string,
  prompt: string,
  base64Jpeg: string | null,
  customBaseUrl = "",
): Promise<string> {
  if (provider === "custom") {
    const endpointError = customEndpointError(customBaseUrl);
    if (endpointError) throw new Error(endpointError);
    if (!model.trim()) throw new Error("先去设置 · AI 配置填自定义模型名");
  }
  model = model.trim().toLowerCase();
  const compatUrl =
    provider === "custom" ? normalizeCustomEndpoint(customBaseUrl) : OPENAI_COMPAT[provider];
  let res: NormalizedAiResponse;
  try {
    if (compatUrl) {
      const content: unknown[] = [];
      if (base64Jpeg) {
        content.push({
          type: "image_url",
          image_url: { url: `data:image/jpeg;base64,${base64Jpeg}` },
        });
      }
      content.push({ type: "text", text: prompt });
      res = await postJson(
        compatUrl,
        { "Content-Type": "application/json", Authorization: `Bearer ${key}` },
        { model, messages: [{ role: "user", content }] },
      );
    } else {
      const parts: unknown[] = [];
      if (base64Jpeg) {
        parts.push({ inline_data: { mime_type: "image/jpeg", data: base64Jpeg } });
      }
      parts.push({ text: prompt });
      res = await postJson(
        `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`,
        { "Content-Type": "application/json", "x-goog-api-key": key },
        { contents: [{ parts }] },
      );
    }
  } catch {
    throw new Error("连不上 AI 服务，检查一下网络");
  }
  if (!res.ok) {
    throw new Error(aiErrorMessage(res.status, res.bodyText, key));
  }
  const data = (res.json ?? {}) as {
    choices?: { message?: { content?: string } }[];
    candidates?: { content?: { parts?: { text?: string }[] } }[];
  };
  const text = compatUrl
    ? data.choices?.[0]?.message?.content
    : data.candidates?.[0]?.content?.parts?.map((p) => p.text ?? "").join("");
  if (!text) throw new Error("AI 没给出结果，稍后再试");
  return text;
}

/** 拍照识别：base64 为压缩后的 JPEG（不带 data: 前缀）。 */
export async function recognizeMealPhoto(
  provider: AiProvider,
  key: string,
  model: string,
  base64Jpeg: string,
  customBaseUrl = "",
): Promise<MealRecognition> {
  return parseMealJson(await generate(provider, key, model, PROMPT, base64Jpeg, customBaseUrl));
}

/** 设置页「测试连接」：最小文本请求，通了不抛错。 */
export async function testAiConnection(
  provider: AiProvider,
  key: string,
  model: string,
  customBaseUrl = "",
): Promise<void> {
  await generate(provider, key, model, "回复：好", null, customBaseUrl);
}

/** AI 教练文本对话：四家服务商统一入口，返回纯文本。 */
export async function askAiCoach(
  provider: AiProvider,
  key: string,
  model: string,
  prompt: string,
  customBaseUrl = "",
): Promise<string> {
  return (await generate(provider, key, model, prompt, null, customBaseUrl)).trim();
}

/** 选图压缩：最长边 1024、JPEG，返回 base64（不带前缀）。 */
export async function fileToCompressedBase64(file: File): Promise<string> {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const i = new Image();
      i.onload = () => resolve(i);
      i.onerror = () => reject(new Error("这张图读不出来，换一张试试"));
      i.src = url;
    });
    const scale = Math.min(1, 1024 / Math.max(img.naturalWidth, img.naturalHeight));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(img.naturalWidth * scale));
    canvas.height = Math.max(1, Math.round(img.naturalHeight * scale));
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("这张图处理不了，换一张试试");
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL("image/jpeg", 0.82).split(",")[1] ?? "";
  } finally {
    URL.revokeObjectURL(url);
  }
}
