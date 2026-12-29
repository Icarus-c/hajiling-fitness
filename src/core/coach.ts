import {
  effectiveProteinTarget, epley1RM, historyFor, isFutureDate, latestWeightOf,
  proteinFactorOf, suggest, workingSets,
} from "./logic";
import {
  effectiveKcalTarget, kcalDirection, kcalDirectionLabel, type KcalDirection,
} from "./calories";
import { dateKey, WEEK } from "./seed";
import { maxPain, PAIN_HIGH } from "./pain";
import type { AppState } from "./types";

/**
 * 离线规则教练：全部本地计算，不接任何 AI API。
 * 判断复用 suggest 的双重递进逻辑，理由与训练页建议保持一致。
 */

export type DiagnosisKind = "add" | "steady" | "stuck" | "nodata" | "pain";

export interface ExerciseDiagnosis {
  exId: string;
  name: string;
  kind: DiagnosisKind;
  label: string;
  reason: string;
  lastDate: string | null;
  lastSummary: string | null; // 如 "20kg × 10/10/9"
  /** 离线建议的下次重量上限（kg）：AI 输出业务复核以此为准，超了过滤 */
  nextWeight?: number;
  nextReps?: number;
  /** 停滞：近几次最好成绩没超过更早的最好成绩（无停滞为 null） */
  stagnation: { sessions: number; weeks: number } | null;
}

/**
 * 停滞判定：至少练过 4 次、跨度 ≥3 周，且最近 3 次的最好成绩
 * （负重看估算 1RM，徒手看单组次数）都没超过之前所有次的最好成绩。
 */
export function stagnationOf(
  hist: { date: string; entry: import("./types").SessionEntry }[],
): { sessions: number; weeks: number } | null {
  if (hist.length < 4) return null;
  const bestOf = (h: { entry: import("./types").SessionEntry }) => {
    const sets = workingSets(h.entry);
    const weighted = sets.some((s) => (+s.weight || 0) > 0);
    return weighted
      ? Math.max(...sets.map((s) => epley1RM(+s.weight, +s.reps)))
      : Math.max(...sets.map((s) => +s.reps || 0));
  };
  const recent = hist.slice(0, 3);
  const earlier = hist.slice(3);
  const recentBest = Math.max(...recent.map(bestOf));
  const earlierBest = Math.max(...earlier.map(bestOf));
  if (recentBest > earlierBest) return null;
  const spanDays = Math.round(
    (Date.parse(`${hist[0].date}T00:00:00Z`) - Date.parse(`${hist[hist.length - 1].date}T00:00:00Z`)) / 86400000,
  );
  if (spanDays < 21) return null;
  return { sessions: hist.length, weeks: Math.max(3, Math.round(spanDays / 7)) };
}

export interface WeekReview {
  weekStart: string;
  weekEnd: string;
  plannedSessions: number;
  doneSessions: number;
  totalSets: number;
  proteinDaysMet: number;
  proteinDaysRecorded: number;
  proteinDailyAvg: number; // 按有记录的天数算；无记录为 0
  weightWeekAvg: number | null;
  weightPrevWeekAvg: number | null;
  weightChange: number | null; // 本周周均 - 上周周均
  latestWeight: number;
  targetWeight: number;
  gapToTarget: number;
  /** 方向：增肌/减脂/维持（目标 vs 当前）；没体重为 null */
  direction: KcalDirection | null;
}

export interface CoachReport {
  review: WeekReview;
  diagnoses: ExerciseDiagnosis[];
  advice: string[];
}

function mondayOf(date: Date): Date {
  const d = new Date(date);
  d.setHours(0, 0, 0, 0);
  d.setDate(d.getDate() - ((d.getDay() + 6) % 7));
  return d;
}

function addDays(d: Date, n: number): Date {
  const x = new Date(d);
  x.setDate(x.getDate() + n);
  return x;
}

function avg(nums: number[]): number | null {
  if (!nums.length) return null;
  return Math.round((nums.reduce((a, b) => a + b, 0) / nums.length) * 10) / 10;
}

