import type {
  AppState, ExerciseDef, PR, Routine, Session, SessionEntry, SetEntry, Suggestion,
} from "./types";

export function epley1RM(w: number, reps: number): number {
  if (!w || !reps) return 0;
  return Math.round(w * (1 + reps / 30) * 10) / 10;
}

export interface PlateResult {
  perSide: number[];
  remainder: number;
  achievable: number;
}

export function plateCalc(
  target: number,
  bar = 20,
  plates: number[] = [25, 20, 15, 10, 5, 2.5, 1.25],
): PlateResult {
  const sorted = plates.slice().sort((a, b) => b - a);
  let perSide = (target - bar) / 2;
  const out: number[] = [];
  if (perSide < 0) return { perSide: [], remainder: perSide, achievable: bar };
  for (const p of sorted) {
    while (perSide >= p - 1e-9) {
      out.push(p);
      perSide = Math.round((perSide - p) * 100) / 100;
    }
  }
  return { perSide: out, remainder: perSide, achievable: target - perSide * 2 };
}

export function workingSets(entry: SessionEntry): SetEntry[] {
  return (entry.sets || []).filter((s) => s.done && !s.warmup);
}

export interface HistoryItem {
  date: string;
  entry: SessionEntry;
}

export function historyFor(exercise: ExerciseDef, sessions: Session[]): HistoryItem[] {
  return (sessions || [])
    .slice()
    .sort((a, b) => b.date.localeCompare(a.date))
    .map((s) => ({
      date: s.date,
      entry: (s.entries || []).find((e) => e.exId === exercise.exId || e.name === exercise.name),
    }))
    .filter((x): x is HistoryItem => !!x.entry && workingSets(x.entry).length > 0);
}

/**
 * 双重递进：次数区间内先加次数，全满上限才加重量；
 * 没达下限不加；连续两次卡住降重约 10%。
 */
export function suggest(
  exercise: ExerciseDef,
  sessions: Session[],
  bodyweight: number,
): Suggestion {
  const hist = historyFor(exercise, sessions);
  if (!hist.length) {
    return {
      weight: exercise.startWeight, reps: exercise.reps, kind: "first",
      reason: bodyweight > 0
        ? `首次训练：按你 ${bodyweight}kg 体重保守估算，留约 RIR 3（还能再做 3 次的余量）。做完填实际次数，下次自动调整。`
        : "首次训练：保守起步，留约 RIR 3（还能再做 3 次的余量）。做完填实际次数，下次自动调整。",
    };
  }
  const last = workingSets(hist[0].entry);
  const lastWeight = Math.max(...last.map((s) => +s.weight || 0));
  const repsArr = last.map((s) => +s.reps || 0);
  const minReps = Math.min(...repsArr);
  if (repsArr.every((r) => r >= exercise.repsMax)) {
    return {
      weight: Math.round((lastWeight + exercise.inc) * 10) / 10,
      reps: exercise.repsMin, kind: "add",
      reason: `上次 ${last.length} 组全部做满 ${exercise.repsMax} 次上限，本次 +${exercise.inc}kg，次数回到 ${exercise.repsMin} 重新往上爬。`,
    };
  }
  if (minReps >= exercise.repsMin) {
    const target = Math.min(exercise.repsMax, minReps + 1);
    return {
      weight: lastWeight, reps: target, kind: "reps",
      reason: `上次最少一组 ${minReps} 次，还没全满 ${exercise.repsMax}，重量不变，先把次数往 ${target} 推。`,
    };
  }
  const prev = hist[1] ? workingSets(hist[1].entry) : null;
  const prevFailed =
    !!prev &&
    prev.some((s) => (+s.reps || 0) < exercise.repsMin) &&
    Math.max(...prev.map((s) => +s.weight || 0)) >= lastWeight;
  if (prevFailed) {
    const step = exercise.inc >= 2 ? 2.5 : 1;
    const deload = Math.max(step, Math.round((lastWeight * 0.9) / step) * step);
    return {
      weight: deload, reps: exercise.repsMin, kind: "deload",
      reason: `连续两次没达到 ${exercise.repsMin} 次下限，卡住了：本次降重约 10% 到 ${deload}kg，把动作做扎实再往上爬。`,
    };
  }
  return {
    weight: lastWeight, reps: exercise.repsMin, kind: "hold",
    reason: `上次有一组只做到 ${minReps} 次，没到 ${exercise.repsMin} 下限：本次重量不变、不硬加，先把下限做满。`,
  };
}

export function detectPR(
  exercise: ExerciseDef,
  set: SetEntry,
  sessions: Session[],
): PR | null {
  if (!set.done || set.warmup) return null;
  const hist = historyFor(exercise, sessions);
  let maxW = 0;
  let maxE = 0;
  hist.forEach((h) =>
    workingSets(h.entry).forEach((s) => {
      maxW = Math.max(maxW, +s.weight || 0);
      maxE = Math.max(maxE, epley1RM(+s.weight, +s.reps));
    }),
  );
  const e = epley1RM(+set.weight, +set.reps);
  if (maxW === 0) return null;
  if (+set.weight > maxW) return { type: "重量 PR", value: `${set.weight}kg` };
  if (e > maxE) return { type: "估算 1RM PR", value: `${e}kg` };
  return null;
}

export function nextRoutine(routines: Routine[], date: Date): Routine | null {
  if (!routines.length) return null;
  const dow = ((date.getDay() + 6) % 7) + 1; // 周一=1
  const sorted = routines.slice().sort((a, b) => a.weekday - b.weekday);
  return sorted.find((r) => r.weekday === dow) || sorted.find((r) => r.weekday > dow) || sorted[0];
}

/** 最近一次体重（kg），没记过返回 0。 */
export function latestWeightOf(state: AppState): number {
  const w = state.weighIns.slice().sort((a, b) => a.date.localeCompare(b.date));
  return w.length ? w[w.length - 1].weight : 0;
}

/**
 * 生效的蛋白质目标（g/天）：手动设过用手动的；
 * 未设（0）按最近体重×1.8 自动算；没体重返回 0（界面引导先记体重）。
 */
export function effectiveProteinTarget(state: AppState): number {
  if (state.settings.proteinTarget > 0) return state.settings.proteinTarget;
  const bw = latestWeightOf(state);
  return bw > 0 ? Math.round(bw * 1.8) : 0;
}

export function isTrainingDay(routines: Routine[], date: Date): boolean {
  const dow = ((date.getDay() + 6) % 7) + 1;
  return routines.some((r) => r.weekday === dow);
}
