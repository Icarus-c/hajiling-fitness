#!/usr/bin/env node
/**
 * 零依赖自检（参考 openGym 的 check-locales / check-source-strings 思路）：
 * 粗查死字段、未用导出、styles 死类、版本号一致性。
 * 只报告不改文件；发现问题退出码 1，全过退出码 0。
 * 粗查有误报可能（动态拼接类名、类型导出等），报告标注「疑似」，人工确认后再删。
 */
import { execFileSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const problems = [];
const warnings = [];
const notes = [];

function walk(dir, exts) {
  const out = [];
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) out.push(...walk(p, exts));
    else if (exts.some((e) => name.endsWith(e))) out.push(p);
  }
  return out;
}

const srcFiles = walk(join(ROOT, "src"), [".ts", ".tsx"]);
// Windows 路径分隔符是 \，统一成 / 再做 includes 比较，否则 core 检查静默跳过
const norm = (p) => p.split(sep).join("/");
const testFiles = walk(join(ROOT, "tests"), [".ts"]);
const read = (p) => readFileSync(p, "utf8");
const corpus = new Map([...srcFiles, ...testFiles].map((p) => [p, read(p)]));
const allText = [...corpus.values()].join("\n");
const countWord = (word) =>
  (allText.match(new RegExp(`\\b${word}\\b`, "g")) || []).length;
// 生产语料单独统计：只被测试引用的导出仍是生产死代码，不能算「已使用」
const srcText = srcFiles.map(read).join("\n");
const countInSrc = (word) =>
  (srcText.match(new RegExp(`\\b${word}\\b`, "g")) || []).length;

// ---- 1. prefs 死字段：Prefs 接口字段在 prefs.ts 之外无人读 ----
{
  const prefsPath = join(ROOT, "src/core/prefs.ts");
  const prefsText = read(prefsPath);
  const iface = prefsText.match(/export interface Prefs \{([\s\S]*?)\n\}/);
  if (iface) {
    const fields = [...iface[1].matchAll(/^\s{2}(\w+)[?:]/gm)].map((m) => m[1]);
    const outside = [...corpus.entries()]
      .filter(([p]) => p !== prefsPath)
      .map(([, t]) => t)
      .join("\n");
    for (const f of fields) {
      // 点读 .field 或字符串字面量 "field"（Settings 里字段名联合类型）都算在用
      if (!new RegExp(`\\b${f}\\b`).test(outside)) {
        problems.push(`prefs 疑似死字段：${f}（prefs.ts 之外无人引用）`);
      }
    }
  }
}

// ---- 2. core 未用导出：导出名在生产代码只出现一次（定义处） ----
{
  const coreFiles = srcFiles.filter((p) => norm(p).includes("/core/"));
  for (const p of coreFiles) {
    const text = read(p);
    const names = [
      ...text.matchAll(/^export (?:function|const|class) (\w+)/gm),
    ].map((m) => m[1]);
    for (const n of names) {
      if (countInSrc(n) <= 1) {
        const onlyTest = countWord(n) > 1;
        problems.push(
          `core 疑似未用导出：${n}（${norm(relative(ROOT, p))}，${onlyTest ? "仅测试引用，生产未用" : "生产代码仅定义处出现"}）`,
        );
      }
    }
  }
}

