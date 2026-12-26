/**
 * 训练语音指令解析（纯函数）：耳机键唤起识别后，文本先过这里，
 * 指令类直接执行，动作类走 parseSmartAdd 待确认写入。
 * 支持：再来一组 / 加两点五公斤（减五公斤）/ 撤销 / 下一动作 /
 * 打卡（完成这组）/ 休息一下。解析不出返回 null，界面提示改说或文字版。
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
  | { kind: "queryNext" };

const CN_DIGITS: Record<string, number> = {
  零: 0, 一: 1, 二: 2, 两: 2, 三: 3, 四: 4, 五: 5,
  六: 6, 七: 7, 八: 8, 九: 9,
};

/** 中文/阿拉伯数字转数值：「两点五」2.5、「十」10、「十二点五」12.5、「2.5」2.5。 */
export function parseCnNumber(raw: string): number | null {
  const t = raw.trim();
  if (!t) return null;
  if (/^\d+(?:\.\d+)?$/.test(t)) return Number(t);
  const [intPart, fracPart] = t.split("点");
  let intVal: number;
  if (intPart === "" || intPart === undefined) {
    intVal = 0;
  } else if (intPart.includes("十")) {
    const [tens, ones] = intPart.split("十");
    const tensVal = tens === "" ? 1 : CN_DIGITS[tens];
    const onesVal = ones === "" || ones === undefined ? 0 : CN_DIGITS[ones];
    if (tensVal === undefined || onesVal === undefined) return null;
    intVal = tensVal * 10 + onesVal;
  } else if (intPart.length === 1 && CN_DIGITS[intPart] !== undefined) {
    intVal = CN_DIGITS[intPart];
  } else {
    return null;
  }
  if (fracPart === undefined) return intVal;
  if (!fracPart || ![...fracPart].every((c) => CN_DIGITS[c] !== undefined || /\d/.test(c))) {
    return null;
  }
  const frac = [...fracPart]
    .map((c) => (CN_DIGITS[c] !== undefined ? CN_DIGITS[c] : Number(c)))
    .join("");
  return Number(`${intVal}.${frac}`);
}

const DELTA_RE =
  /(加|减|增加|减少|加重|减重)\s*([0-9]+(?:[.][0-9]+)?|[零一二两三四五六七八九十]+(?:点[零一二两三四五六七八九]+)?)\s*(?:公斤|千克|kg)?/i;

/** 时长说法转秒：「两分钟」120、「九十秒」90、「一分半」90、「半分钟」30。 */
export function parseDurationSec(text: string): number | null {
  const t = text.replace(/\s/g, "");
  if (/半分钟|半分/.test(t)) return 30;
  const num = "([0-9]+(?:[.][0-9]+)?|[零一二两三四五六七八九十]+(?:点[零一二两三四五六七八九]+)?)";
  const min = new RegExp(`${num}分(?:钟)?(?:半)?`).exec(t);
  if (min) {
    const v = parseCnNumber(min[1]);
    if (v === null) return null;
    return Math.round(v * 60 + (/半/.test(min[0]) ? 30 : 0));
  }
  const sec = new RegExp(`${num}秒`).exec(t);
  if (sec) {
    const v = parseCnNumber(sec[1]);
    return v === null ? null : Math.round(v);
  }
  return null;
}

const clampRest = (sec: number) => Math.min(600, Math.max(10, sec));

/** 「这个动作做完了」确认状态机（纯逻辑，界面负责 TTS 提问+自动聆听+按钮兜底）。 */
export type FinishConfirmAnswer = "all" | "skipOnly";
export type FinishDecision = "direct" | "confirm";
export function decideFinishExercise(remainingSets: number): FinishDecision {
  return remainingSets > 1 ? "confirm" : "direct";
}
/** 确认回答解析；黑名单「好/嗯/完了」单独出现不收，听不清返回 null。 */
export function parseFinishConfirm(text: string): FinishConfirmAnswer | null {
  const t = text.trim().replace(/[，。！？,!?、]/g, "");
  if (!t || t === "好" || t === "嗯" || t === "完了") return null;
  if (/全部打卡|都做完了|全打卡|都打卡|全部完成|都完成了/.test(t)) return "all";
  if (/只切下一个|只切换|跳过|直接下一个|不打卡/.test(t)) return "skipOnly";
  return null;
}
/** 确认结果：回答明确按回答；听不清/超时默认只切换（不误记多组）。 */
export function resolveFinishConfirm(
  answer: FinishConfirmAnswer | null,
): { action: FinishConfirmAnswer; defaulted: boolean } {
  return answer
    ? { action: answer, defaulted: false }
    : { action: "skipOnly", defaulted: true };
}

export function parseVoiceCommand(text: string): VoiceCommand | null {
  const t = text.trim().replace(/[，。！？,!?、]/g, "");
  if (!t) return null;
  if (!t || t === "好" || t === "嗯" || t === "完了") return null;
  if (/还剩几组|剩几组|还有几组/.test(t)) return { kind: "queryRemaining" };
  if (/休息还剩多久|休息多久|还剩多久|休息剩余/.test(t)) return { kind: "queryRest" };
  if (/下一个是什么|下一动作是什么|下一个动作是什么/.test(t)) return { kind: "queryNext" };
  if (/这个动作做完了|这个动作好了|动作做完了|这个动作完成/.test(t)) {
    return { kind: "finishExercise" };
  }
  if (/做这一组|开始这一组|开始记录|开始做/.test(t)) return { kind: "startSet" };
  if (/多歇|多休息|加.*秒|延长休息/.test(t)) {
    const sec = parseDurationSec(t);
    if (sec !== null && sec > 0) return { kind: "restPlus", seconds: clampRest(sec) };
  }
  if (/休息|歇/.test(t)) {
    const sec = parseDurationSec(t);
    return sec !== null && sec > 0
      ? { kind: "rest", seconds: clampRest(sec) }
      : { kind: "rest" };
  }
  if (/再来一组|加一组|多加一组|再加一组/.test(t)) return { kind: "addSet" };
  if (/撤销|撤回|取消上一组|刚才打错了/.test(t)) return { kind: "undo" };
  if (/下一动作|下一个动作|换下一个|下一个/.test(t)) return { kind: "next" };
  if (/打卡|完成这组|这组完成|做完了这组|记录这组|这一组做完了|这组好了|记录本组/.test(t)) {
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
  if (/加重/.test(t)) return { kind: "weightDelta", delta: 2.5 };
  if (/减重|轻一点/.test(t)) return { kind: "weightDelta", delta: -2.5 };
  return null;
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
  }
}
