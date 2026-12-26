import type { ProgressPhoto } from "./types";

/**
 * 进度照片纯逻辑：路径生成、排序、对比选片。
 * 文件本体在 App 数据目录（native/photos.ts），状态只存元数据。
 */

export const PHOTO_DIR = "progress-photos";
/** 重置隔离区：照片先移这里，快照恢复时移回，不直接删（删了快照就恢复不了）。 */
export const PHOTO_TRASH_DIR = "progress-photos-trash";

/** 照片路径对应的隔离区路径（只换目录，文件名不变）。 */
export function photoTrashPath(path: string): string {
  return `${PHOTO_TRASH_DIR}/${path.split("/").pop() ?? path}`;
}

/** 新照片相对路径（id 即时间戳，同毫秒冲突由调用方递增）。 */
export function photoPath(id: number): string {
  return `${PHOTO_DIR}/${id}.jpg`;
}

/** 按日期新→旧（同日按 id 新→旧）排序，不改原数组。 */
export function sortPhotos(photos: ProgressPhoto[]): ProgressPhoto[] {
  return photos.slice().sort(
    (a, b) => b.date.localeCompare(a.date) || b.id - a.id,
  );
}

export interface ComparePair {
  /** 较早一张（左/底层） */
  before: ProgressPhoto;
  /** 较新一张（右/滑杆层） */
  after: ProgressPhoto;
}

/**
 * 由选中的 id 列表（最多 2 个）组对比对：按日期定 before/after，
 * 不足两张或 id 已失效返回 null。
 */
export function comparePair(
  photos: ProgressPhoto[], selectedIds: number[],
): ComparePair | null {
  const picked = selectedIds
    .map((id) => photos.find((p) => p.id === id))
    .filter((p): p is ProgressPhoto => !!p);
  if (picked.length < 2) return null;
  const [a, b] = picked.slice(0, 2)
    .sort((x, y) => x.date.localeCompare(y.date) || x.id - y.id);
  return { before: a, after: b };
}

/** 点选切换：已选则取消，未选则加入（满 2 个时顶掉最早选的）。 */
export function togglePhotoSelection(selectedIds: number[], id: number): number[] {
  if (selectedIds.includes(id)) return selectedIds.filter((x) => x !== id);
  return [...selectedIds.slice(-1), id];
}

/** 两张照片间隔天数（文案用）。 */
export function photoGapDays(pair: ComparePair): number {
  const ms = new Date(`${pair.after.date}T00:00:00`).getTime()
    - new Date(`${pair.before.date}T00:00:00`).getTime();
  return Math.max(0, Math.round(ms / 86_400_000));
}
