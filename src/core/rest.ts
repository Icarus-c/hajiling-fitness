import { catalogByName, type MovementPattern } from "./exercises";

/**
 * 组间休息时长按动作自动设置：
 * - 大复合（深蹲/髋铰链/腿举）180 秒：负荷大、神经疲劳高，歇够保下一组次数
 * - 一般复合（推/拉/下拉/推举/引体/双杠/臀推/俯卧撑/负重行走）150 秒
 * - 孤立（侧平举/弯举/下压/飞鸟/腿弯举等单关节）90 秒
 * - 判定不了的动作：用用户全局设置（fallback）
 * 判定顺序：动作库模式标注 → 名称关键词（孤立词优先，防「直臂下压」误判下拉类）。
 */

export type RestKind = "compound" | "isolation" | "fallback";

export interface RestAdvice {
  seconds: number;
  kind: RestKind;
  /** 横幅小字，如「复合动作 · 建议歇 180 秒」 */
  label: string;
}

const HEAVY_PATTERNS: ReadonlySet<MovementPattern> = new Set([
  "squat", "hinge", "legpress", "cossack",
]);

const COMPOUND_PATTERNS: ReadonlySet<MovementPattern> = new Set([
  "press", "row", "pulldown", "overhead", "pushup", "pullup", "dip",
  "hipthrust", "carry", "seatedrow", "chestrow", "benchdip",
]);

const ISOLATION_KEYWORDS = [
  "侧平举", "前平举", "弯举", "下压", "飞鸟", "夹胸", "腿弯举", "腿屈伸",
  "提踵", "卷腹", "耸肩", "面拉", "后踢", "外展", "内收", "臂屈伸",
  "举腿", "平板支撑", "死虫", "山羊挺身", "臀桥",
];

const HEAVY_KEYWORDS = ["深蹲", "硬拉", "腿举", "箭步蹲", "分腿蹲", "保加利亚蹲"];

const COMPOUND_KEYWORDS = [
  "卧推", "划船", "推举", "下拉", "引体", "臀推", "推胸", "推肩",
  "双杠", "俯卧撑", "农夫行走", "实力举", "借力推",
];

function saneFallback(fallback: number): number {
  return Number.isFinite(fallback) && fallback > 0 ? Math.round(fallback) : 150;
}

/** 库内模式与休息分类不一致的个例（直臂下压动画模式归下拉类，实际是背阔孤立）。 */
const ISOLATION_OVERRIDES: ReadonlySet<string> = new Set(["直臂下压"]);

function classify(name: string): { kind: RestKind; heavy: boolean } {
  const n = (name ?? "").trim();
  if (!n) return { kind: "fallback", heavy: false };
  if (ISOLATION_OVERRIDES.has(n)) return { kind: "isolation", heavy: false };
  const cat = catalogByName(n);
  if (cat) {
    if (HEAVY_PATTERNS.has(cat.pattern)) return { kind: "compound", heavy: true };
    if (COMPOUND_PATTERNS.has(cat.pattern)) return { kind: "compound", heavy: false };
    return { kind: "isolation", heavy: false };
  }
  if (ISOLATION_KEYWORDS.some((k) => n.includes(k))) {
    return { kind: "isolation", heavy: false };
  }
  if (HEAVY_KEYWORDS.some((k) => n.includes(k))) {
    return { kind: "compound", heavy: true };
  }
  if (COMPOUND_KEYWORDS.some((k) => n.includes(k))) {
    return { kind: "compound", heavy: false };
  }
  return { kind: "fallback", heavy: false };
}

/** 本动作的建议休息（秒数 + 类型 + 横幅文案）。 */
export function restAdviceForExercise(name: string, fallback: number): RestAdvice {
  const fb = saneFallback(fallback);
  const { kind, heavy } = classify(name);
  if (kind === "compound") {
    const seconds = heavy ? 180 : 150;
    return { seconds, kind, label: `复合动作 · 建议歇 ${seconds} 秒` };
  }
  if (kind === "isolation") {
    return { seconds: 90, kind, label: "孤立动作 · 建议歇 90 秒" };
  }
  return { seconds: fb, kind, label: `按全局设置歇 ${fb} 秒` };
}

/** 本动作休息秒数：复合 150–180、孤立 90、未知用全局 fallback。 */
export function restSecondsForExercise(name: string, fallback: number): number {
  return restAdviceForExercise(name, fallback).seconds;
}

/**
 * 实际启动计时用的秒数：自动开走建议值，关走全局秒数。
 * label 供休息横幅小字；关闭自动时为 null（不显示建议）。
 */
export function resolveRest(
  name: string,
  fallback: number,
  auto: boolean,
): { seconds: number; label: string | null } {
  if (!auto) return { seconds: saneFallback(fallback), label: null };
  const advice = restAdviceForExercise(name, fallback);
  return { seconds: restSecondsForExercise(name, fallback), label: advice.label };
}
