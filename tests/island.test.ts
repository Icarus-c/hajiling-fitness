import { describe, expect, it } from "vitest";
import {
  formatMmSs, hideIsland, islandContentForWorkout,
  showTrainingIsland, testIslandNotification, updateIsland,
} from "../src/native/island";
import type { ActiveWorkout } from "../src/core/types";

function active(): ActiveWorkout {
  const set = (done: boolean, warmup = false) => ({
    weight: 40, reps: 8, rir: 3, warmup, done, pr: null,
  });
  return {
    routineId: "r1", name: "全身 C", date: "2026-12-25", startedAt: 0,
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

describe("islandContentForWorkout 文案拼装", () => {
  it("训练中：计划名 + 当前动作第x/y组 + 总进度", () => {
    const c = islandContentForWorkout(active(), 0, null);
    expect(c.title).toBe("全身 C");
    expect(c.text).toBe("杠铃深蹲 第 2/3 组");
    expect(c.subText).toBe("已打卡 1/6 组");
    expect(c.progress).toBe(17);
  });

  it("切动作后显示下一个动作", () => {
    const c = islandContentForWorkout(active(), 1, null);
    expect(c.text).toBe("杠铃卧推 第 1/3 组");
  });

  it("组间休息：休息中 + 剩余 mm:ss", () => {
    const c = islandContentForWorkout(active(), 0, 95);
    expect(c.title).toBe("休息中");
    expect(c.text).toBe("剩余 01:35");
    expect(c.subText).toContain("杠铃深蹲");
  });

  it("trainIndex 越界钳制不崩", () => {
    expect(islandContentForWorkout(active(), 99, null).text).toContain("杠铃卧推");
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
  });
});
