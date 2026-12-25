import { describe, expect, it } from "vitest";
import { decideBack, pushNavStack, NAV_STACK_CAP } from "../src/core/navigation";

describe("pushNavStack", () => {
  it("普通跳转当前页入栈", () => {
    expect(pushNavStack([], "home", "settings")).toEqual(["home"]);
    expect(pushNavStack(["home"], "settings", "tutorial")).toEqual(["home", "settings"]);
  });

  it("同页跳转栈不变", () => {
    expect(pushNavStack(["home"], "settings", "settings")).toEqual(["home"]);
  });

  it("目标已在栈中截断到它之前（底栏来回切换不撑爆）", () => {
    expect(pushNavStack(["home", "plan"], "train", "home")).toEqual([]);
    expect(pushNavStack(["home", "settings"], "tutorial", "settings")).toEqual(["home"]);
  });

  it("栈有上限，超了丢最旧", () => {
    const stack = Array.from({ length: NAV_STACK_CAP }, (_, i) => `p${i}`);
    const next = pushNavStack(stack, "cur", "new");
    expect(next).toHaveLength(NAV_STACK_CAP);
    expect(next[next.length - 1]).toBe("cur");
  });
});

describe("decideBack", () => {
  const base = {
    localConsumed: false, sheetDepth: 0, stackDepth: 0,
    atHome: true, msSinceExitHint: Infinity,
  };

  it("本地弹层优先于 sheet 与页面栈", () => {
    expect(decideBack({ ...base, localConsumed: true, sheetDepth: 2, stackDepth: 3 })).toBe("local");
  });

  it("有 sheet 先关 sheet", () => {
    expect(decideBack({ ...base, sheetDepth: 1, stackDepth: 3 })).toBe("sheet");
  });

  it("无 sheet 回页面栈上一页", () => {
    expect(decideBack({ ...base, stackDepth: 1, atHome: false })).toBe("page");
  });

  it("栈空不在首页回兜底父页（快捷方式直达子页等）", () => {
    expect(decideBack({ ...base, atHome: false })).toBe("parent");
  });

  it("首页第一次返回只提示，2 秒内第二次退出", () => {
    expect(decideBack(base)).toBe("exit-hint");
    expect(decideBack({ ...base, msSinceExitHint: 1500 })).toBe("exit");
    expect(decideBack({ ...base, msSinceExitHint: 3000 })).toBe("exit-hint");
  });
});
