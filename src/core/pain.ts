import type { SetEntry } from "./types";

/**
 * 疼痛记录纯逻辑：每组 painLevel 0–10（缺省=没记/不疼）。
 * ≥5 视为明显疼痛：不加重、建议降重约 10% 或换动作；
 * 3–4 轻微不适：不加重先稳住。教练页据此提示。
 */

export const PAIN_HIGH = 5;
export const PAIN_MILD = 3;

export function clampPain(v: unknown): number {
  const n = typeof v === "number" ? v : Number(v);
  if (!Number.isFinite(n)) return 0;
  return Math.max(0, Math.min(10, Math.round(n)));
}

/** 一组动作里最高疼痛（只看已打卡正式组）；没记返回 0。 */
export function maxPain(sets: SetEntry[]): number {
  return sets
    .filter((s) => s.done && !s.warmup)
    .reduce((m, s) => Math.max(m, clampPain(s.painLevel ?? 0)), 0);
}

export type PainLevelKind = "none" | "mild" | "high";

export function painKind(pain: number): PainLevelKind {
  return pain >= PAIN_HIGH ? "high" : pain >= PAIN_MILD ? "mild" : "none";
}

export function painLabel(pain: number): string {
  return pain <= 0 ? "不疼" : pain < PAIN_MILD ? "轻微" : pain < PAIN_HIGH ? "有点疼" : "明显疼";
}
