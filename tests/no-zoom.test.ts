import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const read = (p: string) => readFileSync(new URL(p, import.meta.url), "utf8");

describe("关闭双指缩放", () => {
  it("viewport 禁止用户缩放并锁定最大倍率", () => {
    const html = read("../index.html");
    expect(html).toContain("maximum-scale=1");
    expect(html).toContain("user-scalable=no");
  });

  it("页面只允许纵向平移手势", () => {
    const css = read("../src/styles/01-tokens-base.css");
    expect(css).toContain("html,body{margin:0;padding:0;touch-action:pan-y}");
  });
});
