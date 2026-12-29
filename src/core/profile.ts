import { effectiveKcalTarget, kcalDirectionLabel, kcalDirection } from "./calories";
import { GOAL_LABEL, resolveGoal, weightProgress, type WeightProgress } from "./goal";
import { effectiveProteinTarget, epley1RM, latestWeightOf } from "./logic";
import { muscleRecovery, type MuscleRecovery } from "./muscle";
import {
  muscleShare, prList, sessionVolume, statsOverview, trainingStreak,
  type MuscleShare, type PRRecord, type StatsOverview,
} from "./stats";
import type { AppState, GoalType, Measurement } from "./types";

/**
 * 数字档案聚合：只读现有账本（体重/围度/训练/目标），不另存一份。
 * 页面只负责排版；口径与数据分析/肌肉页一致（正式组、PR、恢复估算）。
 */

export interface ProfileBody {
  heightCm: number;
  weightKg: number;
  /** 身高体重都有才算；无体脂字段，档案不编造体脂 */
  bmi: number | null;
  startWeightKg: number | null;
  weightDeltaKg: number | null;
  /** 最新一条围度记录（各部位取各自最近一次有值的） */
  measurements: { key: "waist" | "arm" | "chest" | "thigh"; label: string; value: number; date: string }[];
}

export interface BigLift {
  key: "bench" | "squat" | "deadlift" | "pullup";
  label: string;
  /** 匹配到的实际动作名；没练过 null */
  exerciseName: string | null;
  pr: PRRecord | null;
}

export interface ProfileMonth {
  /** YYYY-MM */
  month: string;
  sessions: number;
  sets: number;
  volume: number;
  /** 月末体重（该月及以前最近一次称重）；从未称重 null */
  weightKg: number | null;
  /** 与上月月末体重差；任一缺失 null */
  weightDeltaKg: number | null;
  /**
   * 本月四大项最好成绩：卧推/深蹲/硬拉为 e1RM（kg）；
   * 引体有负重组时为外挂负重 e1RM（kg），只有徒手时为单组次数。
   * 两种口径不混算，单位看 pullupUnit；没练 null。
   */
  lifts: Record<BigLift["key"], number | null>;
  /** 引体本月口径：kg=负重 e1RM，次=徒手次数；没练 null */
  pullupUnit: "kg" | "次" | null;
  /** 与上月同项差；任一缺失、或引体两月口径不同时 null */
  liftDeltas: Record<BigLift["key"], number | null>;
}

export interface ProfileGoal {
  goal: GoalType | null;
  goalLabel: string;
  targetWeightKg: number;
  progress: WeightProgress;
  proteinTarget: number;
  kcalTarget: number;
  kcalLabel: string;
}

export interface DigitalProfile {
  body: ProfileBody;
  lifts: BigLift[];
  totals: StatsOverview & { streakWeeks: number; bestStreakWeeks: number };
  muscleShare4w: MuscleShare;
  recovery: MuscleRecovery[];
  months: ProfileMonth[];
  goal: ProfileGoal;
  hasAnyData: boolean;
}

const MEASURE_LABELS: [ProfileBody["measurements"][number]["key"], string][] = [
  ["waist", "腰围"], ["arm", "臂围"], ["chest", "胸围"], ["thigh", "腿围"],
];

/**
 * 四大项匹配：优先标准动作名，变式兜底。
 * 卧推排除上斜/下斜/哑铃（另算动作），硬拉排除罗马尼亚/直腿，
 * 深蹲排除分腿/箭步/哈克，引体认引体向上/引体（不含高位下拉）。
 */
const LIFT_RULES: { key: BigLift["key"]; label: string; exact: RegExp; any: RegExp }[] = [
  { key: "bench", label: "卧推", exact: /^(杠铃)?卧推$/, any: /卧推/ },
  { key: "squat", label: "深蹲", exact: /^(杠铃)?深蹲$/, any: /深蹲/ },
  { key: "deadlift", label: "硬拉", exact: /^(杠铃|传统)?硬拉$/, any: /硬拉/ },
  { key: "pullup", label: "引体", exact: /^引体(向上)?$/, any: /引体/ },
];

