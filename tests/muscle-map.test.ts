import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { CREDIT, back, front, paint } from "muscle-map";
import { MUSCLES, emptyCounts } from "../src/core/muscle";
import {
  MUSCLE_MAP_PALETTES, MUSCLE_MAP_REGIONS,
  muscleIdOfRegion, muscleMapHighlight, muscleMapHighlightSingle,
} from "../src/core/muscleMap";

const frontIds = new Set(front.regions.map((r) => r.id));
const backIds = new Set(back.regions.map((r) => r.id));
const allIds = new Set([...frontIds, ...backIds]);

/** 明确不映射的区域：头手脚膝、肌腱、颈部（见 core/muscleMap.ts 映射表）。 */
const UNMAPPED = new Set([
  "head", "hands", "feet", "knees",
  "iliotibial-band", "achilles-tendon",
  "sternocleidomastoid", "deep-neck",
]);

describe("肌群 → muscle-map 区域映射表", () => {
  it("15 肌群全覆盖：14 个有区域、其他为空，区域不重复归属", () => {
    expect(Object.keys(MUSCLE_MAP_REGIONS).sort())
      .toEqual(MUSCLES.map((m) => m.id).sort());
    expect(MUSCLE_MAP_REGIONS.other).toEqual([]);
    const seen = new Set<string>();
    for (const m of MUSCLES) {
      if (m.id !== "other") expect(MUSCLE_MAP_REGIONS[m.id].length).toBeGreaterThan(0);
      for (const region of MUSCLE_MAP_REGIONS[m.id]) {
        expect(seen.has(region), `${region} 重复归属`).toBe(false);
        seen.add(region);
      }
    }
  });

  it("映射的区域在库里真实存在；库的每个区域要么已映射要么明确不映射", () => {
    for (const regions of Object.values(MUSCLE_MAP_REGIONS)) {
      for (const region of regions) expect(allIds.has(region), region).toBe(true);
    }
    for (const id of allIds) {
      expect(
        muscleIdOfRegion(id) !== null || UNMAPPED.has(id),
        `${id} 既未映射也不在不映射清单`,
      ).toBe(true);
    }
    for (const id of UNMAPPED) expect(muscleIdOfRegion(id)).toBeNull();
  });

  it("点选回查：区域 id 找回本 App 肌群", () => {
    expect(muscleIdOfRegion("upper-chest")).toBe("chest");
    expect(muscleIdOfRegion("latissimus-dorsi")).toBe("back");
    expect(muscleIdOfRegion("rear-deltoid")).toBe("rearDelt");
    expect(muscleIdOfRegion("gluteus-maximus")).toBe("glutes");
    expect(muscleIdOfRegion("head")).toBeNull();
    expect(muscleIdOfRegion("no-such-region")).toBeNull();
  });

  it("正/背可见性：背面肌群正面无区域、正面肌群背面无区域（露边除外）", () => {
    const inView = (id: keyof typeof MUSCLE_MAP_REGIONS, view: Set<string>) =>
      MUSCLE_MAP_REGIONS[id].filter((r) => view.has(r));
    // 只背面：腘绳/臀正面一个区域都没有，不会在正面亮
    expect(inView("hamstrings", frontIds)).toEqual([]);
    expect(inView("glutes", frontIds)).toEqual([]);
    expect(inView("hamstrings", backIds).length).toBeGreaterThan(0);
    expect(inView("glutes", backIds).length).toBeGreaterThan(0);
    // 只正面：前束/肱二头背面无区域；胸背面只有前锯肌露边
    expect(inView("frontDelt", backIds)).toEqual([]);
    expect(inView("biceps", backIds)).toEqual([]);
    expect(inView("chest", backIds)).toEqual(["serratus-anterior"]);
    // 两面都有
    for (const id of ["sideDelt", "rearDelt", "triceps", "forearms",
      "abs", "quads", "calves", "traps", "back"] as const) {
      expect(inView(id, frontIds).length, `${id} 正面`).toBeGreaterThan(0);
      expect(inView(id, backIds).length, `${id} 背面`).toBeGreaterThan(0);
    }
  });
});

