/**
 * 灵动岛/通知操作按钮的动作队列纯逻辑。
 *
 * 原生侧 IslandActionReceiver 把点击写入 SharedPreferences 队列
 * （进程被杀也能落盘），JS 启动/回前台/收到插件事件时统一消费：
 * 先过这里的校验+去重+过期过滤，再执行。防重复三层：
 * 1. 动作 id 在发通知时生成，同一条通知连点多次 id 相同；
 * 2. 已执行 id 持久化（island.ts localStorage），重复消费直接丢；
 * 3. 一次消费最多执行一个 completeSet 和一个 nextExercise（React 状态
 *    未刷新前连打会打到同一组/连跳两动作，宁可丢弃多余的）。
 */

export type IslandActionKind =
  | "completeSet" | "nextExercise" | "skipRest" | "plus15"
  | "pauseTimer" | "resumeTimer";

/**
 * 通知按钮模式（对齐 openGym 参考展开态）：
 * workout=记录本组+下一个动作 / next=只下一个动作（当前动作已打完）/
 * rest=暂停++15S+跳过 / restPaused=继续++15S+跳过 / none=无按钮
 */
export type IslandActionMode = "workout" | "next" | "rest" | "restPaused" | "none";

export interface QueuedIslandAction {
  /** 发通知时生成的唯一 id，连点同一条通知 id 不变 */
  id: string;
  kind: IslandActionKind;
  /** 点击时通知对应的训练 startedAt，JS 执行前核对，防打到别的场次 */
  workoutStartedAt: number;
  /** 接收点击的时间戳 ms */
  ts: number;
}

/** 队列动作有效期：超过 2 小时的点击视为过期（昨天的通知点今天不算） */
export const ISLAND_ACTION_MAX_AGE_MS = 2 * 60 * 60 * 1000;

const KINDS: ReadonlySet<string> = new Set([
  "completeSet", "nextExercise", "skipRest", "plus15", "pauseTimer", "resumeTimer",
  "plus30", // 旧版按钮 kind，队列里可能残留，解析时映射为 plus15
]);

/** 校验原生队列原始数据，坏条目丢弃，不抛错。 */
export function parseQueuedIslandActions(raw: unknown): QueuedIslandAction[] {
  if (!Array.isArray(raw)) return [];
  const out: QueuedIslandAction[] = [];
  for (const item of raw) {
    if (!item || typeof item !== "object") continue;
    const o = item as Record<string, unknown>;
    if (typeof o.id !== "string" || !o.id) continue;
    if (typeof o.kind !== "string" || !KINDS.has(o.kind)) continue;
    const ts = typeof o.ts === "number" && Number.isFinite(o.ts) ? o.ts : 0;
    const startedAt =
      typeof o.workoutStartedAt === "number" && Number.isFinite(o.workoutStartedAt)
        ? o.workoutStartedAt
        : 0;
    out.push({
      id: o.id,
      kind: (o.kind === "plus30" ? "plus15" : o.kind) as IslandActionKind,
      workoutStartedAt: startedAt,
      ts,
    });
  }
  return out;
}

export interface IslandActionPlan {
  /** 本次真正要执行的动作（按点击时间排序） */
  toExecute: QueuedIslandAction[];
  /** 本次见过的所有 id（含丢弃的），调用方并入已处理集合持久化 */
  seenIds: string[];
}

/**
 * 从队列挑出可执行动作：去重（队列内 + 已处理集合）、过期丢弃、
 * 一次最多一个 completeSet 和一个 nextExercise（防状态未刷新连跳两动作）。
 * seenIds 包含全部输入 id，保证丢弃的
 * 动作下次也不会被重复消费。
 */
export function planIslandActions(
  queue: QueuedIslandAction[],
  processedIds: Iterable<string>,
  now: number,
  maxAgeMs: number = ISLAND_ACTION_MAX_AGE_MS,
): IslandActionPlan {
  const processed = new Set(processedIds);
  const seenIds: string[] = [];
  const toExecute: QueuedIslandAction[] = [];
  let completeTaken = false;
  let nextTaken = false;
  const sorted = queue.slice().sort((a, b) => a.ts - b.ts);
  for (const action of sorted) {
    if (!seenIds.includes(action.id)) seenIds.push(action.id);
    if (processed.has(action.id)) continue;
    processed.add(action.id); // 队列内同 id 只执行第一次
    if (action.ts > 0 && now - action.ts > maxAgeMs) continue; // 过期
    if (action.kind === "completeSet") {
      if (completeTaken) continue;
      completeTaken = true;
    }
    if (action.kind === "nextExercise") {
      if (nextTaken) continue;
      nextTaken = true;
    }
    toExecute.push(action);
  }
  return { toExecute, seenIds };
}

/** 已处理 id 集合裁剪：只留最近 N 个，防 localStorage 无限涨。 */
export function trimProcessedIds(ids: string[], keep = 50): string[] {
  const deduped = [...new Set(ids)];
  return deduped.length <= keep ? deduped : deduped.slice(deduped.length - keep);
}
