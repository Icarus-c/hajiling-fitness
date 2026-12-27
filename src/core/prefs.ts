/**
 * 界面偏好（与训练数据分开存）：独立 localStorage 键，JSON 对象。
 * 读不到 / 坏 JSON / 字段类型不对时逐项回退默认值，绝不抛错。
 */

import { isReminderTime } from "./reminder";
import { isDateKey } from "./backupReminder";
import { sanitizeMoreCounts, type MoreUseCounts } from "./moreOrder";

export const PREFS_KEY = "hajiling-fitness-prefs";

export type WeightUnit = "kg" | "jin";

/** 性别：向导开头选，影响强化选项（女性不显示胸强化）；空 = 未选 */
export type Gender = "male" | "female" | "";

/** 记一餐方式：手填 / 拍照识别（Gemini） */
export type MealMode = "manual" | "photo";

/** 教练模式：离线规则（本地）/ AI 教练（用 AI 配置章的服务商和 Key） */
export type CoachMode = "offline" | "ai";

export const DEFAULT_GEMINI_MODEL = "gemini-2.5-flash";

/** AI 服务商：智谱 GLM（默认，免费）/ 通义千问 / Gemini / 自定义（OpenAI 兼容） */
export type AiProvider = "zhipu" | "qwen" | "gemini" | "custom";

export const DEFAULT_MODELS: Record<AiProvider, string> = {
  zhipu: "glm-4.6v-flash",
  qwen: "qwen3-vl-plus",
  gemini: DEFAULT_GEMINI_MODEL,
  custom: "",
};

export interface Prefs {
  /** 首页励志语大标题 */
  showQuote: boolean;
  /** 新手向导是否走完（跳过也算走完） */
  onboarded: boolean;
  /** 首页新手引导气泡是否看过（跳过也算，设置·关于可重看） */
  tourDone: boolean;
  /** 性别（向导开头选，坏值回退未选） */
  gender: Gender;
  /** 节日主题：节日前 3 天自动换装，节后换回（默认开） */
  festivalTheme: boolean;
  /** 简洁模式：视觉变素，节日主题不生效（默认关，优先于节日主题） */
  simpleMode: boolean;
  /** 计时振动（打卡轻震 + 休息结束震动） */
  vibration: boolean;
  /** 训练时屏幕常亮 */
  keepAwake: boolean;
  /** 训练日提醒：按计划训练日发本地通知（今天已练跳过） */
  workoutReminder: boolean;
  /** 训练日提醒时刻 HH:MM（默认 17:00） */
  workoutReminderTime: string;
  /** 训练上岛通知（小米灵动岛/焦点通知，默认开） */
  islandNotification: boolean;
  /** 休息时长按动作自动（复合150-180/孤立90，默认开；关则用全局组间休息秒数） */
  autoRest: boolean;
  /** 简洁播报（TTS，默认开）：只管休息剩10秒预告、休息结束报开始 */
  restSpeech: boolean;
  /** 语音指令反馈播报（TTS，默认开）：指令执行结果/确认提问/AI 理解播报，与休息播报分开开关 */
  voiceFeedback: boolean;
  /** 耳机语音：训练中双击耳机（播放/暂停键）触发语音识别（默认开） */
  earbudVoice: boolean;
  /** 语音 AI 兜底：本地没听懂时用已配 AI 解析，确认后执行（默认开） */
  voiceAiFallback: boolean;
  /** 体重显示单位（数据仍按 kg 存） */
  unit: WeightUnit;
  /** 记一餐方式 */
  mealMode: MealMode;
  /** 教练模式 */
  coachMode: CoachMode;
  /** AI 服务商 */
  provider: AiProvider;
  /**
   * 各服务商 API Key 的本机存储值：Android 上是 Keystore AES-GCM 密文
   * （keystore:v1: 前缀），网页预览降级明文；旧版明文待启动迁移。
   * 绝不进导出备份/日志，调用 AI 前才经 native/secrets 解密。
   */
  zhipuKeyCipher: string;
  qwenKeyCipher: string;
  geminiKeyCipher: string;
  customKeyCipher: string;
  /** 各服务商模型名（切换服务商各自保留，可改） */
  zhipuModel: string;
  qwenModel: string;
  geminiModel: string;
  /** 自定义模型名（默认空，不回填假名） */
  customModel: string;
  /** 自定义 OpenAI 兼容接口地址（默认空） */
  customBaseUrl: string;
  /** 教练侧 AI 配置（与拍照识别互相独立，字段同构） */
  coachProvider: AiProvider;
  coachZhipuKeyCipher: string;
  coachQwenKeyCipher: string;
  coachGeminiKeyCipher: string;
  coachCustomKeyCipher: string;
  coachZhipuModel: string;
  coachQwenModel: string;
  coachGeminiModel: string;
  coachCustomModel: string;
  coachCustomBaseUrl: string;
  /** 上次自动检查更新的日期 YYYY-MM-DD（每天最多自动查一次，空=没查过） */
  lastUpdateCheck: string;
  /** 上次导出完整备份的日期 YYYY-MM-DD（空=从未导出，备份提醒用） */
  lastBackupExportAt: string;
  /** 备份提醒延后到 YYYY-MM-DD（关闭提醒时设 +7 天，空=未延后） */
  backupSnoozeUntil: string;
  /** 附录按使用频率排序（默认开；关则固定默认顺序） */
  moreSortByUse: boolean;
  /** 附录各入口点击次数（本地计数，排序用） */
  moreUseCounts: MoreUseCounts;
}

