import { describe, expect, it } from "vitest";
import {
  compareVersions, isNewerVersion, parseVersion, parseVersionManifest,
  shouldAutoCheck, UPDATE_URLS,
} from "../src/core/update";
import { parsePrefs } from "../src/core/prefs";

describe("parseVersion / compareVersions", () => {
  it("解析三段/两段/带 v 前缀", () => {
    expect(parseVersion("0.4.0")).toEqual([0, 4, 0]);
    expect(parseVersion("v1.2")).toEqual([1, 2, 0]);
    expect(parseVersion(" 2 ")).toEqual([2, 0, 0]);
  });
  it("非法版本返回 null", () => {
    expect(parseVersion("")).toBeNull();
    expect(parseVersion("0.4.x")).toBeNull();
    expect(parseVersion("0.4.0-beta")).toBeNull();
    expect(parseVersion(4)).toBeNull();
    expect(parseVersion(null)).toBeNull();
  });
  it("比较大小", () => {
    expect(compareVersions("0.4.0", "0.3.9")).toBe(1);
    expect(compareVersions("0.3.0", "0.4.0")).toBe(-1);
    expect(compareVersions("1.0.0", "v1.0")).toBe(0);
    expect(compareVersions("0.10.0", "0.9.9")).toBe(1);
    expect(compareVersions("bad", "0.4.0")).toBeNull();
  });
});

describe("parseVersionManifest", () => {
  const good = {
    version: "0.5.0",
    versionCode: 5,
    notes: "修了上岛",
    apkUrl: "https://github.com/Icarus-c/hajiling-fitness/releases/download/v0.5.0/app-release.apk",
  };
  it("合法清单（对象与 JSON 字符串）", () => {
    expect(parseVersionManifest(good)).toEqual(good);
    expect(parseVersionManifest(JSON.stringify(good))).toEqual(good);
  });
  it("mirrorUrl 合法才保留，notes 缺省为空", () => {
    const info = parseVersionManifest({
      version: "v0.5.0",
      apkUrl: good.apkUrl,
      mirrorUrl: "https://cdn.jsdelivr.net/gh/Icarus-c/hajiling-fitness@v0.5.0/app-release.apk",
    });
    expect(info?.version).toBe("0.5.0");
    expect(info?.mirrorUrl).toBe("https://cdn.jsdelivr.net/gh/Icarus-c/hajiling-fitness@v0.5.0/app-release.apk");
    expect(info?.notes).toBe("");
    expect(info?.versionCode).toBe(0);
    expect(
      parseVersionManifest({ ...good, mirrorUrl: "http://insecure.example.com/a.apk" })
        ?.mirrorUrl,
    ).toBeUndefined();
  });
  it("坏清单返回 null", () => {
    expect(parseVersionManifest(null)).toBeNull();
    expect(parseVersionManifest("not json")).toBeNull();
    expect(parseVersionManifest([])).toBeNull();
    expect(parseVersionManifest({ apkUrl: good.apkUrl })).toBeNull();
    expect(parseVersionManifest({ version: "0.5.0" })).toBeNull();
    expect(parseVersionManifest({ version: "0.5.0", apkUrl: "http://x.example.com/a.apk" }))
      .toBeNull();
    expect(parseVersionManifest({ version: "最新", apkUrl: good.apkUrl })).toBeNull();
  });
});

describe("isNewerVersion / shouldAutoCheck", () => {
  const info = (version: string) => ({
    version, versionCode: 0, notes: "", apkUrl: "https://example.com/a.apk",
  });
  it("只比 version", () => {
    expect(isNewerVersion(info("0.4.1"), "0.4.0")).toBe(true);
    expect(isNewerVersion(info("0.4.0"), "0.4.0")).toBe(false);
    expect(isNewerVersion(info("0.3.9"), "0.4.0")).toBe(false);
  });
  it("每天最多自动查一次", () => {
    expect(shouldAutoCheck("", "2026-12-25")).toBe(true);
    expect(shouldAutoCheck("2026-12-24", "2026-12-25")).toBe(true);
    expect(shouldAutoCheck("2026-12-25", "2026-12-25")).toBe(false);
  });
  it("更新源先 raw 后 jsDelivr（避 CDN 缓存旧版）", () => {
    expect(UPDATE_URLS[0]).toContain("raw.githubusercontent.com/Icarus-c/hajiling-fitness/main/version.json");
    expect(UPDATE_URLS[1]).toContain("cdn.jsdelivr.net/gh/Icarus-c/hajiling-fitness@main/version.json");
  });
});

describe("prefs lastUpdateCheck", () => {
  it("合法日期保留，坏值回退空", () => {
    expect(parsePrefs(JSON.stringify({ lastUpdateCheck: "2026-12-25" })).lastUpdateCheck)
      .toBe("2026-12-25");
    expect(parsePrefs(JSON.stringify({ lastUpdateCheck: "昨天" })).lastUpdateCheck).toBe("");
    expect(parsePrefs(null).lastUpdateCheck).toBe("");
  });
});
