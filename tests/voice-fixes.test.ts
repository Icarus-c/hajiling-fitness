import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  isFinishConfirmEcho, parseDurationSec, parseFinishConfirm, parseVoiceCommand,
  pickVoiceCandidate, resolveFinishConfirm,
} from "../src/core/voiceCommand";
import { DEFAULT_PREFS, parsePrefs } from "../src/core/prefs";
import { parseSmartAdd } from "../src/core/p2";
import { nextUntrainedIndex } from "../src/core/workoutMachine";
import { seedState } from "../src/core/seed";
import type { ActiveEntry } from "../src/core/types";
import {
  executeVoiceCommand, finishExerciseNow,
} from "../src/components/SmartAdd";
import type { AppContextValue } from "../src/store";

function makeEntry(name: string, doneCount: number, total = 3): ActiveEntry {
  return {
    exId: `ex-${name}`,
    name,
    note: "",
    repsMin: 6,
    repsMax: 10,
    inc: 2.5,
    suggestion: { weight: 60, reps: 8, kind: "reps", reason: "" },
    sets: Array.from({ length: total }, (_, i) => ({
      weight: 60, reps: 8, rir: 2, warmup: false, done: i < doneCount, pr: null,
    })),
  };
}

/** 强类型 AppContextValue 测试桩：advanceAfterFly 按真实 nextUntrainedIndex 行为推进。 */
function makeApp(entries: ActiveEntry[], startIndex: number): {
  app: AppContextValue;
  currentIndex: () => number;
  advanceCalls: () => number;
} {
  let idx = startIndex;
  let advances = 0;
  const noop = () => undefined;
  const app: AppContextValue = {
    state: {
      ...seedState(),
      active: {
        routineId: "r1", name: "测试训练", date: "2026-12-28", startedAt: 1000, entries,
      },
    },
    updateState: (mutate) => { if (app.state) mutate(app.state); },
    page: "train",
    go: noop,
    goBack: () => true,
    registerBackHandler: () => noop,
    toast: noop,
    toastMsg: null,
    sheet: null,
    openSheet: noop,
    closeSheet: noop,
    selectedRoutine: null,
    setSelectedRoutine: noop,
    get trainIndex() { return idx; },
    setTrainIndex: (i) => { idx = i; },
    warmupDoneFor: null,
    setWarmupDoneFor: noop,
    timer: null,
    timerPlus: noop,
    timerSkip: noop,
    timerPauseToggle: noop,
    startRest: noop,
    restPlusBy: noop,
    stopRest: noop,
    latestWeight: 0,
    proteinToday: 0,
    startWorkout: noop,
    toggleSet: (ei, si) => {
      const s = entries[ei]?.sets[si];
      if (s) s.done = !s.done;
    },
    setField: noop,
    addSet: noop,
    advanceAfterFly: (skip) => {
      advances++;
      if (skip) {
        const [moved] = entries.splice(idx, 1);
        if (moved) entries.push(moved);
        return;
      }
      const nextIdx = nextUntrainedIndex(entries, idx);
      if (nextIdx >= 0) idx = nextIdx;
    },
    finishWorkout: noop,
    discardWorkout: noop,
    addFood: noop,
    addProgressPhoto: noop,
    deleteProgressPhoto: noop,
    deleteFood: noop,
    saveWeight: noop,
    updateSettings: noop,
    importOpenGym: noop,
    importAnyText: async () => false,
    applyRoutines: () => false,
    resetLedger: () => false,
    importSnapshotInfo: () => null,
    restoreImportSnapshot: () => false,
    syncReminders: () => Promise.resolve({ ok: true, message: "" }),
    completeOnboarding: noop,
    showOnboarding: false,
    setShowOnboarding: noop,
    exportOpenGym: noop,
    exportBackup: () => Promise.resolve(),
    backupBeforeUpgrade: noop,
  };
  return { app, currentIndex: () => idx, advanceCalls: () => advances };
}

