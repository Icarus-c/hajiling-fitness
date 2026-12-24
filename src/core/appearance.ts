/**
 * 外观属性应用：简洁模式 / 节日主题写到 <html> 的 data 属性，
 * styles.css 按 html[data-simple] / html[data-festival] 覆盖变量。
 * 简洁模式开启时只有过年（春节组主题）才换装，其他节日不换。
 */

import { festivalThemeOf, type FestivalTheme } from "./festival";
import { loadPrefs, type Prefs } from "./prefs";

/**
 * 按偏好与日期应用外观属性，返回当前生效的节日主题（无则 null）。
 * 启动、设置开关变化、跨天时调用。
 */
export function applyAppearance(
  prefs: Prefs = loadPrefs(),
  date: Date = new Date(),
): FestivalTheme | null {
  const root = document.documentElement;
  if (prefs.simpleMode) root.dataset.simple = "1";
  else delete root.dataset.simple;

  const found = festivalThemeOf(date);
  const theme =
    found && (!prefs.simpleMode || found.themeId === "spring") ? found : null;
  if (theme) root.dataset.festival = theme.themeId;
  else delete root.dataset.festival;
  return theme;
}
