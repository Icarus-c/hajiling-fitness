import { describe, expect, it } from "vitest";
import {
  cooldownPlan, dayMuscles, dynamicWarmup, rampSets, round25, STRETCHES, warmupPlan,
} from "../src/core/warmup";
import { MUSCLES } from "../src/core/muscle";

describe("round25 / rampSets", () => {
  it("取整到 2.5kg", () => {
    expect(round25(31)).toBe(30);
    expect(round25(31.3)).toBe(32.5);
    expect(round25(0)).toBe(0);
  });
  it("递增组：空杆×8、50%×5、75%×3", () => {
    expect(rampSets(60)).toEqual([
      { weight: 20, reps: 8, label: "空杆" },
      { weight: 30, reps: 5, label: "50%" },
      { weight: 45, reps: 3, label: "75%" },
    ]);
    expect(rampSets(47.5).map((s) => s.weight)).toEqual([20, 25, 35]);
  });
  it("建议不高于空杆时只有空杆；与空杆重合去重", () => {
    expect(rampSets(20)).toHaveLength(1);
    expect(rampSets(15)).toHaveLength(1);
    expect(rampSets(40).map((s) => s.weight)).toEqual([20, 30]);
  });
});

describe("dynamicWarmup / warmupPlan", () => {
  it("按当天肌群生成动态活动 2–3 项", () => {
    const leg = dynamicWarmup(["杠铃深蹲", "罗马尼亚硬拉", "器械腿弯举"]);
    expect(leg.length).toBeGreaterThanOrEqual(2);
    expect(leg.length).toBeLessThanOrEqual(3);
    expect(leg.join()).toContain("徒手深蹲");
    const push = dynamicWarmup(["杠铃卧推", "哑铃站姿推举"]);
    expect(push.join()).toContain("肩绕环");
  });
  it("未知动作有兜底", () => {
    expect(dynamicWarmup(["神秘动作"])).toHaveLength(2);
  });
  it("热身清单含升温有氧与递增组", () => {
    const plan = warmupPlan(["杠铃深蹲"], { name: "杠铃深蹲", suggestedWeight: 60 });
    expect(plan[0].title).toContain("升温有氧");
    expect(plan[plan.length - 1].detail).toContain("空杆 20kg×8");
    expect(plan[plan.length - 1].detail).toContain("75% 45kg×3");
  });
});

describe("cooldownPlan / STRETCHES", () => {
  it("拉伸目录覆盖除 other 外全部肌群", () => {
    for (const m of MUSCLES) {
      if (m.id === "other") continue;
      expect(STRETCHES[m.id], m.id).toBeTruthy();
    }
  });
  it("按练到的肌群生成，同名去重", () => {
    const items = cooldownPlan(["杠铃卧推", "哑铃侧平举", "哑铃站姿推举", "绳索下压"]);
    const titles = items.map((i) => i.title);
    expect(titles.join()).toContain("门框拉伸");
    expect(titles.join()).toContain("过头拉伸");
    expect(titles.filter((t) => t.includes("交叉臂"))).toHaveLength(1);
    expect(items.every((i) => i.title.includes("20–30 秒"))).toBe(true);
  });
  it("腿日拉伸齐全", () => {
    const titles = cooldownPlan(["杠铃深蹲", "罗马尼亚硬拉", "臀推", "站姿提踵"])
      .map((i) => i.title).join();
    expect(titles).toContain("站姿拉脚背");
    expect(titles).toContain("坐姿体前屈");
    expect(titles).toContain("鸽子式");
    expect(titles).toContain("靠墙推墙");
  });
  it("dayMuscles 去重保序排除 other", () => {
    expect(dayMuscles(["杠铃卧推", "上斜杠铃卧推", "神秘动作", "高位下拉"]))
      .toEqual(["chest", "back"]);
  });
});
