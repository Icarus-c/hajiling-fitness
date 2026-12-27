import {
  MUSCLES, heatLevel, type MuscleCounts, type MuscleId,
} from "./muscle";

/**
 * muscle-map（v1.2.2）底图适配层：只管「现有 15 肌群 → 库的区域 id」
 * 映射、朱砂色阶与点选回查，不改任何统计口径（组数/目标/色阶档位
 * 仍由 core/muscle.ts 的 heatLevel 决定）。
 *
 * 映射表（左：本 App 肌群；右：muscle-map 区域 id，正/背两图共用一份
 * highlight，库的 paint 会按当前视图实际存在的区域过滤，所以背面肌群
 * 在正面没有区域就不亮、正面肌群在背面同理；少数肌群在对侧有解剖
 * 露边（如背阔肌在正面腋下、肱三头在正面外侧、腹外斜肌在背面腰侧），
 * 露边会跟着亮，这是真实解剖位置，不是串色）：
 *
 *   chest      胸部       upper-chest, mid-chest, serratus-anterior*
 *   back       背部       latissimus-dorsi, teres-major,
 *                         infraspinatus*, teres-minor*, erector-spinae*
 *   frontDelt  三角肌前束 front-deltoid
 *   sideDelt   三角肌中束 side-deltoid
 *   rearDelt   三角肌后束 rear-deltoid
 *   biceps     肱二头肌   biceps-long-head, biceps-short-head,
 *                         brachialis, coracobrachialis*
 *   triceps    肱三头肌   triceps-long-head, triceps-lateral-head,
 *                         triceps-medial-head
 *   forearms   前臂       brachioradialis, wrist-flexors, pronators,
 *                         wrist-extensors
 *   abs        腹部       upper-abs, lower-abs, obliques
 *   quads      股四头肌   rectus-femoris, vastus-lateralis,
 *                         vastus-medialis, sartorius*, iliopsoas*,
 *                         tensor-fasciae-latae*, main-adductors*, gracilis*
 *   hamstrings 腘绳肌     biceps-femoris, semitendinosus, semimembranosus
 *   glutes     臀部       gluteus-maximus, gluteus-medius
 *   calves     小腿       calf-medial-head, calf-lateral-head, soleus,
 *                         deep-calf, tibialis-anterior*, toe-extensors*,
 *                         fibularis*
 *   traps      斜方肌     upper-trapezius, middle-trapezius,
 *                         lower-trapezius
 *   other      其他       （无对应区域，不上图，只在列表出现）
 *
 * 带 * 的是本 App 没有单列类别、并入相邻大肌群的区域（前锯肌→胸、
 * 肩袖/竖脊肌→背、喙肱肌→肱二头、髋屈肌与内收肌→大腿前侧股四头、
 * 胫骨前肌等小腿前侧→小腿），免得图上留未着色的洞、点到没反应。
 * 不映射、保持底色且不可点的区域：head / hands / feet / knees（头手
 * 脚膝）、iliotibial-band / achilles-tendon（髂胫束/跟腱）、
 * sternocleidomastoid / deep-neck（颈部，本 App 无颈部类别，斜方肌
 * 只算肩背斜坡与背部三段）。
 *
 * 正/背可见性一览（由库的区域清单自然决定）：
 *   只正面：chest（前锯肌背面有一小条露边）、frontDelt、biceps
 *   只背面：hamstrings、glutes
 *   两面都有：sideDelt、rearDelt（正面露边）、triceps（正面露边）、
 *     forearms（正/背是不同的前臂肌）、abs（背面只有腹外斜肌露边）、
 *     quads（背面只有股外侧肌与内收肌露边）、calves、traps
 *     （正面只有上斜方）、back（正面只有背阔肌/大圆肌露边）
 */
