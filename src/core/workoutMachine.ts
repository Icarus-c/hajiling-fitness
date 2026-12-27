import { detectPR, suggest } from "./logic";
import { carryForwardSets } from "./setInput";
import { sanitizeSupersets } from "./superset";
import type {
  ActiveEntry, ActiveWorkout, Routine, Session, SetEntry,
} from "./types";

/**
 * 训练状态机（纯函数）：开练建账、打卡/取消、加组、跳过重排、
 * 结束检查与记账。store 的 useWorkout 只做副作用编排（toast/计时/岛），
 * 状态变换全在这里，单测覆盖（tests/workout-machine.test.ts）。
 */

/** 按计划建一场进行中训练：每动作带双重递进建议与预填组。 */
export function buildActiveWorkout(
  routine: Routine,
  sessions: Session[],
  bodyWeight: number,
  date: string,
  startedAt: number,
): ActiveWorkout {
  return {
    routineId: routine.id,
    name: routine.name,
    date,
    startedAt,
    entries: sanitizeSupersets(routine.exercises).map((e) => {
      const sug = suggest(e, sessions, bodyWeight);
      return {
        exId: e.exId, name: e.name, note: e.note,
        ...(e.muscle ? { muscle: e.muscle } : {}),
        ...(e.supersetWith ? { supersetWith: true } : {}),
        repsMin: e.repsMin, repsMax: e.repsMax, inc: e.inc,
        suggestion: sug,
        sets: Array.from({ length: e.sets }, () => ({
          weight: sug.weight, reps: sug.reps, rir: 3,
          warmup: false, done: false, pr: null,
        })),
      };
    }),
  };
}

export interface ToggleSetOutcome {
  nowDone: boolean;
  /** 新纪录提示文案（无则 null） */
  prMsg: string | null;
  /** 本动作正式组全打完提示（无则 null） */
  exerciseDoneMsg: string | null;
}

/** 按动作段自身身份重算一组 PR（换动作/改重量后用，不依赖计划定义）。 */
export function recomputeSetPR(
  entry: { exId: string; name: string; muscle?: string },
  set: SetEntry,
  sessions: Session[],
) {
  return detectPR({
    exId: entry.exId, name: entry.name, sets: 1, reps: set.reps,
    repsMin: 1, repsMax: 999, inc: 2.5, startWeight: set.weight, note: "",
    ...(entry.muscle ? { muscle: entry.muscle } : {}),
  }, set, sessions);
}

/**
 * 在草稿 active 上翻转一组打卡状态（原地改草稿，配合 core/draft produce）。
 * 打卡时：后续预填组带入本组实际值、判 PR、判动作是否全完成；
 * 取消时清 PR。
 */
export function applyToggleSet(
  active: ActiveWorkout,
  routines: Routine[],
  sessions: Session[],
  ei: number,
  si: number,
): ToggleSetOutcome {
  const e = active.entries[ei];
  const s = e.sets[si];
  const nowDone = !s.done;
  let prMsg: string | null = null;
  let exerciseDoneMsg: string | null = null;
  s.done = nowDone;
  if (nowDone) {
    // 后面仍是建议预填值的组带入本组实际重量/次数（输入框外部同步刷新）
    e.sets = carryForwardSets(e.sets, si, e.suggestion);
    // PR 不依赖动作是否在当前计划里：换进来的替代动作同样判。
    // 历史按 exId 优先、名称回退（historyFor），计划里有定义时优先用它。
    const routine = routines.find((r) => r.id === active.routineId);
    const exDef = routine?.exercises.find((x) => x.exId === e.exId);
    s.pr = exDef ? detectPR(exDef, s, sessions) : recomputeSetPR(e, s, sessions);
    // 本场去重：同动作前面组已报过不低于本组的 PR，就不再重复报/标；
    // 本组再刷新高（更重/更多次）才报新的。
    if (s.pr) {
      const val = parseFloat(s.pr.value) || 0;
      const beaten = e.sets.some((x, xi) => xi !== si && x.done && x.pr
        && x.pr.type === s.pr!.type && (parseFloat(x.pr.value) || 0) >= val);
      if (beaten) s.pr = null;
    }
    if (s.pr) prMsg = `新纪录：${e.name} ${s.pr.type} ${s.pr.value}`;
    const work = e.sets.filter((x) => !x.warmup);
    if (!s.warmup && work.every((x) => x.done)) {
      exerciseDoneMsg = `「${e.name}」做完了，点「做完了，下一个」`;
    }
  } else {
    s.pr = null;
  }
  return { nowDone, prMsg, exerciseDoneMsg };
}

/** 新加一组（热身组半重 8 次，正式组按建议预填）。 */
export function makeAddedSet(entry: ActiveEntry, warmup: boolean): SetEntry {
  return {
    weight: warmup
      ? Math.round(entry.suggestion.weight * 0.5 * 2) / 2
      : entry.suggestion.weight,
    reps: warmup ? 8 : entry.suggestion.reps,
    rir: warmup ? 5 : 3,
    warmup,
    done: false,
    pr: null,
  };
}

