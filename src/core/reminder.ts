import { ymd } from "./format";
import type { AppState } from "./types";
import { nextRoutineForState } from "./p2";

/**
 * 训练日提醒排期（纯逻辑）：按 routines 的 weekday 在未来若干天
 * 排具体时刻的一次性本地通知，不用每周重复——这样「今天已练」
 * 能精确跳过，计划改了重排也干净。App 启动/计划或记录变化时
 * 由 native/feedback 同步到系统，关开关即全部取消。
 */

export interface WorkoutReminderPlan {
  /** 本地通知 id（固定区间，取消时整段清） */
  id: number;
  /** 触发时刻 */
  at: Date;
  title: string;
  body: string;
}

export const REMINDER_ID_BASE = 2000;
export const REMINDER_ID_COUNT = 64;
export const REMINDER_HORIZON_DAYS = 21;

/** "17:00" -> {hour, minute}；坏格式回退 17:00。 */
export function parseReminderTime(v: string): { hour: number; minute: number } {
  const m = /^([01]?\d|2[0-3]):([0-5]\d)$/.exec(v.trim());
  if (!m) return { hour: 17, minute: 0 };
  return { hour: Number(m[1]), minute: Number(m[2]) };
}

export function isReminderTime(v: unknown): v is string {
  return typeof v === "string" && /^([01]?\d|2[0-3]):[0-5]\d$/.test(v.trim());
}

/** 周一=1 … 周日=7（与 Routine.weekday 同口径）。 */
export function weekdayOf(date: Date): number {
  return ((date.getDay() + 6) % 7) + 1;
}

/**
 * 算未来 horizonDays 天的提醒：
 * - 只排计划训练日（routines.weekday 命中），同日多计划合并一条
 * - 触发时刻已过不排（今天的提醒时间过了就不补发）
 * - 当天已有训练记录、或正在训练中，跳过当天
 */
export function planWorkoutReminders(
  state: Pick<AppState, "routines" | "sessions" | "active"> & { settings?: AppState["settings"] },
  time: string,
  now: Date,
  horizonDays: number = REMINDER_HORIZON_DAYS,
): WorkoutReminderPlan[] {
  if (!state.routines.length) return [];
  const { hour, minute } = parseReminderTime(time);
  const trainedDates = new Set(state.sessions.map((s) => s.date));
  if (state.active) trainedDates.add(state.active.date);
  const plans: WorkoutReminderPlan[] = [];
  if (state.settings?.planMode === "rotation") {
    // 轮换制不绑星期：练一休一隔天提醒。先找第一个可提醒的锚点日
    // （今天已练→后天起；今天没练但提醒时刻已过→明天起，不跳过明天），
    // 再从锚点起固定隔天排；锚点后某天已有记录只跳该次、不挪后续节奏。
    let cursor = { routines: state.routines, sessions: state.sessions, settings: state.settings! };
    const startOffset = trainedDates.has(ymd(now)) ? 2 : 0;
    let anchor: number | null = null;
    for (let o = startOffset; o < horizonDays; o++) {
      const day = new Date(now.getFullYear(), now.getMonth(), now.getDate() + o);
      if (trainedDates.has(ymd(day))) continue;
      const at = new Date(day.getFullYear(), day.getMonth(), day.getDate(), hour, minute, 0, 0);
      if (at.getTime() <= now.getTime()) continue;
      anchor = o;
      break;
    }
    if (anchor === null) return plans;
    for (let o = anchor; o < horizonDays && plans.length < REMINDER_ID_COUNT; o += 2) {
      const day = new Date(now.getFullYear(), now.getMonth(), now.getDate() + o);
      if (trainedDates.has(ymd(day))) continue;
      const at = new Date(day.getFullYear(), day.getMonth(), day.getDate(), hour, minute, 0, 0);
      if (at.getTime() <= now.getTime()) continue;
      const next = nextRoutineForState(cursor, day);
      if (!next) break;
      plans.push({
        id: REMINDER_ID_BASE + plans.length, at,
        title: "轮到这一练",
        body: `${next.name}，吃够蛋白再去，去了就赢一半。`,
      });
      cursor = {
        ...cursor,
        sessions: [...cursor.sessions, {
          id: -plans.length, date: ymd(day), name: next.name,
          routineId: next.id, entries: [],
        }],
      };
    }
    return plans;
  }
  for (let offset = 0; offset < horizonDays && plans.length < REMINDER_ID_COUNT; offset++) {
    const day = new Date(now.getFullYear(), now.getMonth(), now.getDate() + offset);
    const names = state.routines
      .filter((r) => r.weekday === weekdayOf(day))
      .map((r) => r.name);
    if (!names.length) continue;
    if (trainedDates.has(ymd(day))) continue;
    const at = new Date(day.getFullYear(), day.getMonth(), day.getDate(), hour, minute, 0, 0);
    if (at.getTime() <= now.getTime()) continue;
    plans.push({
      id: REMINDER_ID_BASE + plans.length,
      at,
      title: "今天练这个",
      body: `${names.join("、")}，吃够蛋白再去，去了就赢一半。`,
    });
  }
  return plans;
}
