import { Capacitor, registerPlugin } from "@capacitor/core";
import type { VersionInfo } from "../core/update";

/**
 * 应用内后台下载更新：原生走 UpdateDownloadPlugin（系统 DownloadManager，
 * 关弹层也继续、通知栏有进度），完成拉起系统安装器，不跳浏览器。
 * 网页预览没有原生下载，调用处回退 window.open。
 * 下载 id + 版本信息存 localStorage：关弹层/杀进程后重开更新弹层能接上进度，
 * App 层监听完成事件时也能知道是哪一版。
 */

export type DownloadStatusName =
  | "pending" | "running" | "paused" | "success" | "failed" | "none";

export interface DownloadStatus {
  id: number;
  status: DownloadStatusName;
  downloaded: number;
  total: number;
  reason: number;
}

interface UpdateDownloadPlugin {
  startDownload(options: { url: string; fileName: string; sha256?: string }): Promise<{ id: number }>;
  getStatus(options: { id: number }): Promise<DownloadStatus>;
  cancelDownload(options: { id: number }): Promise<{ ok: boolean }>;
  install(options: { id: number; sha256?: string }): Promise<{ needsPermission: boolean }>;
  addListener(
    event: "downloadComplete",
    cb: (data: { id: number }) => void,
  ): Promise<{ remove: () => Promise<void> }>;
}

const UpdateDownload = registerPlugin<UpdateDownloadPlugin>("UpdateDownload");

export const isAndroidNative = () =>
  Capacitor.isNativePlatform() && Capacitor.getPlatform() === "android";

/** 下载进度百分比：总大小未知（-1/0）返回 null，UI 显示已下载量。 */
export function downloadPercent(downloaded: number, total: number): number | null {
  if (!(total > 0)) return null;
  const pct = Math.floor((downloaded / total) * 100);
  return Math.min(100, Math.max(0, pct));
}

/** 字节 → MB 文案（一位小数）。 */
export function formatMB(bytes: number): string {
  if (!(bytes > 0)) return "0 MB";
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

/** 进度行文案：百分比 + 已下/总量，总量未知只报已下。 */
export function downloadProgressLabel(s: DownloadStatus): string {
  if (s.status === "success") return "下载完成";
  if (s.status === "failed") return "下载失败";
  if (s.status === "paused") return "下载暂停（等网络）";
  if (s.status === "pending") return "排队下载…";
  const pct = downloadPercent(s.downloaded, s.total);
  if (pct === null) return `已下载 ${formatMB(s.downloaded)}`;
  return `${pct}% · ${formatMB(s.downloaded)} / ${formatMB(s.total)}`;
}

const PENDING_KEY = "hajiling-update-download";

export interface PendingDownload {
  id: number;
  info: VersionInfo;
}

export function savePendingDownload(p: PendingDownload): void {
  try {
    localStorage.setItem(PENDING_KEY, JSON.stringify(p));
  } catch { /* 存不下不挡下载 */ }
}

export function loadPendingDownload(): PendingDownload | null {
  try {
    const raw = localStorage.getItem(PENDING_KEY);
    if (!raw) return null;
    const o = JSON.parse(raw) as Partial<PendingDownload>;
    if (typeof o.id !== "number" || !o.info || typeof o.info.version !== "string"
      || typeof o.info.apkUrl !== "string") return null;
    return { id: o.id, info: o.info };
  } catch {
    return null;
  }
}

export function clearPendingDownload(): void {
  try {
    localStorage.removeItem(PENDING_KEY);
  } catch { /* 忽略 */ }
}

export async function startUpdateDownload(
  info: VersionInfo, url: string,
): Promise<number> {
  const { id } = await UpdateDownload.startDownload({
    url,
    fileName: `ershijin-v${info.version}.apk`,
    ...(info.sha256 ? { sha256: info.sha256 } : {}),
  });
  savePendingDownload({ id, info });
  return id;
}

export async function getUpdateDownloadStatus(id: number): Promise<DownloadStatus> {
  return UpdateDownload.getStatus({ id });
}

export async function cancelUpdateDownload(id: number): Promise<void> {
  clearPendingDownload();
  await UpdateDownload.cancelDownload({ id }).catch(() => undefined);
}

/** 拉起安装器；needsPermission=true 表示已跳系统设置让用户授权未知来源。 */
export async function installDownloadedUpdate(
  id: number, sha256?: string,
): Promise<{ needsPermission: boolean }> {
  return UpdateDownload.install({ id, ...(sha256 ? { sha256 } : {}) });
}

/** 订阅下载完成广播（App 层常驻，弹层关了也能收到）。返回取消订阅函数。 */
export function onUpdateDownloadComplete(cb: (id: number) => void): () => void {
  if (!isAndroidNative()) return () => undefined;
  let handle: { remove: () => Promise<void> } | null = null;
  let dead = false;
  UpdateDownload.addListener("downloadComplete", (data) => cb(data.id))
    .then((h) => {
      if (dead) void h.remove();
      else handle = h;
    })
    .catch(() => undefined);
  return () => {
    dead = true;
    if (handle) void handle.remove();
  };
}
