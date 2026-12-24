import type { ExerciseDef, Routine } from "./types";

/**
 * 双模板库：新手 / 老手两组现成计划。
 * 采用 = 把模板 routines 深拷贝进 state（替换现有计划，训练记录保留）。
 * 动作 exId 用名字派生，跨模板同名动作历史互通（historyFor 也按名字匹配）。
 */

export type TemplateLevel = "novice" | "veteran";

export interface PlanTemplate {
  id: string;
  level: TemplateLevel;
  name: string;
  /** 适合谁 */
  audience: string;
  daysLabel: string;
  routines: Routine[];
}

function ex(
  name: string, sets: number, repsMin: number, repsMax: number,
  inc: number, startWeight: number, note: string,
): ExerciseDef {
  return {
    exId: `tpl-${name}`, name, sets,
    reps: Math.round((repsMin + repsMax) / 2),
    repsMin, repsMax, inc, startWeight, note,
  };
}

function routine(
  id: string, name: string, weekday: number, letter: string,
  exercises: ExerciseDef[],
): Routine {
  return { id, name, weekday, letter, exercises };
}

/* 常用动作（起始重量保守，首次建议会说明可调整） */
const squat = () => ex("杠铃深蹲", 3, 6, 10, 2.5, 20, "空杆起步。脚掌踩稳，膝盖朝脚尖，背部中立。");
const bench = () => ex("杠铃卧推", 3, 6, 10, 2.5, 20, "空杆起步。肩胛收紧下沉，下放到胸骨中下部。");
const row = () => ex("杠铃划船", 3, 8, 12, 2.5, 20, "躯干固定，肘贴身体拉向腹部，不用腰甩。");
const ohp = () => ex("哑铃站姿推举", 3, 8, 12, 2, 6, "每只 6kg 起。收紧臀腹，垂直上推不后仰。");
const rdl = () => ex("罗马尼亚硬拉", 3, 6, 10, 2.5, 30, "膝微屈固定，臀向后推，杠贴腿下放。");
const pulldown = () => ex("高位下拉", 3, 8, 12, 2.5, 25, "先沉肩再拉，拉到上胸，不后仰借力。");
const incline = () => ex("上斜杠铃卧推", 3, 6, 10, 2.5, 20, "空杆起步。肩胛收紧，下放到锁骨下方。");
const legPress = () => ex("腿举机", 3, 10, 15, 5, 40, "脚掌踩满踏板，腰背不离靠垫。");
const legCurl = () => ex("器械腿弯举", 2, 10, 15, 2.5, 15, "髋贴垫子，回放慢一点。");
const lateral = () => ex("哑铃侧平举", 3, 10, 15, 1, 4, "每只 4kg 起。抬到肩高即可，不耸肩。");
const cableRow = () => ex("坐姿绳索划船", 3, 8, 12, 2.5, 25, "胸口挺起，肘向后拉向腹部。");
const pushdown = () => ex("绳索下压", 2, 10, 15, 2.5, 12.5, "肘夹身体两侧，只有前臂移动。");
const curl = () => ex("杠铃弯举", 2, 8, 12, 2.5, 10, "手腕中立，肘不前后移动。");
const deadlift = () => ex("杠铃硬拉", 3, 4, 6, 5, 40, "杠贴小腿，背部中立，蹬地站起。");
const pullup = () => ex("引体向上", 3, 5, 10, 2.5, 0, "做不了就用辅助引体或弹力带，先沉肩。");
const legExt = () => ex("器械腿屈伸", 3, 10, 15, 2.5, 20, "顶峰停一秒，慢放。");
const chestPress = () => ex("器械推胸", 3, 8, 12, 2.5, 20, "肩胛贴靠垫，推到手臂将直不锁死。");
const shoulderPressM = () => ex("器械推肩", 3, 8, 12, 2.5, 15, "腰背贴靠垫，不耸肩。");
const calf = () => ex("站姿提踵", 3, 10, 15, 2.5, 20, "顶峰停顿，慢放拉伸。");
const fly = () => ex("绳索夹胸", 3, 10, 15, 2.5, 10, "肘微屈固定，像抱大树一样合拢。");
const facePull = () => ex("面拉", 3, 12, 15, 2.5, 10, "拉向眉心，外旋肩膀，练后束。");
const hipThrust = () => ex("臀推", 3, 8, 12, 5, 30, "下巴收紧，顶峰夹臀停一秒。");
const dumbbellPress = () => ex("哑铃推举", 3, 8, 12, 2, 6, "每只 6kg 起。坐姿背靠稳，垂直上推。");
const dumbbellFly = () => ex("哑铃飞鸟", 3, 10, 15, 1, 5, "肘微屈固定，下放到胸部拉伸感即可。");
const dip = () => ex("双杠臂屈伸", 3, 6, 12, 2.5, 0, "身体微前倾偏胸，做不了用辅助器械。");
const cableCrunch = () => ex("绳索卷腹", 3, 10, 15, 2.5, 15, "跪姿抱绳，卷腹发力不是拉绳。");
const hangingLegRaise = () => ex("悬垂举腿", 3, 8, 15, 0, 0, "不晃动，骨盆后倾卷起双腿。");
const plank = () => ex("平板支撑", 3, 30, 60, 0, 0, "每组撑 30–60 秒，臀腹收紧不塌腰。");
const straightArm = () => ex("直臂下压", 3, 10, 15, 2.5, 12.5, "肘微屈固定，用背阔把杆压向大腿。");
const dumbbellRow = () => ex("哑铃划船", 3, 8, 12, 2, 10, "单手扶凳，肘贴身体拉向髋部。");
const dumbbellCurl = () => ex("哑铃弯举", 3, 10, 15, 1, 6, "肘固定，顶峰挤压，慢放。");

