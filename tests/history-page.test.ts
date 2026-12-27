import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { pushNavStack } from "../src/core/navigation";

const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

describe("历史记录入口与独立页", () => {
  it("设置页只留入口行，不再内嵌历史列表", () => {
    const settings = read("src/pages/Settings.tsx");
    expect(settings).toContain('label="历史记录"');
    expect(settings).toContain('onClick={() => go("history")}');
    expect(settings).toContain("latestHistorySub");
    expect(settings).toContain("latestExerciseSummary");
    expect(settings).toContain(': "暂无";');
    expect(settings).not.toContain("historyVisible");
    expect(settings).not.toContain("state.sessions.slice()");
  });

  it("独立页保留分页展开，App 已接路由与返回按钮", () => {
    const history = read("src/pages/History.tsx");
    const app = read("src/App.tsx");
    expect(history).toContain("useState(10)");
    expect(history).toContain("value + 20");
    expect(history).toContain("查看更多");
    expect(app).toContain('page === "history" && <HistoryPage />');
    expect(app).toContain('history: "历史记录"');
  });

  it("首页看全部历史直达历史页，返回回首页（不绕设置）", () => {
    const home = read("src/pages/Home.tsx");
    expect(home).toContain(
      '<button className="btn ghost" onClick={() => go("history")}>看全部历史</button>',
    );
    expect(home).not.toContain(
      '<button className="btn ghost" onClick={() => go("settings")}>看全部历史</button>',
    );
    // go() 把来源页压栈：首页→历史，返回键/顶部返回都回首页；
    // 设置→历史同理回设置，来源决定去向。
    expect(pushNavStack([], "home", "history")).toEqual(["home"]);
    expect(pushNavStack(["home"], "settings", "history")).toEqual(["home", "settings"]);
  });

  it("栈空兜底返回设置", () => {
    expect(read("src/store.tsx")).toContain(
      '(pageRef.current === "tutorial" || pageRef.current === "history") ? "settings"',
    );
  });
});
