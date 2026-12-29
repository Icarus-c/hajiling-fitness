// TalktoFit 3D 常规动作内置资产：仓库里只存清单（路径+sha256+大小，
// src/core/talktofit-manifest.json），构建时按锁定 commit 从 CDN 拉取
// 到 public/talktofit/（gitignore），校验哈希后才算就绪。
// 这样二进制不进仓库、推送不分批；APK 内置常规 16 个动作双模型全依赖，
// 其余动作由 App 按需下载缓存（src/native/exercise3dAssets.ts）。
// 已存在且哈希正确的文件跳过（本地重复构建离线可用）；
// 拉取失败（两个源都挂）报错退出，避免静默打出缺 3D 的包。
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const manifest = JSON.parse(
  readFileSync(join(root, "src", "core", "talktofit-manifest.json"), "utf8"),
);
const bases = [
  `https://cdn.jsdelivr.net/gh/cihataykas/talktofit-3d-exercises@${manifest.commit}/data`,
  `https://raw.githubusercontent.com/cihataykas/talktofit-3d-exercises/${manifest.commit}/data`,
];

const sha256 = (buf) => createHash("sha256").update(buf).digest("hex");

async function fetchOne(file) {
  const dest = join(root, "public", "talktofit", file.path);
  if (existsSync(dest)) {
    const existing = readFileSync(dest);
    if (existing.length === file.bytes && sha256(existing) === file.sha256) {
      return "cached";
    }
  }
  let lastError = null;
  for (const base of bases) {
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        const res = await fetch(`${base}/${file.path}`);
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const buf = Buffer.from(await res.arrayBuffer());
        if (buf.length !== file.bytes || sha256(buf) !== file.sha256) {
          throw new Error("哈希/大小不符");
        }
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
const mb = (files.reduce((sum, f) => sum + f.bytes, 0) / 1024 / 1024).toFixed(1);
console.log(
  `fetch-talktofit: 内置 3D 资产 ${files.length} 个文件 ${mb}MB 就绪（新拉 ${fetched}，已有 ${cached}）`,
);
