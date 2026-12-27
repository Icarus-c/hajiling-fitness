/**
 * 语音未知句 AI 兜底（运行时）：用已配的餐食或教练 AI 配置解析，
 * 餐食侧优先（智谱视觉模型同样能读文字，不用另配），餐食没配完整
 * 再用教练侧。只发这一句话+当前动作名，不发训练记录。
 * 返回 null = AI 也没解析出来；抛错 = 没配 Key/网络/服务报错，
 * 界面把 message 直接提示给用户。
 */
import { askAiCoach } from "../core/ai";
import {
  coachProviderModel, loadPrefs, providerModel,
  storedCoachProviderKey, storedProviderKey,
  type AiProvider, type Prefs,
} from "../core/prefs";
import {
  buildVoiceAiPrompt, parseVoiceAiJson,
  type VoiceAiContext, type VoiceAiResult,
} from "../core/voiceAi";
import { resolveProviderAiKey } from "../native/secrets";

interface AiSlot {
  scope: "meal" | "coach";
  provider: AiProvider;
  model: string;
  baseUrl: string;
  complete: boolean;
}

function slots(prefs: Prefs): AiSlot[] {
  const meal: AiSlot = {
    scope: "meal",
    provider: prefs.provider,
    model: providerModel(prefs),
    baseUrl: prefs.customBaseUrl,
    complete: Boolean(storedProviderKey(prefs))
      && (prefs.provider !== "custom"
        || (prefs.customBaseUrl.trim() !== "" && providerModel(prefs).trim() !== "")),
  };
  const coach: AiSlot = {
    scope: "coach",
    provider: prefs.coachProvider,
    model: coachProviderModel(prefs),
    baseUrl: prefs.coachCustomBaseUrl,
    complete: Boolean(storedCoachProviderKey(prefs))
      && (prefs.coachProvider !== "custom"
        || (prefs.coachCustomBaseUrl.trim() !== "" && coachProviderModel(prefs).trim() !== "")),
  };
  return [meal, coach];
}

/** 选哪套 AI 配置解析语音：餐食优先，其次教练；都没配完整返回 null。 */
export function pickVoiceAiSlot(prefs: Prefs): AiSlot | null {
  return slots(prefs).find((s) => s.complete) ?? null;
}

export async function parseUnknownVoiceWithAi(
  heard: string,
  ctx: VoiceAiContext = {},
): Promise<VoiceAiResult | null> {
  const prefs = loadPrefs();
  const slot = pickVoiceAiSlot(prefs);
  if (!slot) {
    throw new Error("语音 AI 兜底还没配 Key，去设置 · AI 配置填餐食或教练任意一套");
  }
  const key = await resolveProviderAiKey(slot.scope);
  const text = await askAiCoach(
    slot.provider, key, slot.model,
    buildVoiceAiPrompt(heard, ctx), slot.baseUrl,
  );
  return parseVoiceAiJson(text);
}