/** 最近体重（未来日期不算，与 logic.latestWeightOf 同一份口径）。 */
export function latestWeight(state: AppState, now = new Date()): number {
  return latestWeightOf(state, now);
}

export function weekReview(state: AppState, now = new Date()): WeekReview {
  const monday = mondayOf(now);
  const sunday = addDays(monday, 6);
  const prevMonday = addDays(monday, -7);
  const startKey = dateKey(monday);
  const endKey = dateKey(sunday);
  const prevStartKey = dateKey(prevMonday);

  const todayKey0 = dateKey(now);
  // 本周只算截至今天：未来补记不进本周场次/组数/体重周均（与统计页同口径）
  const weekSessions = state.sessions.filter(
    (s) => s.date >= startKey && s.date <= endKey && s.date <= todayKey0,
  );
  const totalSets = weekSessions.reduce(
    (n, s) => n + s.entries.reduce((m, e) => m + workingSets(e).length, 0),
    0,
  );

  // 蛋白质：只统计本周已过去（含今天）的天
  const todayKey = dateKey(now);
  const proteinByDay = new Map<string, number>();
  state.food.forEach((f) => {
    if (f.date >= startKey && f.date <= todayKey) {
      proteinByDay.set(f.date, (proteinByDay.get(f.date) || 0) + (+f.protein || 0));
    }
  });
  const proteinValues = [...proteinByDay.values()];
  const pTarget = effectiveProteinTarget(state, now);
  const proteinDaysMet = pTarget > 0 ? proteinValues.filter((v) => v >= pTarget).length : 0;

  const thisWeekWeights = state.weighIns
    .filter((w) => w.date >= startKey && w.date <= endKey && w.date <= todayKey)
    .map((w) => w.weight);
  const prevWeekWeights = state.weighIns
    .filter((w) => w.date >= prevStartKey && w.date < startKey)
    .map((w) => w.weight);
  const weightWeekAvg = avg(thisWeekWeights);
  const weightPrevWeekAvg = avg(prevWeekWeights);
  const weightChange =
    weightWeekAvg !== null && weightPrevWeekAvg !== null
      ? Math.round((weightWeekAvg - weightPrevWeekAvg) * 10) / 10
      : null;

  const lw = latestWeight(state, now);
  return {
    weekStart: startKey,
    weekEnd: endKey,
    plannedSessions: state.routines.length,
    doneSessions: weekSessions.length,
    totalSets,
    proteinDaysMet,
    proteinDaysRecorded: proteinValues.length,
    proteinDailyAvg: avg(proteinValues) ?? 0,
    weightWeekAvg,
    weightPrevWeekAvg,
    weightChange,
    latestWeight: lw,
    targetWeight: state.settings.targetWeight,
    gapToTarget: Math.round((state.settings.targetWeight - lw) * 10) / 10,
    direction: kcalDirection(state),
  };
}

const KIND_LABEL: Record<DiagnosisKind, string> = {
  pain: "疼痛注意",
  add: "可加重",
  steady: "稳步推进",
  stuck: "卡住了",
  nodata: "还没数据",
};

