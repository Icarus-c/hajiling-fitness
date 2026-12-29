import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  BUILTIN_3D_IDS, EXERCISE_3D, TALKTOFIT_COMMIT, TALKTOFIT_REMOTE_BASES,
  exercise3DOf, isBuiltin3D,
} from "../src/core/exercise3d";
import { EXERCISE_CATALOG } from "../src/core/exercises";
import manifest from "../src/core/talktofit-manifest.json";
import { assetCachePath, isBuiltinAsset } from "../src/native/exercise3dAssets";

describe("TalktoFit 3D 映射", () => {
  it("113 个目录动作全部有映射，无多余条目", () => {
    expect(EXERCISE_CATALOG).toHaveLength(113);
    for (const exercise of EXERCISE_CATALOG) {
      expect(exercise3DOf(exercise.name), exercise.name).not.toBeNull();
    }
    expect(Object.keys(EXERCISE_3D)).toHaveLength(113);
  });

  it("精确映射占多数，近似映射明示 exact=false", () => {
    const entries = Object.values(EXERCISE_3D);
    const exact = entries.filter((e) => e.exact).length;
    expect(exact).toBe(93);
    expect(entries.length - exact).toBe(20);
  });

  it("shares/mistakes 结构合法，错误标签已中文化", () => {
    for (const [name, entry] of Object.entries(EXERCISE_3D)) {
      expect(entry.id, name).toMatch(/^[a-z0-9-]+$/);
      expect(entry.shares.length, name).toBeGreaterThan(0);
      for (const share of entry.shares) {
        expect(share).toBeGreaterThan(0);
        expect(share).toBeLessThanOrEqual(1);
      }
      for (const mistake of entry.mistakes) {
        expect(mistake.id).toBeTruthy();
        expect(mistake.region).toBeTruthy();
        expect(mistake.label).toMatch(/[一-鿿]/);
      }
    }
  });

  it("下载源锁定 commit，不跟 main 漂", () => {
    expect(TALKTOFIT_COMMIT).toMatch(/^[0-9a-f]{40}$/);
    for (const base of TALKTOFIT_REMOTE_BASES) {
      expect(base).toContain(TALKTOFIT_COMMIT);
      expect(base.startsWith("https://")).toBe(true);
    }
    expect(manifest.commit).toBe(TALKTOFIT_COMMIT);
  });
});

describe("内置常规动作", () => {
  it("16 个常规动作双模型 clip 都在内置清单里", () => {
    expect(BUILTIN_3D_IDS.size).toBe(16);
    for (const id of BUILTIN_3D_IDS) {
      for (const sex of ["male", "female"]) {
        expect(isBuiltinAsset(`clips/${id}-${sex}.bin`), `${id}-${sex}`).toBe(true);
      }
    }
    // 计划动作都在内置集
    for (const name of ["杠铃深蹲", "杠铃卧推", "杠铃划船", "罗马尼亚硬拉", "高位下拉"]) {
      expect(isBuiltin3D(exercise3DOf(name)!), name).toBe(true);
    }
    // 非常规动作走按需下载
    expect(isBuiltinAsset("clips/machine-pec-fly-male.bin")).toBe(false);
  });

  it("清单每项有大小与 sha256，含 rig/皮肤/器械依赖", () => {
    const paths = new Set(manifest.files.map((f) => f.path));
    for (const file of manifest.files) {
      expect(file.bytes).toBeGreaterThan(0);
      expect(file.sha256).toMatch(/^[0-9a-f]{64}$/);
    }
    expect(paths.has("skins/male.jpg")).toBe(true);
    expect(paths.has("skins/female.jpg")).toBe(true);
    expect([...paths].some((p) => p.startsWith("rigs/"))).toBe(true);
    expect([...paths].some((p) => p.startsWith("equipment/"))).toBe(true);
  });

  it("缓存路径在 talktofit/ 下", () => {
    expect(assetCachePath("clips/push-up-male.bin"))
      .toBe("talktofit/clips/push-up-male.bin");
  });
});

describe("播放器本地改造", () => {
  it("无绿色、DPR 封顶、旋转不缩放、注入式加载", () => {
    const player = readFileSync(
      join(process.cwd(), "src/player3d/index.ts"), "utf8");
    expect(player).not.toContain("0x03d173");
    expect(player).toContain("Math.min(1.5, devicePixelRatio)");
    expect(player).toContain("enableZoom = false");
    expect(player).toContain("loadBytes");
    expect(player).toContain("forceContextLoss");
  });

  it("three 锁死版本（不跟上游漂）", () => {
    const pkg = JSON.parse(
      readFileSync(join(process.cwd(), "package.json"), "utf8"));
    expect(pkg.dependencies.three).toBe("0.188.0");
  });
});
