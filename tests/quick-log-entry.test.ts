import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

describe("快捷记录与附录入口", () => {
  const sheets = read("src/components/sheets.tsx");
  const quick = sheets.slice(sheets.indexOf("export function QuickLogSheet"));

  it("快捷记录高频四项 + 底部两横常用入口", () => {
    for (const label of ["记体重", "记一餐", "开始下次训练", "继续训练", "语音记动作"]) {
      expect(quick).toContain(label);
    }
    expect(quick).toContain("<SmartAddCard inSheet />");
    expect(quick).not.toContain("导入我的数据");
    expect(quick).not.toContain("杠铃片计算");
    expect(quick).not.toContain("附录 · 更多");
    expect(quick).not.toContain("体重趋势与设置");
    // 两横入口在四项网格之后，直达对应页且指定首页为返回父页
    expect(quick.indexOf('className="quicklinks"')).toBeGreaterThan(quick.indexOf('className="quickgrid"'));
    expect(quick).toContain('go("stats", "home")');
    expect(quick).toContain('go("muscle", "home")');
    expect(quick).toContain("数据分析");
    expect(quick).toContain("肌肉量统计");
  });

  it("指定父页跳转把返回栈重置为父页", () => {
    const store = read("src/store.tsx");
    expect(store).toContain("parent?: Page");
    expect(store).toContain("navStackRef.current = [parent]");
    expect(read("src/store/context.ts")).toContain("go: (p: Page, parent?: Page) => void");
  });

  it("导入留在设置、杠铃片留在附录工具", () => {
    expect(read("src/pages/Settings.tsx")).toContain('label="导入我的数据"');
    expect(read("src/pages/More.tsx")).toContain("杠铃片计算");
    expect(read("src/pages/Tools.tsx")).toContain("<SmartAddCard />");
  });

  it("附录入口在计划页右上角，返回栈回计划页", () => {
    const app = read("src/App.tsx");
    expect(app).toContain('page === "plan"');
    expect(app).toContain('onClick={() => go("more")}');
    expect(app).toContain('page === "more" || page === "settings"');
    // 栈空兜底：附录回计划，附录子页回附录
    expect(read("src/store.tsx")).toContain('pageRef.current === "more" ? "plan"');
  });

  it("教程与引导文案同步新入口", () => {
    const tutorial = read("src/pages/Tutorial.tsx");
    expect(tutorial).toContain("计划页右上角「附录 · 更多」");
    expect(tutorial).toContain("底部两横是数据分析和肌肉量统计，点进去返回就回首页");
    expect(tutorial).toContain("导入数据在设置 · 数据");
    expect(read("src/components/Tour.tsx")).toContain("语音记动作都在这");
    expect(read("src/components/Tour.tsx")).toContain("底部还有数据分析和肌肉量统计");
    expect(read("src/components/Tour.tsx")).not.toContain("导入都在这");
  });
});