const LIFT_EXCLUDE: Record<BigLift["key"], RegExp> = {
  bench: /上斜|下斜|哑铃|器械|史密斯/,
  squat: /分腿|箭步|弓步|哈克|保加利亚|器械|史密斯/,
  deadlift: /罗马尼亚|直腿|单腿/,
  pullup: /辅助|器械/,
};

export function liftKeyOf(name: string): BigLift["key"] | null {
  const clean = name.trim();
  for (const rule of LIFT_RULES) {
    if (LIFT_EXCLUDE[rule.key].test(clean)) continue;
    if (rule.exact.test(clean) || rule.any.test(clean)) return rule.key;
  }
  return null;
}

function pickLift(prs: PRRecord[], rule: (typeof LIFT_RULES)[number]): BigLift {
  const candidates = prs.filter(
    (p) => liftKeyOf(p.name) === rule.key,
  );
  // 标准名优先；引体次数与负重 kg 不混比：有负重成绩者优先于纯徒手，
  // 同口径内再比数值（负重比 e1RM、徒手比次数）
  const score = (p: PRRecord) => rule.key === "pullup"
    ? (p.bodyweight ? p.maxReps : 10000 + p.bestE1RM)
    : p.bestE1RM;
  const exact = candidates.filter((p) => rule.exact.test(p.name.trim()));
  const pool = exact.length ? exact : candidates;
  const pr = pool.slice().sort((a, b) => score(b) - score(a))[0] ?? null;
  return { key: rule.key, label: rule.label, exerciseName: pr?.name ?? null, pr };
}

function latestMeasurements(list: Measurement[]): ProfileBody["measurements"] {
  const sorted = list.slice().sort((a, b) => a.date.localeCompare(b.date));
  const out: ProfileBody["measurements"] = [];
  for (const [key, label] of MEASURE_LABELS) {
    for (let i = sorted.length - 1; i >= 0; i--) {
      const v = sorted[i][key];
      if (typeof v === "number" && v > 0) {
        out.push({ key, label, value: v, date: sorted[i].date });
        break;
      }
    }
  }
  return out;
}

const round1 = (v: number) => Math.round(v * 10) / 10;

