/**
 * 桌面长按快捷方式（App Shortcuts）目标解析（纯函数，可单测）。
 * 原生 ShortcutPlugin 把点击 intent 的目标暂存，JS 启动/回前台/收到
 * 事件时消费一次（消费即清，防重复跳转）。这里只负责把各种形态的
 * 输入（deep link / 裸目标名 / 插件返回对象）归一成四种目标。
 */

export type ShortcutTarget = "train" | "weight" | "food" | "stats";

/** 目标 → 落点：页面 + 是否顺带打开对应弹层。 */
export interface ShortcutRoute {
  page: "train" | "home" | "food" | "stats";
  sheet: "weight" | "food" | null;
}

const ALIASES: Record<string, ShortcutTarget> = {
  train: "train",
  workout: "train",
  start: "train",
  weight: "weight",
  weigh: "weight",
  weighin: "weight",
  food: "food",
  meal: "food",
  eat: "food",
  stats: "stats",
  statistics: "stats",
  analysis: "stats",
};

function fromToken(token: string): ShortcutTarget | null {
  const key = token.trim().toLowerCase().replace(/[-_]/g, "");
  return ALIASES[key] ?? null;
}

/**
 * 解析快捷方式目标。接受：
 * - deep link：ershijin://train、ershijin://shortcut/weight?from=launcher
 * - 裸目标名/别名：train、meal、analysis（大小写不敏感）
 * - 插件返回对象：{ target: "food" } / { url: "ershijin://stats" }
 * 认不出返回 null（普通启动、坏数据都不跳转）。
 */
export function parseShortcutTarget(input: unknown): ShortcutTarget | null {
  if (input && typeof input === "object") {
    const obj = input as Record<string, unknown>;
    return parseShortcutTarget(obj.target) ?? parseShortcutTarget(obj.url);
  }
  if (typeof input !== "string") return null;
  const raw = input.trim();
  if (!raw) return null;

  const direct = fromToken(raw);
  if (direct) return direct;

  // deep link：取 host + path 段逐个试（ershijin://shortcut/train 也认）
  const match = raw.match(/^ershijin:\/\/(.+)$/i);
  if (!match) return null;
  const segments = match[1].split(/[/?#]/).filter(Boolean);
  for (const seg of segments) {
    const found = fromToken(decodeURIComponent(seg));
    if (found) return found;
  }
  return null;
}

/** 目标落点：训练→训练页（有进行中自然继续）；记体重→首页+弹层；
 *  记一餐→饮食页+弹层；统计→数据分析页。 */
export function shortcutRoute(target: ShortcutTarget): ShortcutRoute {
  switch (target) {
    case "train":
      return { page: "train", sheet: null };
    case "weight":
      return { page: "home", sheet: "weight" };
    case "food":
      return { page: "food", sheet: "food" };
    case "stats":
      return { page: "stats", sheet: null };
  }
}
