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
  | { kind: "rest" };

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
  /(加|减|增加|减少|加重|减重)\s*([0-9]+(?:\.[0-9]+)?|[零一二两三四五六七八九十]+(?:点[零一二两三四五六七八九]+)?)\s*(?:公斤|千克|kg)?/i;

export function parseVoiceCommand(text: string): VoiceCommand | null {
  const t = text.trim().replace(/[，。！？,!?、]/g, "");
  if (!t) return null;
  if (/再来一组|加一组|多加一组|再加一组/.test(t)) return { kind: "addSet" };
  if (/撤销|撤回|取消上一组|刚才打错了/.test(t)) return { kind: "undo" };
  if (/下一动作|下一个动作|换下一个|下一个/.test(t)) return { kind: "next" };
  if (/打卡|完成这组|这组完成|做完了这组|记录这组/.test(t)) return { kind: "check" };
  if (/休息一下|开始休息/.test(t)) return { kind: "rest" };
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
    case "rest": return "开始休息";
  }
}