describe("Bug1 修复：休息时长「X 分 Y 秒」不丢秒数", () => {
  it("parseDurationSec 组合时长", () => {
    expect(parseDurationSec("一分三十秒")).toBe(90);
    expect(parseDurationSec("休息一分三十秒")).toBe(90);
    expect(parseDurationSec("两分十五秒")).toBe(135);
    expect(parseDurationSec("2分30秒")).toBe(150);
    expect(parseDurationSec("3分45秒")).toBe(225);
    expect(parseVoiceCommand("休息1分20秒")).toEqual({ kind: "rest", seconds: 80 });
    expect(parseDurationSec("一分零五秒")).toBe(65);
  });

  it("原有「半」与纯秒说法不回归", () => {
    expect(parseDurationSec("一分半")).toBe(90);
    expect(parseDurationSec("一分半钟")).toBe(90);
    expect(parseDurationSec("两分半")).toBe(150);
    expect(parseDurationSec("半分钟")).toBe(30);
    expect(parseDurationSec("九十秒")).toBe(90);
  });

  it("parseVoiceCommand 指令层透传正确秒数", () => {
    expect(parseVoiceCommand("休息一分三十秒")).toEqual({ kind: "rest", seconds: 90 });
    expect(parseVoiceCommand("开始休息两分十五秒")).toEqual({ kind: "rest", seconds: 135 });
    expect(parseVoiceCommand("多歇一分二十秒")).toEqual({ kind: "restPlus", seconds: 80 });
    expect(parseVoiceCommand("延长休息一分二十秒")).toEqual({ kind: "restPlus", seconds: 80 });
  });
});

describe("Bug2 修复：「休息好了」等不误开休息", () => {
  it("休息结束类口语归入 restSkip", () => {
    for (const t of ["休息好了", "休息够了", "歇好了", "歇够了", "休息结束"]) {
      expect(parseVoiceCommand(t), t).toEqual({ kind: "restSkip" });
    }
  });

  it("非精确「休息XX」句式不再触发开启休息", () => {
    expect(parseVoiceCommand("休息够了开始下一组")?.kind).not.toBe("rest");
    expect(parseVoiceCommand("休息下")).toBeNull();
    expect(parseVoiceCommand("休息这件事")).toBeNull();
  });

  it("正常开启休息句式保留且仍受否定守卫约束", () => {
    expect(parseVoiceCommand("休息")).toEqual({ kind: "rest" });
    expect(parseVoiceCommand("休息一下")).toEqual({ kind: "rest" });
    expect(parseVoiceCommand("休息一会")).toEqual({ kind: "rest" });
    expect(parseVoiceCommand("休息一会儿")).toEqual({ kind: "rest" });
    expect(parseVoiceCommand("歇会儿")).toEqual({ kind: "rest" });
    expect(parseVoiceCommand("开始休息")).toEqual({ kind: "rest" });
    expect(parseVoiceCommand("请休息一下")).toEqual({ kind: "rest" });
    expect(parseVoiceCommand("休息90秒")).toEqual({ kind: "rest", seconds: 90 });
    expect(parseVoiceCommand("不要休息")).toBeNull();
    expect(parseVoiceCommand("不用休息")).toBeNull();
  });
});

describe("Bug3 修复：候选歧义只看前两名高置信结果", () => {
  it("多数候选一致时不被后排低置信候选否决", () => {
    expect(pickVoiceCandidate(["打卡", "打卡", "下一个动作"])).toEqual({
      text: "打卡", ambiguous: false,
    });
    expect(pickVoiceCandidate(["再来一组", "再来一组", "撤销"], parseSmartAdd)).toEqual({
      text: "再来一组", ambiguous: false,
    });
  });

  it("前两名指向不同指令仍判歧义要求重说", () => {
    expect(pickVoiceCandidate(["打卡", "撤销"], parseSmartAdd).ambiguous).toBe(true);
    expect(pickVoiceCandidate(["打卡", "下一个动作", "打卡"]).ambiguous).toBe(true);
  });

  it("首候选非指令与智能添加候选保持原有兼容", () => {
    expect(pickVoiceCandidate(["再来一祖", "再来一组"], parseSmartAdd)).toEqual({
      text: "再来一组", ambiguous: false,
    });
    expect(pickVoiceCandidate(["卧推三组五次八十公斤", "深蹲三组五次六十公斤"], parseSmartAdd))
      .toEqual({ text: "卧推三组五次八十公斤", ambiguous: false });
  });
});