/** 每个动作一条诊断（A/B/C 里重复的动作只报一次）。 */
export function diagnoseExercises(state: AppState, now = new Date()): ExerciseDiagnosis[] {
  const seen = new Set<string>();
  const out: ExerciseDiagnosis[] = [];
  const bw = latestWeight(state, now);
  // 未来日期的场次不进诊断（与周复盘/统计同口径）
  const pastSessions = state.sessions.filter((s) => !isFutureDate(s.date, now));
  for (const routine of state.routines) {
    for (const exercise of routine.exercises) {
      if (seen.has(exercise.exId) || seen.has(`name:${exercise.name.trim()}`)) continue;
      seen.add(exercise.exId);
      seen.add(`name:${exercise.name.trim()}`);
      const hist = historyFor(exercise, pastSessions);
      if (!hist.length) {
        out.push({
          exId: exercise.exId,
          name: exercise.name,
          kind: "nodata",
          label: KIND_LABEL.nodata,
          reason: `还没练过这个动作。第一次按建议 ${exercise.startWeight}kg × ${exercise.reps} 次起步，留 RIR 3，先把动作做标准。`,
          lastDate: null,
          lastSummary: null,
          nextWeight: exercise.startWeight,
          nextReps: exercise.reps,
          stagnation: null,
        });
        continue;
      }
      const sug = suggest(exercise, pastSessions, bw);
      const last = workingSets(hist[0].entry);
      const lastWeight = Math.max(...last.map((s) => +s.weight || 0));
      const pain = maxPain(last);
      const stagnation = stagnationOf(hist);
      const kind: DiagnosisKind = pain >= PAIN_HIGH ? "pain"
        : sug.kind === "add" ? "add"
        : sug.kind === "deload" || stagnation ? "stuck" : "steady";
      out.push({
        exId: exercise.exId,
        name: exercise.name,
        kind,
        label: stagnation && kind === "stuck" ? "停滞" : KIND_LABEL[kind],
        reason: stagnation
          ? `${sug.reason} 这个动作近 3 次最好成绩没超过之前的，跨了约 ${stagnation.weeks} 周，算停滞：先查吃睡，再考虑换同肌群动作或减载重爬。`
          : sug.reason,
        stagnation,
        nextWeight: sug.weight,
        nextReps: sug.reps,
        lastDate: hist[0].date,
        lastSummary: `${lastWeight}kg × ${last.map((s) => s.reps).join("/")}`,
      });
    }
  }
  // 卡住的排最前，其次可加重，再稳步，最后没数据
  const order: Record<DiagnosisKind, number> = { pain: 0, stuck: 1, add: 2, steady: 3, nodata: 4 };
  return out.sort((a, b) => order[a.kind] - order[b.kind]);
}

