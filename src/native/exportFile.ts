/**
 * 导出文件落盘：原生端写系统 Documents 并 stat 回读确认大小，
 * 成功才算「已导出」；写不进（如无权限）改走系统分享/保存面板
 * （WebView 里 blob: 下载静默失败，不能当兜底），明确标记未确认，
 * 调用方不许据此清备份提醒或报喜。网页预览走浏览器下载，同样未确认。
 */
import { Capacitor } from "@capacitor/core";
import { Directory, Encoding, Filesystem } from "@capacitor/filesystem";
import { shareBase64Native } from "./voice";

export interface ExportResult {
  /** 文件确实写到 Documents 且回读大小吻合 */
  confirmed: boolean;
  /** confirmed 时的落盘路径；未确认时为触发的下载/分享说明 */
  path: string;
}

function browserDownload(name: string, text: string): void {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([text], { type: "application/json" }));
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}

/** UTF-8 文本转 base64（分块，避免大字符串展开爆栈）。 */
function textToBase64(text: string): string {
  const bytes = new TextEncoder().encode(text);
  let binary = "";
  const CHUNK = 0x8000;
  for (let i = 0; i < bytes.length; i += CHUNK) {
    binary += String.fromCharCode(...bytes.subarray(i, i + CHUNK));
  }
  return btoa(binary);
}

export async function exportTextFile(name: string, text: string): Promise<ExportResult> {
  if (Capacitor.isNativePlatform()) {
    try {
      const perm = await Filesystem.checkPermissions().catch(() => null);
      if (perm && perm.publicStorage !== "granted") {
        await Filesystem.requestPermissions().catch(() => null);
      }
      const written = await Filesystem.writeFile({
        path: name,
        data: text,
        directory: Directory.Documents,
        encoding: Encoding.UTF8,
        recursive: true,
      });
      const stat = await Filesystem.stat({
        path: name,
        directory: Directory.Documents,
      });
      const expected = new TextEncoder().encode(text).length;
      if (stat.size > 0 && Math.abs(stat.size - expected) <= 2) {
        return { confirmed: true, path: written.uri || `Documents/${name}` };
      }
      throw new Error("回读大小不一致");
    } catch {
      // Documents 写不进：改走系统分享/保存面板让用户选「保存到文件」，
      // 不假装已落盘（confirmed 仍为 false，备份提醒不清）。
      try {
        await shareBase64Native(name, textToBase64(text), "application/json");
        return { confirmed: false, path: "系统分享/保存面板（未确认落盘）" };
      } catch {
        // 旧包无分享方法等：明确报未导出，不走无效的 blob 下载假装成功
        return { confirmed: false, path: "导出失败，未保存任何文件" };
      }
    }
  }
  browserDownload(name, text);
  return { confirmed: false, path: name };
}
