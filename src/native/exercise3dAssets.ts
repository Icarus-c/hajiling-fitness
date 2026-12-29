/**
 * TalktoFit 3D 数据加载：常规动作内置（public/talktofit，构建时拉取），
 * 其余按需下载并缓存到 App 缓存目录，之后离线可用。
 * 下载走 jsDelivr（gzip 传输，浏览器自动解压，单动作约 60KB），
 * raw.githubusercontent 兜底；都锁定同一 commit。
 * 缓存用 Capacitor Filesystem（原生落 Cache 目录，网页预览落 IndexedDB）。
 */
import { Directory, Filesystem } from "@capacitor/filesystem";
import { TALKTOFIT_REMOTE_BASES } from "../core/exercise3d";
import manifest from "../core/talktofit-manifest.json";

const BUILTIN_PATHS: ReadonlySet<string> = new Set(
  manifest.files.map((f) => f.path),
);

export function isBuiltinAsset(path: string): boolean {
  return BUILTIN_PATHS.has(path);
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

/**
 * 加载一个数据文件。onSource 报告来源（界面显示「下载中/已缓存」用），
 * 下载开始前也会先报一次 "download"。
 */
export async function loadExercise3DAsset(
  path: string,
  signal?: AbortSignal,
  onSource?: (source: AssetSource, path: string) => void,
): Promise<ArrayBuffer> {
  if (isBuiltinAsset(path)) {
    onSource?.("builtin", path);
    const res = await fetch(`${import.meta.env.BASE_URL}talktofit/${path}`, {
      signal,
    });
    if (!res.ok) throw new Error(`内置 3D 数据缺失：${path}`);
    return res.arrayBuffer();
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
      const res = await fetch(`${base}/${path}`, { signal });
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
