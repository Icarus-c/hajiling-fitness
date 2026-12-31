import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  EXERCISE_3D, TALKTOFIT_COMMIT, TALKTOFIT_REMOTE_BASES,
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

describe("全套打包", () => {
  it("113 动作双模型 clip 全在打包清单里，离线可看", () => {
    const ids = new Set(Object.values(EXERCISE_3D).map((e) => e.id));
    expect(ids.size).toBe(102);
    for (const id of ids) {
      for (const sex of ["male", "female"]) {
        expect(isBuiltinAsset(`clips/${id}-${sex}.bin`), `${id}-${sex}`).toBe(true);
      }
    }
    for (const entry of Object.values(EXERCISE_3D)) {
      expect(isBuiltin3D(entry)).toBe(true);
    }
    expect(manifest.files).toHaveLength(542);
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
  it("正误语义色：正确绿、错误红（用户明确，仅 3D 姿势）", () => {
    const player = readFileSync(
      join(process.cwd(), "src/player3d/index.ts"), "utf8");
    expect(player).toContain("const GOOD = 0x2fa84f");
    expect(player).toContain("const BAD = 0xe23b2e");
    expect(player).toContain("this.wrong ? BAD : GOOD");
    const comp = readFileSync(
      join(process.cwd(), "src/components/Exercise3D.tsx"), "utf8");
    expect(comp).toContain("ex3d-good");
    expect(comp).toContain("ex3d-bad");
    expect(comp).toContain("setColors(next ? BAD : GOOD");
    const tokens = readFileSync(
      join(process.cwd(), "src/styles/01-tokens-base.css"), "utf8");
    expect(tokens).toContain("--ex3d-good:#2fa84f");
    expect(tokens).toContain("--ex3d-bad:#e23b2e");
    const css = readFileSync(
      join(process.cwd(), "src/styles/09-library-detail.css"), "utf8");
    expect(css).toContain(".ex3d-poses .ex3d-good.on");
    expect(css).toContain(".ex3d-poses .ex3d-bad.on");
  });

  it("DPR 封顶、双指缩放+滑动平移、注入式加载", () => {
    const player = readFileSync(
      join(process.cwd(), "src/player3d/index.ts"), "utf8");
    expect(player).toContain("Math.min(1.5, devicePixelRatio)");
    expect(player).toContain("enableZoom = true");
    expect(player).toContain("minDistance = distance * 0.2");
    expect(player).toContain("maxDistance = distance * 1.8");
    // 双指滑动平移（用户要求）：与捏合缩放同一手势，屏幕空间平移，
    // 范围钳制在取景中心附近，拖不丢模型
    expect(player).toContain("enablePan = true");
    expect(player).toContain("screenSpacePanning = true");
    expect(player).toContain("touches.TWO = THREE.TOUCH.DOLLY_PAN");
    expect(player).toContain("clampPan()");
    expect(player).not.toContain("enablePan = false");
    expect(player).toContain("loadBytes");
    expect(player).toContain("forceContextLoss");
  });

  it("全屏放大：液态玻璃圆钮开关、返回键先关全屏、整屏舞台", () => {
    const comp = readFileSync(
      join(process.cwd(), "src/components/Exercise3D.tsx"), "utf8");
    expect(comp).toContain("ex3d-full");
    expect(comp).toContain("ex3d-glassbtn");
    expect(comp).toContain("关闭全屏");
    expect(comp).not.toContain("全屏放大看细节"); // 无内嵌小窗
    expect(comp).toContain("useBackHandler(full");
    // 真机 bug：fixed 被页面动画祖先困住→模型小/按钮没/底栏还在，
    // 全屏必须 Portal 到 body + 藏底栏 + 取景放大铺满
    expect(comp).toContain("createPortal(content, document.body)");
    expect(comp).toContain('classList.add("ex3d-full-open")');
    expect(comp).toContain("setFramingScale(full ? 0.68 : 1)");
    expect(comp).toContain("useState(true)"); // 点开直接整层浮层，不用点放大
    expect(comp).toContain("onClose");
    const css = readFileSync(
      join(process.cwd(), "src/styles/09-library-detail.css"), "utf8");
    expect(css).toContain("body.ex3d-full-open nav.glass{display:none}");
    expect(css).toContain("height:100dvh;z-index:120");
    expect(css).toContain(".ex3d-full{position:fixed;inset:0");
    expect(css).toContain(".ex3d-glassbtn{position:absolute;top:10px;right:10px");
    expect(css).toContain("border-radius:50%");
    expect(css).toContain("backdrop-filter:blur(18px) saturate(1.8)");
    expect(css).toContain(".ex3d-full .ex3d-stage{position:absolute;inset:0");
    expect(css).toContain(".ex3d-full .ex3d-float{position:absolute");
    expect(comp).not.toContain("ex3d-note");
    expect(css).toContain(".ex3d-full .ex3d-canvas{width:100%;height:100%}");
  });

  it("切男女不重建播放器（真机点女崩溃页回归）", () => {
    const comp = readFileSync(
      join(process.cwd(), "src/components/Exercise3D.tsx"), "utf8");
    // dispose 会 forceContextLoss，同一 canvas 上新建渲染器必抛错；
    // 播放器只建一次（空依赖），切模型只 load
    expect(comp).toContain("播放器只建一次");
    expect(comp.match(/new ExercisePlayer/g)).toHaveLength(1);
    expect(comp).toContain("}, [entry, sex, nonce]);");
    expect(comp).not.toContain("}, [entry, sex, nonce]);\n\n  const togglePlay\n    // speed");
  });

  it("three 锁死版本（不跟上游漂）", () => {
    const pkg = JSON.parse(
      readFileSync(join(process.cwd(), "package.json"), "utf8"));
    expect(pkg.dependencies.three).toBe("0.188.0");
    expect(pkg.dependencies.fflate).toBe("0.8.4");
  });

  it("全套包优先解压，网络只作回退", () => {
    const loader = readFileSync(
      join(process.cwd(), "src/native/exercise3dAssets.ts"), "utf8");
    expect(loader).toContain("talktofit-full.zip");
    expect(loader).toContain("unzipSync(pack, { filter:");
    expect(loader.indexOf("extractFromPack(path, signal)"))
      .toBeLessThan(loader.indexOf("TALKTOFIT_REMOTE_BASES) {"));
    const script = readFileSync(
      join(process.cwd(), "scripts/fetch-talktofit.mjs"), "utf8");
    expect(script).toContain("zipSync(zippable, { level: 9 })");
    expect(script).toContain("talktofit-full.zip");
    const library = readFileSync(
      join(process.cwd(), "src/pages/Library.tsx"), "utf8");
    expect(library).toContain("全套内置，离线可看");
    expect(library).not.toContain("首次打开下载约 60KB");
  });
});