// ---- 3. styles.css 死类：.类名 在 tsx/ts 文本里找不到 ----
{
  // styles.css 是 @import 入口，类选择器在 src/styles/*.css 分片里
  const css = walk(join(ROOT, "src/styles"), [".css"]).map(read).join("\n");
  const classes = new Set(
    [...css.matchAll(/\.([a-zA-Z][\w-]*)/g)].map((m) => m[1]),
  );
  const codeText = [...corpus.values()].join("\n");
  // 动态拼接类名：`stackcard behind${depth}` 的 behind1/behind2 在用，
  // 提取模板字面量里 ${ 前的类名前缀，类名以该前缀开头且余下为数字/词缀的算在用
  const dynPrefixes = [...codeText.matchAll(/([a-zA-Z][\w-]*)\$\{/g)].map(
    (m) => m[1],
  );
  const dynUsed = (c) =>
    dynPrefixes.some(
      (p) => c.length > p.length && c.startsWith(p) && /^[\w-]+$/.test(c.slice(p.length)),
    );
  const dead = [...classes].filter(
    (c) => !codeText.includes(c) && !dynUsed(c) && !c.startsWith("festival-"),
  );
  // festival-* 由 appearance.ts 动态拼 data 属性相关类，粗查跳过并说明
  for (const c of dead.sort()) {
    problems.push(`styles 疑似死类：.${c}（代码文本中未出现，动态拼接除外）`);
  }
  notes.push(`styles 共 ${classes.size} 个类选择器，疑似死类 ${dead.length} 个`);
}

// ---- 4. 版本一致性：version.json / APP_VERSION / apply 脚本 / package.json ----
{
  const manifest = JSON.parse(read(join(ROOT, "version.json")));
  const seed = read(join(ROOT, "src/core/seed.ts"));
  const appVersion = seed.match(/APP_VERSION = "([^"]+)"/)?.[1];
  const appCode = Number(seed.match(/APP_VERSION_CODE = (\d+)/)?.[1]);
  const apply = read(join(ROOT, "scripts/apply-android-config.py"));
  const applyReadsManifest = apply.includes('pathlib.Path("version.json")');
  const pkg = JSON.parse(read(join(ROOT, "package.json")));

  const versions = {
    "version.json": manifest.version,
    APP_VERSION: appVersion,
  };
  if (!applyReadsManifest) {
    problems.push("apply 脚本未从 version.json 读版本（单一版本源被破坏）");
  }
  const uniq = new Set(Object.values(versions));
  if (uniq.size !== 1) {
    problems.push(
      `版本号不一致：${Object.entries(versions)
        .map(([k, v]) => `${k}=${v}`)
        .join("，")}`,
    );
  } else {
    notes.push(`版本号一致：${manifest.version}（version.json / APP_VERSION；apply 脚本读 version.json）`);
  }
  if (pkg.version !== manifest.version) {
    problems.push(
      `package.json version=${pkg.version} 与发版版本 ${manifest.version} 不一致（发版须同步）`,
    );
  }
  // 防 UI 硬编码旧版本（如页脚写死 v0.7.5）：src 里 App 版本字面量必须
  // 与 version.json 一致。只查 0.x.y 或带「二十斤/版本」上下文的，避免
  // 误报第三方库版本注释（如 muscle-map v1.2.2）；豁免行加 check-ignore-version。
  for (const f of srcFiles) {
    for (const line of read(f).split("\n")) {
      if (line.includes("check-ignore-version")) continue;
      for (const m of line.matchAll(/v(\d+\.\d+\.\d+)/g)) {
        const looksLikeApp = m[1].startsWith("0.")
          || /二十斤|版本|APP_VERSION/.test(line);
        if (looksLikeApp && m[1] !== manifest.version) {
          problems.push(
            `${norm(relative(ROOT, f))} 出现硬编码旧版本 v${m[1]}（当前应为 v${manifest.version}，改用 APP_VERSION）`,
          );
        }
      }
    }
  }
  if (manifest.versionCode !== appCode) {
    problems.push(
      `versionCode 不一致：version.json=${manifest.versionCode}，APP_VERSION_CODE=${appCode}`,
    );
  } else {
    notes.push(
      `versionCode=${appCode}；下次发版递增并同步 version.json 与 APP_VERSION_CODE（apply 脚本自动读 version.json）`,
    );
  }
  if (!manifest.apkUrl?.startsWith("https://")) {
    problems.push("version.json apkUrl 不是 https 链接");
  }
}

// ---- 5. node_modules 被 git 跟踪只警告不阻断（历史残留，删需电脑端 git 操作；
//         不影响 CI 打包，不能因此卡住发版） ----
{
  if (existsSync(join(ROOT, ".git"))) {
    try {
      const tracked = execFileSync(
        "git", ["ls-files", "node_modules"],
        { cwd: ROOT, encoding: "utf8" },
      ).trim();
      if (tracked) {
        warnings.push(
          `node_modules 有 ${tracked.split("\n").length} 个文件被 git 跟踪（警告不阻断；有空在电脑端 git rm -r --cached node_modules 清理）`,
        );
      }
    } catch {
      notes.push("git 不可用，跳过 node_modules 跟踪检查");
    }
  }
}

// ---- 输出 ----
console.log("== 二十斤自检 ==");
for (const n of notes) console.log(`· ${n}`);
for (const w of warnings) console.log(`  ⚠ ${w}`);
if (problems.length) {
  console.log(`\n发现 ${problems.length} 项（粗查，删前人工确认）：`);
  for (const p of problems) console.log(`  ✗ ${p}`);
  process.exit(1);
}
console.log("\n全部通过 ✓");
