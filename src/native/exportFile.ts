/**
 * 导出文件落盘：原生端写系统 Documents 并 stat 回读确认大小，
 * 成功才算「已导出」；写不进（如无权限）回退浏览器下载并明确标记
 * 未确认，调用方不许据此清备份提醒或报喜。网页预览同理未确认。
 */
import { Capacitor } from "@capacitor/core";
import { Directory, Encoding, Filesystem } from "@capacitor/filesystem";

export interface ExportResult {
  /** 文件确实写到 Documents 且回读大小吻合 */
  confirmed: boolean;
  /** confirmed 时的落盘路径；未确认时为触发的下载文件名 */
  path: string;
}

function browserDownload(name: string, text: string): void {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([text], { type: "application/json" }));
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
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
      // Documents 写不进：退回下载触发，但不假装已落盘
      browserDownload(name, text);
      return { confirmed: false, path: name };
    }
  }
  browserDownload(name, text);
  return { confirmed: false, path: name };
}
