import { describe, expect, it } from "vitest";
import { monthCells, plannedInMonth } from "../src/core/calendar";

const train = new Set([1, 3, 5]); // 周一三五
const today = new Date(2026, 11, 25); // 2026-12-25 周五

describe("monthCells 2026 年 12 月", () => {
  const cells = monthCells(2026, 11, train, new Set(["2026-12-23"]), today);

  it("12 月 1 日是周二，首格补 11 月 30 日（周一）", () => {
    expect(cells[0].key).toBe("2026-11-30");
    expect(cells[0].inMonth).toBe(false);
    expect(cells[1].key).toBe("2026-12-01");
    expect(cells[1].weekday).toBe(2);
  });

  it("格子凑满整周共 35 格，末格 2027-01-03", () => {
    expect(cells.length).toBe(35);
    expect(cells[cells.length - 1].key).toBe("2027-01-03");
    expect(cells.filter((c) => c.inMonth).length).toBe(31);
  });

  it("周一三五是计划训练日（圆点），周二四六日不是", () => {
    const byKey = new Map(cells.map((c) => [c.key, c]));
    expect(byKey.get("2026-12-21")!.planned).toBe(true); // 周一
    expect(byKey.get("2026-12-23")!.planned).toBe(true); // 周三
    expect(byKey.get("2026-12-25")!.planned).toBe(true); // 周五
    expect(byKey.get("2026-12-22")!.planned).toBe(false);
    expect(byKey.get("2026-12-27")!.planned).toBe(false); // 周日
  });

  it("已练日子 done=true（对勾），没练的为 false", () => {
    const byKey = new Map(cells.map((c) => [c.key, c]));
    expect(byKey.get("2026-12-23")!.done).toBe(true);
    expect(byKey.get("2026-12-21")!.done).toBe(false);
  });

  it("今天标记只落在 2026-12-25", () => {
    expect(cells.filter((c) => c.today).map((c) => c.key)).toEqual(["2026-12-25"]);
  });

  it("本月计划训练 13 次（周一三五）", () => {
    expect(plannedInMonth(cells)).toBe(13);
  });
});
