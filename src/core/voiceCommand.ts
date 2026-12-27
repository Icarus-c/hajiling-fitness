/**
 * 训练语音指令解析（纯函数）：耳机键唤起识别后，文本先过这里，
 * 指令类直接执行，动作类走 parseSmartAdd 待确认写入。
 * 防误执行：否定/疑问句一律不执行；改记录类指令（打卡/撤销/调重/
 * 加组/切动作/完成动作）只接受完整句式，不做包含式匹配。
 */

export type VoiceCommand =
  | { kind: "addSet" }
  | { kind: "weightDelta"; delta: number }
  | { kind: "undo" }
  | { kind: "next" }
  | { kind: "check" }
  | { kind: "startSet" }
  | { kind: "finishExercise" }
  | { kind: "rest"; seconds?: number }
  | { kind: "restPlus"; seconds: number }
  | { kind: "queryRemaining" }
  | { kind: "queryRest" }
  | { kind: "queryNext" }
  /** 同上/照旧：复制上一组重量次数打卡当前组 */
  | { kind: "repeatLast" }
  /** 刚才那组改七个：修正最近一组已打卡次数 */
  | { kind: "correctReps"; reps: number }
  /** 刚才那组改六十公斤：修正最近一组已打卡重量 */
  | { kind: "correctWeight"; weight: number }
  /** 上次卧推多少：查历史（name 缺省=当前动作） */
  | { kind: "queryLast"; name?: string }
  /** 器械被占：当前动作挪到最后 */
  | { kind: "occupied" }
  /** 太重了/太轻了：按动作步进 inc 调后续组 */
  | { kind: "adjustByInc"; sign: 1 | -1 }
  | { kind: "restPause" }
  | { kind: "restSkip" };

const CN_DIGITS: Record<string, number> = {
  零: 0, 一: 1, 二: 2, 两: 2, 三: 3, 四: 4, 五: 5,
  六: 6, 七: 7, 八: 8, 九: 9,
};

/** 中文整数（百/十/个位）：「一百二十」120、「一百零五」105、「十五」15。 */
function parseCnInt(s: string): number | null {
  if (!s) return null;
  if (/^\d+$/.test(s)) return Number(s);
  // 补零报数（「一分零五秒」里的「零五」= 5）：仅覆盖原返回 null 的两字前导零形式
  if (s.startsWith("零") && s.length === 2 && CN_DIGITS[s[1]] !== undefined) {
    return CN_DIGITS[s[1]];
  }
  let rest = s;
  let total = 0;
  if (rest.includes("百")) {
    const [h, tail] = rest.split("百");
    const hv = h === "" ? 1 : CN_DIGITS[h];
    if (hv === undefined || (h.length > 1 && !/^\d+$/.test(h))) return null;
    total += (h.length > 1 ? Number(h) : hv) * 100;
    rest = tail ?? "";
    if (rest.startsWith("零")) rest = rest.slice(1);
    if (!rest) return total;
  }
  if (rest.includes("十")) {
    const [tens, ones] = rest.split("十");
    const tensVal = tens === "" ? 1 : CN_DIGITS[tens];
    const onesVal = ones === "" || ones === undefined ? 0 : CN_DIGITS[ones];
    if (tensVal === undefined || onesVal === undefined) return null;
    return total + tensVal * 10 + onesVal;
  }
  if (rest.length === 1 && CN_DIGITS[rest] !== undefined) return total + CN_DIGITS[rest];
  if (/^\d+$/.test(rest)) return total + Number(rest);
  return null;
}

/**
 * 中文/阿拉伯/混合数字转数值：「两点五」2.5、「十二点五」12.5、
 * 「一百二十」120、「2点5」2.5、「二点5」2.5、「2.5」2.5。
 */