export function coachAdvice(
  state: AppState, review: WeekReview, diagnoses: ExerciseDiagnosis[], now = new Date(),
): string[] {
  const advice: string[] = [];
  const target = effectiveProteinTarget(state, now);

  if (review.doneSessions === 0 && !state.sessions.some((s) => !isFutureDate(s.date, now))) {
    advice.push(state.routines.length === 0
      ? "还没选计划：去计划页挑一套模板，或导入你自己的计划，选好就能开练。"
      : "还没开练，别的先不谈：第一周只做一件事——把动作做标准，重量宁轻勿重。");
  } else if (review.doneSessions < review.plannedSessions) {
    const rhythm = state.settings.planMode === "rotation"
      ? "按 A/B/C 顺序把漏掉的这一练接上，不用赶进度"
      : `按${state.routines.map((r) => WEEK[r.weekday]).join("/")}的节奏走就行`;
    advice.push(
      `本周练了 ${review.doneSessions}/${review.plannedSessions} 次。下周先把次数补齐，漏一次不用加倍补，${rhythm}。`,
    );
  } else {
    advice.push(`本周 ${review.plannedSessions} 次全勤，节奏对了。下周保持这个频率，别因为状态好就额外加练。`);
  }

  if (review.proteinDaysRecorded === 0) {
    advice.push(target > 0
      ? `蛋白质这周没记。先吃够 ${target}g/天，记一餐花十秒，不记我没法判断你吃没吃够。`
      : `蛋白质这周没记。先记一次体重，目标按体重×${proteinFactorOf(state, now)} 自动算，再开始记餐。`);
  } else if (review.proteinDaysMet < review.proteinDaysRecorded) {
    advice.push(
      review.direction === "cut"
        ? `蛋白质达标 ${review.proteinDaysMet}/${review.proteinDaysRecorded} 天，日均 ${review.proteinDailyAvg}g，离 ${target}g 还差一截。减脂期蛋白质更不能砍：把正餐里的主食/油脂换一部分成瘦肉、蛋、希腊酸奶，热量不涨、蛋白补上。`
        : `蛋白质达标 ${review.proteinDaysMet}/${review.proteinDaysRecorded} 天，日均 ${review.proteinDailyAvg}g，离 ${target}g 还差一截。差的那部分用一勺蛋白粉或一盒牛奶补，别指望正餐硬塞。`,
    );
  } else {
    advice.push(`蛋白质天天达标（日均 ${review.proteinDailyAvg}g），吃这块没问题，继续。`);
  }

  if (review.weightChange !== null) {
    const wc = review.weightChange;
    const kcal = effectiveKcalTarget(state);
    const kcalNote = kcal > 0 ? `（当前热量目标约 ${kcal} 大卡/天）` : "";
    if (review.direction === "cut") {
      if (wc > -0.1) {
        advice.push(
          `体重周均${wc >= 0 ? "没降" : `只降了 ${Math.abs(wc)}kg`}，减脂还没起速。先把热量缺口做实${kcalNote}：主食减一小碗、油少一勺，蛋白质别砍，一周后再看周均，别盯单日。`,
        );
      } else if (wc < -0.8) {
        advice.push(
          `体重周均降了 ${Math.abs(wc)}kg，太快了，肌肉也在掉。缺口收小一点${kcalNote}，蛋白质吃满，力量别让它掉。`,
        );
      } else {
        advice.push(`体重周均 ${wc}kg，减脂速度正好，离目标还差 ${Math.abs(review.gapToTarget)}kg，照这个节奏走，蛋白质吃满保肌肉。`);
      }
    } else if (review.direction === "maintain") {
      if (Math.abs(wc) <= 0.3) {
        advice.push(`体重周均 ${wc >= 0 ? "+" : ""}${wc}kg，稳在维持区，正好${kcalNote}。靠训练把线条练出来，吃平就行。`);
      } else if (wc > 0.3) {
        advice.push(`体重周均涨了 ${wc}kg，维持期偏多了。热量略收一点${kcalNote}，两周后看周均回不回得来。`);
      } else {
        advice.push(`体重周均降了 ${Math.abs(wc)}kg，维持期掉得有点多。热量补回一点${kcalNote}，别把肌肉饿没了。`);
      }
    } else if (wc < 0.1) {
      advice.push(
        `体重周均${wc <= 0 ? "没涨" : `只涨了 ${wc}kg`}。训练量够的话就是热量不够，每天再加一餐 400–500 大卡${kcalNote}，一周后再看周均，别盯单日。`,
      );
    } else if (wc > 0.6) {
      advice.push(
        `体重周均涨了 ${wc}kg，偏快了，多半是脂肪。热量先别再加${kcalNote}，维持两周看力量涨不涨。`,
      );
    } else {
      advice.push(`体重周均 +${wc}kg，这个速度正好，离目标还差 ${review.gapToTarget}kg，照这个节奏走。`);
    }
  } else {
    advice.push("体重记录太少，算不出周均变化。每周固定两三天早上称一下，我才能判断吃得够不够。");
  }

  // 优先级：疼痛 > 卡住与可加重（可并存）> 常规三条；统一拼接再截断，
  // 疼痛 unshift 不再把卡住/可加重挤出前 4 条
  const priority: string[] = [];
  const painful = diagnoses.filter((d) => d.kind === "pain");
  if (painful.length) {
    priority.push(
      `${painful.map((d) => d.name).join("、")}上次疼痛明显（≥${PAIN_HIGH}/10）：下次按建议降重或换同肌群动作，别硬顶；持续疼就停这个动作去看医生。`,
    );
  }
  const stuck = diagnoses.filter((d) => d.kind === "stuck");
  if (stuck.length) {
    priority.push(
      `${stuck.map((d) => d.name).join("、")}卡住/停滞了，按建议减载 10% 重新爬或换同肌群动作，别硬顶。卡住多半是吃和睡没跟上，这周先保证睡够。`,
    );
  }
  if (diagnoses.some((d) => d.kind === "add")) {
    priority.push("有动作可以加重了，下次按建议加。加重后次数掉回下限是正常的，别慌。");
  }

  return [...priority, ...advice].slice(0, 4);
}