describe("Bug4 修复：切下一个动作播报与实际切换一致", () => {
  it("case next：跳过前序未练动作时，播报后方的实际目标而非从头找到的动作", () => {
    // 深蹲(index 0)漏了 1 组，当前卧推(index 1)，后方划船(index 2)未练、弯举(index 3)已练完
    const entries = [
      makeEntry("深蹲", 2), makeEntry("卧推", 1), makeEntry("划船", 0), makeEntry("弯举", 3),
    ];
    const m = makeApp(entries, 1);
    const res = executeVoiceCommand(m.app, { kind: "next" });
    expect(res?.msg).toBe("下一个划船");
    expect(m.advanceCalls()).toBe(1);
    expect(m.currentIndex()).toBe(2); // 实际切到划船，播报与实跳一致
  });

  it("case next：后方无未练动作但前方有漏练时，不误切回前方也不谎称全部练完", () => {
    const entries = [makeEntry("深蹲", 1), makeEntry("卧推", 1), makeEntry("划船", 3)];
    const m = makeApp(entries, 1);
    const res = executeVoiceCommand(m.app, { kind: "next" });
    expect(res?.msg).toBe("后面没有未练完的动作了");
    expect(res?.msg).not.toContain("全部动作练完了");
    expect(m.advanceCalls()).toBe(0);
    expect(m.currentIndex()).toBe(1);
  });

  it("同源修复 finishExerciseNow：skipOnly 播报名与实跳一致", () => {
    const entries = [makeEntry("深蹲", 1), makeEntry("卧推", 3), makeEntry("划船", 0)];
    const m = makeApp(entries, 1);
    const msg = finishExerciseNow(m.app, "skipOnly");
    expect(msg).toBe("卧推完成，下一个划船");
    expect(m.currentIndex()).toBe(2);
  });

  it("同源修复 finishExerciseNow：all 先补打卡再切到同一后方目标", () => {
    const entries = [makeEntry("深蹲", 1), makeEntry("卧推", 0), makeEntry("划船", 0)];
    const m = makeApp(entries, 1);
    const msg = finishExerciseNow(m.app, "all");
    expect(entries[1].sets.every((s) => s.done)).toBe(true);
    expect(msg).toBe("卧推完成，下一个划船");
    expect(m.currentIndex()).toBe(2);
  });
});

describe("附带整理：EarbudHandler 重复会话同步 effect 已合并", () => {
  it("EarbudHandler 内会话监听、visibilitychange 与按键消费各只注册一份", () => {
    const app = readFileSync(new URL("../src/App.tsx", import.meta.url), "utf8");
    const start = app.indexOf("function EarbudHandler()");
    const end = app.indexOf("function PageFallback()");
    expect(start).toBeGreaterThanOrEqual(0);
    expect(end).toBeGreaterThan(start);
    const body = app.slice(start, end);
    expect(body.match(/addEventListener\("app-prefs-changed", syncSession\)/g)).toHaveLength(1);
    expect(body.match(/addEventListener\("visibilitychange", onVisible\)/g)).toHaveLength(1);
    expect(body.match(/void consumePendingEarbudKey\(\)/g)).toHaveLength(1);
    expect(body).toContain('listenCandidates("confirm")');
    expect(body).toContain("cancelListening");
  });
});

describe("回归门控：「休息半分钟」不被精确句式门控误杀", () => {
  it("半分钟/半分说法开 30 秒休息", () => {
    expect(parseVoiceCommand("休息半分钟")).toEqual({ kind: "rest", seconds: 30 });
    expect(parseVoiceCommand("休息半分")).toEqual({ kind: "rest", seconds: 30 });
    expect(parseVoiceCommand("歇半分钟")).toEqual({ kind: "rest", seconds: 30 });
    expect(parseVoiceCommand("开始休息半分钟")).toEqual({ kind: "rest", seconds: 30 });
    expect(parseVoiceCommand("请休息半分钟")).toEqual({ kind: "rest", seconds: 30 });
    expect(parseVoiceCommand("多歇半分钟")).toEqual({ kind: "restPlus", seconds: 30 });
  });

  it("门控仍保守：非时长「休息XX」与否定句不触发", () => {
    expect(parseVoiceCommand("休息半天")).toBeNull();
    expect(parseVoiceCommand("不要休息半分钟")).toBeNull();
    expect(parseVoiceCommand("休息好了")).toEqual({ kind: "restSkip" });
  });
});

