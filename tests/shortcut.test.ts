import { describe, expect, it } from "vitest";
import { parseShortcutTarget, shortcutRoute } from "../src/core/shortcut";

describe("parseShortcutTarget", () => {
  it("deep link 四目标", () => {
    expect(parseShortcutTarget("ershijin://train")).toBe("train");
    expect(parseShortcutTarget("ershijin://weight")).toBe("weight");
    expect(parseShortcutTarget("ershijin://food")).toBe("food");
    expect(parseShortcutTarget("ershijin://stats")).toBe("stats");
  });

  it("带路径段与查询参数也认", () => {
    expect(parseShortcutTarget("ershijin://shortcut/weight?from=launcher")).toBe("weight");
    expect(parseShortcutTarget("ershijin://stats#top")).toBe("stats");
  });

  it("裸目标名与别名，大小写不敏感", () => {
    expect(parseShortcutTarget("train")).toBe("train");
    expect(parseShortcutTarget("WORKOUT")).toBe("train");
    expect(parseShortcutTarget("meal")).toBe("food");
    expect(parseShortcutTarget("analysis")).toBe("stats");
    expect(parseShortcutTarget(" weigh-in ")).toBe("weight");
  });

  it("插件返回对象 target/url 两种形态", () => {
    expect(parseShortcutTarget({ target: "food" })).toBe("food");
    expect(parseShortcutTarget({ url: "ershijin://train" })).toBe("train");
    expect(parseShortcutTarget({ target: null, url: "ershijin://stats" })).toBe("stats");
  });

  it("普通启动与坏数据返回 null 不跳转", () => {
    expect(parseShortcutTarget(null)).toBeNull();
    expect(parseShortcutTarget(undefined)).toBeNull();
    expect(parseShortcutTarget("")).toBeNull();
    expect(parseShortcutTarget(42)).toBeNull();
    expect(parseShortcutTarget({})).toBeNull();
    expect(parseShortcutTarget("ershijin://settings")).toBeNull();
    expect(parseShortcutTarget("https://example.com/train")).toBeNull();
  });
});

describe("shortcutRoute 落点", () => {
  it("四目标页面与弹层", () => {
    expect(shortcutRoute("train")).toEqual({ page: "train", sheet: null });
    expect(shortcutRoute("weight")).toEqual({ page: "home", sheet: "weight" });
    expect(shortcutRoute("food")).toEqual({ page: "food", sheet: "food" });
    expect(shortcutRoute("stats")).toEqual({ page: "stats", sheet: null });
  });
});
