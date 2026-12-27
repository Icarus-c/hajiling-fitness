/**
 * 语音未知句 AI 兜底（纯函数部分）：本地指令/智能添加都解析不出的句子，
 * 才发给已配 AI（餐食或教练配置，智谱视觉模型同样能读文字）解析成
 * 现有指令 JSON。AI 返回一律严格校验，校验不过当没解析出来；
 * 界面确认后才执行，绝不直接执行 AI 的输出。
 */
import type { SmartAdd } from "./p2";
import { voiceCommandLabel, type VoiceCommand } from "./voiceCommand";

export type VoiceAiResult =
  | { type: "command"; cmd: VoiceCommand }
  | { type: "smartAdd"; smart: SmartAdd };

export interface VoiceAiContext {
  /** 当前动作名（训练中），帮 AI 理解「这个/它」指什么 */
  currentExercise?: string;
  /** 本场动作名列表 */
  exercises?: string[];
}

/**
 * 是否值得送 AI：太短/黑名单/明确否定不送（否定句 AI 也可能误判成执行）。
 * 疑问句放行——查询类指令本身就是问句。
 */
export function shouldUseVoiceAiFallback(text: string): boolean {
  const t = text.trim().replace(/[，。！？,!?、\s]/g, "");
  if (t.length < 2 || t === "好" || t === "嗯" || t === "完了") return false;
  if (/不要|别|不用|先不|不想|不能|不是|没有|还没|没做|不打卡|不加|不减|不撤销|不休息/.test(t)) {
    return false;
  }
  return true;
}

export function buildVoiceAiPrompt(heard: string, ctx: VoiceAiContext = {}): string {
  const context = [
    ctx.currentExercise ? `当前动作：${ctx.currentExercise}` : "",
    ctx.exercises?.length ? `本场动作：${ctx.exercises.join("、")}` : "",
  ].filter(Boolean).join("；");
  return [
    "你是健身 App 的语音指令解析器。用户训练中说了一句话，本地规则没解析出来，请判断它对应下面哪条指令。",
    context ? `上下文：${context}` : "",
    `用户说：「${heard}」`,
    "只返回一个 JSON，不要任何其他文字。可用格式（kind 只能取这些）：",
    '{"kind":"addSet"} 加一组',
    '{"kind":"weightDelta","delta":2.5} 后续组调重量，delta 带符号公斤数',
    '{"kind":"undo"} 撤销上一组打卡',
    '{"kind":"next"} 下一个动作',
    '{"kind":"check"} 打卡当前组',
    '{"kind":"startSet"} 开始做当前组',
    '{"kind":"finishExercise"} 当前动作全部做完',
    '{"kind":"rest","seconds":120} 开始休息（没说时长就省略 seconds）',
    '{"kind":"restPlus","seconds":30} 延长休息',
    '{"kind":"restPause"} 暂停/继续休息',
    '{"kind":"restSkip"} 跳过休息',
    '{"kind":"queryRemaining"} 问还剩几组',
    '{"kind":"queryRest"} 问休息还剩多久',
    '{"kind":"queryNext"} 问下一个动作是什么',
    '{"kind":"repeatLast"} 同上/照旧，复制上一组打卡',
    '{"kind":"correctReps","reps":7} 把上一组次数改成 reps',
    '{"kind":"correctWeight","weight":60} 把上一组重量改成 weight 公斤',
    '{"kind":"queryLast","name":"杠铃卧推"} 问某动作上次练多少（name 可省略=当前动作）',
    '{"kind":"occupied"} 器械被占，先跳过当前动作',
    '{"kind":"adjustByInc","sign":-1} 太重了减一档，太轻了 sign 为 1',
    '{"kind":"smartAdd","name":"杠铃卧推","sets":3,"reps":8,"weight":60} 记录一个动作的组数次数重量',
    '{"kind":"unknown"} 以上都不对应，或听不清、是否定/闲聊',
    "规则：数字只能用用户说出的，没说的不要编；否定句（不要/别/不用…）一律 unknown；拿不准就 unknown。",
  ].filter(Boolean).join("\n");
}