export const TEMPLATES: PlanTemplate[] = [
  /* ---------- 新手 ---------- */
  {
    id: "novice-ab", level: "novice", name: "全身 A/B 交替",
    audience: "零基础首选，动作少、好上手", daysLabel: "每周 2 天",
    routines: [
      routine("tpl-ab-a", "全身 A · 深蹲/卧推/划船", 1, "A",
        [squat(), bench(), row(), ohp(), legCurl()]),
      routine("tpl-ab-b", "全身 B · 硬拉/下拉/上斜", 3, "B",
        [rdl(), pulldown(), incline(), legPress(), lateral()]),
    ],
  },
  {
    id: "novice-abc", level: "novice", name: "全身三练 A/B/C",
    audience: "能固定每周三练的新手", daysLabel: "每周 3 天",
    routines: [
      routine("tpl-abc-a", "全身 A · 深蹲/卧推/划船", 1, "A",
        [squat(), bench(), row(), ohp(), legCurl()]),
      routine("tpl-abc-b", "全身 B · 硬拉/下拉/上斜", 3, "B",
        [rdl(), pulldown(), incline(), legPress(), lateral()]),
      routine("tpl-abc-c", "全身 C · 深蹲/卧推/推举", 5, "C",
        [squat(), bench(), cableRow(), ohp(), pushdown(), curl()]),
    ],
  },
  {
    id: "novice-machine", level: "novice", name: "器械友好版",
    audience: "怕杠铃、先用器械找感觉", daysLabel: "每周 3 天",
    routines: [
      routine("tpl-m-a", "器械 A · 腿/胸/背", 1, "A",
        [legPress(), chestPress(), cableRow(), shoulderPressM(), legCurl()]),
      routine("tpl-m-b", "器械 B · 背/胸/腿", 3, "B",
        [pulldown(), incline(), legExt(), lateral(), pushdown()]),
      routine("tpl-m-c", "器械 C · 全身循环", 5, "C",
        [legPress(), chestPress(), pulldown(), cableRow(), curl(), calf()]),
    ],
  },
  {
    id: "novice-upper-lower", level: "novice", name: "上下肢入门版",
    audience: "新手想练四天，上下肢轮换好恢复", daysLabel: "每周 4 天",
    routines: [
      routine("tpl-nul-u1", "上肢 A · 推拉入门", 1, "A",
        [bench(), row(), ohp(), pulldown(), pushdown()]),
      routine("tpl-nul-l1", "下肢 A · 蹲主导", 2, "B",
        [squat(), rdl(), legPress(), legCurl(), calf()]),
      routine("tpl-nul-u2", "上肢 B · 拉推入门", 4, "C",
        [incline(), cableRow(), shoulderPressM(), lateral(), curl()]),
      routine("tpl-nul-l2", "下肢 B · 臀腿入门", 5, "D",
        [legPress(), hipThrust(), legExt(), legCurl(), calf()]),
    ],
  },
  /* ---------- 老手 ---------- */
  {
    id: "vet-upper-lower", level: "veteran", name: "上下肢分化",
    audience: "有基础、每周能练四天", daysLabel: "每周 4 天",
    routines: [
      routine("tpl-ul-u1", "上肢 A · 推主导", 1, "A",
        [bench(), row(), ohp(), pulldown(), lateral(), pushdown()]),
      routine("tpl-ul-l1", "下肢 A · 蹲主导", 2, "B",
        [squat(), rdl(), legPress(), legCurl(), calf()]),
      routine("tpl-ul-u2", "上肢 B · 拉主导", 4, "C",
        [incline(), pullup(), cableRow(), shoulderPressM(), fly(), curl()]),
      routine("tpl-ul-l2", "下肢 B · 拉主导", 5, "D",
        [deadlift(), legPress(), hipThrust(), legExt(), calf()]),
    ],
  },
  {
    id: "vet-ppl", level: "veteran", name: "推拉腿",
    audience: "经典分化，可三练可六练", daysLabel: "每周 3 天（可加倍到 6 天）",
    routines: [
      routine("tpl-ppl-push", "推 · 胸肩三头", 1, "A",
        [bench(), incline(), ohp(), lateral(), pushdown()]),
      routine("tpl-ppl-pull", "拉 · 背二头", 3, "B",
        [deadlift(), pullup(), row(), facePull(), curl()]),
      routine("tpl-ppl-legs", "腿 · 股四腘绳小腿", 5, "C",
        [squat(), legPress(), rdl(), legCurl(), calf()]),
    ],
  },
  {
    id: "vet-bro", level: "veteran", name: "五分化",
    audience: "每天一个部位，容量拉满", daysLabel: "每周 5 天",
    routines: [
      routine("tpl-bro-chest", "胸", 1, "A", [bench(), incline(), fly(), pushdown()]),
      routine("tpl-bro-back", "背", 2, "B", [deadlift(), pullup(), row(), cableRow()]),
      routine("tpl-bro-legs", "腿", 3, "C", [squat(), legPress(), rdl(), legExt(), calf()]),
      routine("tpl-bro-shoulder", "肩", 4, "D", [ohp(), lateral(), facePull(), shoulderPressM()]),
      routine("tpl-bro-arms", "手臂", 5, "E", [curl(), pushdown(), ex("哑铃弯举", 3, 10, 15, 1, 6, "肘固定，顶峰挤压。"), ex("仰卧臂屈伸", 3, 8, 12, 2.5, 15, "肘朝天花板，下放到额头上方。")]),
    ],
  },
  {
    id: "vet-power", level: "veteran", name: "力量举基础",
    audience: "深蹲卧推硬拉主项冲重量", daysLabel: "每周 3–4 天",
    routines: [
      routine("tpl-pl-squat", "深蹲日", 1, "A",
        [ex("杠铃深蹲", 4, 3, 5, 2.5, 40, "主项：每组留 RIR 1–2，动作不变形。"), legPress(), legCurl(), calf()]),
      routine("tpl-pl-bench", "卧推日", 3, "B",
        [ex("杠铃卧推", 4, 3, 5, 2.5, 30, "主项：肩胛收紧，脚踩稳地面。"), ohp(), row(), pushdown()]),
      routine("tpl-pl-dead", "硬拉日", 5, "C",
        [ex("杠铃硬拉", 3, 3, 5, 5, 60, "主项：杠贴腿，背中立，不弓腰。"), squat(), pulldown(), curl()]),
    ],
  },
];

