import { describe, expect, it } from "vitest";
import { parseCnNumber, parseVoiceCommand } from "../src/core/voiceCommand";

describe("parseCnNumber", () => {
  it("中文数字", () => {
    expect(parseCnNumber("两点五")).toBe(2.5);
    expect(parseCnNumber("五")).toBe(5);
    expect(parseCnNumber("十")).toBe(10);
    expect(parseCnNumber("十二点五")).toBe(12.5);
    expect(parseCnNumber("一点二五")).toBe(1.25);
  });
  it("阿拉伯数字与坏值", () => {
    expect(parseCnNumber("2.5")).toBe(2.5);
    expect(parseCnNumber("")).toBeNull();
    expect(parseCnNumber("很多")).toBeNull();
  });
});

describe("parseVoiceCommand", () => {
  it("再来一组", () => {
    expect(parseVoiceCommand("再来一组")).toEqual({ kind: "addSet" });
    expect(parseVoiceCommand("加一组。")).toEqual({ kind: "addSet" });
  });
  it("加两点五公斤 / 减五公斤 / 加 2.5kg", () => {
    expect(parseVoiceCommand("加两点五公斤")).toEqual({ kind: "weightDelta", delta: 2.5 });
    expect(parseVoiceCommand("减五公斤")).toEqual({ kind: "weightDelta", delta: -5 });
    expect(parseVoiceCommand("加 2.5kg")).toEqual({ kind: "weightDelta", delta: 2.5 });
    expect(parseVoiceCommand("加重")).toEqual({ kind: "weightDelta", delta: 2.5 });
  });
  it("撤销 / 下一动作 / 打卡 / 休息", () => {
    expect(parseVoiceCommand("撤销")).toEqual({ kind: "undo" });
    expect(parseVoiceCommand("下一动作")).toEqual({ kind: "next" });
    expect(parseVoiceCommand("下一个动作")).toEqual({ kind: "next" });
    expect(parseVoiceCommand("打卡")).toEqual({ kind: "check" });
    expect(parseVoiceCommand("休息一下")).toEqual({ kind: "rest" });
  });
  it("动作句不是指令（走智能添加）", () => {
    expect(parseVoiceCommand("卧推三组五次八十公斤")).toBeNull();
    expect(parseVoiceCommand("今天练得不错")).toBeNull();
    expect(parseVoiceCommand("")).toBeNull();
  });
});

import {
  decideFinishExercise, parseDurationSec, parseFinishConfirm, resolveFinishConfirm,
} from "../src/core/voiceCommand";

describe("语音指令扩展", () => {
  it("做这一组/这个动作做完了", () => {
    expect(parseVoiceCommand("做这一组")).toEqual({ kind: "startSet" });
    expect(parseVoiceCommand("开始记录")).toEqual({ kind: "startSet" });
    expect(parseVoiceCommand("这个动作做完了")).toEqual({ kind: "finishExercise" });
    expect(parseVoiceCommand("这一组做完了")).toEqual({ kind: "check" });
  });
  it("休息时长与多歇", () => {
    expect(parseVoiceCommand("休息一下")).toEqual({ kind: "rest" });
    expect(parseVoiceCommand("休息两分钟")).toEqual({ kind: "rest", seconds: 120 });
    expect(parseVoiceCommand("歇九十秒")).toEqual({ kind: "rest", seconds: 90 });
    expect(parseVoiceCommand("多歇三十秒")).toEqual({ kind: "restPlus", seconds: 30 });
    expect(parseVoiceCommand("加十五秒")).toEqual({ kind: "restPlus", seconds: 15 });
    expect(parseDurationSec("一分半")).toBe(90);
    expect(parseDurationSec("半分钟")).toBe(30);
  });
  it("查询类只播报", () => {
    expect(parseVoiceCommand("还剩几组")).toEqual({ kind: "queryRemaining" });
    expect(parseVoiceCommand("休息还剩多久")).toEqual({ kind: "queryRest" });
    expect(parseVoiceCommand("下一个是什么")).toEqual({ kind: "queryNext" });
  });
  it("黑名单单独好/嗯/完了不收", () => {
    expect(parseVoiceCommand("好")).toBeNull();
    expect(parseVoiceCommand("嗯")).toBeNull();
    expect(parseVoiceCommand("完了")).toBeNull();
    expect(parseFinishConfirm("好")).toBeNull();
    expect(parseFinishConfirm("完了")).toBeNull();
  });
  it("确认状态机", () => {
    expect(decideFinishExercise(1)).toBe("direct");
    expect(decideFinishExercise(3)).toBe("confirm");
    expect(parseFinishConfirm("全部打卡")).toBe("all");
    expect(parseFinishConfirm("都做完了")).toBe("all");
    expect(parseFinishConfirm("只切下一个")).toBe("skipOnly");
    expect(parseFinishConfirm("跳过")).toBe("skipOnly");
    expect(parseFinishConfirm("嗯嗯啊")).toBeNull();
    expect(resolveFinishConfirm("all")).toEqual({ action: "all", defaulted: false });
    expect(resolveFinishConfirm(null)).toEqual({ action: "skipOnly", defaulted: true });
  });
});

