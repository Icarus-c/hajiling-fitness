import { useCallback, useEffect, useRef, useState } from "react";
import {
  cancelRestNotification, scheduleRestNotification, vibrateRestDone,
} from "../native/feedback";
import { loadPrefs } from "../core/prefs";
import { speak } from "../native/voice";

export interface TimerState {
  endAt: number;
  leftSec: number;
  totalSec: number;
  /** 休息暂停中：倒计时冻结，岛/App 横幅按钮变「继续」 */
  paused: boolean;
  /** 休息建议小字（如「复合动作 · 建议歇 180 秒」），手动全局模式为 null */
  label: string | null;
}

/** 组间休息计时：倒计时 tick、+15S、暂停/继续、跳过，结束震动+toast。 */
export function useRestTimer(
  toast: (msg: string) => void,
  /** 休息预告文案（简洁播报），入参实际剩余秒；返回 null 则只报秒数。 */
  restCue?: (leftSec: number) => string | null,
) {
  const [timer, setTimer] = useState<TimerState | null>(null);

  const stopTimer = useCallback(() => {
    setTimer(null);
    void cancelRestNotification();
  }, []);

  const startTimer = useCallback((sec: number, label: string | null = null) => {
    setTimer({ endAt: Date.now() + sec * 1000, leftSec: sec, totalSec: sec, paused: false, label });
    void scheduleRestNotification(sec);
  }, []);

  const warnedForRef = useRef(0);
  const timerEndAt = timer?.endAt;
  const timerPaused = timer?.paused;
  useEffect(() => {
    if (!timerEndAt || timerPaused) return;
    const endAt = timerEndAt;
    const int = window.setInterval(() => {
      const left = Math.max(0, Math.round((endAt - Date.now()) / 1000));
      if (left <= 0) {
        window.clearInterval(int);
        setTimer(null);
        void cancelRestNotification(); // 清可能延迟的残留到点通知
        toast("休息结束，开始下一组");
        if (loadPrefs().restSpeech) speak("开始");
        void vibrateRestDone();
      } else {
        if (left <= 10 && warnedForRef.current !== endAt && loadPrefs().restSpeech) {
          warnedForRef.current = endAt;
          // 预告报实际剩余秒：暂停后剩 7 秒继续就报「7秒后」，不写死 10 秒
          // （restCue 文案若仍以「10秒后」开头，这里按实际秒数改写）
          const cue = restCue?.(left);
          speak(cue ? cue.replace(/^10秒后/, `${left}秒后`) : `${left}秒后开始下一组`);
        }
        setTimer((t) => (t ? { ...t, leftSec: left } : t));
      }
    }, 500);
    return () => window.clearInterval(int);
  }, [timerEndAt, timerPaused, toast, restCue]);

  const timerPlus = useCallback(() => {
    setTimer((t) => {
      if (!t) return t;
      if (t.paused) {
        return { ...t, leftSec: t.leftSec + 15, totalSec: t.totalSec + 15 };
      }
      const endAt = t.endAt + 15000;
      void scheduleRestNotification(Math.max(1, Math.round((endAt - Date.now()) / 1000)));
      return { ...t, endAt, leftSec: Math.round((endAt - Date.now()) / 1000), totalSec: t.totalSec + 15 };
    });
  }, []);

  const timerPlusBy = useCallback((sec: number) => {
    setTimer((t) => {
      if (!t) return t;
      if (t.paused) return { ...t, leftSec: t.leftSec + sec, totalSec: t.totalSec + sec };
      const endAt = t.endAt + sec * 1000;
      void scheduleRestNotification(Math.max(1, Math.round((endAt - Date.now()) / 1000)));
      return { ...t, endAt, leftSec: Math.round((endAt - Date.now()) / 1000), totalSec: t.totalSec + sec };
    });
  }, []);

  const timerPauseToggle = useCallback(() => {
    setTimer((t) => {
      if (!t) return t;
      if (t.paused) {
        void scheduleRestNotification(Math.max(1, t.leftSec));
        return { ...t, paused: false, endAt: Date.now() + t.leftSec * 1000 };
      }
      void cancelRestNotification();
      return {
        ...t, paused: true,
        leftSec: Math.max(0, Math.round((t.endAt - Date.now()) / 1000)),
      };
    });
  }, []);

  return { timer, startTimer, stopTimer, timerPlus, timerPlusBy, timerPauseToggle };
}