describe("muscleMapHighlight 五档朱砂", () => {
  it("按 heatLevel 档位/4 给每个区域，0 档与其他不写", () => {
    const counts = emptyCounts();
    counts.chest = 10; // 下限 10 → 4 档
    counts.back = 3; // 30% → 1 档
    counts.quads = 4; // 下限 8 的 50% → 2 档
    counts.calves = 5; // 下限 6 的 83% → 3 档
    counts.other = 9; // 无区域，不上图
    const highlight = muscleMapHighlight(counts);
    for (const r of MUSCLE_MAP_REGIONS.chest) expect(highlight[r]).toBe(1);
    for (const r of MUSCLE_MAP_REGIONS.back) expect(highlight[r]).toBe(0.25);
    for (const r of MUSCLE_MAP_REGIONS.quads) expect(highlight[r]).toBe(0.5);
    for (const r of MUSCLE_MAP_REGIONS.calves) expect(highlight[r]).toBe(0.75);
    for (const r of MUSCLE_MAP_REGIONS.glutes) expect(highlight[r]).toBeUndefined();
    expect(Object.keys(highlight).sort()).toEqual([
      ...MUSCLE_MAP_REGIONS.chest, ...MUSCLE_MAP_REGIONS.back,
      ...MUSCLE_MAP_REGIONS.quads, ...MUSCLE_MAP_REGIONS.calves,
    ].sort());
  });

  it("全未练时 highlight 为空（整图底色）", () => {
    expect(muscleMapHighlight(emptyCounts())).toEqual({});
  });

  it("经库 paint 实染：达标胸正面左右同为深朱砂，背面无胸区、臀区亮", () => {
    const counts = emptyCounts();
    counts.chest = 12;
    counts.glutes = 8;
    const palette = MUSCLE_MAP_PALETTES.light;
    const opts = {
      highlight: muscleMapHighlight(counts),
      colors: palette.colors, base: palette.base, body: palette.body,
    };
    const frontShapes = paint(front, opts);
    const chest = frontShapes.filter((s) => s.id === "mid-chest");
    expect(chest.map((s) => s.side).sort()).toEqual(["left", "right"]);
    expect(chest.every((s) => s.fill === "#d9481f")).toBe(true);
    // 臀部在正面没有区域可亮
    expect(frontShapes.some((s) => s.id.startsWith("gluteus"))).toBe(false);
    const backShapes = paint(back, opts);
    expect(backShapes.some((s) => s.id === "mid-chest")).toBe(false);
    expect(backShapes.filter((s) => s.id === "gluteus-maximus")
      .every((s) => s.fill === "#d9481f")).toBe(true);
    // 未练肌群走底色、头走人体色
    expect(frontShapes.find((s) => s.id === "upper-abs")?.fill).toBe(palette.base);
    expect(frontShapes.find((s) => s.id === "head")?.fill).toBe(palette.body);
  });
});

describe("朱砂配色（明暗两套）", () => {
  const rgb = (hex: string) =>
    [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));

  it("五档离散、末档 #d9481f、0 档即底色、无绿色（红>绿>蓝）", () => {
    for (const palette of Object.values(MUSCLE_MAP_PALETTES)) {
      expect(palette.colors).toHaveLength(5);
      expect(new Set(palette.colors).size).toBe(5);
      expect(palette.colors[0]).toBe(palette.base);
      expect(palette.colors[4]).toBe("#d9481f");
      for (const color of palette.colors.slice(1)) {
        const [r, g, b] = rgb(color);
        expect(r).toBeGreaterThan(g);
        expect(g).toBeGreaterThan(b);
      }
      // 底色/人体/描边互不相同，轮廓与肌群分得清
      expect(new Set([palette.base, palette.body, palette.line]).size).toBe(3);
    }
  });

  it("深色底色比人体色亮，未练肌群在深底上仍看得见", () => {
    const lum = (hex: string) => rgb(hex).reduce((a, v) => a + v, 0);
    const dark = MUSCLE_MAP_PALETTES.dark;
    expect(lum(dark.base)).toBeGreaterThan(lum(dark.body));
    expect(lum(dark.colors[1])).toBeGreaterThan(lum(dark.base));
  });
});

describe("muscle-map 依赖与致谢", () => {
  it("package.json 精确锁定 1.2.2（无 ^/~）", () => {
    const pkg = JSON.parse(
      readFileSync(new URL("../package.json", import.meta.url), "utf8"),
    ) as { dependencies: Record<string, string> };
    expect(pkg.dependencies["muscle-map"]).toBe("1.2.2");
  });

  it("设置·关于致谢与库的 CREDIT 原文一致", () => {
    expect(CREDIT).toBe(
      "Muscle map: Humanome (humanome.co), from Z-Anatomy and BodyParts3D, CC BY-SA 4.0",
    );
    const settings = readFileSync(
      new URL("../src/pages/Settings.tsx", import.meta.url), "utf8",
    );
    expect(settings).toContain(CREDIT);
    expect(settings).toContain('label="致谢"');
  });
});

describe("动作库详情小图单肌群高亮", () => {
  it("主肌群全部区域满档、其他肌群不写、other 为空", () => {
    const highlight = muscleMapHighlightSingle("forearms");
    expect(Object.keys(highlight).sort())
      .toEqual([...MUSCLE_MAP_REGIONS.forearms].sort());
    expect(Object.values(highlight).every((v) => v === 1)).toBe(true);
    expect(muscleMapHighlightSingle("other")).toEqual({});
    // 前臂正/背都有区域，两面都能亮
    expect(MUSCLE_MAP_REGIONS.forearms.some((r) => frontIds.has(r))).toBe(true);
    expect(MUSCLE_MAP_REGIONS.forearms.some((r) => backIds.has(r))).toBe(true);
  });

  it("Library 详情用 muscle-map 正/背底图，旧积木小人已删", () => {
    const library = readFileSync(
      new URL("../src/pages/Library.tsx", import.meta.url), "utf8",
    );
    expect(library).toContain('from "muscle-map/react"');
    expect(library).toContain("muscleMapHighlightSingle");
    expect(library).toContain("side === \"front\" ? front : back");
    expect(library).not.toContain("libmuscle-on");
    expect(library).not.toContain('viewBox="0 0 120 220"');
  });
});
