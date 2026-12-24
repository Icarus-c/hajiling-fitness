import type { AppState } from "./types";

/**
 * 教练入口「新建议」玻璃徽章的显示逻辑。
 * 上次看教练页的时间戳存独立键；有晚于它的新数据（按天比较）就显示。
 */
export const COACH_SEEN_KEY = "hajiling-fitness-coach-seen";

/** state 里最新一条数据的日期（YYYY-MM-DD），无数据返回 null。 */
export function latestDataDate(state: AppState): string | null {
  let latest: string | null = null;
  const consider = (date: string) => {
    if (!latest || date > latest) latest = date;
  };
  state.sessions.forEach((s) => consider(s.date));
  state.food.forEach((f) => consider(f.date));
  state.weighIns.forEach((w) => consider(w.date));
  return latest;
}

/** 时间戳转本地日期串 YYYY-MM-DD，与数据日期同口径比较。 */
export function dateStrOf(ts: number): string {
  const d = new Date(ts);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/**
 * 是否显示徽章：
 * - 从未看过教练页（seenTs 为 null）→ 显示，先把人领进去一次；
 * - 看过之后，有数据日期晚于上次看的日期 → 显示；
 * - 当天看过、当天记的数据不算新（按天比较）。
 */
export function shouldShowCoachBadge(state: AppState, seenTs: number | null): boolean {
  // 没看过教练页也不亮：只有真的记了新数据（训练/饮食/体重），
  // 教练有了新东西可说，徽章才出现。id 是记录时的时间戳。
  if (seenTs === null) return false;
  const latestId = Math.max(
    0,
    ...state.sessions.map((x) => x.id),
    ...state.food.map((x) => x.id),
    ...state.weighIns.map((x) => x.id),
  );
  return latestId > seenTs;
}

export function loadCoachSeen(): number | null {
  try {
    const v = localStorage.getItem(COACH_SEEN_KEY);
    if (!v) {
      // 首次打开先记下当前时间，之后记的新数据才会点亮徽章
      markCoachSeen();
      return Date.now();
    }
    const n = Number(v);
    return Number.isFinite(n) && n > 0 ? n : null;
  } catch {
    return null;
  }
}

export function markCoachSeen(now: number = Date.now()): void {
  try {
    localStorage.setItem(COACH_SEEN_KEY, String(now));
  } catch {
    /* 写不进去时徽章会一直显示，不影响功能 */
  }
}
