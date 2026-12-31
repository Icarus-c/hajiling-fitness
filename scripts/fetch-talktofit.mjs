// TalktoFit 3D 全套打包：113 个动作（102 个唯一 id）双模型 + rig/皮肤/器械
// 全部依赖，构建时按锁定 commit 从 CDN 拉取（清单+sha256 在
// src/core/talktofit-manifest.json），校验后用 fflate 压成单个
// public/talktofit-full.zip 进 APK；App 内按需解压单个文件
// （src/native/exercise3dAssets.ts），不再依赖运行时下载网络。
// 二进制不进仓库：下载缓存放 .talktofit-cache/（gitignore），
// 已存在且哈希正确的文件跳过（本地重复构建离线可用）；
// 拉取失败（两个源都挂）报错退出，避免静默打出缺 3D 的包。
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { zipSync } from "fflate";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const manifest = JSON.parse(
  readFileSync(join(root, "src", "core", "talktofit-manifest.json"), "utf8"),
);
const bases = [
  `https://cdn.jsdelivr.net/gh/cihataykas/talktofit-3d-exercises@${manifest.commit}/data`,
  `https://raw.githubusercontent.com/cihataykas/talktofit-3d-exercises/${manifest.commit}/data`,
];
const cacheDir = join(root, ".talktofit-cache");

const sha256 = (buf) => createHash("sha256").update(buf).digest("hex");
const valid = (buf, file) =>
  buf.length === file.bytes && sha256(buf) === file.sha256;

async function fetchOne(file) {
  const dest = join(cacheDir, file.path);
  // 缓存或旧版内置目录里已有且哈希正确就复用，不重复下载
  for (const candidate of [dest, join(root, "public", "talktofit", file.path)]) {
    if (existsSync(candidate) && valid(readFileSync(candidate), file)) {
      if (candidate !== dest) {
        mkdirSync(dirname(dest), { recursive: true });
        writeFileSync(dest, readFileSync(candidate));
      }
      return "cached";
    }
  }
  let lastError = null;
  for (const base of bases) {
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        const res = await fetch(`${base}/${file.path}`, {
          signal: AbortSignal.timeout(60000),
        });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const buf = Buffer.from(await res.arrayBuffer());
        if (!valid(buf, file)) throw new Error("哈希/大小不符");
        mkdirSync(dirname(dest), { recursive: true });
        writeFileSync(dest, buf);
        return "fetched";
      } catch (e) {
        lastError = e;
      }
    }
  }
  throw new Error(`talktofit ${file.path} 拉取失败：${lastError?.message ?? lastError}`);
}

const files = manifest.files;
let fetched = 0;
let cached = 0;
const queue = [...files];
await Promise.all(
  Array.from({ length: 8 }, async () => {
    for (;;) {
      const file = queue.shift();
      if (!file) return;
      const result = await fetchOne(file);
      if (result === "fetched") fetched++;
      else cached++;
    }
  }),
);

// 压成单个 zip（条目名就是相对路径，App 内按路径解压单个文件）。
// mtime 固定，同一清单打出同一包。
const zippable = {};
for (const file of files) {
  zippable[file.path] = [
    readFileSync(join(cacheDir, file.path)),
    { level: 9, mtime: new Date("2026-01-01T00:00:00Z") },
  ];
}
const packed = zipSync(zippable, { level: 9 });
const outPath = join(root, "public", "talktofit-full.zip");
mkdirSync(dirname(outPath), { recursive: true });
writeFileSync(outPath, packed);

const rawMb = (files.reduce((sum, f) => sum + f.bytes, 0) / 1024 / 1024).toFixed(1);
const zipMb = (packed.length / 1024 / 1024).toFixed(1);
console.log(
  `fetch-talktofit: 全套 ${files.length} 个文件 ${rawMb}MB 压成 ${zipMb}MB ` +
  `public/talktofit-full.zip（新拉 ${fetched}，缓存 ${cached}）`,
);
