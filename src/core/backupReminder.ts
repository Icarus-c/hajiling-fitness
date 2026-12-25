import type { AppState } from "./types";

/**
 * 备份提醒纯逻辑：距上次导出 >30 天提醒；
 * 从未导出且最早一条记录已 >30 天也提醒。关闭延后 7 天（snooze）。
 * 日期一律 YYYY-MM-DD，按 UTC 整天差算，不受时区/夏令时影响。
 */

export const BACKUP_REMIND_DAYS = 30;
export const BACKUP_SNOOZE_DAYS = 7;

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export function isDateKey(v: unknown): v is string {
  if (typeof v !== "string" || !DATE_RE.test(v)) return false;
  const d = new Date(`${v}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === v;
}

/** b - a 的整天数；坏日期返回 null。 */
export function daysBetween(a: string, b: string): number | null {
  if (!isDateKey(a) || !isDateKey(b)) return null;
  const ms = Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`);
  return Math.round(ms / 86400000);
}

export function addDaysKey(date: string, days: number): string {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/** 账本里最早一条记录的日期（训练/饮食/称重）；没记录返回 null。 */
export function earliestRecordDate(state: AppState): string | null {
  const dates = [
    ...state.sessions.map((s) => s.date),
    ...state.food.map((f) => f.date),
    ...state.weighIns.map((w) => w.date),
  ].filter(isDateKey);
  return dates.length ? dates.sort()[0] : null;
}

export interface BackupReminder {
  show: boolean;
  /** 从未导出过 */
  never: boolean;
  /** 距上次导出（或最早记录）的天数；无数据为 null */
  days: number | null;
}

export function backupReminder(
  state: AppState,
  prefs: { lastBackupExportAt: string; backupSnoozeUntil: string },
  today: string,
): BackupReminder {
  const never = !isDateKey(prefs.lastBackupExportAt);
  const since = never ? earliestRecordDate(state) : prefs.lastBackupExportAt;
  if (!since) return { show: false, never, days: null };
  const days = daysBetween(since, today);
  if (days === null || days <= BACKUP_REMIND_DAYS) {
    return { show: false, never, days };
  }
  if (isDateKey(prefs.backupSnoozeUntil)) {
    const left = daysBetween(today, prefs.backupSnoozeUntil);
    if (left !== null && left > 0) return { show: false, never, days };
  }
  return { show: true, never, days };
}
