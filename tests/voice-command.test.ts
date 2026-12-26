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
