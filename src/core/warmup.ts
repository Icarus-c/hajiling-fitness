import { MUSCLE_BY_ID, resolveMuscle, type MuscleId } from "./muscle";

/**
 * 热身与放松：纯计算，无副作用。
 * 热身 = 升温有氧 + 按当天肌群的动态活动 + 第一个主项递增组。
 * 放松 = 按当天练到的肌群生成静态拉伸清单。
 */

export interface WarmupItem {
  id: string;
  title: string;
  detail: string;
}

/** 取整到 2.5kg（杠铃片最小步进），不低于 0。 */
export function round25(w: number): number {
  return Math.max(0, Math.round(w / 2.5) * 2.5);
}

export interface RampSet {
  weight: number;
  reps: number;
  label: string;
}

/** 是否杠铃动作：显式 equipment 优先，否则按名称保守判断。 */
export function isBarbellExercise(name: string, equipment?: string): boolean {
  if (equipment) return equipment.includes("杠铃");
  if (/哑铃|器械|绳索|史密斯|壶铃|弹力带|徒手|自重/.test(name)) return false;
  return /杠铃|深蹲|卧推|硬拉|划船|推举|推肩|早安式/.test(name);
}

/**
 * 主项递增组。杠铃：空杆×8、50%×5、75%×3（取整 2.5kg，去重）；
 * 建议重量不高于空杆时只给不重于建议重量的轻组，绝不给出比正式组还重的「空杆」。
 * 非杠铃（哑铃/器械/绳索/孤立）：给 50% 激活组，不套空杆概念。
 * 建议重量 ≤0（徒手）返回空。
 */
export function rampSets(suggested: number, barWeight = 20, barbell = true): RampSet[] {
  if (!suggested || suggested <= 0) return [];
  if (!barbell) {
    const w = Math.min(suggested, Math.max(2.5, Math.floor((suggested * 0.5) / 2.5) * 2.5));
    return w < suggested ? [{ weight: w, reps: 8, label: "激活 50%" }] : [];
  }
  if (suggested <= barWeight) {
    const w = Math.min(suggested, barWeight / 2);
    return [{ weight: Math.round(w * 10) / 10, reps: 8, label: "轻重量热身" }];
  }
  const sets: RampSet[] = [{ weight: barWeight, reps: 8, label: "空杆" }];
  const half = round25(suggested * 0.5);
  const threeQuarter = round25(suggested * 0.75);
  if (half > barWeight) sets.push({ weight: half, reps: 5, label: "50%" });
  if (threeQuarter > barWeight && threeQuarter > half && threeQuarter < suggested) {
    sets.push({ weight: threeQuarter, reps: 3, label: "75%" });
  }
  return sets;
}

const DYNAMIC: Partial<Record<MuscleId, string[]>> = {
  quads: ["徒手深蹲 ×10", "弓步转体 每侧×5"],
  hamstrings: ["髋铰链 ×10", "直腿摆腿 每侧×8"],
  glutes: ["臀桥 ×12", "蚌式开合 每侧×10"],
  calves: ["提踵 ×15"],
  chest: ["肩绕环 前后各×10", "徒手俯卧撑 ×8"],
  frontDelt: ["肩绕环 前后各×10", "墙壁滑行 ×10"],
  sideDelt: ["肩绕环 前后各×10"],
  rearDelt: ["肩绕环 前后各×10", "弹力带外旋 ×12"],
  back: ["猫式 ×8", "悬垂 20 秒"],
  biceps: ["手臂绕环 ×10"],
  triceps: ["手臂绕环 ×10"],
  abs: ["死虫 每侧×6"],
  traps: ["耸肩绕环 ×10"],
  forearms: ["手腕绕环 ×10"],
};

/** 动作引用：纯名称，或带显式肌群字段的条目（自定义动作 muscle 优先于名称猜测）。 */
export type ExerciseRef = string | { name: string; muscle?: string };

/** 当天动作涉及的肌群（去重、保序、排除 other）。 */
export function dayMuscles(exercises: ExerciseRef[]): MuscleId[] {
  const seen: MuscleId[] = [];
  for (const e of exercises) {
    const m = resolveMuscle(typeof e === "string" ? { name: e } : e);
    if (m !== "other" && !seen.includes(m)) seen.push(m);
  }
  return seen;
}

