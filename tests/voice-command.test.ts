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
