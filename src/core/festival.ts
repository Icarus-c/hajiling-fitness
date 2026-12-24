/**
 * 中国节日判定（只中国节日，不含任何外国节日）。
 *
 * 农历节日用 Intl.DateTimeFormat('zh-CN-u-ca-chinese') 取农历月日匹配，
 * 不硬编码年份日期表。注意：部分 ICU 版本的农历在个别年份正月偏一天
 * （已实测 Node ICU 78：2027 年春节算成 2 月 7 日、官方为 2 月 6 日；
 * 2030 年春节算成 2 月 2 日、官方为 2 月 3 日，偏差只持续到当月月底，
 * 二月初一自动对齐）。下面用运行时锚点检测：只有当本机 ICU 确实给出
 * 偏差结果时才在偏差区间内校正一天，ICU 修好后自动不再校正。
 *
 * 清明、冬至是节气，用 21 世纪通用近似公式算公历日期
 * （day = floor(年份后两位 × 0.2422 + C) − floor(年份后两位 / 4)，
 * 清明 C=4.81、冬至 C=21.94；与 2026–2030 已核实日期一致）。
 */

export interface Festival {
  name: string;
  greeting: string;
}

interface LunarDate {
  month: number;
  day: number;
  leap: boolean;
}

const lunarFmt = new Intl.DateTimeFormat("zh-CN-u-ca-chinese", {
  month: "numeric",
  day: "numeric",
  timeZone: "Asia/Shanghai",
});

function rawLunar(date: Date): LunarDate {
  let month = 0;
  let day = 0;
  let leap = false;
  for (const part of lunarFmt.formatToParts(date)) {
    if (part.type === "month") {
      leap = part.value.includes("闰");
      month = parseInt(part.value.replace(/\D/g, ""), 10);
    } else if (part.type === "day") {
      day = parseInt(part.value, 10);
    }
  }
  return { month, day, leap };
}

