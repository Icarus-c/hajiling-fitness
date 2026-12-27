// 推包通道只支持 UTF-8 文本，二进制 PNG 推不了：
// logo 以 base64 文本存 scripts/assets/logo-seal-512.b64，
// 构建前由本脚本解码生成 public/logo-seal-512.png（已 gitignore）。
// 幂等：内容一致时不重写；源文件缺失/损坏时报错退出，避免静默丢图。
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const src = join(root, "scripts", "assets", "logo-seal-512.b64");
const dest = join(root, "public", "logo-seal-512.png");

const b64 = readFileSync(src, "utf8").replace(/\s+/g, "");
const png = Buffer.from(b64, "base64");
if (png.length === 0 || png.subarray(0, 8).toString("hex") !== "89504e470d0a1a0a") {
  console.error(`decode-logo: ${src} 不是有效的 PNG base64`);
  process.exit(1);
}

mkdirSync(dirname(dest), { recursive: true });
if (!existsSync(dest) || !readFileSync(dest).equals(png)) writeFileSync(dest, png);

// 分享图 zine 底图同理：b64 文本 -> public/share-*.jpg
// 每日 16 随机 / 周 53 按周序号 / 成就 50 随机 / 月历 10 按月复用
const bgSets = [
  ["share-bg-", 16, (i) => `${i}`],
  ["share-week-", 53, (i) => String(i).padStart(2, "0")],
  ["share-ach-", 50, (i) => String(i).padStart(2, "0")],
  ["share-month-", 10, (i) => String(i).padStart(2, "0")],
];
let bgTotal = 0;
for (const [prefix, count, fmt] of bgSets) {
  for (let i = 1; i <= count; i++) {
    const bsrc = join(root, "scripts", "assets", `${prefix}${fmt(i)}.b64`);
    const bdest = join(root, "public", `${prefix}${fmt(i)}.jpg`);
    const jpg = Buffer.from(readFileSync(bsrc, "utf8").replace(/\s+/g, ""), "base64");
    if (jpg.length === 0 || jpg[0] !== 0xff || jpg[1] !== 0xd8) {
      console.error(`decode-logo: ${bsrc} 不是有效的 JPG base64`);
      process.exit(1);
    }
    if (!existsSync(bdest) || !readFileSync(bdest).equals(jpg)) writeFileSync(bdest, jpg);
    bgTotal++;
  }
}
console.log(`decode-logo: logo + ${bgTotal} 张分享底图已就绪`);