export function templatesOf(level: TemplateLevel): PlanTemplate[] {
  return TEMPLATES.filter((t) => t.level === level);
}

/** 按每周天数给新手推荐模板，1–6 天每个天数都有真匹配方案，文案天数一致。 */
export function recommendNovice(daysPerWeek: number): PlanTemplate {
  const byId = (id: string) => TEMPLATES.find((t) => t.id === id)!;
  const variant = (
    base: PlanTemplate, routines: Routine[],
    name: string, audience: string, daysLabel: string,
  ): PlanTemplate => ({
    ...base, name, audience, daysLabel,
    routines: JSON.parse(JSON.stringify(routines)) as Routine[],
  });
  if (daysPerWeek <= 1) {
    const ab = byId("novice-ab");
    return variant(ab, ab.routines.slice(0, 1),
      "全身 A · 每周一练", "有练比没练强，先把习惯养起来", "每周 1 天");
  }
  if (daysPerWeek === 2) return byId("novice-ab");
  if (daysPerWeek === 3) return byId("novice-abc");
  if (daysPerWeek === 4) return byId("novice-upper-lower");
  if (daysPerWeek === 5) {
    const bro = byId("vet-bro");
    return variant(bro, bro.routines,
      "五分化（进阶）", "新手不建议练这么多，恢复跟不上；硬要练就这套", "每周 5 天");
  }
  const ppl = byId("vet-ppl");
  const first = ppl.routines.map((r, i) => ({
    ...JSON.parse(JSON.stringify(r)) as Routine, weekday: i + 1,
  }));
  const second = ppl.routines.map((r, i) => ({
    ...JSON.parse(JSON.stringify(r)) as Routine,
    id: `${r.id}-2`, weekday: i + 4,
    letter: ["D", "E", "F"][i], name: r.name.replace(" · ", " B · "),
  }));
  return variant(ppl, [...first, ...second],
    "推拉腿 ×2（进阶）", "新手不建议练这么多，恢复跟不上；硬要练就这套", "每周 6 天");
}

