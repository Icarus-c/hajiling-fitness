import { TEMPLATES } from "./templates";
import type { AppState, Routine } from "./types";
import { ymd } from "./format";

export const APP_VERSION = "0.7.12";
/** 与 version.json versionCode 同步（check.mjs 把关）；更新判断以它为准。 */
export const APP_VERSION_CODE = 28;

export const EX_NAMES: Record<string, string> = {
  "0043": "杠铃深蹲", "0025": "杠铃卧推", "0027": "杠铃划船", "0426": "哑铃站姿推举",
  "0586": "器械腿弯举", "0085": "罗马尼亚硬拉", "2330": "高位下拉", "0047": "上斜杠铃卧推",
  "0739": "腿举机", "0334": "哑铃侧平举", "1323": "坐姿绳索划船", "0241": "绳索下压",
  "0031": "杠铃弯举",
};

/**
 * 兼容导出：全身三练模板的 routines（openGym 导入查动作备注、旧测试用）。
 * 不再是种子计划——新用户种子是空白的，计划走新手向导/模板库/导入。
 */
export const SEED_ROUTINES: Routine[] =
  TEMPLATES.find((t) => t.id === "novice-abc")!.routines;

/**
 * 空白新人种子：无计划、无体重，身高/目标/蛋白质目标 0 = 未填。
 * 蛋白质目标未设时按体重×1.8 自动算（见 logic.effectiveProteinTarget）。
 */
export function seedState(): AppState {
  return {
    version: APP_VERSION,
    settings: { heightCm: 0, targetWeight: 0, proteinTarget: 0, kcalTarget: 0, restSec: 150, planMode: "weekday" },
    routines: [],
    weighIns: [],
    sessions: [],
    food: [],
    progressPhotos: [],
    customExercises: [],
    measurements: [],
    coachMemories: [],
    active: null,
  };
}

export const WEEK = ["", "周一", "周二", "周三", "周四", "周五", "周六", "周日"];

export const QUOTES = [
  "肌肉是吃出来、练出来、睡出来的", "今天多练一组，明天多壮一点", "重量会骗人，账本不会",
  "先把饭吃够，再谈天赋", "别怕慢，怕的是停", "每组多一次，就是进步", "身体记得你每一次认真",
  "别和别人比，和上周的自己比", "蛋白吃够，剩下的交给时间", "去健身房这件事，去了就赢一半",
  "深蹲不会辜负认真的人", "壮，是一天一天攒出来的", "今天的汗，是明天的围度", "动作标准比重量重要",
];

/** 每日一句，按日期确定，不可点换。 */
export function dailyQuote(date = new Date()): string {
  const seed = date.getFullYear() * 372 + (date.getMonth() + 1) * 31 + date.getDate();
  return QUOTES[seed % QUOTES.length];
}

export function todayStr(date = new Date()): string {
  return ymd(date);
}

export function dateKey(d: Date): string {
  return todayStr(d);
}
