import { describe, expect, it } from "vitest";
import {
  cleanExerciseName, drainIslandActions, formatMmSs, hideIsland,
  islandContentForWorkout,
  onIslandAction, shortWorkoutName, showTrainingIsland,
  testIslandNotification, updateIsland,
} from "../src/native/island";
import type { ActiveWorkout } from "../src/core/types";

function active(): ActiveWorkout {
  const set = (done: boolean, warmup = false) => ({
    weight: 40, reps: 8, rir: 3, warmup, done, pr: null,
  });
  return {
    routineId: "r1", name: "全身 C·深蹲/卧推/推举", date: "2026-12-25", startedAt: 0,
    entries: [
      {
        exId: "a", name: "杠铃深蹲", note: "", repsMin: 6, repsMax: 10, inc: 2.5,
        suggestion: { weight: 40, reps: 8, kind: "hold", reason: "" },
        sets: [set(true, true), set(true), set(false), set(false)],
      },
      {
        exId: "b", name: "杠铃卧推", note: "", repsMin: 6, repsMax: 10, inc: 2.5,
        suggestion: { weight: 40, reps: 8, kind: "hold", reason: "" },
        sets: [set(false), set(false), set(false)],
      },
    ],
  };
}

describe("islandContentForWorkout 文案拼装（对齐 openGym 参考）", () => {
  it("训练中：标题动作名 / 副行短计划名 / 正文第N组共M组·重量×次数", () => {
    const c = islandContentForWorkout(active(), 0, null);
    expect(c.title).toBe("杠铃深蹲");
    expect(c.subText).toBe("全身C");
    expect(c.text).toBe("第2组，共3组 · 40×8");
    expect(c.smallText).toBe("第2组");
    expect(c.bigLeftTitle).toBe("杠铃深蹲");
    expect(c.bigLeftContent).toBe("全身C");
    expect(c.bigRightTitle).toBe("第2/3组");
    expect(c.bigRightContent).toBe("40×8");
    expect(c.progress).toBe(17);
    expect(c.actionMode).toBe("workout"); // 记录本组 + 下一个动作
    expect(c.workoutStartedAt).toBe(0);
  });

  it("动作名去英文括号后缀，重量次数取当前组预填值", () => {
    const a = active();
    a.entries[0].name = "绳索绳把坐姿划船 (Cable Rope Seated Row)";
    a.entries[0].sets[2].weight = 0;
    a.entries[0].sets[2].reps = 10;
    const c = islandContentForWorkout(a, 0, null);
    expect(c.title).toBe("绳索绳把坐姿划船");
    expect(c.text).toBe("第2组，共3组 · 0×10");
    expect(cleanExerciseName("杠铃深蹲（高杠）")).toBe("杠铃深蹲（高杠）");
    expect(cleanExerciseName("哑铃弯举 (Dumbbell Curl)")).toBe("哑铃弯举");
  });

  it("切动作后显示下一个动作", () => {
    const c = islandContentForWorkout(active(), 1, null);
    expect(c.title).toBe("杠铃卧推");
    expect(c.text).toBe("第1组，共3组 · 40×8");
    expect(c.smallText).toBe("第1组");
  });

  it("组间休息：标题休息·mm:ss，正文下一个动作组次", () => {
    const c = islandContentForWorkout(active(), 0, 135);
    expect(c.title).toBe("休息 · 02:15");
    expect(c.subText).toBe("全身C");
    expect(c.text).toBe("下一个：杠铃深蹲，第2组，共3组 · 40×8");
    expect(c.smallText).toBe("02:15");
    expect(c.bigRightTitle).toBe("02:15");
    expect(c.bigRightContent).toBe("休息倒计时");
    expect(c.actionMode).toBe("rest"); // 暂停 + +15S + 跳过
  });

  it("休息暂停：标题已暂停，按钮模式 restPaused（继续）", () => {
    const c = islandContentForWorkout(active(), 0, 95, true);
    expect(c.title).toBe("已暂停 · 01:35");
    expect(c.bigLeftTitle).toBe("已暂停");
    expect(c.bigRightContent).toBe("已暂停");
    expect(c.actionMode).toBe("restPaused");
  });

  it("当前动作正式组全打完：只给下一个动作（防误打下一动作）", () => {
    const a = active();
    a.entries[0].sets.forEach((x) => { x.done = true; });
    const c = islandContentForWorkout(a, 0, null);
    expect(c.actionMode).toBe("next");
    expect(c.text).toBe("第3组，共3组 · 40×8");
  });

  it("图标姿势：热身未完成且零打卡=跑步机，打卡后=举杠铃，休息=坐地", () => {
    const fresh = active();
    fresh.entries.forEach((e) => e.sets.forEach((x) => { x.done = false; }));
    expect(islandContentForWorkout(fresh, 0, null, false, true).iconState).toBe("warmup");
    expect(islandContentForWorkout(fresh, 0, null, false, false).iconState).toBe("train");
    // 已打卡一组后即使热身标记未清也切举杠铃
    expect(islandContentForWorkout(active(), 0, null, false, true).iconState).toBe("train");
    expect(islandContentForWorkout(active(), 0, null).iconState).toBe("train");
    expect(islandContentForWorkout(active(), 0, 90).iconState).toBe("rest");
    expect(islandContentForWorkout(active(), 0, 90, true).iconState).toBe("rest");
  });

  it("trainIndex 越界钳制不崩", () => {
    expect(islandContentForWorkout(active(), 99, null).title).toBe("杠铃卧推");
  });

  it("shortWorkoutName 截断动作列表与空格", () => {
    expect(shortWorkoutName("全身 C·深蹲/卧推/推举")).toBe("全身C");
    expect(shortWorkoutName("推拉腿 A")).toBe("推拉腿A");
    expect(shortWorkoutName("")).toBe("训练");
  });
});

describe("formatMmSs", () => {
  it("格式化", () => {
    expect(formatMmSs(0)).toBe("00:00");
    expect(formatMmSs(150)).toBe("02:30");
    expect(formatMmSs(-5)).toBe("00:00");
  });
});

describe("JS 桥非原生 no-op", () => {
  it("Web/Node 环境 show 返回失败结果、update/hide 静默 resolve", async () => {
    const c = islandContentForWorkout(active(), 0, null);
    const r = await showTrainingIsland(c);
    expect(r.ok).toBe(false);
    expect(r.error).toContain("网页预览");
    const t = await testIslandNotification();
    expect(t.ok).toBe(false);
    await expect(updateIsland(c)).resolves.toBeUndefined();
    await expect(hideIsland()).resolves.toBeUndefined();
    await expect(drainIslandActions(() => {})).resolves.toBe(0);
    expect(() => onIslandAction(() => {})()).not.toThrow();
  });
});
