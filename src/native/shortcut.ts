import { Capacitor, registerPlugin } from "@capacitor/core";
import { parseShortcutTarget, type ShortcutTarget } from "../core/shortcut";

/**
 * 桌面长按快捷方式桥。
 * 原生 ShortcutPlugin（Java，apply 脚本注入）在冷启动 load 与热启动
 * onNewIntent 时把点击目标暂存；JS 在启动/回前台/收到事件时
 * consumeShortcutTarget() 取走（原生取走即清，同一点击只跳一次）。
 * Web / 非原生环境全部 no-op。
 */

interface ShortcutPlugin {
  /** 取走暂存目标并清空；无目标时 target 为 null */
  consume(): Promise<{ target: string | null }>;
  addListener(
    eventName: "shortcut",
    listener: (data: { target?: string }) => void,
  ): Promise<{ remove: () => Promise<void> }>;
}

const Shortcut = registerPlugin<ShortcutPlugin>("Shortcut");

const isNative = () => Capacitor.isNativePlatform();

let consuming = false;

/**
 * 消费一次暂存目标。并发调用（事件+回前台同时触发）只跑一个，
 * 其余返回 null；原生侧取走即清，不会重复跳转。
 */
export async function consumeShortcutTarget(): Promise<ShortcutTarget | null> {
  if (!isNative() || consuming) return null;
  consuming = true;
  try {
    const result = await Shortcut.consume();
    return parseShortcutTarget(result);
  } catch {
    return null; // 旧包无此插件：静默，不挡正常启动
  } finally {
    consuming = false;
  }
}

/** 热启动点击事件（进程活着时即时触发消费）。返回取消订阅函数。 */
export function onShortcut(callback: () => void): () => void {
  if (!isNative()) return () => {};
  let removed = false;
  let handle: { remove: () => Promise<void> } | null = null;
  Shortcut.addListener("shortcut", () => callback())
    .then((h) => {
      if (removed) void h.remove();
      else handle = h;
    })
    .catch(() => { /* 旧包无事件：靠启动/回前台消费兜底 */ });
  return () => {
    removed = true;
    if (handle) void handle.remove();
  };
}
