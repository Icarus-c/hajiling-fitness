/** 时间格式化：训练总时长 / 休息倒计时共用。 */

/** 秒 → mm:ss；满 1 小时 → h:mm:ss。负数/非有限按 0。 */
export function formatDuration(totalSec: number): string {
  const sec = Number.isFinite(totalSec) ? Math.max(0, Math.floor(totalSec)) : 0;
  const s = sec % 60;
  const m = Math.floor(sec / 60) % 60;
  const h = Math.floor(sec / 3600);
  const ss = String(s).padStart(2, "0");
  if (h > 0) return `${h}:${String(m).padStart(2, "0")}:${ss}`;
  return `${String(m).padStart(2, "0")}:${ss}`;
}

/** 从 startedAt（毫秒时间戳）到 now 已练秒数，不为负。 */
export function elapsedSec(startedAt: number, now: number): number {
  if (!Number.isFinite(startedAt) || !Number.isFinite(now)) return 0;
  return Math.max(0, Math.floor((now - startedAt) / 1000));
}

/** 休息进度 0–1（已休息占比），totalSec<=0 时为 0。 */
export function restProgress(leftSec: number, totalSec: number): number {
  if (!Number.isFinite(leftSec) || !Number.isFinite(totalSec) || totalSec <= 0) return 0;
  return Math.min(1, Math.max(0, 1 - leftSec / totalSec));
}
