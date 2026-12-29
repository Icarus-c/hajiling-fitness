import type {
  AppState, ExerciseDef, GoalType, PR, Routine, Session, SessionEntry, SetEntry, Suggestion,
} from "./types";
import { maxPain, PAIN_HIGH, PAIN_MILD } from "./pain";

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

/**
 * 动作身份别名：同名不同 exId（tpl-/lib-/imp-/openGym 数字）与
 * 同 exId 改名都归同一动作。PR 榜、进步曲线、historyFor 共用这套口径，
 * 不再一边按 exId 分裂、一边按 name 分裂。
 */
export function exerciseAliases(
  seed: { exId?: string; name: string },
  sessions: Session[],
): { names: Set<string>; exIds: Set<string> } {
  const names = new Set([seed.name.trim()]);
  const exIds = new Set(seed.exId ? [seed.exId] : []);
  let grew = true;
  while (grew) {
    grew = false;
    for (const s of sessions || []) {
      for (const e of s.entries || []) {
        if (names.has(e.name.trim()) || (e.exId && exIds.has(e.exId))) {
          if (!names.has(e.name.trim())) { names.add(e.name.trim()); grew = true; }
          if (e.exId && !exIds.has(e.exId)) { exIds.add(e.exId); grew = true; }
        }
      }
    }
  }
  return { names, exIds };
}

export function entryMatchesAliases(
  e: SessionEntry,
  aliases: { names: Set<string>; exIds: Set<string> },
): boolean {
  return aliases.names.has(e.name.trim()) || (!!e.exId && aliases.exIds.has(e.exId));
}

/** 一场里找某动作条目：exId 精确优先，其次别名（同名/改名链）。 */
export function matchSessionEntry(
  entries: SessionEntry[],
  exercise: { exId?: string; name: string },
  sessions: Session[] = [],
): SessionEntry | undefined {
  const exact = exercise.exId
    ? entries.find((e) => e.exId === exercise.exId) : undefined;
  if (exact) return exact;
  const aliases = exerciseAliases(exercise, sessions);
  return entries.find((e) => entryMatchesAliases(e, aliases));
}

export function historyFor(exercise: ExerciseDef, sessions: Session[]): HistoryItem[] {
  const aliases = exerciseAliases(exercise, sessions || []);
  return (sessions || [])
    .slice()
    // 同日两练按 id 降序：id=完成时间戳，后练的那场才是「上次」
    .sort((a, b) => b.date.localeCompare(a.date) || b.id - a.id)
    .map((s) => ({
      date: s.date,
      entry: matchSessionEntry(s.entries || [], exercise, sessions)
        ?? (s.entries || []).find((e) => entryMatchesAliases(e, aliases)),
    }))
    .filter((x): x is HistoryItem => !!x.entry && workingSets(x.entry).length > 0);
}

/**
 * 双重递进 + RIR：次数区间内先加次数，全满上限且有余量（最小 RIR≥2）才加重量；
 * 全满但 RIR 1 接近力竭先稳住，RIR 0 力竭不加重、退一档；
 * 达下限未全满时 RIR 0 不推次数；没达下限不加；连续两次卡住降重约 10%。
 */