export function parseCnNumber(raw: string): number | null {
  const t = raw.trim();
  if (!t) return null;
  if (/^\d+(?:\.\d+)?$/.test(t)) return Number(t);
  const [intPart, fracPart] = t.split("点");
  const intVal = intPart === "" || intPart === undefined ? 0 : parseCnInt(intPart);
  if (intVal === null) return null;
  if (fracPart === undefined) return intVal;
  if (!fracPart || ![...fracPart].every((c) => CN_DIGITS[c] !== undefined || /\d/.test(c))) {
    return null;
  }
  const frac = [...fracPart]
    .map((c) => (CN_DIGITS[c] !== undefined ? CN_DIGITS[c] : Number(c)))
    .join("");
  return Number(`${intVal}.${frac}`);
}

const NUM = "([0-9]+(?:[.点][0-9]+)?|[零一二两三四五六七八九十百]+(?:点[零一二两三四五六七八九0-9]+)?)";

/** 把句中「数字+单位」里的中文数字换成阿拉伯，供智能添加统一解析。 */
export function normalizeCnNumbers(text: string): string {
  const units = "(组|次|个|公斤|千克|kg|分钟|分|秒)";
  return text
    .replace(/([0-9]+|[零一二两三四五六七八九十])\s*乘\s*([0-9]+|[零一二两三四五六七八九十])/g, (m, a: string, b: string) => {
      const va = parseCnNumber(a); const vb = parseCnNumber(b);
      return va === null || vb === null ? m : `${va}×${vb} `;
    })
    .replace(new RegExp(`${NUM}\\s*${units}`, "gi"), (m, a: string, u: string) => {
      const v = parseCnNumber(a);
      return v === null ? m : `${v}${u}`;
    });
}

/** 自闭合非捕获数字源（自带 (?:...) 防 | 外泄），供组合正则精确定位分组下标。 */
const NUM_PLAIN = "(?:[0-9]+(?:[.点][0-9]+)?|[零一二两三四五六七八九十百]+(?:点[零一二两三四五六七八九0-9]+)?)";

/**
 * 时长说法转秒：「两分钟」120、「九十秒」90、「一分半」90、「半分钟」30、
 * 「一分三十秒」90（X 分 Y 秒的秒数不丢）。
 */
export function parseDurationSec(text: string): number | null {
  const t = text.replace(/\s/g, "");
  if (/半分钟|半分/.test(t)) return 30;
  const min = new RegExp(`(${NUM_PLAIN})分(?:钟)?(半|${NUM_PLAIN}秒)?`).exec(t);
  if (min) {
    const v = parseCnNumber(min[1]);
    if (v === null) return null;
    let extra = 0;
    if (min[2] === "半") {
      extra = 30;
    } else if (min[2]) {
      const sv = parseCnNumber(min[2].slice(0, -1));
      if (sv === null) return null;
      extra = Math.round(sv);
    }
    return Math.round(v * 60 + extra);
  }
  const sec = new RegExp(`(${NUM_PLAIN})秒`).exec(t);
  if (sec) {
    const v = parseCnNumber(sec[1]);
    return v === null ? null : Math.round(v);
  }
  return null;
}

const clampRest = (sec: number) => Math.min(600, Math.max(10, sec));

/** 否定/疑问守卫：这类句子只表达态度或提问，绝不触发执行。 */
export function isNegatedOrQuestion(text: string): boolean {
  const t = text.trim().replace(/[，。！？,!?、\s]/g, "");
  if (!t) return true;
  if (/不要|别|不用|先不|不想|不能|不是|没有|还没|没做|不打卡|不加|不减|不撤销|不休息/.test(t)) return true;
  if (/是不是|是否|要不要|能不能|可不可以|行不行|对不对|吗$|呢$/.test(t)) return true;
  return false;
}

/** 「这个动作做完了」确认状态机（纯逻辑，界面负责 TTS 提问+自动聆听+按钮兜底）。 */
export type FinishConfirmAnswer = "all" | "skipOnly";
export type FinishDecision = "direct" | "confirm";
export function decideFinishExercise(remainingSets: number): FinishDecision {
  return remainingSets > 1 ? "confirm" : "direct";
}
/**
 * 确认回答解析；黑名单「好/嗯/完了」单独出现不收，否定全部打卡按只跳过。
 * 提问话术已与触发词解耦（「还剩N组，要全部记完吗？说确认，或说只跳过」），
 * 这里再加两道自回声防线：带「吗/还是」的疑问句是提问原句被麦克风收回去，
 * 一律不算回答；「说确认/说只跳过」这类转述提问的片段也不算。
 */
