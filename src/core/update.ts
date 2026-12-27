/**
 * 应用内更新检查：读仓库根 version.json，有新版弹窗应用内后台下载 APK
 * 覆盖安装（同签名不丢数据，不跳浏览器）。
 * 先 GitHub raw（无 CDN 缓存，新版立刻可见），失败 fallback jsDelivr CDN
 * （国内直连较稳但有缓存延迟），再失败静默/报错由调用处决定。
 * 原生环境走 CapacitorHttp（绕 WebView CORS），网页预览走 fetch。
 */
import { Capacitor, CapacitorHttp } from "@capacitor/core";
import { APP_VERSION, APP_VERSION_CODE, todayStr } from "./seed";
import { loadPrefs, updatePrefs } from "./prefs";

export const UPDATE_URLS = [
  "https://raw.githubusercontent.com/Icarus-c/hajiling-fitness/main/version.json",
  "https://cdn.jsdelivr.net/gh/Icarus-c/hajiling-fitness@main/version.json",
] as const;

export interface VersionInfo {
  version: string;
  versionCode: number;
  notes: string;
  apkUrl: string;
  mirrorUrl?: string;
}

/** 解析 "0.4.0" / "v0.4" → [0,4,0]；非法返回 null。 */
export function parseVersion(v: unknown): number[] | null {
  if (typeof v !== "string") return null;
  const m = v.trim().match(/^v?(\d+)(?:\.(\d+))?(?:\.(\d+))?$/);
  if (!m) return null;
  return [Number(m[1]), Number(m[2] ?? 0), Number(m[3] ?? 0)];
}

/** semver 比较：a>b 返回 1，a<b 返回 -1，相等 0；任一非法返回 null。 */
export function compareVersions(a: string, b: string): number | null {
  const pa = parseVersion(a);
  const pb = parseVersion(b);
  if (!pa || !pb) return null;
  for (let i = 0; i < 3; i++) {
    if (pa[i] !== pb[i]) return pa[i] > pb[i] ? 1 : -1;
  }
  return 0;
}

/** 校验 version.json 内容（对象或 JSON 字符串），坏数据返回 null。 */
export function parseVersionManifest(data: unknown): VersionInfo | null {
  let obj: unknown = data;
  if (typeof data === "string") {
    try {
      obj = JSON.parse(data);
    } catch {
      return null;
    }
  }
  if (!obj || typeof obj !== "object" || Array.isArray(obj)) return null;
  const o = obj as Record<string, unknown>;
  if (!parseVersion(o.version)) return null;
  if (typeof o.apkUrl !== "string" || !/^https:\/\//.test(o.apkUrl.trim())) return null;
  const info: VersionInfo = {
    version: (o.version as string).trim().replace(/^v/, ""),
    versionCode:
      typeof o.versionCode === "number" && Number.isFinite(o.versionCode)
        ? Math.trunc(o.versionCode)
        : 0,
    notes: typeof o.notes === "string" ? o.notes.trim() : "",
    apkUrl: o.apkUrl.trim(),
  };
  if (typeof o.mirrorUrl === "string" && /^https:\/\//.test(o.mirrorUrl.trim())) {
    info.mirrorUrl = o.mirrorUrl.trim();
  }
  return info;
}

/**
 * 远端版本是否比当前新：versionCode 参与判断且优先于 version 字符串。
 * 同版本号但 versionCode 更大（只递增 build 的 hotfix）也算新版；
 * version 更高但 versionCode 不大于当前（清单写错/包没同步）不提示，
 * 免得装完还是旧 build、第二天继续弹窗。远端没给 versionCode 时回退比 version。
 */
export function isNewerVersion(
  info: VersionInfo,
  current = APP_VERSION,
  currentCode = APP_VERSION_CODE,
): boolean {
  if (info.versionCode > 0 && currentCode > 0) {
    return info.versionCode > currentCode;
  }
  const c = compareVersions(info.version, current);
  return c !== null && c > 0;
}

/** 自动检查每天最多一次：上次检查日期不是今天才查。 */
export function shouldAutoCheck(lastCheckDate: string, today = todayStr()): boolean {
  return lastCheckDate !== today;
}

export type UpdateCheckResult =
  | { status: "update"; info: VersionInfo }
  | { status: "latest"; info: VersionInfo }
  | { status: "error" };

const UPDATE_TIMEOUT_MS = 10_000;

async function fetchManifest(url: string): Promise<VersionInfo | null> {
  // jsDelivr 有缓存，加日期参数防拿到旧版清单
  const bust = `${url}${url.includes("?") ? "&" : "?"}d=${todayStr()}`;
  if (Capacitor.isNativePlatform()) {
    const res = await CapacitorHttp.request({
      method: "GET",
      url: bust,
      connectTimeout: UPDATE_TIMEOUT_MS,
      readTimeout: UPDATE_TIMEOUT_MS,
    });
    if (res.status < 200 || res.status >= 300) return null;
    return parseVersionManifest(res.data);
  }
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), UPDATE_TIMEOUT_MS);
  try {
    const res = await fetch(bust, { signal: ctrl.signal });
    if (!res.ok) return null;
    return parseVersionManifest(await res.text().catch(() => ""));
  } finally {
    clearTimeout(timer);
  }
}

/** 依次试两个源，任一成功即判定；全失败返回 error（不抛错）。 */
export async function checkForUpdate(): Promise<UpdateCheckResult> {
  for (const url of UPDATE_URLS) {
    try {
      const info = await fetchManifest(url);
      if (info) {
        return isNewerVersion(info)
          ? { status: "update", info }
          : { status: "latest", info };
      }
    } catch {
      /* 换下一个源 */
    }
  }
  return { status: "error" };
}

/**
 * 启动自动检查：原生环境、每天最多一次。
 * 有新版返回 info 供弹窗；无新版/没网/今天查过返回 null（静默）。
 */
export async function autoCheckForUpdate(): Promise<VersionInfo | null> {
  if (!Capacitor.isNativePlatform()) return null;
  if (!shouldAutoCheck(loadPrefs().lastUpdateCheck)) return null;
  updatePrefs({ lastUpdateCheck: todayStr() });
  const r = await checkForUpdate();
  return r.status === "update" ? r.info : null;
}