export function coachReport(state: AppState, now = new Date()): CoachReport {
  const review = weekReview(state, now);
  const diagnoses = diagnoseExercises(state, now);
  return { review, diagnoses, advice: coachAdvice(state, review, diagnoses, now) };
}

/** 生成可复制的复盘文本，用户粘贴到 Muse 聊天里找哈基灵复盘。 */
export function reviewText(state: AppState, now = new Date()): string {
  const { review: r, diagnoses, advice } = coachReport(state, now);
  const lines: string[] = [];
  lines.push(`【健身周复盘 ${r.weekStart} ~ ${r.weekEnd}】`);
  lines.push(
    `训练：本周 ${r.doneSessions}/${r.plannedSessions} 次，打卡 ${r.totalSets} 组；累计训练 ${state.sessions.filter((s) => !isFutureDate(s.date, now)).length} 次。`,
  );
  lines.push(
    r.proteinDaysRecorded
      ? `蛋白质：达标 ${r.proteinDaysMet}/${r.proteinDaysRecorded} 天，日均 ${r.proteinDailyAvg}g（目标 ${effectiveProteinTarget(state, now)}g）。`
      : `蛋白质：本周没记录（目标 ${effectiveProteinTarget(state, now)}g/天）。`,
  );
  lines.push(
    (r.latestWeight > 0
      ? `体重：当前 ${r.latestWeight}kg${r.targetWeight > 0 ? `，目标 ${r.targetWeight}kg，${r.direction === "cut" ? `还差减 ${Math.abs(r.gapToTarget)}kg` : r.direction === "maintain" ? "维持期" : `还差 ${r.gapToTarget}kg`}` : "，目标未设"}${r.direction ? `（${kcalDirectionLabel(r.direction)}）` : ""}`
      : "体重：还没记录") +
      (r.weightChange !== null
        ? `；周均 ${r.weightPrevWeekAvg} → ${r.weightWeekAvg}kg（${r.weightChange >= 0 ? "+" : ""}${r.weightChange}kg）。`
        : "；周均数据不足。"),
  );
  lines.push("");
  lines.push("动作诊断：");
  diagnoses.forEach((d) => {
    lines.push(
      `- ${d.name}【${d.label}】${d.lastSummary ? `上次 ${d.lastDate} ${d.lastSummary}。` : ""}${d.reason}`,
    );
  });
  lines.push("");
  lines.push("App 教练给的下周建议：");
  advice.forEach((a, i) => lines.push(`${i + 1}. ${a}`));
  lines.push("");
  lines.push("哈基灵，帮我复盘一下这周，看看下周怎么调整。");
  return lines.join("\n");
}

/**
 * AI 教练提示词：只发数据摘要（不塞全部原始记录），复用 coachReport 的
 * review / diagnoses / advice 组织。用户在设置 AI 配置里选服务商后，
 * 教练页点「让 AI 教练看看」时把这段发过去。
 */