export function parseFinishConfirm(text: string): FinishConfirmAnswer | null {
  const t = text.trim().replace(/[，。！？,!?、\s]/g, "");
  if (!t || t === "好" || t === "嗯" || t === "完了") return null;
  if (/吗|还是|说确认|说只跳过/.test(t)) return null;
  if (/不要全部|别全部|不全部|不要记完|不记完|不确认|只跳过|跳过|只切下一个|只切换|直接下一个|不打卡/.test(t)) return "skipOnly";
  if (/(^|我)确认(啊|了)?$|确认记完|全部记完|都记完|全部打卡|都做完了|全打卡|都打卡|全部完成|都完成了|^全部$/.test(t)) return "all";
  return null;
}

/**
 * 确认监听的自回声过滤：候选若是 TTS 提问原句（或其长片段）被麦克风收回，
 * 判为回声丢弃。只过滤带提问特征的长片段——用户真说「确认/只跳过」这类
 * 短回答即使是提问的子串也放行，交给 parseFinishConfirm。
 */
export function isFinishConfirmEcho(text: string, prompt: string): boolean {
  const t = text.trim().replace(/[，。！？,!?、\s]/g, "");
  if (!t) return true;
  if (/还剩.+组|要全部记完|说确认|或说|全部打卡还是|还是只切/.test(t)) return true;
  const p = prompt.replace(/[，。！？,!?、\s]/g, "");
  // 提问的长片段（≥6 字且整段出现在提问里）是回声；短回答不误杀
  return t.length >= 6 && p.includes(t);
}
/** 确认结果：回答明确按回答；听不清/超时默认只切换（不误记多组）。 */
export function resolveFinishConfirm(
  answer: FinishConfirmAnswer | null,
): { action: FinishConfirmAnswer; defaulted: boolean } {
  return answer
    ? { action: answer, defaulted: false }
    : { action: "skipOnly", defaulted: true };
}

const DELTA_RE = new RegExp(
  `^(?:请|帮我)?(加|减|增加|减少|加重|减重)${NUM}(?:公斤|千克|kg)?$`, "i");