import { isNegatedOrQuestion, normalizeCnNumbers, pickVoiceCandidate } from "../src/core/voiceCommand";
import { parseSmartAdd } from "../src/core/p2";
import { readFileSync } from "node:fs";

describe("GPT 语音优化：防误执行", () => {
  it("否定/疑问句不执行", () => {
    for (const t of ["先不要打卡", "不要加两点五公斤", "是不是该撤销", "别撤销",
      "不用休息", "要不要打卡", "可以打卡吗", "不要下一动作", "没做完这组"]) {
      expect(parseVoiceCommand(t), t).toBeNull();
    }
    expect(isNegatedOrQuestion("不要打卡")).toBe(true);
    expect(parseFinishConfirm("不要全部打卡")).toBe("skipOnly");
  });
  it("改记录类完整句式，包含式不触发", () => {
    expect(parseVoiceCommand("我觉得可以打卡了")).toBeNull();
    expect(parseVoiceCommand("刚才那组打卡了吗")).toBeNull();
    expect(parseVoiceCommand("等下加五公斤")).toBeNull();
    expect(parseVoiceCommand("请打卡")).toEqual({ kind: "check" });
    expect(parseVoiceCommand("打卡吧")).toEqual({ kind: "check" });
    expect(parseVoiceCommand("帮我撤销")).toEqual({ kind: "undo" });
  });
  it("中文数字统一：百位/混合/智能添加", () => {
    expect(parseCnNumber("一百二十")).toBe(120);
    expect(parseCnNumber("一百零五")).toBe(105);
    expect(parseCnNumber("2点5")).toBe(2.5);
    expect(parseVoiceCommand("加二点5公斤")).toEqual({ kind: "weightDelta", delta: 2.5 });
    expect(normalizeCnNumbers("卧推三组五次八十公斤")).toBe("卧推3组5次80公斤");
    expect(parseSmartAdd("卧推三组五次八十公斤"))
      .toEqual({ name: "卧推", sets: 3, reps: 5, weight: 80 });
    expect(parseSmartAdd("深蹲三乘五六十公斤"))
      .toEqual({ name: "深蹲", sets: 3, reps: 5, weight: 60 });
    expect(parseSmartAdd("不要卧推三组五次八十公斤")).toBeNull();
  });
  it("多候选按语法选，歧义不猜", () => {
    expect(pickVoiceCandidate(["再来一祖", "再来一组"], parseSmartAdd))
      .toEqual({ text: "再来一组", ambiguous: false });
    expect(pickVoiceCandidate(["打卡", "撤销"], parseSmartAdd).ambiguous).toBe(true);
    expect(pickVoiceCandidate(["卧推三组五次八十公斤"], parseSmartAdd).ambiguous).toBe(false);
  });
  it("原生多候选/短窗口/TTS队列/回退事件接线", () => {
    const plugin = readFileSync(new URL("../scripts/native/EarbudVoicePlugin.java", import.meta.url), "utf8");
    expect(plugin.match(/EXTRA_MAX_RESULTS, 5/g)).toHaveLength(2);
    expect(plugin).toContain('"alternatives"');
    expect(plugin).toContain("listenProfile");
    expect(plugin).toContain("1200L");
    expect(plugin).toContain("speakQueue");
    expect(plugin).toContain("QUEUE_ADD");
    expect(plugin).not.toContain("QUEUE_FLUSH");
    expect(plugin).toContain('event.put("mode", stageName())');
    const app = readFileSync(new URL("../src/App.tsx", import.meta.url), "utf8");
    expect(app).toContain("stopListening");
    expect(app).toContain("cancelListening");
    expect(app).toContain('listenCandidates("confirm")');
    expect(app).not.toContain("listenOnce");
  });
});

