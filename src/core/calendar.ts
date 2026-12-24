import { dateKey } from "./seed";

export interface MonthCell {
  key: string;
  day: number;
  inMonth: boolean;
  weekday: number; // 周一=1 … 周日=7
  planned: boolean; // 计划训练日
  done: boolean; // 已练
  today: boolean;
}

/**
 * 生成某月月历格子（周一为一周首日），前后补齐非本月日期凑满整周。
 * trainWeekdays：计划训练的星期（周一=1）；doneDates：已练日期 yyyy-mm-dd 集合。
 */
export function monthCells(
  year: number,
  month: number, // 0-11
  trainWeekdays: ReadonlySet<number>,
  doneDates: ReadonlySet<string>,
  today: Date = new Date(),
): MonthCell[] {
  const first = new Date(year, month, 1);
  const lead = (first.getDay() + 6) % 7; // 1 号之前补几天
  const daysInMonth = new Date(year, month + 1, 0).getDate();
  const total = Math.ceil((lead + daysInMonth) / 7) * 7;
  const todayKey = dateKey(today);
  return Array.from({ length: total }, (_, i) => {
    const d = new Date(year, month, 1 - lead + i);
    const key = dateKey(d);
    const weekday = ((d.getDay() + 6) % 7) + 1;
    return {
      key,
      day: d.getDate(),
      inMonth: d.getMonth() === month,
      weekday,
      planned: trainWeekdays.has(weekday),
      done: doneDates.has(key),
      today: key === todayKey,
    };
  });
}

/** 本月计划训练天数（只数本月格子）。 */
export function plannedInMonth(cells: MonthCell[]): number {
  return cells.filter((c) => c.inMonth && c.planned).length;
}