export function parseVoiceCommand(text: string): VoiceCommand | null {
  const raw = text.trim().replace(/[，。！？,!?、]/g, "");
  const t = raw.replace(/\s/g, "").replace(/^(请|帮我|现在|我想)/, "").replace(/吧$/, "");
  if (!t || t === "好" || t === "嗯" || t === "完了") return null;
  // 查询类只播报，疑问句式本身就是查询，放行
  if (/还剩几组|剩几组|还有几组/.test(t)) return { kind: "queryRemaining" };
  if (/休息还剩多久|休息多久|还剩多久|休息剩余/.test(t)) return { kind: "queryRest" };
  if (/下一个是什么|下一动作是什么|下一个动作是什么/.test(t)) return { kind: "queryNext" };
  // 上次查询：只播报，疑问句式放行（「上次卧推多少」「卧推上次多重」「上次多少」）
  const lastA = /^上次(.+?)(?:多少|多重|几公斤|做了多少|练了多少)?$/.exec(t);
  const lastB = /^(.+?)上次(?:多少|多重|几公斤|做了多少)?$/.exec(t);
  if (/^上次/.test(t) || /上次(多少|多重)/.test(t)) {
    const name = (lastA?.[1] ?? lastB?.[1] ?? "")
      .replace(/^(练的|做的)/, "").replace(/(多少|多重)$/, "");
    if (name && name.length <= 12 && !/^(多少|多重)$/.test(name)) {
      return { kind: "queryLast", name };
    }
    return { kind: "queryLast" };
  }
  // 其余一律先过否定/疑问守卫
  if (isNegatedOrQuestion(raw)) return null;
  // 自然说法：同上/照旧/再来一样的
  if (/^(同上|照旧|一样|一样的|和上组一样|跟上一组一样|同上再来一组|再来一样的|照着上组来)$/.test(t)) {
    return { kind: "repeatLast" };
  }
  // 修正上一组：刚才那组改七个 / 上一组是七个 / 改成八次 / 刚才那组改六十公斤
  const corrReps = new RegExp(
    `^(?:刚才那组|上一组|上组|刚才|那组)?(?:改成?|应该是?|其实是?|是)${NUM}(?:个|次)$`).exec(t);
  if (corrReps && /刚才|上一组|上组|那组|改/.test(t)) {
    const reps = parseCnNumber(corrReps[1]);
    if (reps !== null && Number.isInteger(reps) && reps >= 1 && reps <= 200) {
      return { kind: "correctReps", reps };
    }
    return null;
  }
  const corrWeight = new RegExp(
    `^(?:刚才那组|上一组|上组|刚才|那组)(?:改成?|应该是?|其实是?|是)${NUM}(?:公斤|千克|kg)$`, "i").exec(t);
  if (corrWeight) {
    const weight = parseCnNumber(corrWeight[1]);
    if (weight !== null && weight >= 0 && weight <= 999) {
      return { kind: "correctWeight", weight };
    }
    return null;
  }
  if (/^(器械被占|器械有人|有人在用|这个器械有人|被占了|器械占了|跳过这个动作|先跳过这个)$/.test(t)) {
    return { kind: "occupied" };
  }
  if (/^(太重了|有点重|太沉了|举不动|推不动|拉不动|蹲不动)$/.test(t)) {
    return { kind: "adjustByInc", sign: -1 };
  }
  if (/^(太轻了|有点轻|太轻松了|没感觉|轻了)$/.test(t)) {
    return { kind: "adjustByInc", sign: 1 };
  }
  if (/^(暂停休息|休息暂停|先暂停)$/.test(t)) return { kind: "restPause" };
  if (/^(跳过休息|不歇了|直接下一组|继续下一组|休息好了|休息够了|歇好了|歇够了|休息结束)$/.test(t)) {
    return { kind: "restSkip" };
  }
  // 改记录类：完整句式锚定匹配
  if (/^(这个动作做完了|这个动作好了|动作做完了|这个动作完成|这个动作完成了)$/.test(t)) {
    return { kind: "finishExercise" };
  }
  if (/^(再来一组|加一组|多加一组|再加一组|再来|再来一个)$/.test(t)) return { kind: "addSet" };
  if (/^(撤销|撤回|撤销上一组|取消上一组|刚才打错了)$/.test(t)) return { kind: "undo" };
  if (/^(下一动作|下一个动作|换下一个|下一个)$/.test(t)) return { kind: "next" };
  if (/^(打卡|完成这组|这组完成|做完了这组|记录这组|这一组做完了|这组好了|记录本组|这组做完了|这组搞定|搞定这组)$/.test(t)) {
    return { kind: "check" };
  }
  const m = DELTA_RE.exec(t);
  if (m) {
    const amount = parseCnNumber(m[2]);
    if (amount !== null && amount > 0 && amount <= 100) {
      const sign = m[1].startsWith("减") ? -1 : 1;
      return { kind: "weightDelta", delta: sign * amount };
    }
    return null;
  }
  if (/^(加重|重一点)$/.test(t)) return { kind: "weightDelta", delta: 2.5 };
  if (/^(减重|轻一点)$/.test(t)) return { kind: "weightDelta", delta: -2.5 };
  if (/^(做这一组|开始这一组|开始记录|开始做)$/.test(t)) return { kind: "startSet" };
  if (/^(多歇|多休息|延长休息)/.test(t) || new RegExp(`^加${NUM}秒$`).test(t)) {
    const sec = parseDurationSec(t);
    if (sec !== null && sec > 0) return { kind: "restPlus", seconds: clampRest(sec) };
    return null;
  }
  // 无时长休息只认精确句式；带时长休息要求时长可解析，其余「休息XX」保守不触发
  if (/^(?:开始)?(?:休息|歇)(?:一下|一会(?:儿)?|会儿)?$/.test(t)) {
    return { kind: "rest" };
  }
  // 「半分钟/半分」没有数字打头，单独放行进时长解析（parseDurationSec 认 30 秒），
  // 否则「休息半分钟」会被上面的精确句式门控误杀（回归）。
  if (/^(?:开始)?(?:休息|歇)半分/.test(t)
    || new RegExp(`^(?:开始)?(?:休息|歇)${NUM}`).test(t)) {
    const sec = parseDurationSec(t);
    return sec !== null && sec > 0
      ? { kind: "rest", seconds: clampRest(sec) }
      : null;
  }
  return null;
}

