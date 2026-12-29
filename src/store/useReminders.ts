import { useCallback, useEffect, useRef, type RefObject } from "react";
import { planWorkoutReminders } from "../core/reminder";
import { loadPrefs } from "../core/prefs";
import type { AppState } from "../core/types";
import { syncWorkoutReminders } from "../native/feedback";

/**
 * 训练日提醒：开关开时按计划 weekday 排未来 21 天本地通知
 * （今天已练/进行中跳过）；计划、记录、进行中状态变化自动重排；
 * 关开关整段取消。签名去重，避免改重量等无关状态变化反复排期。
 */
export function useReminders(state: AppState, stateRef: RefObject<AppState>) {
  const reminderSigRef = useRef<string>("");

  const syncReminders = useCallback(async (): Promise<{ ok: boolean; message: string }> => {
    const prefs = loadPrefs();
    const plans = prefs.workoutReminder
      ? planWorkoutReminders(stateRef.current, prefs.workoutReminderTime, new Date())
      : [];
    const sig = JSON.stringify([
      prefs.workoutReminder, prefs.workoutReminderTime,
      plans.map((x) => [x.id, x.at.getTime(), x.body]),
    ]);
    const r = await syncWorkoutReminders(plans, prefs.workoutReminder);
    // 失败不写签名：否则自动 effect 以为已排好，永远不再重试
    if (!r.ok) return { ok: false, message: r.message };
    reminderSigRef.current = sig;
    return {
      ok: true,
      message: prefs.workoutReminder
        ? plans.length
          ? `训练日 ${prefs.workoutReminderTime} 提醒，已排 ${plans.length} 次`
          : "提醒已开，选好计划后按训练日提醒"
        : "训练日提醒已关",
    };
  }, [stateRef]);

  // 只依赖排期相关字段：打卡改重量等无关变化不重算 21 天排期
  const activeKey = state.active ? `${state.active.date}:${state.active.startedAt}` : "";
  const { routines, sessions, settings } = state;
  useEffect(() => {
    const prefs = loadPrefs();
    const plans = prefs.workoutReminder
      ? planWorkoutReminders(
        { routines, sessions, settings, active: stateRef.current.active },
        prefs.workoutReminderTime, new Date(),
      )
      : [];
    const sig = JSON.stringify([
      prefs.workoutReminder, prefs.workoutReminderTime,
      plans.map((x) => [x.id, x.at.getTime(), x.body]),
    ]);
    if (sig === reminderSigRef.current) return;
    void syncWorkoutReminders(plans, prefs.workoutReminder).then((r) => {
      if (r.ok) reminderSigRef.current = sig;
    });
  }, [routines, sessions, settings, activeKey, stateRef]);

  return { syncReminders };
}
