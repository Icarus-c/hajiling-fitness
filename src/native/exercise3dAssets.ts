/**
 * TalktoFit 3D 数据加载：全套（113 动作双模型+依赖）构建时压成单个
 * talktofit-full.zip 进 APK，App 内按需解压单个文件（fflate unzipSync
 * filter 只解目标文件），离线可用、不依赖运行时下载网络。
 * 包缺失/损坏时才回退旧路：缓存目录 → jsDelivr 下载 → raw 兜底
 * （都锁定同一 commit），下载后缓存到 App 缓存目录。
 */
import { Directory, Filesystem } from "@capacitor/filesystem";
import { unzipSync } from "fflate";
import { TALKTOFIT_REMOTE_BASES } from "../core/exercise3d";
import manifest from "../core/talktofit-manifest.json";

const PACK_PATHS: ReadonlySet<string> = new Set(
  manifest.files.map((f) => f.path),
);

export function isBuiltinAsset(path: string): boolean {
  return PACK_PATHS.has(path);
}

/** 缓存相对路径（Cache 目录下 talktofit/…）。 */
export function assetCachePath(path: string): string {
  return `talktofit/${path}`;
}

function base64ToBytes(base64: string): ArrayBuffer {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes.buffer;
}

function bytesToBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  let binary = "";
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

async function readCache(path: string): Promise<ArrayBuffer | null> {
  try {
    const res = await Filesystem.readFile({
      path: assetCachePath(path),
      directory: Directory.Cache,
    });
    return typeof res.data === "string" && res.data
      ? base64ToBytes(res.data)
      : null;
  } catch {
    return null; // 没缓存过
  }
}

async function writeCache(path: string, buffer: ArrayBuffer): Promise<void> {
  try {
    await Filesystem.writeFile({
      path: assetCachePath(path),
      data: bytesToBase64(buffer),
      directory: Directory.Cache,
      recursive: true,
    });
  } catch {
    // 缓存写失败不挡播放，下次再下
  }
}

/** clip 文件魔数校验：坏数据不进缓存。 */
function looksValid(path: string, buffer: ArrayBuffer): boolean {
  if (buffer.byteLength === 0) return false;
  if (path.startsWith("clips/") && path.endsWith(".bin")) {
    if (buffer.byteLength < 16) return false;
    return new DataView(buffer).getUint32(0) === 0x54544631; // "TTF1"
  }
  return true;
}

export type AssetSource = "builtin" | "cache" | "download";

/** 全套压缩包字节（只拉一次，之后按文件解压复用）。 */
let packPromise: Promise<Uint8Array> | null = null;

function loadPack(signal?: AbortSignal): Promise<Uint8Array> {
  if (!packPromise) {
    packPromise = fetch(`${import.meta.env.BASE_URL}talktofit-full.zip`, {
      signal,
    }).then(async (res) => {
      if (!res.ok) throw new Error(`3D 全套包缺失：HTTP ${res.status}`);
      return new Uint8Array(await res.arrayBuffer());
    });
    // 失败不缓存，下次重试（信号取消同理）
    packPromise.catch(() => { packPromise = null; });
  }
  return packPromise;
}

/** 从全套包里解压单个文件；包里没有/解压失败返回 null 走回退。 */
async function extractFromPack(
  path: string, signal?: AbortSignal,
): Promise<ArrayBuffer | null> {
  try {
    const pack = await loadPack(signal);
    const out = unzipSync(pack, { filter: (f) => f.name === path });
    const bytes = out[path];
    if (!bytes || !looksValid(path, bytes.buffer as ArrayBuffer)) return null;
    // 拷贝一份独立 ArrayBuffer，避免与解压内部缓冲共享
    return bytes.slice().buffer as ArrayBuffer;
  } catch (e) {
    if (signal?.aborted) throw e;
    return null;
  }
}

/**
 * 加载一个数据文件。onSource 报告来源（界面显示「下载中」用），
 * 下载开始前也会先报一次 "download"。
 */
export async function loadExercise3DAsset(
  path: string,
  signal?: AbortSignal,
  onSource?: (source: AssetSource, path: string) => void,
): Promise<ArrayBuffer> {
  if (isBuiltinAsset(path)) {
    const packed = await extractFromPack(path, signal);
    if (packed) {
      onSource?.("builtin", path);
      return packed;
    }
    // 包缺失/损坏才回退网络下载（网页预览没跑打包脚本时走这里）
  }
  const cached = await readCache(path);
  if (cached && looksValid(path, cached)) {
    onSource?.("cache", path);
    return cached;
  }
  onSource?.("download", path);
  let lastError: unknown = null;
  for (const base of TALKTOFIT_REMOTE_BASES) {
    try {
      const res = await fetch(`${base}/${path}`, {
        signal: signal
          ? AbortSignal.any([signal, AbortSignal.timeout(20000)])
          : AbortSignal.timeout(20000),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const buffer = await res.arrayBuffer();
      if (!looksValid(path, buffer)) throw new Error("数据损坏");
      void writeCache(path, buffer);
      return buffer;
    } catch (e) {
      if (signal?.aborted) throw e;
      lastError = e;
    }
  }
  throw new Error(
    `3D 数据下载失败（${path}）：${lastError instanceof Error ? lastError.message : "网络不通"}`,
  );
}
