import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { bilibiliAppUrl, bilibiliSearchUrl } from "../src/core/exercises";

const read = (p: string) => readFileSync(new URL(p, import.meta.url), "utf8");

describe("B站教学视频直达 App", () => {
  it("App scheme 与网页链接同关键词编码", () => {
    expect(bilibiliAppUrl("杠铃深蹲")).toBe(
      "bilibili://search?keyword="
      + encodeURIComponent("杠铃深蹲 教学"),
    );
    expect(bilibiliAppUrl("a&b")).not.toContain("&b");
    expect(bilibiliSearchUrl("杠铃深蹲")).toContain("search.bilibili.com");
  });

  it("原生插件先试 App、未装回退网页", () => {
    const java = read("../scripts/native/ExternalLinkPlugin.java");
    expect(java).toContain("setPackage");
    expect(java).toContain("ActivityNotFoundException");
    expect(java).toContain('"app"');
    expect(java).toContain('"web"');
    const apply = read("../scripts/apply-android-config.py");
    expect(apply).toContain("ExternalLinkPlugin.java");
    expect(apply).toContain("registerPlugin(ExternalLinkPlugin.class)");
    expect(apply).toContain("tv.danmaku.bili");
  });

  it("JS 层 Android 走插件、网页走 window.open", () => {
    const ts = read("../src/native/external.ts");
    expect(ts).toContain("openAppOrWeb");
    expect(ts).toContain("tv.danmaku.bili");
    expect(ts).toContain("window.open");
  });
});