export const DEFAULT_PREFS: Prefs = {
  showQuote: true,
  onboarded: false,
  tourDone: false,
  gender: "",
  festivalTheme: true,
  simpleMode: false,
  vibration: true,
  keepAwake: false,
  workoutReminder: false,
  workoutReminderTime: "17:00",
  islandNotification: true,
  autoRest: true,
  restSpeech: true,
  voiceFeedback: true,
  earbudVoice: true,
  voiceAiFallback: true,
  unit: "kg",
  mealMode: "manual",
  coachMode: "offline",
  provider: "zhipu",
  zhipuKeyCipher: "",
  qwenKeyCipher: "",
  geminiKeyCipher: "",
  customKeyCipher: "",
  zhipuModel: DEFAULT_MODELS.zhipu,
  qwenModel: DEFAULT_MODELS.qwen,
  geminiModel: DEFAULT_GEMINI_MODEL,
  customModel: "",
  customBaseUrl: "",
  coachProvider: "zhipu",
  coachZhipuKeyCipher: "",
  coachQwenKeyCipher: "",
  coachGeminiKeyCipher: "",
  coachCustomKeyCipher: "",
  coachZhipuModel: DEFAULT_MODELS.zhipu,
  coachQwenModel: DEFAULT_MODELS.qwen,
  coachGeminiModel: DEFAULT_GEMINI_MODEL,
  coachCustomModel: "",
  coachCustomBaseUrl: "",
  lastUpdateCheck: "",
  lastBackupExportAt: "",
  backupSnoozeUntil: "",
  moreSortByUse: true,
  moreUseCounts: {},
};

function modelOr(v: unknown, fallback: string): string {
  return typeof v === "string" && v.trim() ? v.trim() : fallback;
}

/** 智谱旧默认 glm-4v-flash 自动升级到新默认；用户自填的其他模型名原样保留。 */
function zhipuModelOr(v: unknown): string {
  const model = modelOr(v, DEFAULT_MODELS.zhipu);
  return model === "glm-4v-flash" ? DEFAULT_MODELS.zhipu : model;
}

function boolOr(v: unknown, fallback: boolean): boolean {
  return typeof v === "boolean" ? v : fallback;
}

/**
 * AI Key 存储值读取：落盘键名沿用旧版 zhipuKey 等（不改数据键/字段名，
 * 旧明文与新密文同字段共存靠前缀区分），内部字段改名 *KeyCipher 提醒
 * 调用方这不是可直接用的明文。兼容误写内部名的存档，旧键名优先。
 */
function storedKeyOr(o: Record<string, unknown>, stored: string, internal: string): string {
  const v = typeof o[stored] === "string" ? o[stored] : o[internal];
  return typeof v === "string" ? v.trim() : "";
}

