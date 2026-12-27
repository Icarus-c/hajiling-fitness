import { describe, expect, it } from "vitest";
import { ART_FONT_CHARS, ART_FONT_FAMILY, ensureArtFont } from "../src/core/artFont";
import {
  achievementShareData, dailyShareData, monthlyShareData, weeklyShareData, ART_FONT, pickShareBgIndex, SHARE_BG_COUNT, loadShareBg,
} from "../src/core/shareImage";
import { seedState } from "../src/core/seed";
import type { Session } from "../src/core/types";

function sess(id: number, date: string, name: string, weight: number): Session {
  return {
    id, date, name, routineId: "r1",
    entries: [{
      exId: "e1", name: "杠铃深蹲",
      sets: [
        { weight: 20, reps: 8, rir: 3, warmup: true, done: true, pr: null },
        { weight, reps: 8, rir: 2, warmup: false, done: true, pr: null },
        { weight, reps: 7, rir: 1, warmup: false, done: true, pr: null },
      ],
    }],
  };
}

describe("分享图四款数据", () => {
  it("每日：最近一场真实数据，热身组不计", () => {
    const st = seedState();
    st.sessions = [sess(1, "2026-12-25", "全身A", 60), sess(2, "2026-12-27", "全身B", 62.5)];
    const d = dailyShareData(st);
    expect(d.empty).toBe(false);
    expect(d.routineName).toBe("全身B");
    expect(d.setCount).toBe(2);
    expect(d.rows[0]).toEqual({ name: "杠铃深蹲", best: "62.5kg × 8" });
    expect(dailyShareData(seedState()).empty).toBe(true);
  });

  it("周总结：容量与涨重", () => {
    const st = seedState();
    // 2026-12-27 周日，本周一 12-21；上周一场 60，本周 62.5
    st.sessions = [sess(1, "2026-12-18", "全身A", 60), sess(2, "2026-12-25", "全身A", 62.5)];
    const d = weeklyShareData(st, new Date(2026, 11, 27));
    expect(d.sessions).toBe(1);
    expect(d.volume).toBe(Math.round(62.5 * 8 + 62.5 * 7));
    expect(d.gains).toContain("杠铃深蹲 +2.5kg");
  });

  it("月历：练过日子标红数据", () => {
    const st = seedState();
    st.sessions = [sess(1, "2026-12-21", "A", 60), sess(2, "2026-12-23", "B", 60),
      sess(3, "2026-12-23", "B", 60), sess(4, "2026-11-30", "A", 60)];
    const d = monthlyShareData(st, new Date(2026, 11, 27));
    expect(d.trainedDays).toEqual([21, 23]);
    expect(d.count).toBe(3);
    expect(d.daysInMonth).toBe(31);
  });

  it("成就印章：九枚与解锁数", () => {
    const st = seedState();
    st.sessions = [sess(1, "2026-12-27", "A", 60)];
    const d = achievementShareData(st, new Date(2026, 11, 27));
    expect(d.total).toBe(9);
    expect(d.stamps[0]).toEqual({ label: "开练", unlocked: true });
    expect(d.unlockedCount).toBe(1);
  });

  it("每日大字为内嵌马善政书法体，楷体仅作回退", () => {
    expect(ART_FONT.startsWith(`"${ART_FONT_FAMILY}"`)).toBe(true);
    expect(ART_FONT).toMatch(/KaiTi|楷体|Xingkai|行楷/);
    for (const ch of "练完还没第周成就印章开十场三十五百连二万") {
      expect(ART_FONT_CHARS).toContain(ch);
    }
  });

  it("每日底图十六张随机，索引 1-16", async () => {
    expect(SHARE_BG_COUNT).toBe(16);
    expect(pickShareBgIndex(() => 0)).toBe(1);
    expect(pickShareBgIndex(() => 0.99)).toBe(16);
    await expect(loadShareBg(1)).resolves.toBeNull();
  });

  it("无 document 环境 ensureArtFont 安全回退", async () => {
    await expect(ensureArtFont()).resolves.toBe(false);
  });
});
