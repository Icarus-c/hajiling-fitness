import { describe, expect, it } from "vitest";
import { festivalOf, festivalThemeOf } from "../src/core/festival";

const on = (s: string) => festivalOf(new Date(`${s}T12:00:00`))?.name ?? null;

describe("festivalOf 中国节日", () => {
  it("2026 年已核实日期逐个命中", () => {
    expect(on("2026-01-01")).toBe("元旦");
    expect(on("2026-01-26")).toBe("腊八节");
    expect(on("2026-02-10")).toBe("小年");
    expect(on("2026-02-16")).toBe("除夕");
    expect(on("2026-02-17")).toBe("春节");
    expect(on("2026-03-03")).toBe("元宵节");
    expect(on("2026-03-20")).toBe("龙抬头");
    expect(on("2026-04-05")).toBe("清明");
    expect(on("2026-05-01")).toBe("劳动节");
    expect(on("2026-06-19")).toBe("端午节");
    expect(on("2026-08-19")).toBe("七夕");
    expect(on("2026-08-27")).toBe("中元节");
    expect(on("2026-09-25")).toBe("中秋节");
    expect(on("2026-10-01")).toBe("国庆节");
    expect(on("2026-10-18")).toBe("重阳节");
    expect(on("2026-12-22")).toBe("冬至");
  });

  it("跨年农历正确：2027 春节 2/6、除夕 2/5、元宵 2/20", () => {
    expect(on("2027-02-05")).toBe("除夕");
    expect(on("2027-02-06")).toBe("春节");
    expect(on("2027-02-20")).toBe("元宵节");
    expect(on("2027-02-07")).toBeNull();
  });

  it("2030 春节 2/3、除夕 2/2", () => {
    expect(on("2030-02-02")).toBe("除夕");
    expect(on("2030-02-03")).toBe("春节");
  });

  it("外国节日与普通日子返回 null", () => {
    expect(on("2026-12-25")).toBeNull(); // 圣诞不加
    expect(on("2026-10-31")).toBeNull(); // 万圣节不加
    expect(on("2026-02-14")).toBeNull(); // 情人节不加
    expect(on("2026-12-24")).toBeNull();
    expect(on("2026-06-20")).toBeNull(); // 端午次日
  });

  it("祝福语带加练问句", () => {
    const f = festivalOf(new Date("2026-02-17T12:00:00"));
    expect(f?.greeting).toContain("春节快乐");
    expect(f?.greeting).toContain("加练");
  });
});

describe("festivalThemeOf 节日主题窗口（节前 3 天到当天）", () => {
  const theme = (s: string) => festivalThemeOf(new Date(`${s}T12:00:00`));
  it("节前 3 天命中、节前 4 天不命中、当天命中、节后不命中（中秋 2026-09-25）", () => {
    expect(theme("2026-09-21")).toBeNull();
    expect(theme("2026-09-22")).toMatchObject({ daysUntil: 3, themeId: "midautumn" });
    expect(theme("2026-09-22")?.festival.name).toBe("中秋节");
    expect(theme("2026-09-25")).toMatchObject({ daysUntil: 0, themeId: "midautumn" });
    expect(theme("2026-09-26")).toBeNull();
  });
  it("2026 春节窗口：2/14 起暖红金主题，2/18 换回", () => {
    // 2/14 最近的是除夕（2/16），与春节同属 spring 主题
    expect(theme("2026-02-14")).toMatchObject({ themeId: "spring" });
    expect(theme("2026-02-17")).toMatchObject({ daysUntil: 0, themeId: "spring" });
    expect(theme("2026-02-17")?.festival.name).toBe("春节");
    expect(theme("2026-02-18")).toBeNull();
  });
  it("窗口重叠取最近的节日", () => {
    // 2026-02-15：除夕还有 1 天、春节还有 2 天，取除夕
    const t = theme("2026-02-15");
    expect(t?.festival.name).toBe("除夕");
    expect(t?.daysUntil).toBe(1);
  });
  it("跨年窗口：2026-12-29 起元旦主题", () => {
    expect(theme("2026-12-28")).toBeNull();
    expect(theme("2026-12-29")).toMatchObject({ daysUntil: 3, themeId: "national" });
    expect(theme("2027-01-01")).toMatchObject({ daysUntil: 0, themeId: "national" });
    expect(theme("2027-01-02")).toBeNull();
  });
  it("各节日分组正确", () => {
    expect(theme("2026-03-03")?.themeId).toBe("lantern");
    expect(theme("2026-04-05")?.themeId).toBe("qingming");
    expect(theme("2026-06-19")?.themeId).toBe("duanwu");
    expect(theme("2026-08-19")?.themeId).toBe("qixi");
    expect(theme("2026-08-27")?.themeId).toBe("zhongyuan");
    expect(theme("2026-10-18")?.themeId).toBe("chongyang");
    expect(theme("2026-12-22")?.themeId).toBe("dongzhi");
    expect(theme("2026-10-01")?.themeId).toBe("national");
    expect(theme("2026-03-20")?.themeId).toBe("longtaitou");
    expect(theme("2026-01-26")?.themeId).toBe("spring");
  });
});