export function suggest(
  exercise: ExerciseDef,
  sessions: Session[],
  _bodyweight: number,
): Suggestion {
  const hist = historyFor(exercise, sessions);
  if (!hist.length) {
    return {
      weight: exercise.startWeight, reps: exercise.reps, kind: "first",
      // 起始重量来自计划模板/导入，不是按体重算的，文案不谎称估算
      reason: "首次训练：按计划起始重量保守起步，留约 RIR 3（还能再做 3 次的余量）。做完填实际次数，下次自动调整。",
    };
  }
  const last = workingSets(hist[0].entry);
  const lastWeight = Math.max(...last.map((s) => +s.weight || 0));
  const repsArr = last.map((s) => +s.reps || 0);
  const minReps = Math.min(...repsArr);
  // RIR 缺失/坏值按预填默认 3 处理（旧记录兼容）；取最小值=最吃力那组
  const minRir = Math.min(...last.map((s) => {
    // null/"" 经 + 转换是 0 会被误判力竭：只有真数值才算，坏值回退默认 3
    const r = typeof s.rir === "number" && Number.isFinite(s.rir) ? s.rir : 3;
    return Math.max(0, Math.min(5, r));
  }));
  const pain = maxPain(last);
  if (pain >= PAIN_HIGH) {
    const step = exercise.inc >= 2 ? 2.5 : 1;
    const eased = Math.max(step, Math.round((lastWeight * 0.9) / step) * step);
    return {
      weight: eased, reps: exercise.repsMin, kind: "deload",
      reason: `上次这个动作疼痛记到 ${pain}/10，明显疼了：本次不加重，降重约 10% 到 ${eased}kg 先做；还疼就换一个同肌群动作，别硬顶，持续疼去看医生。`,
    };
  }
  if (repsArr.every((r) => r >= exercise.repsMax)) {
    if (minRir >= 2 && pain >= PAIN_MILD) {
      return {
        weight: lastWeight, reps: exercise.repsMax, kind: "hold",
        reason: `上次全满 ${exercise.repsMax} 次，但疼痛记到 ${pain}/10 有点疼：先不加重，重量不变把这一档做稳，疼痛退到 2 以下再加。`,
      };
    }
    if (minRir >= 2) {
      return {
        weight: Math.round((lastWeight + exercise.inc) * 10) / 10,
        reps: exercise.repsMin, kind: "add",
        reason: `上次 ${last.length} 组全部做满 ${exercise.repsMax} 次上限，最吃力一组还留 RIR ${minRir} 有余量，本次 +${exercise.inc}kg，次数回到 ${exercise.repsMin} 重新往上爬。`,
      };
    }
    if (minRir === 1) {
      return {
        weight: lastWeight, reps: exercise.repsMax, kind: "hold",
        reason: `上次全满 ${exercise.repsMax} 次，但最吃力一组只留 RIR 1，接近力竭：本次重量不变、次数仍 ${exercise.repsMax}，先把这一档做稳（RIR 回到 2）再加重。`,
      };
    }
    const eased = Math.round(Math.max(exercise.inc, lastWeight - exercise.inc) * 10) / 10;
    return {
      weight: eased, reps: exercise.repsMax, kind: "hold",
      reason: `上次全满 ${exercise.repsMax} 次但已力竭（RIR 0）：不加重，本次退一档到 ${eased}kg 把动作质量做回来，留出余量再往上加。`,
    };
  }
  if (minReps >= exercise.repsMin) {
    if (minRir === 0) {
      return {
        weight: lastWeight, reps: minReps, kind: "hold",
        reason: `上次最少一组 ${minReps} 次且已力竭（RIR 0）：重量和次数都不推，本次先把 ${minReps} 次做稳、留出余量。`,
      };
    }
    const target = Math.min(exercise.repsMax, minReps + 1);
    return {
      weight: lastWeight, reps: target, kind: "reps",
      reason: minRir === 1
        ? `上次最少一组 ${minReps} 次、最吃力一组 RIR 1 接近力竭：不加重，先把次数往 ${target} 推。`
        : `上次最少一组 ${minReps} 次（最吃力一组 RIR ${minRir}），还没全满 ${exercise.repsMax}，重量不变，先把次数往 ${target} 推。`,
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
    reason: `上次有一组只做到 ${minReps} 次，没到 ${exercise.repsMin} 下限${minRir === 0 ? "且已力竭（RIR 0）" : ""}：本次重量不变、不硬加，先把下限做满。`,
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
  if (!hist.length) return null;
  // 徒手动作（历史与本组都无负重）：比单组次数，第一次练不算 PR
  if (maxW === 0 && (+set.weight || 0) === 0) {
    let maxReps = 0;
    hist.forEach((h) => workingSets(h.entry).forEach((s) => {
      maxReps = Math.max(maxReps, +s.reps || 0);
    }));
    if (maxReps > 0 && (+set.reps || 0) > maxReps) {
      return { type: "次数 PR", value: `${set.reps}次` };
    }
    return null;
  }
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

/** 蛋白质系数 g/kg：增肌 1.8 / 减脂 2.0 保肌肉 / 维持 1.6（goal.ts 转出同一份）。 */
export const PROTEIN_PER_KG: Record<GoalType, number> = {
  gain: 1.8, lose: 2.0, maintain: 1.6,
};

/** 当前生效目标（显式优先，缺失按目标体重推断）；判不了返回 null。 */
export function goalOf(state: AppState): GoalType | null {
  const g = state.settings.goal;
  if (g === "gain" || g === "lose" || g === "maintain") return g;
  const bw = latestWeightOf(state);
  if (!(bw > 0)) return null;
  const target = state.settings.targetWeight;
  if (!(target > 0) || Math.abs(target - bw) <= 0.5) return "maintain";
  return target > bw ? "gain" : "lose";
}

/** 自动蛋白质系数（按目标）；目标未定按增肌 1.8 兜底。 */
export function proteinFactorOf(state: AppState): number {
  return PROTEIN_PER_KG[goalOf(state) ?? "gain"];
}

/**
 * 生效的蛋白质目标（g/天）：手动设过用手动的；
 * 未设（0）按最近体重×目标系数自动算（减脂 2.0/维持 1.6/增肌 1.8），
 * 体重变了目标跟着变；没体重返回 0（界面引导先记体重）。
 */
export function effectiveProteinTarget(state: AppState): number {
  if (state.settings.proteinTarget > 0) {
    return Math.min(500, state.settings.proteinTarget);
  }
  const bw = latestWeightOf(state);
  return bw > 0 ? Math.round(bw * proteinFactorOf(state)) : 0;
}

export function isTrainingDay(routines: Routine[], date: Date): boolean {
  const dow = ((date.getDay() + 6) % 7) + 1;
  return routines.some((r) => r.weekday === dow);
}