/** 把任意存下来的原始字符串解析成合法 Prefs（坏数据逐项回退）。 */
export function parsePrefs(raw: string | null): Prefs {
  if (!raw) return { ...DEFAULT_PREFS };
  let obj: unknown;
  try {
    obj = JSON.parse(raw);
  } catch {
    return { ...DEFAULT_PREFS };
  }
  if (!obj || typeof obj !== "object" || Array.isArray(obj)) {
    return { ...DEFAULT_PREFS };
  }
  const o = obj as Record<string, unknown>;
  return {
    showQuote: boolOr(o.showQuote, DEFAULT_PREFS.showQuote),
    onboarded: boolOr(o.onboarded, DEFAULT_PREFS.onboarded),
    tourDone: boolOr(o.tourDone, DEFAULT_PREFS.tourDone),
    gender: o.gender === "male" || o.gender === "female" ? o.gender : "",
    festivalTheme: boolOr(o.festivalTheme, DEFAULT_PREFS.festivalTheme),
    simpleMode: boolOr(o.simpleMode, DEFAULT_PREFS.simpleMode),
    vibration: boolOr(o.vibration, DEFAULT_PREFS.vibration),
    keepAwake: boolOr(o.keepAwake, DEFAULT_PREFS.keepAwake),
    workoutReminder: boolOr(o.workoutReminder, DEFAULT_PREFS.workoutReminder),
    workoutReminderTime: isReminderTime(o.workoutReminderTime)
      ? o.workoutReminderTime.trim()
      : DEFAULT_PREFS.workoutReminderTime,
    islandNotification: boolOr(o.islandNotification, DEFAULT_PREFS.islandNotification),
    autoRest: boolOr(o.autoRest, DEFAULT_PREFS.autoRest),
    restSpeech: boolOr(o.restSpeech, DEFAULT_PREFS.restSpeech),
    voiceFeedback: boolOr(o.voiceFeedback, DEFAULT_PREFS.voiceFeedback),
    // 旧版三开关合并：任一旧开关关着都视为耳机语音关，不擅自重新打开
    earbudVoice: typeof o.earbudVoice === "boolean"
      ? o.earbudVoice
      : boolOr(o.earbudTakeover, true) && boolOr(o.voiceEnabled, true),
    voiceAiFallback: boolOr(o.voiceAiFallback, DEFAULT_PREFS.voiceAiFallback),
    unit: o.unit === "jin" ? "jin" : "kg",
    mealMode: o.mealMode === "photo" ? "photo" : "manual",
    coachMode: o.coachMode === "ai" ? "ai" : "offline",
    provider:
      o.provider === "qwen" || o.provider === "gemini" || o.provider === "custom"
        ? o.provider
        : "zhipu",
    zhipuKeyCipher: storedKeyOr(o, "zhipuKey", "zhipuKeyCipher"),
    qwenKeyCipher: storedKeyOr(o, "qwenKey", "qwenKeyCipher"),
    geminiKeyCipher: storedKeyOr(o, "geminiKey", "geminiKeyCipher"),
    customKeyCipher: storedKeyOr(o, "customKey", "customKeyCipher"),
    zhipuModel: zhipuModelOr(o.zhipuModel),
    qwenModel: modelOr(o.qwenModel, DEFAULT_MODELS.qwen),
    geminiModel: modelOr(o.geminiModel, DEFAULT_GEMINI_MODEL),
    customModel: typeof o.customModel === "string" ? o.customModel.trim() : "",
    customBaseUrl: typeof o.customBaseUrl === "string" ? o.customBaseUrl.trim() : "",
    coachProvider:
      o.coachProvider === "qwen" || o.coachProvider === "gemini" || o.coachProvider === "custom"
        ? o.coachProvider
        : "zhipu",
    coachZhipuKeyCipher: storedKeyOr(o, "coachZhipuKey", "coachZhipuKeyCipher"),
    coachQwenKeyCipher: storedKeyOr(o, "coachQwenKey", "coachQwenKeyCipher"),
    coachGeminiKeyCipher: storedKeyOr(o, "coachGeminiKey", "coachGeminiKeyCipher"),
    coachCustomKeyCipher: storedKeyOr(o, "coachCustomKey", "coachCustomKeyCipher"),
    coachZhipuModel: zhipuModelOr(o.coachZhipuModel),
    coachQwenModel: modelOr(o.coachQwenModel, DEFAULT_MODELS.qwen),
    coachGeminiModel: modelOr(o.coachGeminiModel, DEFAULT_GEMINI_MODEL),
    coachCustomModel: typeof o.coachCustomModel === "string" ? o.coachCustomModel.trim() : "",
    coachCustomBaseUrl: typeof o.coachCustomBaseUrl === "string" ? o.coachCustomBaseUrl.trim() : "",
    lastUpdateCheck: isDateKey(o.lastUpdateCheck) ? o.lastUpdateCheck : "",
    lastBackupExportAt: isDateKey(o.lastBackupExportAt) ? o.lastBackupExportAt : "",
    backupSnoozeUntil: isDateKey(o.backupSnoozeUntil) ? o.backupSnoozeUntil : "",
    moreSortByUse: boolOr(o.moreSortByUse, DEFAULT_PREFS.moreSortByUse),
    moreUseCounts: sanitizeMoreCounts(o.moreUseCounts),
  };
}