export const MUSCLE_MAP_REGIONS: Record<MuscleId, readonly string[]> = {
  chest: ["upper-chest", "mid-chest", "serratus-anterior"],
  back: [
    "latissimus-dorsi", "teres-major",
    "infraspinatus", "teres-minor", "erector-spinae",
  ],
  frontDelt: ["front-deltoid"],
  sideDelt: ["side-deltoid"],
  rearDelt: ["rear-deltoid"],
  biceps: [
    "biceps-long-head", "biceps-short-head",
    "brachialis", "coracobrachialis",
  ],
  triceps: [
    "triceps-long-head", "triceps-lateral-head", "triceps-medial-head",
  ],
  forearms: [
    "brachioradialis", "wrist-flexors", "pronators", "wrist-extensors",
  ],
  abs: ["upper-abs", "lower-abs", "obliques"],
  quads: [
    "rectus-femoris", "vastus-lateralis", "vastus-medialis",
    "sartorius", "iliopsoas", "tensor-fasciae-latae",
    "main-adductors", "gracilis",
  ],
  hamstrings: ["biceps-femoris", "semitendinosus", "semimembranosus"],
  glutes: ["gluteus-maximus", "gluteus-medius"],
  calves: [
    "calf-medial-head", "calf-lateral-head", "soleus", "deep-calf",
    "tibialis-anterior", "toe-extensors", "fibularis",
  ],
  traps: ["upper-trapezius", "middle-trapezius", "lower-trapezius"],
  other: [],
};

/** 区域 id → 本 App 肌群；未映射区域（头手脚颈等）返回 null。 */
const REGION_TO_MUSCLE = new Map<string, MuscleId>(
  MUSCLES.flatMap((m) => MUSCLE_MAP_REGIONS[m.id].map((r) => [r, m.id] as const)),
);

export function muscleIdOfRegion(region: string): MuscleId | null {
  return REGION_TO_MUSCLE.get(region) ?? null;
}

/**
 * 当前口径组数 → muscle-map 的 highlight。
 * 每肌群先按 heatLevel 分 0–4 档，再以 档位/4 给到它的每个区域；
 * 0 档（未练）不写进 highlight，库会画底色 base。左右两侧同值
 * （本 App 不分左右组数），库自动镜像出另一侧。
 */
export function muscleMapHighlight(counts: MuscleCounts): Record<string, number> {
  const highlight: Record<string, number> = {};
  for (const def of MUSCLES) {
    const level = heatLevel(counts[def.id], def.target);
    if (level <= 0) continue;
    for (const region of MUSCLE_MAP_REGIONS[def.id]) {
      highlight[region] = level / 4;
    }
  }
  return highlight;
}

/**
 * 单肌群高亮（动作库详情小图）：主肌群全部区域满档朱砂，
 * 其余走底色；other 无区域返回空。同一份 highlight 给正/背两图，
 * 库按各视图实际存在的区域过滤。
 */
export function muscleMapHighlightSingle(muscle: MuscleId): Record<string, number> {
  const highlight: Record<string, number> = {};
  for (const region of MUSCLE_MAP_REGIONS[muscle]) highlight[region] = 1;
  return highlight;
}

export interface MuscleMapPalette {
  /** 未练肌群的底色 */
  base: string;
  /** 肌群周围的人体（头/手/脚/轮廓） */
  body: string;
  /** 肌群之间的描边 */
  line: string;
  /** 当前选中肌群的描边 */
  selected: string;
  /**
   * 朱砂色阶 0–4 档（浅朱砂 → #d9481f），无绿色。
   * 库的 colorAt 按 highlight 值在色标间插值：档位/4 恰好落在
   * 对应色标上（0.25→[1]、0.5→[2]、0.75→[3]、1→[4]），
   * 所以五档是离散色、不串色；[0] 只作图例的未练色（与 base 同值，
   * 图上 0 档走 base 不走色标）。
   */
  colors: readonly [string, string, string, string, string];
}

/**
 * 纸感主题配色。库把颜色写成 SVG fill/stroke 属性，属性里
 * var(--red) 不生效，所以这里给具体 hex、按明暗两套切换
 * （取值贴 01/04 token：浅色纸 #faf5e9 卡面、深色墨纸 #2b241b）。
 * 深色下底色抬高一档、1 档朱砂加深，保证未练/浅练/达标三者
 * 在深底上仍分得清。
 */
export const MUSCLE_MAP_PALETTES: Record<"light" | "dark", MuscleMapPalette> = {
  light: {
    base: "#cfbd9c",
    body: "#e9dfc9",
    line: "#faf5e9",
    selected: "#29241d",
    colors: ["#cfbd9c", "#f0bfa5", "#e88f66", "#e87a4a", "#d9481f"],
  },
  dark: {
    base: "#4a3d2a",
    body: "#1f1912",
    line: "#2b241b",
    selected: "#f0e6d2",
    colors: ["#4a3d2a", "#a85f42", "#c96f45", "#e07a4a", "#d9481f"],
  },
};