/** 最近 months 个月（含本月）的变化账本，旧→新；未来日期记录不计。 */
export function profileMonths(state: AppState, months = 6, today = new Date()): ProfileMonth[] {
  const todayKey = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, "0")}-${String(today.getDate()).padStart(2, "0")}`;
  const weighIns = state.weighIns
    .filter((w) => w.date <= todayKey && w.weight > 0)
    .slice().sort((a, b) => a.date.localeCompare(b.date));
  const out: ProfileMonth[] = [];
  for (let i = months - 1; i >= 0; i--) {
    const d = new Date(today.getFullYear(), today.getMonth() - i, 1);
    const month = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
    const monthEnd = `${month}-31`;
    const inMonth = state.sessions.filter(
      (s) => s.date.startsWith(month) && s.date <= todayKey,
    );
    const lifts: ProfileMonth["lifts"] = {
      bench: null, squat: null, deadlift: null, pullup: null,
    };
    let pullupReps: number | null = null;
    let pullupWeighted: number | null = null;
    let sets = 0;
    for (const s of inMonth) {
      for (const e of s.entries) {
        const key = liftKeyOf(e.name);
        for (const x of e.sets) {
          if (!x.done || x.warmup) continue;
          sets++;
          if (!key) continue;
          if (key === "pullup") {
            if (x.weight > 0) {
              const v = epley1RM(x.weight, x.reps);
              if (v > 0 && (pullupWeighted === null || v > pullupWeighted)) {
                pullupWeighted = round1(v);
              }
            } else if (x.reps > 0 && (pullupReps === null || x.reps > pullupReps)) {
              pullupReps = x.reps;
            }
            continue;
          }
          const value = epley1RM(x.weight, x.reps);
          if (value > 0 && (lifts[key] === null || value > lifts[key])) {
            lifts[key] = round1(value);
          }
        }
      }
    }
    const pullupUnit: ProfileMonth["pullupUnit"] = pullupWeighted !== null
      ? "kg" : pullupReps !== null ? "次" : null;
    lifts.pullup = pullupWeighted ?? pullupReps;
    const weightKg = [...weighIns].reverse().find((w) => w.date <= monthEnd)?.weight ?? null;
    const prev = out[out.length - 1];
    const delta = (cur: number | null, before: number | null | undefined) =>
      cur === null || before === null || before === undefined
        ? null : round1(cur - before);
    out.push({
      month,
      sessions: inMonth.length,
      sets,
      volume: Math.round(inMonth.reduce((a, s) => a + sessionVolume(s), 0)),
      weightKg,
      weightDeltaKg: delta(weightKg, prev?.weightKg),
      lifts,
      pullupUnit,
      liftDeltas: {
        bench: delta(lifts.bench, prev?.lifts.bench),
        squat: delta(lifts.squat, prev?.lifts.squat),
        deadlift: delta(lifts.deadlift, prev?.lifts.deadlift),
        // 引体跨月差只在同口径（都徒手次数/都负重 kg）时算
        pullup: pullupUnit !== null && pullupUnit === prev?.pullupUnit
          ? delta(lifts.pullup, prev?.lifts.pullup) : null,
      },
    });
  }
  return out;
}

export function buildProfile(state: AppState, today = new Date()): DigitalProfile {
  const weightKg = latestWeightOf(state);
  const heightCm = state.settings.heightCm > 0 ? state.settings.heightCm : 0;
  const sortedWeigh = state.weighIns
    .filter((w) => w.weight > 0)
    .slice().sort((a, b) => a.date.localeCompare(b.date));
  const startWeightKg = sortedWeigh[0]?.weight ?? null;
  const overview = statsOverview(state.sessions);
  const streak = trainingStreak(state.sessions, today, Math.max(1, state.routines.length));
  const goal = resolveGoal(state);
  return {
    body: {
      heightCm,
      weightKg,
      bmi: heightCm > 0 && weightKg > 0
        ? round1(weightKg / ((heightCm / 100) ** 2)) : null,
      startWeightKg,
      weightDeltaKg: startWeightKg !== null && weightKg > 0
        ? round1(weightKg - startWeightKg) : null,
      measurements: latestMeasurements(state.measurements ?? []),
    },
    lifts: LIFT_RULES.map((rule) => pickLift(prList(state.sessions, today), rule)),
    totals: {
      ...overview,
      streakWeeks: streak.streakWeeks,
      bestStreakWeeks: streak.bestStreakWeeks,
    },
    muscleShare4w: muscleShare(state.sessions, 4, today),
    recovery: muscleRecovery(state.sessions, today),
    months: profileMonths(state, 6, today),
    goal: {
      goal,
      goalLabel: goal ? GOAL_LABEL[goal] : "未定",
      targetWeightKg: state.settings.targetWeight,
      progress: weightProgress({
        current: weightKg,
        target: state.settings.targetWeight,
        start: startWeightKg ?? undefined,
        goal,
      }),
      proteinTarget: effectiveProteinTarget(state),
      kcalTarget: effectiveKcalTarget(state),
      kcalLabel: (() => {
        const dir = kcalDirection(state);
        return dir ? kcalDirectionLabel(dir) : "未定";
      })(),
    },
    hasAnyData: state.sessions.length > 0 || sortedWeigh.length > 0
      || (state.measurements?.length ?? 0) > 0,
  };
}