const num = (v: unknown): number | null => {
  const n = typeof v === "number" ? v : typeof v === "string" ? Number(v) : NaN;
  return Number.isFinite(n) ? n : null;
};
const clampRest = (sec: number) => Math.min(600, Math.max(10, Math.round(sec)));

/** 严格校验 AI 返回的指令 JSON；坏值/未知 kind/unknown 一律 null。 */
export function parseVoiceAiJson(text: string): VoiceAiResult | null {
  const m = text.match(/\{[\s\S]*\}/);
  if (!m) return null;
  let obj: unknown;
  try {
    obj = JSON.parse(m[0]);
  } catch {
    return null;
  }
  if (!obj || typeof obj !== "object" || Array.isArray(obj)) return null;
  const o = obj as Record<string, unknown>;
  const cmd = (c: VoiceCommand): VoiceAiResult => ({ type: "command", cmd: c });
  switch (o.kind) {
    case "addSet": case "undo": case "next": case "check": case "startSet":
    case "finishExercise": case "queryRemaining": case "queryRest":
    case "queryNext": case "repeatLast": case "occupied":
    case "restPause": case "restSkip":
      return cmd({ kind: o.kind });
    case "weightDelta": {
      const delta = num(o.delta);
      return delta !== null && delta !== 0 && Math.abs(delta) <= 100
        ? cmd({ kind: "weightDelta", delta: Math.round(delta * 100) / 100 })
        : null;
    }
    case "rest": {
      if (o.seconds === undefined || o.seconds === null) return cmd({ kind: "rest" });
      const sec = num(o.seconds);
      return sec !== null && sec > 0
        ? cmd({ kind: "rest", seconds: clampRest(sec) })
        : null;
    }
    case "restPlus": {
      const sec = num(o.seconds);
      return sec !== null && sec > 0
        ? cmd({ kind: "restPlus", seconds: clampRest(sec) })
        : null;
    }
    case "correctReps": {
      const reps = num(o.reps);
      return reps !== null && Number.isInteger(reps) && reps >= 1 && reps <= 200
        ? cmd({ kind: "correctReps", reps })
        : null;
    }
    case "correctWeight": {
      const weight = num(o.weight);
      return weight !== null && weight >= 0 && weight <= 999
        ? cmd({ kind: "correctWeight", weight })
        : null;
    }
    case "queryLast": {
      const name = typeof o.name === "string" ? o.name.trim() : "";
      if (name.length > 12) return null;
      return cmd(name ? { kind: "queryLast", name } : { kind: "queryLast" });
    }
    case "adjustByInc": {
      const sign = num(o.sign);
      return sign === 1 || sign === -1
        ? cmd({ kind: "adjustByInc", sign })
        : null;
    }
    case "smartAdd": {
      const name = typeof o.name === "string" ? o.name.trim() : "";
      const sets = num(o.sets);
      const reps = num(o.reps);
      const weight = num(o.weight);
      if (!name || name.length > 30) return null;
      if (sets === null || !Number.isInteger(sets) || sets < 1 || sets > 20) return null;
      if (reps === null || !Number.isInteger(reps) || reps < 1 || reps > 200) return null;
      if (weight === null || weight < 0 || weight > 999) return null;
      return { type: "smartAdd", smart: { name, sets, reps, weight } };
    }
    default:
      return null;
  }
}

/** 确认卡上给用户看的「AI 理解成什么」。 */
export function voiceAiResultLabel(result: VoiceAiResult): string {
  if (result.type === "smartAdd") {
    const s = result.smart;
    return `记录「${s.name}」${s.sets} 组 × ${s.reps} 次 @ ${s.weight}kg`;
  }
  const cmd = result.cmd;
  if (cmd.kind === "queryLast") {
    return cmd.name ? `查询上次「${cmd.name}」记录` : "查询当前动作上次记录";
  }
  return voiceCommandLabel(cmd);
}
