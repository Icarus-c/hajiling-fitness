import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

describe("GPT 建议：信息优先级", () => {
  it("首页训练卡默认概览、点开完整清单，文案开始下次训练", () => {
    const home = read("src/pages/Home.tsx");
    expect(home).toContain("点卡片看完整清单与建议重量");
    expect(home).toContain("开始下次训练");
    expect(home).not.toContain("提前开始这一练");
  });

  it("计划页默认只展开下一次，其余折叠概览", () => {
    const plan = read("src/pages/Plan.tsx");
    expect(plan).toContain("expandedId === null ? r.id === next?.id");
    expect(plan).toContain("点开看清单");
  });

  it("训练页开始按钮在教练建议之前，教练只一条，蛋白质区分没记/还差", () => {
    const train = read("src/pages/Train.tsx");
    expect(train.indexOf("开始下次训练")).toBeLessThan(train.indexOf("教练建议"));
    expect(train).toContain("advice.slice(0, 1)");
    expect(train).toContain("没记不等于没吃");
    expect(train).toContain("今天已记蛋白质");
  });

  it("页脚不露开发计划", () => {
    expect(read("src/App.tsx")).not.toContain("Supabase 同步开练前一周接入");
  });
});
