import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { ART_FONT_CHARS, ART_FONT_FAMILY, ensureArtFont } from "../src/core/artFont";
import {
  achievementShareData, dailyShareData, monthlyShareData, weeklyShareData, ART_FONT, pickShareBgIndex, SHARE_BG_COUNT, loadShareBg, weekShareBgIndex, pickAchievementBgIndex, monthShareBgIndex, shareBgPath,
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
    await expect(loadShareBg("share-bg-1.jpg")).resolves.toBeNull();
  });

  it("每日图无练完大字，数据上移", () => {
    const src = readFileSync(new URL("../src/core/shareImage.ts", import.meta.url), "utf8");
    expect(src).not.toContain('artText(ctx, "练"');
    expect(src).not.toContain('artText(ctx, "完"');
    expect(src).toContain("90, 700");
    expect(src).toContain("840 + i * 64");
  });

  it("周/月/成就同为 zine 底图风：随机底图叠数据，格子与印章半透", () => {
    const src = readFileSync(new URL("../src/core/shareImage.ts", import.meta.url), "utf8");
    const tools = readFileSync(new URL("../src/pages/Tools.tsx", import.meta.url), "utf8");
    for (const fn of ["drawWeeklyShare", "drawMonthlyShare", "drawAchievementShare"]) {
      expect(src).toContain(`export function ${fn}(ctx: Ctx, d: `);
      expect(src).toMatch(new RegExp(`${fn}\\(ctx, \\w+ShareData\\(state, now\\), bg\\)`));
    }
    expect(src).toContain("zineBg(ctx, bg, 300)");
    expect(src).toContain("rgba(250,245,233,.66)"); // 月历未练格半透
    expect(src).toContain("rgba(217,72,31,.94)"); // 月历练过格
    expect(src).toContain("rgba(250,245,233,.62)"); // 未解锁印章半透叠底图
    expect(src).toContain("rgba(217,72,31,.95)"); // 已解锁印章
    expect(tools).toContain("loadShareBg(shareBgPath(k, state))");
    expect(tools).not.toContain('k === "daily" ? await loadShareBg()');
  });

  it("周53按周序号、成就50随机、月历按月复用", () => {
    expect(weekShareBgIndex(1)).toBe(1);
    expect(weekShareBgIndex(53)).toBe(53);
    expect(weekShareBgIndex(54)).toBe(1);
    expect(pickAchievementBgIndex(() => 0)).toBe(1);
    expect(pickAchievementBgIndex(() => 0.99)).toBe(50);
    expect(monthShareBgIndex(1)).toBe(1);
    expect(monthShareBgIndex(10)).toBe(9);
    expect(monthShareBgIndex(12)).toBe(10);
    const st = seedState();
    expect(shareBgPath("monthly", st, new Date(2026, 11, 27))).toMatch(/share-month-10\.jpg$/);
    expect(shareBgPath("achievement", st, new Date(), () => 0)).toMatch(/share-ach-01\.jpg$/);
    expect(shareBgPath("weekly", st, new Date(2026, 11, 27))).toMatch(/share-week-\d\d\.jpg$/);
  });

  it("无 document 环境 ensureArtFont 安全回退", async () => {
    await expect(ensureArtFont()).resolves.toBe(false);
  });
});
