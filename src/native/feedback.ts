import { Capacitor } from "@capacitor/core";
import { Haptics, ImpactStyle } from "@capacitor/haptics";
import { LocalNotifications } from "@capacitor/local-notifications";
import { loadPrefs } from "../core/prefs";
import {
  REMINDER_ID_BASE, REMINDER_ID_COUNT, type WorkoutReminderPlan,
} from "../core/reminder";

/**
 * 原生能力封装：App 内走 Capacitor 插件，Web 自动降级。
 * - 震动：原生 Haptics；Web 用 navigator.vibrate（不支持就静默）。
 * - 休息到点通知：原生 LocalNotifications 定时通知，锁屏/切后台也响；
 *   Web 无此能力，靠页面内计时器 + 震动兜底。
 */

const isNative = () => Capacitor.isNativePlatform();

export async function vibrateTap(): Promise<void> {
  if (!loadPrefs().vibration) return;
  if (isNative()) {
    try { await Haptics.impact({ style: ImpactStyle.Light }); } catch { /* 静默 */ }
  } else if (navigator.vibrate) {
    navigator.vibrate(30);
  }
}

export async function vibrateRestDone(): Promise<void> {
  if (!loadPrefs().vibration) return;
  if (isNative()) {
    try {
      await Haptics.impact({ style: ImpactStyle.Heavy });
      setTimeout(() => { void Haptics.impact({ style: ImpactStyle.Heavy }); }, 250);
      setTimeout(() => { void Haptics.impact({ style: ImpactStyle.Heavy }); }, 500);
    } catch { /* 静默 */ }
  } else if (navigator.vibrate) {
    navigator.vibrate([200, 100, 200, 100, 400]);
  }
}

const REST_NOTIFICATION_ID = 1001;
let permissionAsked = false;

async function ensureNotificationPermission(): Promise<boolean> {
  if (!isNative()) return false;
  try {
    let perm = await LocalNotifications.checkPermissions();
    if (perm.display !== "granted" && !permissionAsked) {
      permissionAsked = true;
      perm = await LocalNotifications.requestPermissions();
    }
    return perm.display === "granted";
  } catch {
    return false;
  }
}

const REST_CHANNEL_ID = "rest_timer";

/**
 * 休息计时开始时排一条到点通知（原生才有效，Web 直接返回）。
 * 专属高优先级渠道（锁屏横幅+声音）+ allowWhileIdle（Doze 省电下
 * 也准点唤醒），否则锁屏休息听不到「休息结束」。
 */
export async function scheduleRestNotification(seconds: number): Promise<void> {
  if (!isNative()) return;
  if (!(await ensureNotificationPermission())) return;
  try {
    try {
      await LocalNotifications.createChannel({
        id: REST_CHANNEL_ID,
        name: "组间休息提醒",
        description: "组间休息倒计时结束提醒",
        importance: 4,
        visibility: 1,
        vibration: loadPrefs().vibration,
      });
    } catch { /* 渠道建不了就走默认渠道，不挡排期 */ }
    await LocalNotifications.cancel({ notifications: [{ id: REST_NOTIFICATION_ID }] });
    await LocalNotifications.schedule({
      notifications: [{
        id: REST_NOTIFICATION_ID,
        title: "休息结束，下一组",
        body: "组间休息到点了，接着练。",
        channelId: REST_CHANNEL_ID,
        sound: "default",
        schedule: {
          at: new Date(Date.now() + seconds * 1000),
          allowWhileIdle: true,
        },
      }],
    });
  } catch { /* 静默：页面计时器仍在 */ }
}

export async function cancelRestNotification(): Promise<void> {
  if (!isNative()) return;
  try {
    await LocalNotifications.cancel({ notifications: [{ id: REST_NOTIFICATION_ID }] });
  } catch { /* 静默 */ }
}

export type ReminderSyncResult =
  | { ok: true; scheduled: number }
  | { ok: false; reason: "web" | "permission" | "error"; message: string };

const REMINDER_CHANNEL_ID = "workout_reminder";

async function cancelWorkoutReminders(): Promise<void> {
  await LocalNotifications.cancel({
    notifications: Array.from(
      { length: REMINDER_ID_COUNT },
      (_, i) => ({ id: REMINDER_ID_BASE + i }),
    ),
  });
}

/**
 * 同步训练日提醒到系统：先整段取消旧的，再按计划排新的。
 * 关开关（plans 传空且 enabled=false）只取消。Web 无本地通知，
 * 明确返回 web，设置页据此提示，不假装已排。
 */
export async function syncWorkoutReminders(
  plans: WorkoutReminderPlan[],
  enabled: boolean,
): Promise<ReminderSyncResult> {
  if (!isNative()) {
    return { ok: false, reason: "web", message: "网页预览没有本地通知，装到手机上才提醒" };
  }
  try {
    if (!enabled) {
      await cancelWorkoutReminders();
      return { ok: true, scheduled: 0 };
    }
    if (!(await ensureNotificationPermission())) {
      return { ok: false, reason: "permission", message: "系统通知没开，去系统设置里允许「二十斤」通知" };
    }
    await cancelWorkoutReminders();
    if (!plans.length) return { ok: true, scheduled: 0 };
    try {
      await LocalNotifications.createChannel({
        id: REMINDER_CHANNEL_ID,
        name: "训练日提醒",
        description: "按训练计划在训练日提醒开练",
        importance: 4,
        visibility: 1,
      });
    } catch { /* 渠道建不了就走默认渠道，不挡排期 */ }
    await LocalNotifications.schedule({
      notifications: plans.map((p) => ({
        id: p.id,
        title: p.title,
        body: p.body,
        channelId: REMINDER_CHANNEL_ID,
        schedule: { at: p.at },
      })),
    });
    return { ok: true, scheduled: plans.length };
  } catch (e) {
    return {
      ok: false, reason: "error",
      message: e instanceof Error ? e.message : "提醒排期失败",
    };
  }
}

/**
 * 训练时屏幕常亮：navigator.wakeLock（Web 与 Capacitor WebView 均可尝试），
 * 不支持或申请失败静默降级。页面切后台时系统会自动释放，回到前台需重新申请，
 * 这里监听 visibilitychange 在仍处于训练中时补申请。
 */
interface WakeLockSentinelLike {
  released: boolean;
  release: () => Promise<void>;
  addEventListener?: (type: string, cb: () => void) => void;
}

let wakeSentinel: WakeLockSentinelLike | null = null;
let wakeWanted = false;

async function requestWakeLock(): Promise<void> {
  try {
    const wl = (navigator as Navigator & {
      wakeLock?: { request: (type: "screen") => Promise<WakeLockSentinelLike> };
    }).wakeLock;
    if (!wl) return;
    wakeSentinel = await wl.request("screen");
    wakeSentinel.addEventListener?.("release", () => { wakeSentinel = null; });
  } catch {
    wakeSentinel = null; /* 静默降级：照常息屏 */
  }
}

function onVisibilityForWake(): void {
  if (wakeWanted && document.visibilityState === "visible" && !wakeSentinel) {
    void requestWakeLock();
  }
}

export function acquireKeepAwake(): void {
  wakeWanted = true;
  document.addEventListener("visibilitychange", onVisibilityForWake);
  void requestWakeLock();
}

export function releaseKeepAwake(): void {
  wakeWanted = false;
  document.removeEventListener("visibilitychange", onVisibilityForWake);
  const s = wakeSentinel;
  wakeSentinel = null;
  if (s && !s.released) void s.release().catch(() => { /* 静默 */ });
}
