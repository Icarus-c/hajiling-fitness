/**
 * 主题模式：light / dark / system，存独立键（不动数据键 hajiling-fitness-v1）。
 * 解析结果写到 html[data-theme]，styles.css 按此切换变量。
 */
export type ThemeMode = "light" | "dark" | "system";
export type ResolvedTheme = "light" | "dark";

export const THEME_KEY = "hajiling-fitness-theme";

export function isThemeMode(v: unknown): v is ThemeMode {
  return v === "light" || v === "dark" || v === "system";
}

export function loadThemeMode(): ThemeMode {
  try {
    const v = localStorage.getItem(THEME_KEY);
    return isThemeMode(v) ? v : "system";
  } catch {
    return "system";
  }
}

export function saveThemeMode(mode: ThemeMode): void {
  try {
    localStorage.setItem(THEME_KEY, mode);
  } catch {
    /* 隐私模式等写不进去时静默，主题仍在本会话生效 */
  }
}

export function systemPrefersDark(): boolean {
  return (
    typeof window !== "undefined" &&
    typeof window.matchMedia === "function" &&
    window.matchMedia("(prefers-color-scheme: dark)").matches
  );
}

export function resolveTheme(mode: ThemeMode, prefersDark: boolean): ResolvedTheme {
  if (mode === "system") return prefersDark ? "dark" : "light";
  return mode;
}

type ThemeListener = (resolved: ResolvedTheme, mode: ThemeMode) => void;
const listeners = new Set<ThemeListener>();

/**
 * 订阅主题变化（设置页切换、首页小窗切换、system 时系统明暗变化都会广播）。
 * 小窗/设置页的本地 state 必须靠这个与全局同步，否则图标状态会滞后一拍。
 * 返回取消订阅函数。
 */
export function subscribeTheme(listener: ThemeListener): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** 当前实际生效的明暗（以 html[data-theme] 为准，没应用过则按存值解析）。 */
export function currentResolvedTheme(): ResolvedTheme {
  const applied =
    typeof document !== "undefined"
      ? document.documentElement.dataset.theme
      : undefined;
  if (applied === "light" || applied === "dark") return applied;
  return resolveTheme(loadThemeMode(), systemPrefersDark());
}

export function applyTheme(mode: ThemeMode): ResolvedTheme {
  const resolved = resolveTheme(mode, systemPrefersDark());
  if (typeof document !== "undefined") {
    document.documentElement.dataset.theme = resolved;
  }
  for (const listener of listeners) listener(resolved, mode);
  return resolved;
}

/**
 * 启动时调用：先应用存下的模式避免闪烁；system 时监听系统变化实时跟随。
 * 返回当前模式与取消监听函数。
 */
export function initTheme(): { mode: ThemeMode; dispose: () => void } {
  const mode = loadThemeMode();
  applyTheme(mode);
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") {
    return { mode, dispose: () => undefined };
  }
  const mq = window.matchMedia("(prefers-color-scheme: dark)");
  const onChange = () => {
    if (loadThemeMode() === "system") applyTheme("system");
  };
  mq.addEventListener?.("change", onChange);
  return { mode, dispose: () => mq.removeEventListener?.("change", onChange) };
}

/** 设置页切换模式：存 + 应用，返回解析结果。 */
export function setThemeMode(mode: ThemeMode): ResolvedTheme {
  saveThemeMode(mode);
  return applyTheme(mode);
}
