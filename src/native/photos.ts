/**
 * 进度照片文件层：Capacitor Filesystem 存 App 数据目录（Directory.Data），
 * 状态/备份里只留相对路径元数据，绝不把 base64 写进 localStorage。
 * 显示时读文件转 data URL 只进内存。删除元数据时同步删文件。
 *
 * 网页预览降级：Filesystem 的 Web 实现落浏览器 IndexedDB，功能可用，
 * 但清浏览器数据即丢、也不随备份走——界面文案明示，正式记录在手机 App 里拍。
 */
import { Capacitor } from "@capacitor/core";
import { Directory, Filesystem } from "@capacitor/filesystem";
import { PHOTO_DIR, photoPath, photoTrashPath } from "../core/photos";
import { isStrictPhotoPath } from "../core/backup";
import { todayStr } from "../core/seed";
import type { ProgressPhoto } from "../core/types";

export function photosOnNative(): boolean {
  return Capacitor.isNativePlatform();
}

/** 选图压缩：最长边 1600、JPEG 0.85，返回 base64（不带前缀）。 */
async function fileToPhotoBase64(file: File): Promise<string> {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const i = new Image();
      i.onload = () => resolve(i);
      i.onerror = () => reject(new Error("这张图读不出来，换一张试试"));
      i.src = url;
    });
    const scale = Math.min(1, 1600 / Math.max(img.naturalWidth, img.naturalHeight));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(img.naturalWidth * scale));
    canvas.height = Math.max(1, Math.round(img.naturalHeight * scale));
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("这张图处理不了，换一张试试");
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL("image/jpeg", 0.85).split(",")[1] ?? "";
  } finally {
    URL.revokeObjectURL(url);
  }
}

/** 保存一张进度照片到数据目录，返回元数据（调用方写入状态）。 */
export async function saveProgressPhoto(file: File): Promise<ProgressPhoto> {
  const data = await fileToPhotoBase64(file);
  if (!data) throw new Error("这张图处理不了，换一张试试");
  let id = Date.now();
  // 同毫秒连拍防覆盖：文件已存在就递增 id
  for (;;) {
    try {
      await Filesystem.stat({ path: photoPath(id), directory: Directory.Data });
      id += 1;
    } catch {
      break; // 不存在，可用
    }
  }
  await Filesystem.writeFile({
    path: photoPath(id),
    data,
    directory: Directory.Data,
    recursive: true,
  });
  return { id, date: todayStr(), path: photoPath(id) };
}

/** 读照片为 data URL（仅内存显示）；文件不在本机返回 null。路径不严格合法直接拒（P1-01）。 */
export async function loadProgressPhotoUrl(path: string): Promise<string | null> {
  if (!isStrictPhotoPath(path)) return null;
  try {
    const res = await Filesystem.readFile({ path, directory: Directory.Data });
    const data = typeof res.data === "string" ? res.data : "";
    return data ? `data:image/jpeg;base64,${data}` : null;
  } catch {
    return null;
  }
}

/** 删照片文件；文件本就不在也算成功（元数据照删）。路径不严格合法不动文件（P1-01）。 */
export async function deleteProgressPhotoFile(path: string): Promise<void> {
  if (!isStrictPhotoPath(path)) return;
  try {
    await Filesystem.deleteFile({ path, directory: Directory.Data });
  } catch { /* 已不在本机，忽略 */ }
}

export { PHOTO_DIR };

async function fileExists(path: string): Promise<boolean> {
  try {
    await Filesystem.stat({ path, directory: Directory.Data });
    return true;
  } catch {
    return false;
  }
}

/**
 * 重置账本时把照片移进隔离区（不删）：快照里还有元数据，
 * 恢复快照时 restoreProgressPhotoFile 移回原位，照片才恢复得了。
 * 返回是否已确保在隔离区（移成功/本来就在隔离区）；文件两边都没有、
 * 路径不合法或移动失败返回 false，调用方据此提示（P2-14）。
 */
export async function trashProgressPhotoFile(path: string): Promise<boolean> {
  if (!isStrictPhotoPath(path)) return false;
  const trash = photoTrashPath(path);
  if (!(await fileExists(path))) return fileExists(trash);
  try {
    await Filesystem.rename({
      from: path, to: trash,
      directory: Directory.Data, toDirectory: Directory.Data,
    });
    return true;
  } catch {
    return false;
  }
}

/**
 * 快照恢复时把隔离区照片移回原位；原位已有文件则不动。
 * 返回原位是否已有照片（本来就在/移回成功）；隔离区也没有或
 * 移动失败返回 false，调用方据此提示哪几张没恢复（P2-14）。
 */
export async function restoreProgressPhotoFile(path: string): Promise<boolean> {
  if (!isStrictPhotoPath(path)) return false;
  if (await fileExists(path)) return true;
  try {
    await Filesystem.rename({
      from: photoTrashPath(path), to: path,
      directory: Directory.Data, toDirectory: Directory.Data,
    });
    return true;
  } catch {
    return false;
  }
}