/** 本地日期的 yyyy-mm-dd（按传入 Date 的本地年月日）。 */
function localKey(date: Date): string {
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${date.getFullYear()}-${m}-${d}`;
}

/**
 * ICU 已知偏差区间（运行时锚点检测，见文件头注释）：
 * anchor 为偏差区间首日，shiftDays 为校正方向（取该日 ±1 天的农历）。
 */
const ICU_FIXES: { from: string; to: string; shiftDays: 1 | -1 }[] = [
  // 2027 正月：ICU 慢一天（春节算成 2/7，官方 2/6），3/8 二月初一对齐
  { from: "2027-02-06", to: "2027-03-07", shiftDays: 1 },
  // 2030 正月：ICU 快一天（春节算成 2/2，官方 2/3），3/5 二月初一对齐
  { from: "2030-02-02", to: "2030-03-04", shiftDays: -1 },
];

let icuFixActive: boolean[] | null = null;
function fixActive(index: number): boolean {
  if (!icuFixActive) {
    icuFixActive = ICU_FIXES.map((fix) => {
      // 锚点：偏差区间首日按官方应为正月初一（2027）/ 腊月三十（2030 除夕），
      // 若 ICU 给出的不是官方结果，说明本机 ICU 有偏差，需要校正。
      const [y, m, d] = fix.from.split("-").map(Number);
      const lunar = rawLunar(new Date(y, m - 1, d, 12));
      return fix.shiftDays === 1
        ? !(lunar.month === 1 && lunar.day === 1) // 官方正月初一
        : !(lunar.month === 12 && lunar.day === 30); // 官方除夕（腊月三十）
    });
  }
  return icuFixActive[index];
}

function lunarOf(date: Date): LunarDate {
  const key = localKey(date);
  for (let i = 0; i < ICU_FIXES.length; i++) {
    const fix = ICU_FIXES[i];
    if (key >= fix.from && key <= fix.to && fixActive(i)) {
      const shifted = new Date(date);
      shifted.setDate(shifted.getDate() + fix.shiftDays);
      return rawLunar(shifted);
    }
  }
  return rawLunar(date);
}

/** 节气近似公式（21 世纪）：返回该节气在当年的公历日（清明 4 月、冬至 12 月）。 */
function solarTermDay(year: number, c: number): number {
  const y = year % 100;
  return Math.floor(y * 0.2422 + c) - Math.floor(y / 4);
}

const LUNAR_FESTIVALS: Record<string, Festival> = {
  "1-1": { name: "春节", greeting: "🧧 春节快乐！饺子多吃几个，今天要不要加练呢？" },
  "1-15": { name: "元宵节", greeting: "🏮 元宵节快乐！汤圆吃完，要不要加练一轮消化消化？" },
  "2-2": { name: "龙抬头", greeting: "🐉 龙抬头，好日子！理个发精神精神，今天要不要加练呢？" },
  "5-5": { name: "端午节", greeting: "🛶 端午安康！粽子补充碳水，今天要不要加练呢？" },
  "7-7": { name: "七夕", greeting: "🌌 七夕快乐！巧果尝两口，今天要不要加练呢？" },
  "7-15": { name: "中元节", greeting: "🕯️ 中元节，祭祖追思。心静下来，今天要不要加练呢？" },
  "8-15": { name: "中秋节", greeting: "🥮 中秋快乐！月饼分着吃，今天要不要加练呢？" },
  "9-9": { name: "重阳节", greeting: "🌼 重阳节快乐！登高望远，今天要不要加练呢？" },
  "12-8": { name: "腊八节", greeting: "🥣 腊八快乐！腊八粥喝热乎的，今天要不要加练呢？" },
  "12-23": { name: "小年", greeting: "🧹 小年快乐！扫尘迎新，今天要不要加练呢？" },
};

/**
 * 判定某天是不是中国节日，是则返回名称与祝福语，否则 null。
 * 除夕 = 次日正月初一（腊月廿九或三十都算）；闰月不算节日。
 */
export function festivalOf(date: Date): Festival | null {
  const lunar = lunarOf(date);
  if (!lunar.leap) {
    const hit = LUNAR_FESTIVALS[`${lunar.month}-${lunar.day}`];
    if (hit) return hit;
    // 除夕：明天是正月初一
    if (lunar.month === 12 && (lunar.day === 29 || lunar.day === 30)) {
      const tomorrow = new Date(date);
      tomorrow.setDate(tomorrow.getDate() + 1);
      const t = lunarOf(tomorrow);
      if (!t.leap && t.month === 1 && t.day === 1) {
        return { name: "除夕", greeting: "🧨 除夕快乐！年夜饭吃饱守岁，今天要不要加练呢？" };
      }
    }
  }

  const month = date.getMonth() + 1;
  const day = date.getDate();
  const year = date.getFullYear();
  if (month === 1 && day === 1) {
    return { name: "元旦", greeting: "🎉 元旦快乐！新年第一天，今天要不要加练呢？" };
  }
  if (month === 4 && day === solarTermDay(year, 4.81)) {
    return { name: "清明", greeting: "🌿 清明时节，踏青扫墓。今天要不要加练呢？" };
  }
  if (month === 5 && day === 1) {
    return { name: "劳动节", greeting: "💪 劳动节快乐！劳动最光荣，今天要不要加练呢？" };
  }
  if (month === 10 && day === 1) {
    return { name: "国庆节", greeting: "🇨🇳 国庆快乐！假期第一天，今天要不要加练呢？" };
  }
  if (month === 12 && day === solarTermDay(year, 21.94)) {
    return { name: "冬至", greeting: "🥟 冬至快乐！饺子汤圆安排上，今天要不要加练呢？" };
  }
  return null;
}

/** 节日主题分组 id（styles.css 按 html[data-festival] 覆盖变量）。 */
export type FestivalThemeId =
  | "spring" // 春节/除夕/小年/腊八：暖红金
  | "lantern" // 元宵：灯笼橙红
  | "qingming" // 清明：素纸淡墨
  | "duanwu" // 端午：米黄粽纸+墨色（不用绿）
  | "qixi" // 七夕：藕粉胭脂
  | "zhongyuan" // 中元：素灰墨
  | "midautumn" // 中秋：月白金黄
  | "chongyang" // 重阳：菊黄赭石
  | "dongzhi" // 冬至：暖炉橙
  | "national" // 元旦/国庆/劳动节：朱砂红正
  | "longtaitou"; // 龙抬头：赭金（忌绿）

const THEME_BY_FESTIVAL: Record<string, FestivalThemeId> = {
  春节: "spring", 除夕: "spring", 小年: "spring", 腊八节: "spring",
  元宵节: "lantern",
  清明: "qingming",
  端午节: "duanwu",
  七夕: "qixi",
  中元节: "zhongyuan",
  中秋节: "midautumn",
  重阳节: "chongyang",
  冬至: "dongzhi",
  元旦: "national", 国庆节: "national", 劳动节: "national",
  龙抬头: "longtaitou",
};

/** 首页 masthead 节日小标记的图标（按主题分组）。 */
export const FESTIVAL_THEME_EMOJI: Record<FestivalThemeId, string> = {
  spring: "🧧", lantern: "🏮", qingming: "🌿", duanwu: "🛶", qixi: "🌌",
  zhongyuan: "🕯️", midautumn: "🥮", chongyang: "🌼", dongzhi: "🥟",
  national: "🇨🇳", longtaitou: "🐉",
};

export interface FestivalTheme {
  festival: Festival;
  /** 距节日天数：0 = 今天就是节日，1–3 = 节前提前换装窗口内 */
  daysUntil: number;
  themeId: FestivalThemeId;
}

/**
 * 节日主题窗口：节日前 3 天到节日当天（含）命中，节后不命中。
 * 多个节日窗口重叠时取最近的（daysUntil 最小）。
 */
export function festivalThemeOf(date: Date): FestivalTheme | null {
  for (let daysUntil = 0; daysUntil <= 3; daysUntil++) {
    const d = new Date(date);
    d.setDate(d.getDate() + daysUntil);
    const festival = festivalOf(d);
    if (festival) {
      return { festival, daysUntil, themeId: THEME_BY_FESTIVAL[festival.name] };
    }
  }
  return null;
}