describe("V1：finishExercise 确认自回声防护", () => {
  const prompt = "还剩4组，要全部记完吗？说确认，或说只跳过";

  it("提问话术与触发词解耦：原句本身解析不出回答", () => {
    expect(prompt).not.toContain("全部打卡");
    expect(prompt).not.toContain("只切下一个");
    expect(parseFinishConfirm(prompt)).toBeNull();
    expect(parseFinishConfirm("还剩4组全部打卡还是只切下一个")).toBeNull();
    const smart = readFileSync(new URL("../src/components/SmartAdd.tsx", import.meta.url), "utf8");
    expect(smart).toContain("要全部记完吗？说确认，或说只跳过");
    expect(smart).not.toContain("全部打卡还是只切下一个");
  });

  it("新回答词可识别，旧说法兼容，否定按只跳过", () => {
    expect(parseFinishConfirm("确认")).toBe("all");
    expect(parseFinishConfirm("我确认")).toBe("all");
    expect(parseFinishConfirm("全部")).toBe("all");
    expect(parseFinishConfirm("全部记完")).toBe("all");
    expect(parseFinishConfirm("只跳过")).toBe("skipOnly");
    expect(parseFinishConfirm("跳过")).toBe("skipOnly");
    expect(parseFinishConfirm("全部打卡")).toBe("all");
    expect(parseFinishConfirm("只切下一个")).toBe("skipOnly");
    expect(parseFinishConfirm("不确认")).toBe("skipOnly");
    expect(parseFinishConfirm("不要全部记完")).toBe("skipOnly");
  });

  it("回声片段被过滤，短回答不误杀；只剩回声时默认只跳过", () => {
    for (const echo of [prompt, "还剩4组", "要全部记完吗", "说确认", "或说只跳过"]) {
      expect(isFinishConfirmEcho(echo, prompt), echo).toBe(true);
    }
    for (const ans of ["确认", "只跳过", "全部打卡", "只切下一个"]) {
      expect(isFinishConfirmEcho(ans, prompt), ans).toBe(false);
    }
    const pickFrom = (alts: string[]) => resolveFinishConfirm(
      alts.filter((a) => !isFinishConfirmEcho(a, prompt))
        .map((a) => parseFinishConfirm(a)).find(Boolean) ?? null,
    );
    // 麦克风只收回提问原句：绝不自动全部打卡，默认只跳过
    expect(pickFrom([prompt])).toEqual({ action: "skipOnly", defaulted: true });
    expect(pickFrom(["要全部记完吗", "确认"])).toEqual({ action: "all", defaulted: false });
    expect(pickFrom(["或说只跳过", "只跳过"])).toEqual({ action: "skipOnly", defaulted: false });
  });

  it("确认链路等 TTS 播完再开麦：无固定 2600ms 延时，speakWait 在 listen 之前", () => {
    const app = readFileSync(new URL("../src/App.tsx", import.meta.url), "utf8");
    expect(app).not.toMatch(/\?\s*2600\s*:/);
    const waitIdx = app.indexOf("await speakWait(res.msg)");
    const listenIdx = app.indexOf('listenCandidates("confirm")');
    expect(waitIdx).toBeGreaterThanOrEqual(0);
    expect(listenIdx).toBeGreaterThan(waitIdx);
    expect(app).toContain("isFinishConfirmEcho(a, res.msg)");
    const voice = readFileSync(new URL("../src/native/voice.ts", import.meta.url), "utf8");
    expect(voice).toContain("speak({ text, wait: true })");
    const java = readFileSync(
      new URL("../scripts/native/EarbudVoicePlugin.java", import.meta.url), "utf8");
    expect(java).toContain("speakingCalls");
    expect(java).toContain('call.getBoolean("wait"');
    expect(java).toContain("USAGE_ASSISTANT");
    expect(java).not.toContain("USAGE_ASSISTANCE_NAVIGATION_GUIDANCE");
  });
});

describe("V2：voiceFeedback 与 restSpeech 拆开", () => {
  it("prefs 默认开、旧数据无字段回退、坏值回退、合法关保留且互不影响", () => {
    expect(DEFAULT_PREFS.voiceFeedback).toBe(true);
    expect(parsePrefs("{}").voiceFeedback).toBe(true);
    expect(parsePrefs('{"voiceFeedback":"no"}').voiceFeedback).toBe(true);
    const off = parsePrefs('{"voiceFeedback":false}');
    expect(off.voiceFeedback).toBe(false);
    expect(off.restSpeech).toBe(true);
    const restOff = parsePrefs('{"restSpeech":false}');
    expect(restOff.restSpeech).toBe(false);
    expect(restOff.voiceFeedback).toBe(true);
  });

  it("指令反馈只看 voiceFeedback，休息播报只看 restSpeech，设置页有独立开关", () => {
    const read = (rel: string) => readFileSync(new URL(rel, import.meta.url), "utf8");
    const app = read("../src/App.tsx");
    const smart = read("../src/components/SmartAdd.tsx");
    expect(app).not.toContain("restSpeech");
    expect(smart).not.toContain("restSpeech");
    expect(app).toContain("loadPrefs().voiceFeedback");
    expect(smart).toContain("loadPrefs().voiceFeedback");
    expect(read("../src/store/useRestTimer.ts")).toContain("loadPrefs().restSpeech");
    const settings = read("../src/pages/Settings.tsx");
    expect(settings).toContain("语音指令反馈播报");
    expect(settings).toContain("prefs.voiceFeedback");
    expect(settings).toContain("prefs.restSpeech");
  });
});