export function aiCoachPrompt(state: AppState, now = new Date()): string {
  const { review: r, diagnoses, advice } = coachReport(state, now);
  const lines: string[] = [];
  lines.push(
    "你是我的健身教练。用中文像教练当面说话一样回复，给我下周的具体安排：" +
      "练几次、主要动作各用多少重量做几次、每天吃多少蛋白质和热量。" +
      "不超过 300 字，别说空话，别重复我给你的数据。",
  );
  // 业务硬约束：AI 只能在离线建议的框内说话，展示前还会本地复核过滤
  lines.push(
    "硬约束（违反的句子会被过滤掉）：每个动作下次重量不得超过下面标注的「下次上限」；" +
      "疼痛/卡住的动作不得建议加重，只能降重、保持或换同肌群动作；" +
      "蛋白质和热量按下面给的目标说，不要另编一套目标；" +
      "不要诊断疾病、不要建议吃药或补剂剂量，持续疼痛只能建议停练并就医；" +
      "只用下面摘要里的数据，不要编造我没提供的记录、伤病或饮食。",
  );
  lines.push("");
  lines.push("我的情况摘要：");
  lines.push(
    `- ${state.settings.heightCm > 0 ? `身高 ${state.settings.heightCm}cm，` : ""}体重 ${r.latestWeight > 0 ? `${r.latestWeight}kg` : "未记录"}${r.targetWeight > 0 ? `，目标 ${r.targetWeight}kg` : ""}${r.direction ? `，方向${kcalDirectionLabel(r.direction)}${effectiveKcalTarget(state) > 0 ? `，热量目标约 ${effectiveKcalTarget(state)} 大卡/天` : ""}${r.direction === "cut" ? "，不要劝我加餐增重" : ""}` : ""}；计划每周 ${state.routines.length} 练。`,
  );
  const since28 = dateKey(addDays(now, -28));
  const recent = state.sessions.filter(
    (s) => s.date >= since28 && s.date <= dateKey(now),
  );
  lines.push(
    `- 最近 4 周训练 ${recent.length} 次（累计 ${state.sessions.filter((s) => !isFutureDate(s.date, now)).length} 次），本周 ${r.doneSessions}/${r.plannedSessions} 次。`,
  );
  const withData = diagnoses.filter((d) => d.lastSummary);
  if (withData.length) {
    lines.push("- 各动作最近表现：");
    withData.forEach((d) =>
      lines.push(
        `  · ${d.name}【${d.label}】上次 ${d.lastDate} ${d.lastSummary}` +
          (d.nextWeight !== undefined ? `，下次上限 ${d.nextWeight}kg × ${d.nextReps} 次` : ""),
      ),
    );
  } else {
    lines.push("- 还没正式开练，没有动作数据，下周是第一周。");
  }
  const painful = diagnoses.filter((d) => d.kind === "pain");
  if (painful.length) {
    lines.push(
      `- 疼痛动作：${painful.map((d) => d.name).join("、")}上次疼痛明显（≥${PAIN_HIGH}/10），下次只能降重/保持/换同肌群动作，绝不加重。`,
    );
  }
  const stuck = diagnoses.filter((d) => d.kind === "stuck");
  if (stuck.length) lines.push(`- 卡住的动作：${stuck.map((d) => d.name).join("、")}。`);
  const since7 = dateKey(addDays(now, -6));
  const proteinByDay = new Map<string, number>();
  state.food.forEach((f) => {
    if (f.date >= since7 && f.date <= dateKey(now)) {
      proteinByDay.set(f.date, (proteinByDay.get(f.date) || 0) + (+f.protein || 0));
    }
  });
  const pvals = [...proteinByDay.values()];
  lines.push(
    pvals.length
      ? `- 蛋白质近 7 天记了 ${pvals.length} 天，日均 ${avg(pvals)}g（目标 ${effectiveProteinTarget(state, now)}g/天）。`
      : `- 蛋白质近 7 天没记录（目标 ${effectiveProteinTarget(state, now)}g/天）。`,
  );
  lines.push(
    r.weightChange !== null
      ? `- 体重趋势：周均 ${r.weightPrevWeekAvg} → ${r.weightWeekAvg}kg（${r.weightChange >= 0 ? "+" : ""}${r.weightChange}kg）。`
      : "- 体重趋势：记录太少，算不出周均变化。",
  );
  lines.push(`- App 离线教练的建议：${advice.join(" ")}`);
  return lines.join("\n");
}

/**
 * AI 周报提示词：在 AI 教练摘要基础上要求结构化周报
 * （本周完成/亮点/问题/下周安排），只发摘要不发原始记录。
 * 停滞动作单独点名，让 AI 给换动作/减载建议。
 */
