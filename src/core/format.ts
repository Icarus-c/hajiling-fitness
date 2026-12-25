/** 日期/时间格式化统一入口（本地时区）。此前 8 处各写一遍 padStart 拼接，收口到这里。 */

/** 两位补零：3 -> "03"，12 -> "12"。 */
export function pad2(n: number): string {
  return String(n).padStart(2, "0");
}

/** 本地日期 yyyy-mm-dd。 */
export function ymd(date: Date): string {
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`;
}

/** 本地年月 yyyy-mm（按月过滤的前缀）。 */
export function ym(date: Date): string {
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}`;
}
