import type { AppState, ExerciseDef, Routine } from "./types";

export const APP_VERSION = "0.3.0";

export const EX_NAMES: Record<string, string> = {
  "0043": "杠铃深蹲", "0025": "杠铃卧推", "0027": "杠铃划船", "0426": "哑铃站姿推举",
  "0586": "器械腿弯举", "0085": "罗马尼亚硬拉", "2330": "高位下拉", "0047": "上斜杠铃卧推",
  "0739": "腿举机", "0334": "哑铃侧平举", "1323": "坐姿绳索划船", "0241": "绳索下压",
  "0031": "杠铃弯举",
};

function ex(
  id: string, name: string, sets: number, repsMin: number, repsMax: number,
  inc: number, startWeight: number, note: string,
): ExerciseDef {
  return {
    exId: id, name, sets,
    reps: Math.round((repsMin + repsMax) / 2),
    repsMin, repsMax, inc, startWeight, note,
  };
}

/** 全身 A/B/C，周一/三/五。起始重量按 180cm / 55.2kg / 零基础保守估算。 */
export const SEED_ROUTINES: Routine[] = [
  { id: "mx6cwsg20mg5q", name: "全身 A · 深蹲/卧推/划船", weekday: 1, letter: "A", exercises: [
    ex("0043", "杠铃深蹲", 3, 6, 10, 2.5, 20, "空杆起步。脚掌踩稳，膝盖朝脚尖，背部中立。"),
    ex("0025", "杠铃卧推", 3, 6, 10, 2.5, 20, "空杆起步。肩胛收紧下沉，下放到胸骨中下部。"),
    ex("0027", "杠铃划船", 3, 8, 12, 2.5, 20, "躯干固定，肘贴身体拉向腹部，不用腰甩。"),
    ex("0426", "哑铃站姿推举", 3, 8, 12, 2, 6, "每只 6kg 起。收紧臀腹，垂直上推不后仰。"),
    ex("0586", "器械腿弯举", 2, 10, 15, 2.5, 15, "髋贴垫子，回放慢一点。"),
  ]},
  { id: "mx6cwsg28wzu5", name: "全身 B · 硬拉/下拉/上斜", weekday: 3, letter: "B", exercises: [
    ex("0085", "罗马尼亚硬拉", 3, 6, 10, 2.5, 30, "膝微屈固定，臀向后推，杠贴腿下放。"),
    ex("2330", "高位下拉", 3, 8, 12, 2.5, 25, "先沉肩再拉，拉到上胸，不后仰借力。"),
    ex("0047", "上斜杠铃卧推", 3, 6, 10, 2.5, 20, "空杆起步。肩胛收紧，下放到锁骨下方。"),
    ex("0739", "腿举机", 3, 10, 15, 5, 40, "脚掌踩满踏板，腰背不离靠垫。"),
    ex("0334", "哑铃侧平举", 3, 10, 15, 1, 4, "每只 4kg 起。抬到肩高即可，不耸肩。"),
  ]},
  { id: "mx6cwsg27hxtz", name: "全身 C · 深蹲/卧推/推举", weekday: 5, letter: "C", exercises: [
    ex("0043", "杠铃深蹲", 3, 6, 10, 2.5, 20, "空杆起步。脚掌踩稳，膝盖朝脚尖。"),
    ex("0025", "杠铃卧推", 3, 6, 10, 2.5, 20, "空杆起步。脚踩稳地面再推起。"),
    ex("1323", "坐姿绳索划船", 3, 8, 12, 2.5, 25, "胸口挺起，肘向后拉向腹部。"),
    ex("0426", "哑铃站姿推举", 3, 8, 12, 2, 6, "每只 6kg 起。核心收紧，避免后仰。"),
    ex("0241", "绳索下压", 2, 10, 15, 2.5, 12.5, "肘夹身体两侧，只有前臂移动。"),
    ex("0031", "杠铃弯举", 2, 8, 12, 2.5, 10, "手腕中立，肘不前后移动。"),
  ]},
];

export function seedState(): AppState {
  return {
    version: APP_VERSION,
    settings: { heightCm: 180, targetWeight: 65.2, proteinTarget: 105, restSec: 150 },
    routines: JSON.parse(JSON.stringify(SEED_ROUTINES)) as Routine[],
    weighIns: [{ id: 1, date: "2026-12-02", weight: 55.2 }],
    sessions: [],
    food: [],
    active: null,
  };
}

export const WEEK = ["", "周一", "周二", "周三", "周四", "周五", "周六", "周日"];

export const QUOTES = [
  "肌肉是吃出来、练出来、睡出来的", "今天多吃一口，明天多壮一点", "重量会骗人，账本不会",
  "先把饭吃够，再谈天赋", "瘦不是命，是热量没到位", "每组多一次，就是进步", "身体记得你每一次认真",
  "别和别人比，和上周的自己比", "蛋白吃够，剩下的交给时间", "去健身房这件事，去了就赢一半",
  "深蹲不会辜负认真吃饭的人", "壮，是一天一天攒出来的", "今天的汗，是明天的围度", "动作标准比重量重要",
];

/** 每日一句，按日期确定，不可点换。 */
export function dailyQuote(date = new Date()): string {
  const seed = date.getFullYear() * 372 + (date.getMonth() + 1) * 31 + date.getDate();
  return QUOTES[seed % QUOTES.length];
}

export function todayStr(date = new Date()): string {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

export function dateKey(d: Date): string {
  return todayStr(d);
}
