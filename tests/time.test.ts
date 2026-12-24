import { describe, expect, it } from "vitest";
import { elapsedSec, formatDuration, restProgress } from "../src/core/time";

describe("formatDuration", () => {
  it("mm:ss", () => {
    expect(formatDuration(0)).toBe("00:00");
    expect(formatDuration(5)).toBe("00:05");
    expect(formatDuration(65)).toBe("01:05");
    expect(formatDuration(150)).toBe("02:30");
    expect(formatDuration(3599)).toBe("59:59");
  });
  it("满 1 小时 h:mm:ss", () => {
    expect(formatDuration(3600)).toBe("1:00:00");
    expect(formatDuration(3725)).toBe("1:02:05");
    expect(formatDuration(36000)).toBe("10:00:00");
  });
  it("负数/小数/非有限钳制", () => {
    expect(formatDuration(-3)).toBe("00:00");
    expect(formatDuration(61.9)).toBe("01:01");
    expect(formatDuration(Number.NaN)).toBe("00:00");
  });
});

describe("elapsedSec / restProgress", () => {
  it("已练秒数", () => {
    expect(elapsedSec(1000, 61000)).toBe(60);
    expect(elapsedSec(61000, 1000)).toBe(0);
  });
  it("休息进度", () => {
    expect(restProgress(150, 150)).toBe(0);
    expect(restProgress(75, 150)).toBe(0.5);
    expect(restProgress(0, 150)).toBe(1);
    expect(restProgress(10, 0)).toBe(0);
  });
});