/**
 * 多候选按语法选：候选按置信度降序，仅当前两名都解析成指令且结果不同时
 * 标 ambiguous（低置信后排候选不否决 Top-1）；否则取第一个指令候选，
 * 其次第一个能解析成智能添加句的，都不行取第一候选。界面遇歧义要求重说。
 */
export function pickVoiceCandidate(
  candidates: string[],
  parseSmart?: (t: string) => unknown,
): { text: string; ambiguous: boolean } {
  const raw = candidates.map((c) => c.trim()).filter(Boolean);
  if (!raw.length) return { text: "", ambiguous: false };
  // 歧义比较必须在去重前的原始前两名上取：去重会把低置信的不同指令顶到第 2 位
  // （如 ['打卡','打卡','下一个动作'] 去重后前两名变「打卡/下一个动作」而误报歧义）。
  const topRaw = raw.slice(0, 2).map((c) => parseVoiceCommand(c));
  if (topRaw[0] && topRaw[1] && JSON.stringify(topRaw[0]) !== JSON.stringify(topRaw[1])) {
    return { text: raw[0], ambiguous: true };
  }
  const list = [...new Set(raw)];
  const cmds = list.map((c) => parseVoiceCommand(c));
  const cmdIdx = cmds.findIndex(Boolean);
  if (cmdIdx >= 0) return { text: list[cmdIdx], ambiguous: false };
  if (parseSmart) {
    const smartIdx = list.findIndex((c) => parseSmart(c));
    if (smartIdx >= 0) return { text: list[smartIdx], ambiguous: false };
  }
  return { text: list[0], ambiguous: false };
}

/** 指令执行后的播报/提示文案。 */
export function voiceCommandLabel(cmd: VoiceCommand): string {
  switch (cmd.kind) {
    case "addSet": return "已加一组";
    case "weightDelta":
      return cmd.delta > 0
        ? `已加重 ${cmd.delta} 公斤`
        : `已减重 ${Math.abs(cmd.delta)} 公斤`;
    case "undo": return "已撤销上一组打卡";
    case "next": return "下一个动作";
    case "check": return "已打卡";
    case "startSet": return "开始这一组";
    case "finishExercise": return "这个动作完成";
    case "rest": return cmd.seconds ? `休息${cmd.seconds}秒` : "开始休息";
    case "restPlus": return `多歇${cmd.seconds}秒`;
    case "queryRemaining": return "查询剩余组数";
    case "queryRest": return "查询休息时间";
    case "queryNext": return "查询下一动作";
    case "repeatLast": return "同上，已打卡";
    case "correctReps": return `上一组改成${cmd.reps}次`;
    case "correctWeight": return `上一组改成${cmd.weight}公斤`;
    case "queryLast": return "查询上次记录";
    case "occupied": return "器械被占，挪到最后";
    case "adjustByInc": return cmd.sign < 0 ? "太重了，已减重" : "太轻了，已加重";
    case "restPause": return "休息暂停/继续";
    case "restSkip": return "跳过休息";
  }
}