/** 把新组插入草稿动作：热身组插到第一个正式组前，正式组追加末尾。 */
export function insertAddedSet(entry: ActiveEntry, warmup: boolean): void {
  const s = makeAddedSet(entry, warmup);
  if (warmup) {
    const idx = entry.sets.findIndex((x) => !x.warmup);
    entry.sets.splice(idx < 0 ? entry.sets.length : idx, 0, s);
  } else {
    entry.sets.push(s);
  }
}

/** 器械被占：把第 index 个动作挪到最后，超级组相邻失效标记清掉。返回新数组。 */
export function moveEntryToEnd(entries: ActiveEntry[], index: number): ActiveEntry[] {
  const next = entries.slice();
  const [moved] = next.splice(index, 1);
  next.push(moved);
  return sanitizeSupersets(next);
}

/** from 之后第一个还有未打卡正式组的动作下标，无则 -1。 */
export function nextUntrainedIndex(entries: ActiveEntry[], from: number): number {
  return entries.findIndex(
    (x, i) => i > from && x.sets.some((y) => !y.warmup && !y.done),
  );
}

/** 动作内第一个未打卡正式组下标（岛「记录本组」用），无则 -1。 */
export function firstUndoneWorkSet(entry: ActiveEntry): number {
  return entry.sets.findIndex((x) => !x.warmup && !x.done);
}

export interface IncompleteEntry {
  i: number;
  name: string;
  dw: number;
  total: number;
}

/** 结束检查：正式组没打满的动作清单。 */
export function incompleteEntries(active: ActiveWorkout): IncompleteEntry[] {
  return active.entries
    .map((e, i) => {
      const work = e.sets.filter((x) => !x.warmup);
      const dw = work.filter((x) => x.done).length;
      return dw < work.length ? { i, name: e.name, dw, total: work.length } : null;
    })
    .filter((x): x is IncompleteEntry => x !== null);
}

/** 本场已打卡总组数（含热身）。 */
export function doneSetCount(active: ActiveWorkout): number {
  return active.entries.reduce(
    (n, e) => n + e.sets.filter((s) => s.done).length, 0,
  );
}

/** 本场新纪录文案清单：同动作同类型只留最高一条（本场去重）。 */
export function collectPRs(active: ActiveWorkout): string[] {
  const best = new Map<string, { text: string; val: number }>();
  active.entries.forEach((e) =>
    e.sets.forEach((s) => {
      if (!s.pr) return;
      const key = `${e.exId || e.name}|${s.pr.type}`;
      const val = parseFloat(s.pr.value) || 0;
      const cur = best.get(key);
      if (!cur || val > cur.val) {
        best.set(key, { text: `${e.name} ${s.pr.type} ${s.pr.value}`, val });
      }
    }),
  );
  return [...best.values()].map((x) => x.text);
}

/** 完成记账：进行中训练转历史 Session（只留账本字段）。 */
export function sessionFromActive(active: ActiveWorkout, id: number): Session {
  return {
    id,
    date: active.date,
    name: active.name,
    routineId: active.routineId,
    entries: active.entries.map((e) => ({
      exId: e.exId, name: e.name, sets: e.sets,
      ...(e.muscle ? { muscle: e.muscle } : {}),
      ...(e.note ? { note: e.note } : {}),
      ...(e.supersetWith ? { supersetWith: true } : {}),
    })),
  };
}

/** 已练到正式组的动作名（放松清单用）。 */
export function trainedExerciseNames(active: ActiveWorkout): string[] {
  return active.entries
    .filter((e) => e.sets.some((x) => x.done && !x.warmup))
    .map((e) => e.name);
}

/**
 * 换动作保留已打卡成果：已 done 的组留在原动作段（统计/PR 归原动作），
 * 新动作只补剩余正式组数（至少 1 组）。无已打卡组时原地替换。
 * 返回新 entries 与应聚焦的下标（新动作段）。
 */
export function replaceActiveEntry(
  entries: ActiveEntry[],
  index: number,
  replacement: ActiveEntry,
): { entries: ActiveEntry[]; focusIndex: number } {
  const old = entries[index];
  if (!old) return { entries, focusIndex: index };
  const doneSets = old.sets.filter((s) => s.done);
  const doneWork = doneSets.filter((s) => !s.warmup).length;
  if (!doneSets.length) {
    const next = entries.slice();
    next[index] = replacement;
    return { entries: sanitizeSupersets(next), focusIndex: index };
  }
  const plannedWork = old.sets.filter((s) => !s.warmup).length;
  const remaining = Math.max(1, plannedWork - doneWork);
  const kept: ActiveEntry = { ...old, sets: doneSets };
  const fresh: ActiveEntry = {
    ...replacement,
    sets: replacement.sets.slice(0, remaining).length >= remaining
      ? replacement.sets.slice(0, remaining)
      : Array.from({ length: remaining }, (_, i) =>
          replacement.sets[i] ?? {
            weight: replacement.suggestion.weight, reps: replacement.suggestion.reps,
            rir: 3, warmup: false, done: false, pr: null,
          }),
  };
  const next = entries.slice();
  next.splice(index, 1, kept, fresh);
  return { entries: sanitizeSupersets(next), focusIndex: index + 1 };
}