export function loadPrefs(): Prefs {
  try {
    return parsePrefs(localStorage.getItem(PREFS_KEY));
  } catch {
    return { ...DEFAULT_PREFS };
  }
}

export function savePrefs(prefs: Prefs): void {
  try {
    // 落盘键名保持旧版 zhipuKey 等，值在 Android 上已是密文；
    // 内部 *KeyCipher 名不写进存档，避免新旧版本互相读不懂。
    const {
      zhipuKeyCipher, qwenKeyCipher, geminiKeyCipher, customKeyCipher,
      coachZhipuKeyCipher, coachQwenKeyCipher, coachGeminiKeyCipher, coachCustomKeyCipher,
      ...rest
    } = prefs;
    localStorage.setItem(PREFS_KEY, JSON.stringify({
      ...rest,
      zhipuKey: zhipuKeyCipher,
      qwenKey: qwenKeyCipher,
      geminiKey: geminiKeyCipher,
      customKey: customKeyCipher,
      coachZhipuKey: coachZhipuKeyCipher,
      coachQwenKey: coachQwenKeyCipher,
      coachGeminiKey: coachGeminiKeyCipher,
      coachCustomKey: coachCustomKeyCipher,
    }));
  } catch {
    /* 存不下就静默，本次会话内仍由 React state 持有 */
  }
}

/** 合并更新并落盘，返回新 Prefs。 */
export function updatePrefs(patch: Partial<Prefs>): Prefs {
  const next = { ...loadPrefs(), ...patch };
  savePrefs(next);
  return next;
}

/** kg 数值按显示单位换算（斤 = kg × 2），保留一位小数。 */
export function convertWeight(kg: number, unit: WeightUnit): number {
  const v = unit === "jin" ? kg * 2 : kg;
  return Math.round(v * 10) / 10;
}

/**
 * 显示单位的输入值换回 kg 存储（斤 ÷ 2）。
 * 保留两位小数：130.5 斤 → 65.25kg，再显示仍是 130.5，不跳字。
 */
export function fromDisplayWeight(v: number, unit: WeightUnit): number {
  const kg = unit === "jin" ? v / 2 : v;
  return Math.round(kg * 100) / 100;
}

export function unitLabel(unit: WeightUnit): string {
  return unit === "jin" ? "斤" : "kg";
}

/** 「55.2 kg」/「110.4 斤」 */
export function formatWeight(kg: number, unit: WeightUnit): string {
  return `${convertWeight(kg, unit)} ${unitLabel(unit)}`;
}

/** 拍照侧当前服务商的 Key 存储值（密文/旧明文，只判有无）/ 模型名。 */
export function storedProviderKey(p: Prefs): string {
  return p.provider === "zhipu" ? p.zhipuKeyCipher
    : p.provider === "qwen" ? p.qwenKeyCipher
    : p.provider === "gemini" ? p.geminiKeyCipher
    : p.customKeyCipher;
}
export function providerModel(p: Prefs): string {
  return p.provider === "zhipu" ? p.zhipuModel
    : p.provider === "qwen" ? p.qwenModel
    : p.provider === "gemini" ? p.geminiModel
    : p.customModel;
}

/** 教练侧当前服务商的 Key 存储值（密文/旧明文，只判有无）/ 模型名。 */
export function storedCoachProviderKey(p: Prefs): string {
  return p.coachProvider === "zhipu" ? p.coachZhipuKeyCipher
    : p.coachProvider === "qwen" ? p.coachQwenKeyCipher
    : p.coachProvider === "gemini" ? p.coachGeminiKeyCipher
    : p.coachCustomKeyCipher;
}
export function coachProviderModel(p: Prefs): string {
  return p.coachProvider === "zhipu" ? p.coachZhipuModel
    : p.coachProvider === "qwen" ? p.coachQwenModel
    : p.coachProvider === "gemini" ? p.coachGeminiModel
    : p.coachCustomModel;
}
