import { describe, expect, it } from "vitest";
import { pad2, ym, ymd } from "../src/core/format";

describe("format", () => {
  it("pad2 两位补零", () => {
    expect(pad2(0)).toBe("00");
    expect(pad2(3)).toBe("03");
    expect(pad2(12)).toBe("12");
  });
  it("ymd 本地日期", () => {
    expect(ymd(new Date(2026, 0, 5))).toBe("2026-01-05");
    expect(ymd(new Date(2026, 11, 25))).toBe("2026-12-25");
  });
  it("ym 本地年月", () => {
    expect(ym(new Date(2026, 0, 5))).toBe("2026-01");
    expect(ym(new Date(2026, 11, 25))).toBe("2026-12");
  });
});