export function aiWeeklyReportPrompt(state: AppState, now = new Date()): string {
  const { review: r, diagnoses } = coachReport(state, now);
  const base = aiCoachPrompt(state, now);
  const stagnant = diagnoses.filter((d) => d.stagnation);
  const lines: string[] = [
    "请基于下面摘要写一份中文健身周报，分四节，每节 2–4 句，"
      + "标题依次是「本周完成」「亮点」「问题」「下周安排」。"
      + "下周安排要具体到练几次、主要动作重量次数、每天蛋白质和热量。"
      + "别重复堆数据，别说空话，总长不超过 500 字。",
    "",
    `周报周期：${r.weekStart} ~ ${r.weekEnd}，本周训练 ${r.doneSessions}/${r.plannedSessions} 次。`,
  ];
  if (stagnant.length) {
    lines.push(
      `停滞动作：${stagnant.map((d) => `${d.name}（约 ${d.stagnation?.weeks} 周没进步）`).join("、")}，`
        + "在「问题」和「下周安排」里给处理办法（减载/换同肌群动作/查吃睡）。",
    );
  }
  lines.push("", "—— 摘要 ——", base);
  return lines.join("\n");
}

/**
 * AI 输出业务复核（展示前过滤）：提示词给了硬约束，但模型不保证遵守，
 * 展示前逐行核对本地口径，违规行整行去掉：
 * - 某动作建议重量超过离线建议上限（nextWeight）；
 * - 疼痛动作被建议加重；
 * - 诊断疾病/建议吃药补剂剂量；
 * - 蛋白质/热量数字与本地目标差出 50% 以上（另编一套目标）；
 * - 外部链接（教练建议不需要链接，防模型编造出处）。
 * 全部被过滤时返回兜底文案，引导看离线建议，绝不把违规内容原样展示。
 */
export function filterAiCoachOutput(
  text: string, state: AppState, now = new Date(),
): string {
  const diagnoses = diagnoseExercises(state, now);
  const proteinTarget = effectiveProteinTarget(state, now);
  const kcalTarget = effectiveKcalTarget(state);
  const kept: string[] = [];
  for (const rawLine of (text || "").split("\n")) {
    const line = rawLine.trim();
    if (!line) { kept.push(rawLine); continue; }
    if (/https?:\/\//i.test(line)) continue;
    if (/确诊|诊断为|服用|吃药|药物|激素|类固醇|补剂.*\d+\s*(mg|毫克|克)/.test(line)) continue;
    let bad = false;
    for (const d of diagnoses) {
      if (!line.includes(d.name)) continue;
      if (d.kind === "pain" && /加重|加到|增加到|提高到|往上加/.test(line)
        && !/不加重|别加重|不要加重|绝不加重|不能加重/.test(line)) {
        bad = true; break;
      }
      if (d.nextWeight !== undefined) {
        // 只认「建议语境」的重量数字，复述上次成绩（匹配前带上次/之前）不误杀
        const re = /(?:加到|增加到|提高到|用|做|重量|负重)\s*(\d+(?:\.\d+)?)\s*(?:kg|公斤)/gi;
        for (const m of line.matchAll(re)) {
          const before = line.slice(Math.max(0, (m.index ?? 0) - 8), m.index ?? 0);
          if (/上次|之前|历史|原来/.test(before)) continue;
          if (Number(m[1]) > d.nextWeight + 0.01) { bad = true; break; }
        }
        if (bad) break;
      }
    }
    if (bad) continue;
    // 营养数字：整行没有任何一个落在目标 ±50% 内才算另编目标
    // （「蛋白粉一勺 24g，凑够 105g」这类含达标数字的行不误杀）
    const offTarget = (values: number[], target: number) =>
      values.length > 0
      && !values.some((v) => v >= target * 0.5 && v <= target * 1.5);
    if (proteinTarget > 0 && line.includes("蛋白")) {
      const values = [...line.matchAll(/(\d+(?:\.\d+)?)\s*(?:g|克)/gi)]
        .map((m) => Number(m[1]));
      if (offTarget(values, proteinTarget)) continue;
    }
    if (kcalTarget > 0 && /热量|大卡|千卡|kcal/i.test(line)) {
      const values = [...line.matchAll(/(\d+(?:\.\d+)?)\s*(?:大卡|千卡|kcal)/gi)]
        .map((m) => Number(m[1]));
      if (offTarget(values, kcalTarget)) continue;
    }
    kept.push(rawLine);
  }
  const out = kept.join("\n").trim();
  return out || "AI 给的建议没通过本地复核（和离线建议上限/疼痛提示冲突），先按下面的离线建议走。";
}