describe("语音自然说法扩展", () => {
  it("同上/照旧/再来", () => {
    expect(parseVoiceCommand("同上")).toEqual({ kind: "repeatLast" });
    expect(parseVoiceCommand("照旧")).toEqual({ kind: "repeatLast" });
    expect(parseVoiceCommand("和上组一样")).toEqual({ kind: "repeatLast" });
    expect(parseVoiceCommand("再来")).toEqual({ kind: "addSet" });
    expect(parseVoiceCommand("不要同上")).toBeNull();
  });
  it("刚才那组改七个/改重量", () => {
    expect(parseVoiceCommand("刚才那组改七个")).toEqual({ kind: "correctReps", reps: 7 });
    expect(parseVoiceCommand("上一组是八个")).toEqual({ kind: "correctReps", reps: 8 });
    expect(parseVoiceCommand("改成十次")).toEqual({ kind: "correctReps", reps: 10 });
    expect(parseVoiceCommand("刚才那组改六十公斤")).toEqual({ kind: "correctWeight", weight: 60 });
    expect(parseVoiceCommand("刚才那组改了吗")).toBeNull();
  });
  it("上次查询", () => {
    expect(parseVoiceCommand("上次卧推多少")).toEqual({ kind: "queryLast", name: "卧推" });
    expect(parseVoiceCommand("卧推上次多重")).toEqual({ kind: "queryLast", name: "卧推" });
    expect(parseVoiceCommand("上次多少")).toEqual({ kind: "queryLast" });
  });
  it("器械被占/太重太轻/休息暂停跳过", () => {
    expect(parseVoiceCommand("器械被占")).toEqual({ kind: "occupied" });
    expect(parseVoiceCommand("有人在用")).toEqual({ kind: "occupied" });
    expect(parseVoiceCommand("太重了")).toEqual({ kind: "adjustByInc", sign: -1 });
    expect(parseVoiceCommand("太轻了")).toEqual({ kind: "adjustByInc", sign: 1 });
    expect(parseVoiceCommand("暂停休息")).toEqual({ kind: "restPause" });
    expect(parseVoiceCommand("跳过休息")).toEqual({ kind: "restSkip" });
    expect(parseVoiceCommand("这组搞定")).toEqual({ kind: "check" });
  });
  it("自然单组智能添加", () => {
    expect(parseSmartAdd("卧推六十公斤八个"))
      .toEqual({ name: "卧推", sets: 1, reps: 8, weight: 60 });
    expect(parseSmartAdd("卧推八个六十公斤"))
      .toEqual({ name: "卧推", sets: 1, reps: 8, weight: 60 });
    expect(parseSmartAdd("刚才那组改七个")).toBeNull();
  });
  it("执行层接线", () => {
    const smart = readFileSync(new URL("../src/components/SmartAdd.tsx", import.meta.url), "utf8");
    for (const k of ["repeatLast", "correctReps", "queryLast", "occupied", "adjustByInc"]) {
      expect(smart).toContain(`case "${k}"`);
    }
  });
});
