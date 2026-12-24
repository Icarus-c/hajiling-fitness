import { Capacitor } from "@capacitor/core";
import { Haptics, ImpactStyle } from "@capacitor/haptics";
import { LocalNotifications } from "@capacitor/local-notifications";

/**
 * 原生能力封装：App 内走 Capacitor 插件，Web 自动降级。
 * - 震动：原生 Haptics；Web 用 navigator.vibrate（不支持就静默）。
 * - 休息到点通知：原生 LocalNotifications 定时通知，锁屏/切后台也响；
 *   Web 无此能力，靠页面内计时器 + 震动兜底。
 */

const isNative = () => Capacitor.isNativePlatform();

export async function vibrateTap(): Promise<void> {
  if (isNative()) {
    try { await Haptics.impact({ style: ImpactStyle.Light }); } catch { /* 静默 */ }
  } else if (navigator.vibrate) {
    navigator.vibrate(30);
  }
}

export async function vibrateRestDone(): Promise<void> {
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

/** 休息计时开始时排一条到点通知（原生才有效，Web 直接返回）。 */
export async function scheduleRestNotification(seconds: number): Promise<void> {
  if (!isNative()) return;
  if (!(await ensureNotificationPermission())) return;
  try {
    await LocalNotifications.cancel({ notifications: [{ id: REST_NOTIFICATION_ID }] });
    await LocalNotifications.schedule({
      notifications: [{
        id: REST_NOTIFICATION_ID,
        title: "休息结束，下一组",
        body: "组间休息到点了，接着练。",
        schedule: { at: new Date(Date.now() + seconds * 1000) },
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