/** 动态活动 2–3 项：按当天肌群顺序取，每肌群先取第一项，不够再补第二项。 */
export function dynamicWarmup(exercises: ExerciseRef[]): string[] {
  const muscles = dayMuscles(exercises);
  const picks: string[] = [];
  for (const m of muscles) {
    const first = DYNAMIC[m]?.[0];
    if (first && !picks.includes(first)) picks.push(first);
    if (picks.length >= 3) return picks;
  }
  for (const m of muscles) {
    const second = DYNAMIC[m]?.[1];
    if (second && !picks.includes(second)) picks.push(second);
    if (picks.length >= 3) break;
  }
  if (!picks.length) picks.push("肩绕环 前后各×10", "徒手深蹲 ×10");
  return picks.slice(0, 3);
}

/** 完整热身清单。firstExercise 为第一个主项（名称+建议重量），可空。 */
export function warmupPlan(
  exercises: ExerciseRef[],
  firstExercise?: {
    name: string; suggestedWeight: number; muscle?: string; equipment?: string;
  } | null,
): WarmupItem[] {
  const items: WarmupItem[] = [
    { id: "cardio", title: "升温有氧 2–3 分钟", detail: "快走或单车，微微出汗就行" },
    ...dynamicWarmup(exercises).map((t, i) => ({
      id: `dyn-${i}`,
      title: t,
      detail: "动态活动，活动开再上重量",
    })),
  ];
  if (firstExercise) {
    const rampSetsList = rampSets(
      firstExercise.suggestedWeight, 20,
      isBarbellExercise(firstExercise.name, firstExercise.equipment),
    );
    if (rampSetsList.length) {
      const ramp = rampSetsList
        .map((s) => `${s.label} ${s.weight}kg×${s.reps}`)
        .join(" → ");
      items.push({
        id: "ramp",
        title: `${firstExercise.name}递增组`,
        detail: `${ramp}，然后进正式组`,
      });
    }
  }
  return items;
}

/** 静态拉伸目录：每肌群一项，20–30 秒。 */
export const STRETCHES: Partial<Record<MuscleId, { title: string; detail: string }>> = {
  chest: { title: "门框拉伸", detail: "手臂贴门框，身体前倾" },
  back: { title: "猫式 / 悬垂", detail: "拱背圆肩，或吊着放松" },
  frontDelt: { title: "交叉臂拉伸", detail: "手臂横过胸前，另一手轻压" },
  sideDelt: { title: "交叉臂拉伸", detail: "手臂横过胸前，另一手轻压" },
  rearDelt: { title: "交叉臂拉伸", detail: "手臂横过胸前，另一手轻压" },
  biceps: { title: "靠墙伸臂", detail: "掌心贴墙，身体转开" },
  triceps: { title: "过头拉伸", detail: "手肘朝上，另一手轻压肘部" },
  forearms: { title: "手腕拉伸", detail: "手臂伸直，轻扳手指" },
  abs: { title: "眼镜蛇式", detail: "俯卧撑起上身，髋贴地" },
  quads: { title: "站姿拉脚背", detail: "扶墙站稳，脚跟贴臀" },
  hamstrings: { title: "坐姿体前屈", detail: "腿伸直，慢慢够脚尖" },
  glutes: { title: "鸽子式", detail: "前腿弯曲横放，上身前倾" },
  calves: { title: "靠墙推墙", detail: "后脚跟踩实，身体前压" },
  traps: { title: "侧颈拉伸", detail: "头偏向一侧，手轻压" },
};

export interface StretchItem extends WarmupItem {
  muscle: MuscleId;
  muscleName: string;
}

/** 按当天练到的肌群生成拉伸清单（同名拉伸去重，如肩三束只留一项）。 */
export function cooldownPlan(exercises: ExerciseRef[]): StretchItem[] {
  const items: StretchItem[] = [];
  const seenTitles = new Set<string>();
  for (const m of dayMuscles(exercises)) {
    const s = STRETCHES[m];
    if (!s || seenTitles.has(s.title)) continue;
    seenTitles.add(s.title);
    items.push({
      id: `stretch-${m}`,
      muscle: m,
      muscleName: MUSCLE_BY_ID[m].name,
      title: `${s.title} 20–30 秒`,
      detail: s.detail,
    });
  }
  return items;
}
