import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

describe("快捷记录与附录入口", () => {
  const sheets = read("src/components/sheets.tsx");
  const quick = sheets.slice(sheets.indexOf("export function QuickLogSheet"));

  it("快捷记录只留体重/一餐/训练/语音记动作四项", () => {
    for (const label of ["记体重", "记一餐", "开始下次训练", "继续训练", "语音记动作"]) {
      expect(quick).toContain(label);
    }
    expect(quick).toContain("<SmartAddCard inSheet />");
    expect(quick).not.toContain("导入我的数据");
    expect(quick).not.toContain("杠铃片计算");
    expect(quick).not.toContain("附录 · 更多");
    expect(quick).not.toContain("体重趋势与设置");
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
    expect(tutorial).toContain("导入数据在设置 · 数据");
    expect(read("src/components/Tour.tsx")).toContain("语音记动作都在这");
    expect(read("src/components/Tour.tsx")).not.toContain("导入都在这");
  });
});