/** 采用模板：深拷贝 routines，避免改动模板本体。 */
export function templateRoutines(t: PlanTemplate): Routine[] {
  return JSON.parse(JSON.stringify(t.routines)) as Routine[];
}

/* ---------- 强化变体 ---------- */

/** 强化方向：全身均衡 / 肩 / 胸 / 背 / 手臂 / 腹部 / 腿，共七个 */
export type Focus = "none" | "shoulder" | "chest" | "back" | "arms" | "abs" | "legs";
export type Gender = "male" | "female" | "";

export const FOCUS_OPTIONS: { id: Focus; label: string }[] = [
  { id: "none", label: "全身均衡" },
  { id: "shoulder", label: "肩强化" },
  { id: "chest", label: "胸强化" },
  { id: "back", label: "背部强化" },
  { id: "arms", label: "手臂强化" },
  { id: "abs", label: "腹部强化" },
  { id: "legs", label: "腿强化" },
];

/** 可选强化方向：女性不显示胸强化。 */
export function focusOptions(gender: Gender): { id: Focus; label: string }[] {
  return gender === "female"
    ? FOCUS_OPTIONS.filter((f) => f.id !== "chest")
    : FOCUS_OPTIONS;
}

const FOCUS_POOL: Record<Exclude<Focus, "none">, (() => ExerciseDef)[]> = {
  shoulder: [lateral, facePull, dumbbellPress],
  chest: [dumbbellFly, fly, dip],
  back: [straightArm, dumbbellRow, pulldown],
  arms: [curl, pushdown, dumbbellCurl],
  abs: [cableCrunch, hangingLegRaise, plank],
  legs: [legPress, legCurl, calf],
};

/** 强化动作优先落到的训练日关键词（匹配 routine 名）。 */
const FOCUS_DAY_KEYS: Record<Exclude<Focus, "none">, string[]> = {
  shoulder: ["肩", "推", "上肢", "全身", "器械"],
  chest: ["胸", "推", "上肢", "全身", "器械"],
  back: ["背", "拉", "上肢", "全身", "器械"],
  arms: ["手臂", "推", "拉", "上肢", "全身", "器械"],
  abs: ["全身", "器械", "上肢", "下肢", "推", "拉", "腿", "胸", "背", "肩", "手臂"],
  legs: ["腿", "下肢", "全身", "器械", "蹲", "硬拉"],
};

/** 女性：胸部孤立动作组数收一收（卧推等基础动作保留不动）。 */
const CHEST_ISOLATION = ["绳索夹胸", "哑铃飞鸟", "器械推胸"];
function adjustForGender(routines: Routine[], gender: Gender): Routine[] {
  if (gender !== "female") return routines;
  for (const r of routines) {
    for (const e of r.exercises) {
      if (CHEST_ISOLATION.includes(e.name)) e.sets = Math.min(e.sets, 2);
    }
  }
  return routines;
}

/**
 * 采用模板并叠加强化变体：深拷贝后在 1–2 个训练日各加 1 个对应部位孤立动作
 * （已含同名动作时换池里下一个），女性胸强化直接不加、胸孤立组数减少。
 */
export function applyFocus(
  t: PlanTemplate, focus: Focus, gender: Gender = "",
): Routine[] {
  const routines = adjustForGender(templateRoutines(t), gender);
  if (focus === "none") return routines;
  if (focus === "chest" && gender === "female") return routines;

  const keys = FOCUS_DAY_KEYS[focus];
  const matched = routines.filter((r) => keys.some((k) => r.name.includes(k)));
  const targets = (matched.length > 0 ? matched : routines).slice(0, 2);
  // 只有一个目标日时在同一天加两个动作
  const slots = targets.length === 1 ? [targets[0], targets[0]] : targets;
  const pool = FOCUS_POOL[focus];
  slots.forEach((r, i) => {
    const pick = pool
      .map((make) => make())
      .find((e) => !r.exercises.some((x) => x.name === e.name));
    if (!pick) return;
    pick.note = `${pick.note}（${FOCUS_OPTIONS.find((f) => f.id === focus)!.label}加练）`;
    r.exercises.push(pick);
    void i;
  });
  return routines;
}
