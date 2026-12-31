import type { MuscleId } from "./muscle";
import { entryMatchesAliases, exerciseAliases, isFutureDate } from "./logic";
import { exerciseProgress, type ProgressPoint } from "./stats";
import type { ExerciseDef, Session } from "./types";

/**
 * 内置动作库目录：常见动作的名称/肌群/器械/难度/要点/常见错误/替代动作，
 * 以及「加入计划」时的默认组数次数。肌群 id 与 muscle.ts 一致，
 * 动作名保证 muscleOfExercise 能映射回同一肌群（单测覆盖）。
 */

export type ExerciseLevel = "入门" | "进阶" | "挑战";

/** 动作模式：详情页小人演示动画按模式分类（components/ExerciseFigure.tsx）。 */
export type MovementPattern =
  | "squat" | "hinge" | "press" | "row" | "pulldown" | "overhead"
  | "lateral" | "curl" | "pushdown" | "legpress" | "legext" | "legcurl"
  | "calf" | "core" | "fly" | "shrug" | "carry" | "abduction" | "kickback"
  | "hipthrust" | "glutebridge" | "pushup" | "pullup" | "dip"
  | "legcurlseated" | "revfly" | "facepull" | "hyperext" | "cablefly"
  | "frontraise" | "straightarm" | "nordic" | "clamshell" | "cableabduction"
  | "cablecrunch" | "legraise" | "plank" | "deadbug" | "reversecrunch"
  | "russiantwist" | "sideplank" | "gripper" | "wristcurl" | "overheadext"
  | "frenchpress" | "tricepkickback" | "benchdip" | "pecdeck" | "revflymachine"
  | "cablerearfly" | "seatedcalf" | "legpresscalf" | "cossack" | "preacher"
  | "seatedrow" | "chestrow";

export const MOVEMENT_PATTERNS: MovementPattern[] = [
  "squat", "hinge", "press", "row", "pulldown", "overhead", "lateral",
  "curl", "pushdown", "legpress", "legext", "legcurl", "calf", "core",
  "fly", "shrug", "carry", "abduction", "kickback",
  "hipthrust", "glutebridge", "pushup", "pullup", "dip",
  "legcurlseated", "revfly", "facepull", "hyperext", "cablefly",
  "frontraise", "straightarm", "nordic", "clamshell", "cableabduction",
  "cablecrunch", "legraise", "plank", "deadbug", "reversecrunch",
  "russiantwist", "sideplank", "gripper", "wristcurl", "overheadext",
  "frenchpress", "tricepkickback", "benchdip", "pecdeck", "revflymachine",
  "cablerearfly", "seatedcalf", "legpresscalf", "cossack", "preacher",
  "seatedrow", "chestrow",
];

export const PATTERN_LABELS: Record<MovementPattern, string> = Object.fromEntries(
  MOVEMENT_PATTERNS.map((p) => [p, ({
  squat: "深蹲类", hinge: "髋铰链", press: "卧推推类", row: "划船拉类",
  pulldown: "下拉类", overhead: "推举类", lateral: "侧平举", curl: "弯举",
  pushdown: "下压", legpress: "腿举", legext: "腿屈伸", legcurl: "腿弯举",
  calf: "提踵", core: "卷腹核心", fly: "飞鸟夹胸", shrug: "耸肩",
  carry: "负重行走", abduction: "髋外展", kickback: "后踢",
  hipthrust: "臀推靠凳", glutebridge: "臀桥躺地", pushup: "俯卧撑",
  pullup: "引体悬垂", dip: "双杠臂屈伸", legcurlseated: "坐姿腿弯举",
  revfly: "俯身反向飞鸟", facepull: "面拉", hyperext: "山羊挺身",
  cablefly: "站姿绳索夹胸",
  frontraise: "前平举", straightarm: "直臂下压", nordic: "北欧腿弯举",
  clamshell: "蚌式开合", cableabduction: "站姿绳索髋外展",
  cablecrunch: "绳索卷腹", legraise: "悬垂举腿", plank: "平板支撑",
  deadbug: "死虫式", reversecrunch: "反向卷腹", russiantwist: "俄罗斯转体",
  sideplank: "侧平板支撑", gripper: "握力器捏握", wristcurl: "腕弯举",
  overheadext: "过头臂屈伸", frenchpress: "法式臂屈伸",
  tricepkickback: "俯身臂屈伸", benchdip: "凳上臂屈伸", pecdeck: "蝴蝶机夹胸",
  revflymachine: "器械反向飞鸟", cablerearfly: "绳索后束飞鸟",
  seatedcalf: "坐姿提踵", legpresscalf: "腿举机提踵", cossack: "哥萨克深蹲",
  preacher: "牧师凳弯举", seatedrow: "坐姿绳索划船", chestrow: "胸托划船",
} as Record<MovementPattern, string>)[p]]),
) as Record<MovementPattern, string>;

/** 每动作显式标注模式（单测保证目录内每个动作都有标注且合法）。 */
export const PATTERN_BY_NAME: Record<string, MovementPattern> = {
  杠铃卧推: "press", 上斜杠铃卧推: "press", 上斜哑铃卧推: "press",
  哑铃卧推: "press", 器械推胸: "press", 绳索夹胸: "cablefly",
  哑铃飞鸟: "fly", 俯卧撑: "pushup",
  杠铃划船: "row", 哑铃划船: "row", 坐姿绳索划船: "seatedrow",
  高位下拉: "pulldown", 引体向上: "pullup", 直臂下压: "straightarm",
  T杠划船: "row", 胸托划船: "chestrow",
  杠铃深蹲: "squat", 腿举机: "legpress", 哈克深蹲: "squat",
  哑铃分腿蹲: "squat", 器械腿屈伸: "legext", 史密斯深蹲: "squat",
  哑铃箭步蹲: "squat",
  罗马尼亚硬拉: "hinge", 哑铃罗马尼亚硬拉: "hinge", 杠铃硬拉: "hinge",
  器械腿弯举: "legcurl", 坐姿腿弯举: "legcurlseated", 山羊挺身: "hyperext",
  臀推: "hipthrust", 臀桥: "glutebridge", 坐姿髋外展: "abduction", 绳索后踢: "kickback",
  哑铃站姿推举: "overhead", 杠铃推举: "overhead", 器械推肩: "overhead",
  哑铃前平举: "frontraise", 阿诺德推举: "overhead",
  哑铃侧平举: "lateral", 绳索侧平举: "lateral", 器械侧平举: "lateral",
  面拉: "facepull", 反向飞鸟: "revflymachine", 绳索后束飞鸟: "cablerearfly",
  杠铃弯举: "curl", 哑铃弯举: "curl", 锤式弯举: "curl",
  绳索弯举: "curl", 牧师凳弯举: "preacher",
  绳索下压: "pushdown", 双杠臂屈伸: "dip", 过头臂屈伸: "overheadext",
  杠铃法式臂屈伸: "frenchpress", 器械臂屈伸: "pushdown",
  站姿提踵: "calf", 坐姿提踵: "seatedcalf", 腿举机提踵: "legpresscalf",
  绳索卷腹: "cablecrunch", 卷腹: "core", 悬垂举腿: "legraise",
  平板支撑: "plank", 死虫式: "deadbug",
  哑铃耸肩: "shrug", 杠铃耸肩: "shrug", 哑铃腕弯举: "wristcurl",
  农夫行走: "carry",
  下斜杠铃卧推: "press", 蝴蝶机夹胸: "pecdeck", 上斜绳索夹胸: "cablefly",
  跪姿俯卧撑: "pushup", 负重俯卧撑: "pushup",
  对握高位下拉: "pulldown", 单臂绳索划船: "row", 器械划船: "chestrow",
  反握杠铃划船: "row", 负重引体向上: "pullup",
  自重深蹲: "squat", 保加利亚分腿蹲: "squat", 杠铃颈前深蹲: "squat",
  哥萨克深蹲: "cossack", 倒蹬机: "legpress",
  哑铃直腿硬拉: "hinge", 直腿硬拉: "hinge", 单腿罗马尼亚硬拉: "hinge",
  北欧腿弯举: "nordic",
  蚌式开合: "clamshell", 单腿臀桥: "glutebridge", 史密斯臀推: "hipthrust",
  站姿绳索髋外展: "cableabduction", 单腿臀推: "hipthrust",
  绳索前平举: "frontraise", 坐姿哑铃推举: "overhead", 借力杠铃推举: "overhead",
  单臂绳索侧平举: "lateral", 绳索交叉侧平举: "lateral",
  暂停哑铃侧平举: "lateral",
  哑铃俯身飞鸟: "revfly", 单臂绳索后束飞鸟: "cablerearfly",
  哑铃交替弯举: "curl", 靠墙杠铃弯举: "curl",
  凳上臂屈伸: "benchdip", 绳索过头臂屈伸: "overheadext", 俯身哑铃臂屈伸: "tricepkickback",
  单腿站姿提踵: "calf", 负重单腿提踵: "calf",
  反向卷腹: "reversecrunch", 俄罗斯转体: "russiantwist", 侧平板支撑: "sideplank",
  绳索耸肩: "shrug", 暂停杠铃耸肩: "shrug",
  握力器捏握: "gripper", 杠铃卷腕: "wristcurl", 负重农夫行走: "carry",
};

export interface CatalogExercise {
  name: string;
  muscle: MuscleId;
  pattern: MovementPattern;
  equipment: string;
  level: ExerciseLevel;
  /** 要点一句话 */
  cue: string;
  /** 常见错误 */
  mistake: string;
  /** 替代动作（目录内动作名） */
  alternatives: string[];
  sets: number;
  repsMin: number;
  repsMax: number;
  inc: number;
  startWeight: number;
}

type Row = [
  name: string, muscle: MuscleId, equipment: string, level: ExerciseLevel,
  cue: string, mistake: string, alternatives: string[],
  sets: number, repsMin: number, repsMax: number, inc: number, startWeight: number,
];

const ROWS: Row[] = [
  /* ---------- 胸 ---------- */
  ["杠铃卧推", "chest", "杠铃", "进阶", "肩胛收紧下沉，杠下放到胸骨中下部，脚掌踩稳发力。", "手腕后折、杠落点太靠脖子、臀部离凳借力。", ["哑铃卧推", "器械推胸", "俯卧撑"], 3, 6, 10, 2.5, 20],
  ["上斜杠铃卧推", "chest", "杠铃", "进阶", "凳面 30 度左右，下放到锁骨下方，偏上胸。", "角度太陡变成肩推、耸肩代偿。", ["上斜哑铃卧推", "器械推胸"], 3, 6, 10, 2.5, 20],
  ["上斜哑铃卧推", "chest", "哑铃", "入门", "哑铃轨迹呈弧线合拢，底部拉伸感明显。", "哑铃相撞、下降太深拉伤肩前。", ["上斜杠铃卧推", "绳索夹胸"], 3, 8, 12, 2, 8],
  ["哑铃卧推", "chest", "哑铃", "入门", "手腕中立，推起时哑铃向中间靠拢。", "肘部外展 90 度压肩、借惯性弹起。", ["杠铃卧推", "器械推胸"], 3, 8, 12, 2, 10],
  ["器械推胸", "chest", "器械", "入门", "肩胛贴靠垫，推到手臂将直不锁死。", "座椅太低变成肩推、回放撞片。", ["哑铃卧推", "俯卧撑"], 3, 8, 12, 2.5, 20],
  ["绳索夹胸", "chest", "绳索", "入门", "肘微屈固定，像抱大树一样合拢，顶峰挤压。", "弯肘变成推、身体前后晃借力。", ["哑铃飞鸟", "器械推胸"], 3, 10, 15, 2.5, 10],
  ["哑铃飞鸟", "chest", "哑铃", "进阶", "肘微屈固定，下放到胸部有拉伸感即可。", "下放过深、重量太大变成卧推。", ["绳索夹胸", "器械推胸"], 3, 10, 15, 1, 5],
  ["俯卧撑", "chest", "徒手", "入门", "身体一条线，胸口接近地面，肘约 45 度。", "塌腰撅臀、只动脖子凑数。", ["器械推胸", "哑铃卧推"], 3, 8, 20, 0, 0],
  ["下斜杠铃卧推", "chest", "杠铃", "进阶", "凳面下斜约 15 度，杠下放到胸骨下缘，脚勾稳固定垫。", "下斜角度太大冲血头晕、杠落点太靠肚子。", ["杠铃卧推", "器械推胸"], 3, 6, 10, 2.5, 20],
  ["蝴蝶机夹胸", "chest", "器械", "入门", "座椅调到把手与胸同高，肘微屈合拢，顶峰挤压停顿。", "座椅太低耸肩、回放过深拉肩前。", ["绳索夹胸", "哑铃飞鸟"], 3, 10, 15, 2.5, 15],
  ["上斜绳索夹胸", "chest", "绳索", "进阶", "滑轮调低，双手由下向上合拢到下巴高度，偏上胸。", "弯肘变成推举、身体后仰借力。", ["绳索夹胸", "上斜哑铃卧推"], 3, 10, 15, 2.5, 7.5],
  ["跪姿俯卧撑", "chest", "徒手", "入门", "膝盖着地垫软垫，头到膝一条线，胸口接近地面。", "撅臀只动上半身、塌腰凑数。", ["俯卧撑", "器械推胸"], 3, 8, 15, 0, 0],
  ["负重俯卧撑", "chest", "徒手", "挑战", "背包或杠铃片稳放上背，身体一条线全程控制。", "负重滑到腰上压腰、塌腰凑数。", ["杠铃卧推", "器械推胸"], 3, 6, 12, 2.5, 5],
  /* ---------- 背 ---------- */
  ["杠铃划船", "back", "杠铃", "进阶", "躯干约 45 度固定，肘贴身体拉向腹部。", "用腰甩动、站得太直变成耸肩。", ["哑铃划船", "坐姿绳索划船"], 3, 8, 12, 2.5, 20],
  ["哑铃划船", "back", "哑铃", "入门", "单手扶凳，肘贴身体拉向髋部，背部不旋转。", "扭腰借力、只用手臂拉。", ["杠铃划船", "坐姿绳索划船"], 3, 8, 12, 2, 10],
  ["坐姿绳索划船", "back", "绳索", "入门", "胸口挺起，先沉肩再把肘拉向腹部。", "身体前后大幅摇摆、耸肩。", ["杠铃划船", "高位下拉"], 3, 8, 12, 2.5, 25],
  ["高位下拉", "back", "器械", "入门", "先沉肩再拉，拉到上胸，控制回放。", "后仰借力、拉到脖子后面。", ["引体向上", "直臂下压"], 3, 8, 12, 2.5, 25],
  ["引体向上", "back", "徒手", "挑战", "先沉肩启动，胸口向杆靠，下放至手臂伸直。", "摆动借力、只做半程。", ["高位下拉", "直臂下压"], 3, 5, 10, 2.5, 0],
  ["直臂下压", "back", "绳索", "入门", "肘微屈固定，用背阔把杆压向大腿。", "弯肘变成下压三头、弯腰借力。", ["高位下拉", "坐姿绳索划船"], 3, 10, 15, 2.5, 12.5],
  ["T杠划船", "back", "杠铃", "进阶", "胸贴垫或俯身固定，拉向腹部下缘。", "腰部代偿起身、耸肩。", ["杠铃划船", "哑铃划船"], 3, 8, 12, 2.5, 20],
  ["胸托划船", "back", "器械", "入门", "胸贴垫固定，肘向后拉，顶峰夹肩胛。", "胸离垫借力、重量大到拉不全程。", ["坐姿绳索划船", "杠铃划船"], 3, 8, 12, 2.5, 20],
  ["对握高位下拉", "back", "器械", "入门", "对握把手拉到上胸，肘贴身体向下沉，先沉肩再拉。", "后仰借力、拉到肚子变成划船。", ["高位下拉", "引体向上"], 3, 8, 12, 2.5, 25],
  ["单臂绳索划船", "back", "绳索", "进阶", "单手拉向髋部，躯干不旋转，另一手扶膝或架子。", "扭腰借力、耸肩拉。", ["哑铃划船", "坐姿绳索划船"], 3, 8, 12, 2.5, 12.5],
  ["器械划船", "back", "器械", "入门", "胸贴垫或坐稳，肘向后拉，顶峰夹肩胛停顿。", "身体前后晃、重量大到只做半程。", ["坐姿绳索划船", "胸托划船"], 3, 8, 12, 2.5, 20],
  ["反握杠铃划船", "back", "杠铃", "进阶", "反握与肩同宽，躯干约 45 度，杠拉向肚脐。", "站太直变成耸肩、用腰甩动。", ["杠铃划船", "哑铃划船"], 3, 8, 12, 2.5, 20],
  ["负重引体向上", "back", "徒手", "挑战", "腰带挂片或背包负重，先沉肩再拉，胸口向杆靠。", "摆动借力、负重晃动失控。", ["引体向上", "高位下拉"], 3, 4, 8, 2.5, 5],
  /* ---------- 股四头 ---------- */
  ["杠铃深蹲", "quads", "杠铃", "进阶", "脚掌踩稳，膝盖朝脚尖，背部中立蹲到大腿平行。", "膝盖内扣、脚跟离地、弓背。", ["腿举机", "哈克深蹲", "哑铃分腿蹲"], 3, 6, 10, 2.5, 20],
  ["腿举机", "quads", "器械", "入门", "脚掌踩满踏板，腰背不离靠垫，膝盖不锁死。", "下放太深卷尾骨、手推膝盖借力。", ["杠铃深蹲", "器械腿屈伸"], 3, 10, 15, 5, 40],
  ["哈克深蹲", "quads", "器械", "进阶", "背贴靠垫，脚位靠前偏臀、靠后偏股四。", "膝盖内扣、底部弹起。", ["杠铃深蹲", "腿举机"], 3, 8, 12, 5, 30],
  ["哑铃分腿蹲", "quads", "哑铃", "进阶", "躯干微前倾，前脚掌踩稳垂直下蹲。", "后脚蹬地借力、膝盖内扣。", ["杠铃深蹲", "腿举机"], 3, 8, 12, 2, 8],
  ["器械腿屈伸", "quads", "器械", "入门", "顶峰停一秒，慢放，脚尖朝上。", "甩动借力、座椅没调好压膝。", ["腿举机", "杠铃深蹲"], 3, 10, 15, 2.5, 20],
  ["史密斯深蹲", "quads", "器械", "入门", "脚位略前于杠，轨迹固定适合找感觉。", "脚太靠后膝压力大、锁膝休息。", ["杠铃深蹲", "哈克深蹲"], 3, 8, 12, 2.5, 20],
  ["哑铃箭步蹲", "quads", "哑铃", "进阶", "步幅适中，躯干直立，前膝朝脚尖。", "步幅太小膝过冲、身体左右晃。", ["哑铃分腿蹲", "腿举机"], 3, 8, 12, 2, 8],
  ["自重深蹲", "quads", "徒手", "入门", "脚与肩同宽，臀向后坐蹲到大腿平行，站起夹臀。", "膝盖内扣、脚跟离地。", ["哑铃分腿蹲", "腿举机"], 3, 12, 20, 0, 0],
  ["保加利亚分腿蹲", "quads", "哑铃", "挑战", "后脚背搭凳，前脚踩稳垂直下蹲，躯干微前倾。", "前脚离凳太近膝压力大、身体左右晃。", ["哑铃分腿蹲", "哑铃箭步蹲"], 3, 8, 12, 2, 6],
  ["杠铃颈前深蹲", "quads", "杠铃", "挑战", "杠架在锁骨与肩前，肘抬高，躯干更直立下蹲。", "肘下掉杠往前滚、弓背。", ["杠铃深蹲", "哈克深蹲"], 3, 5, 8, 2.5, 20],
  ["哥萨克深蹲", "quads", "哑铃", "进阶", "宽站距向一侧深蹲，另一腿伸直脚尖勾起。", "膝盖内扣、脚跟离地弹起。", ["哑铃分腿蹲", "自重深蹲"], 3, 8, 12, 2, 6],
  ["倒蹬机", "quads", "器械", "入门", "背腰贴紧靠垫，脚掌踩满踏板，膝盖不锁死。", "下放太深卷尾骨、手推膝盖借力。", ["腿举机", "器械腿屈伸"], 3, 10, 15, 5, 40],
  /* ---------- 腘绳肌 ---------- */
  ["罗马尼亚硬拉", "hamstrings", "杠铃", "进阶", "膝微屈固定，臀向后推，杠贴腿下放到拉伸感。", "弯腰够地、杠离身体太远。", ["哑铃罗马尼亚硬拉", "器械腿弯举"], 3, 6, 10, 2.5, 30],
  ["哑铃罗马尼亚硬拉", "hamstrings", "哑铃", "入门", "哑铃贴腿，臀后推，背部保持中立。", "下蹲变成深蹲、弓背。", ["罗马尼亚硬拉", "器械腿弯举"], 3, 8, 12, 2, 10],
  ["杠铃硬拉", "hamstrings", "杠铃", "挑战", "杠贴小腿，背部中立，蹬地站起锁髋。", "弓背拉、杠绕膝盖走弧线。", ["罗马尼亚硬拉", "臀推"], 3, 4, 6, 5, 40],
  ["器械腿弯举", "hamstrings", "器械", "入门", "髋贴垫子，勾到顶峰停顿，回放慢一点。", "抬臀借力、回放砸片。", ["坐姿腿弯举", "罗马尼亚硬拉"], 3, 10, 15, 2.5, 15],
  ["坐姿腿弯举", "hamstrings", "器械", "入门", "大腿压紧垫子，全程控制不借惯性。", "身体前倾借力、半程。", ["器械腿弯举", "哑铃罗马尼亚硬拉"], 3, 10, 15, 2.5, 15],
  ["山羊挺身", "hamstrings", "器械", "入门", "髋为轴折叠，臀腿发力起身不反弓腰。", "用腰甩起、过度后仰。", ["罗马尼亚硬拉", "臀推"], 3, 10, 15, 2.5, 0],
  ["哑铃直腿硬拉", "hamstrings", "哑铃", "入门", "膝几乎伸直只微屈，臀后推，哑铃贴腿下放到拉伸感。", "弓背够地、膝盖锁死硬拉。", ["罗马尼亚硬拉", "器械腿弯举"], 3, 8, 12, 2, 8],
  ["直腿硬拉", "hamstrings", "杠铃", "进阶", "膝微屈固定，杠贴腿，靠腘绳拉伸感决定下放深度。", "下放过深弓背、杠离身体太远。", ["罗马尼亚硬拉", "哑铃直腿硬拉"], 3, 6, 10, 2.5, 30],
  ["单腿罗马尼亚硬拉", "hamstrings", "哑铃", "挑战", "单腿站稳，髋摆正不外翻，后腿与躯干一条线。", "骨盆旋转打开、扶墙借力太多。", ["哑铃罗马尼亚硬拉", "罗马尼亚硬拉"], 3, 8, 12, 2, 6],
  ["北欧腿弯举", "hamstrings", "徒手", "挑战", "脚踝固定，膝下垫软垫，身体一条线缓慢前倾，腘绳刹车。", "髋部折叠卸力、直接砸向地面。", ["坐姿腿弯举", "罗马尼亚硬拉"], 3, 4, 8, 0, 0],
  /* ---------- 臀 ---------- */
  ["臀推", "glutes", "杠铃", "进阶", "上背靠凳，下巴收紧，顶峰夹臀停一秒。", "腰部反弓代偿、脚位太远练到腘绳。", ["臀桥", "绳索后踢"], 3, 8, 12, 5, 30],
  ["臀桥", "glutes", "徒手", "入门", "脚跟发力，顶峰夹臀，肋骨不外翻。", "腰部顶起代替臀发力。", ["臀推", "坐姿髋外展"], 3, 12, 20, 0, 0],
  ["坐姿髋外展", "glutes", "器械", "入门", "躯干微前倾，膝盖向外打开顶峰停顿。", "身体后仰借力、回放撞片。", ["绳索后踢", "臀桥"], 3, 12, 20, 2.5, 20],
  ["绳索后踢", "glutes", "绳索", "入门", "髋为轴向后踢，骨盆不旋转。", "腰部反弓、摆动借力。", ["坐姿髋外展", "臀推"], 3, 10, 15, 2.5, 7.5],
  ["蚌式开合", "glutes", "徒手", "入门", "侧卧屈膝脚跟相贴，膝盖像蚌壳打开，骨盆不动。", "骨盆后翻借力、幅度贪大。", ["坐姿髋外展", "臀桥"], 3, 12, 20, 0, 0],
  ["单腿臀桥", "glutes", "徒手", "进阶", "单脚踩地另一腿抬起，顶峰夹臀，骨盆保持水平。", "骨盆侧倾、腰部顶起代偿。", ["臀桥", "臀推"], 3, 10, 15, 0, 0],
  ["史密斯臀推", "glutes", "器械", "进阶", "上背靠凳，杠落在髋褶处垫护垫，顶峰夹臀停顿。", "脚位太远练到腘绳、腰部反弓。", ["臀推", "单腿臀推"], 3, 8, 12, 5, 30],
  ["站姿绳索髋外展", "glutes", "绳索", "进阶", "脚踝套环，站稳扶架，腿向侧方打开骨盆不倾斜。", "身体侧倾借力、摆动甩腿。", ["坐姿髋外展", "绳索后踢"], 3, 10, 15, 2.5, 5],
  ["单腿臀推", "glutes", "哑铃", "挑战", "上背靠凳单脚踩地，哑铃放髋部，顶峰骨盆水平。", "骨盆下沉旋转、脚位太远。", ["臀推", "单腿臀桥"], 3, 8, 12, 2, 8],
  /* ---------- 肩前束 ---------- */
  ["哑铃站姿推举", "frontDelt", "哑铃", "进阶", "收紧臀腹，垂直上推不后仰。", "腰部反弓、哑铃轨迹太靠前。", ["器械推肩", "杠铃推举"], 3, 8, 12, 2, 6],
  ["杠铃推举", "frontDelt", "杠铃", "挑战", "杠贴脸直上，头在杠下穿过，臀腹收紧。", "后仰借力、杠轨迹绕远。", ["哑铃站姿推举", "器械推肩"], 3, 5, 8, 2.5, 20],
  ["器械推肩", "frontDelt", "器械", "入门", "腰背贴靠垫，推到手臂将直不耸肩。", "座椅太低、锁死休息。", ["哑铃站姿推举", "哑铃前平举"], 3, 8, 12, 2.5, 15],
  ["哑铃前平举", "frontDelt", "哑铃", "入门", "抬到肩高，身体不晃，慢放。", "甩动借力、抬过头顶。", ["器械推肩", "哑铃站姿推举"], 3, 10, 15, 1, 4],
  ["阿诺德推举", "frontDelt", "哑铃", "进阶", "掌心由内旋到外，旋转与上推同步。", "重量太大动作变形、耸肩。", ["哑铃站姿推举", "器械推肩"], 3, 8, 12, 2, 6],
  ["绳索前平举", "frontDelt", "绳索", "入门", "背对滑轮，绳从腿间过，抬到肩高慢放。", "身体后仰甩起、抬过头顶。", ["哑铃前平举", "器械推肩"], 3, 10, 15, 2.5, 5],
  ["坐姿哑铃推举", "frontDelt", "哑铃", "进阶", "靠背坐稳，哑铃在耳侧垂直上推，顶部不相撞。", "腰离靠背反弓、耸肩借力。", ["哑铃站姿推举", "器械推肩"], 3, 8, 12, 2, 6],
  ["借力杠铃推举", "frontDelt", "杠铃", "挑战", "膝微屈借腿蹬力把杠推过头，顶部锁稳站直。", "下蹲太深变深蹲、腰反弓接杠。", ["器械推肩", "哑铃站姿推举"], 3, 5, 8, 2.5, 25],
  /* ---------- 肩中束 ---------- */
  ["哑铃侧平举", "sideDelt", "哑铃", "入门", "肘微屈，抬到肩高即可，小指略高。", "耸肩借力、甩动起势。", ["绳索侧平举", "器械侧平举"], 3, 10, 15, 1, 4],
  ["绳索侧平举", "sideDelt", "绳索", "入门", "绳索从身后过，全程张力不断。", "身体侧倾借力、抬太高。", ["哑铃侧平举", "器械侧平举"], 3, 10, 15, 2.5, 5],
  ["器械侧平举", "sideDelt", "器械", "入门", "肘部贴垫，抬到肩高停顿。", "借惯性弹起、耸肩。", ["哑铃侧平举", "绳索侧平举"], 3, 10, 15, 2.5, 10],
  ["单臂绳索侧平举", "sideDelt", "绳索", "进阶", "绳从身后绕过，单臂抬到肩高，躯干不侧倾。", "侧倾借力、耸肩。", ["绳索侧平举", "哑铃侧平举"], 3, 10, 15, 2.5, 5],
  ["绳索交叉侧平举", "sideDelt", "绳索", "进阶", "双手交叉握对侧把手，同时向两侧打开到肩高。", "弯肘拉绳、身体晃动。", ["绳索侧平举", "器械侧平举"], 3, 10, 15, 2.5, 5],
  ["暂停哑铃侧平举", "sideDelt", "哑铃", "挑战", "抬到肩高停 2 秒再慢放 3 秒，全程不耸肩。", "借惯性甩到顶、停顿时耸肩。", ["单臂绳索侧平举", "器械侧平举"], 3, 8, 12, 1, 3],
  /* ---------- 肩后束 ---------- */
  ["面拉", "rearDelt", "绳索", "入门", "拉向眉心并外旋，像做双肱二展示。", "拉太低变成划船、耸肩。", ["反向飞鸟", "绳索后束飞鸟"], 3, 12, 15, 2.5, 10],
  ["反向飞鸟", "rearDelt", "器械", "入门", "胸贴垫，肘微屈向两侧打开。", "用背阔和斜方代偿、甩动。", ["面拉", "绳索后束飞鸟"], 3, 10, 15, 2.5, 10],
  ["绳索后束飞鸟", "rearDelt", "绳索", "进阶", "双手交叉拉绳，肘固定向两侧打开。", "弯肘变成划船、身体晃动。", ["反向飞鸟", "面拉"], 3, 12, 15, 2.5, 5],
  ["哑铃俯身飞鸟", "rearDelt", "哑铃", "进阶", "俯身约 45 度或胸靠斜凳，肘微屈向两侧打开。", "用背阔划船代偿、甩动借力。", ["反向飞鸟", "面拉"], 3, 10, 15, 1, 4],
  ["单臂绳索后束飞鸟", "rearDelt", "绳索", "挑战", "滑轮与肩同高，单臂横向打开，躯干不旋转。", "扭腰借力、弯肘变成划船。", ["反向飞鸟", "面拉"], 3, 10, 15, 2.5, 5],
  /* ---------- 肱二头 ---------- */
  ["杠铃弯举", "biceps", "杠铃", "入门", "手腕中立，肘贴身体不前后移动。", "身体后仰甩起、肘前移借肩。", ["哑铃弯举", "绳索弯举"], 3, 8, 12, 2.5, 10],
  ["哑铃弯举", "biceps", "哑铃", "入门", "肘固定，顶峰挤压，慢放至手臂伸直。", "交替时身体旋转借力。", ["杠铃弯举", "锤式弯举"], 3, 10, 15, 1, 6],
  ["锤式弯举", "biceps", "哑铃", "入门", "掌心相对，兼顾肱肌与前臂。", "肘部漂移、甩动。", ["哑铃弯举", "绳索弯举"], 3, 10, 15, 1, 6],
  ["绳索弯举", "biceps", "绳索", "入门", "全程张力，顶峰停一秒。", "身体后仰、肘前移。", ["杠铃弯举", "哑铃弯举"], 3, 10, 15, 2.5, 10],
  ["牧师凳弯举", "biceps", "器械", "进阶", "大臂贴垫固定，底部不完全锁死。", "底部弹起拉伤、肩部借力。", ["绳索弯举", "哑铃弯举"], 3, 8, 12, 2.5, 10],
  ["哑铃交替弯举", "biceps", "哑铃", "入门", "左右交替弯举，一侧顶峰挤压，另一侧完全伸直。", "身体旋转甩起、肘前后漂移。", ["哑铃弯举", "锤式弯举"], 3, 10, 15, 1, 6],
  ["靠墙杠铃弯举", "biceps", "杠铃", "挑战", "后背与臀贴墙，肘贴身体严格弯举不借力。", "臀离墙顶髋借力、肘前移。", ["牧师凳弯举", "绳索弯举"], 3, 6, 10, 2.5, 10],
  /* ---------- 肱三头 ---------- */
  ["绳索下压", "triceps", "绳索", "入门", "肘夹身体两侧，只有前臂移动，底部张开绳头。", "身体前倾压重量、肘部漂移。", ["双杠臂屈伸", "过头臂屈伸"], 3, 10, 15, 2.5, 12.5],
  ["双杠臂屈伸", "triceps", "徒手", "挑战", "躯干直立偏三头，下放到大臂平行。", "下放太深压肩、摆动借力。", ["绳索下压", "器械臂屈伸"], 3, 6, 12, 2.5, 0],
  ["过头臂屈伸", "triceps", "哑铃", "进阶", "大臂贴耳固定，哑铃下放到脑后拉伸。", "肘部外张、腰部反弓。", ["绳索下压", "杠铃法式臂屈伸"], 3, 10, 15, 2, 8],
  ["杠铃法式臂屈伸", "triceps", "杠铃", "进阶", "大臂垂直地面，杠下放到额头上方。", "肘部外张、肩部参与太多。", ["过头臂屈伸", "绳索下压"], 3, 8, 12, 2.5, 10],
  ["器械臂屈伸", "triceps", "器械", "入门", "背贴靠垫，推到底停顿慢放。", "耸肩、回放撞片。", ["绳索下压", "双杠臂屈伸"], 3, 10, 15, 2.5, 20],
  ["凳上臂屈伸", "triceps", "徒手", "入门", "双手撑凳边，臀贴凳沿下沉，肘向后不外张。", "下沉太深压肩、臀离凳太远。", ["绳索下压", "器械臂屈伸"], 3, 8, 15, 0, 0],
  ["绳索过头臂屈伸", "triceps", "绳索", "进阶", "背对滑轮绳过头顶，大臂贴耳固定，只动前臂。", "肘外张、腰部反弓。", ["过头臂屈伸", "绳索下压"], 3, 10, 15, 2.5, 10],
  ["俯身哑铃臂屈伸", "triceps", "哑铃", "进阶", "俯身大臂贴身体平行地面，前臂向后伸直顶峰停顿。", "大臂下掉借力、甩动哑铃。", ["绳索下压", "过头臂屈伸"], 3, 10, 15, 1, 4],
  /* ---------- 小腿 ---------- */
  ["站姿提踵", "calves", "器械", "入门", "前脚掌踩台阶，顶峰停顿，底部拉伸。", "弹跳借力、幅度太小。", ["坐姿提踵", "腿举机提踵"], 3, 10, 15, 2.5, 20],
  ["坐姿提踵", "calves", "器械", "入门", "膝盖压垫，慢起慢放全幅度。", "借惯性弹、半程。", ["站姿提踵", "腿举机提踵"], 3, 12, 20, 2.5, 15],
  ["腿举机提踵", "calves", "器械", "入门", "前脚掌踩踏板下缘，膝盖微屈固定。", "膝盖锁死或弯曲借力。", ["站姿提踵", "坐姿提踵"], 3, 12, 20, 5, 40],
  ["单腿站姿提踵", "calves", "徒手", "进阶", "单脚前掌踩台阶扶墙保持平衡，顶峰停顿底部拉伸。", "弹跳借力、扶墙推起身体。", ["站姿提踵", "坐姿提踵"], 3, 10, 15, 0, 0],
  ["负重单腿提踵", "calves", "哑铃", "挑战", "一手提哑铃一手扶墙，单脚全幅度提踵慢放。", "幅度变小、身体侧倾。", ["站姿提踵", "坐姿提踵"], 3, 8, 12, 2, 8],
  /* ---------- 腹 ---------- */
  ["绳索卷腹", "abs", "绳索", "入门", "跪姿抱绳，卷腹发力不是用手拉绳。", "髋部折叠代替卷腹、拉绳借力。", ["卷腹", "悬垂举腿"], 3, 10, 15, 2.5, 15],
  ["卷腹", "abs", "徒手", "入门", "下背贴地，肩胛离地即可，慢放。", "抱头拉脖子、借惯性起身。", ["绳索卷腹", "死虫式"], 3, 12, 20, 0, 0],
  ["悬垂举腿", "abs", "徒手", "挑战", "不晃动，骨盆后倾把双腿卷起。", "摆动借力、只抬腿不卷骨盆。", ["绳索卷腹", "卷腹"], 3, 8, 15, 0, 0],
  ["平板支撑", "abs", "徒手", "入门", "臀腹收紧身体一条线，不塌腰不撅臀。", "塌腰、憋气、臀部抬太高。", ["死虫式", "卷腹"], 3, 30, 60, 0, 0],
  ["死虫式", "abs", "徒手", "入门", "下背贴地，对侧手脚缓慢伸展。", "下背离地、动作太快。", ["平板支撑", "卷腹"], 3, 8, 12, 0, 0],
  ["反向卷腹", "abs", "徒手", "入门", "仰卧屈膝，骨盆卷起臀部离地，不靠摆腿。", "摆腿借惯性、手撑地推。", ["卷腹", "悬垂举腿"], 3, 10, 15, 0, 0],
  ["俄罗斯转体", "abs", "哑铃", "进阶", "坐姿微后倾抱哑铃，躯干整体左右转，左右交替计数。", "只摆手臂、弓背塌腰。", ["卷腹", "绳索卷腹"], 3, 10, 16, 1, 4],
  ["侧平板支撑", "abs", "徒手", "入门", "肘撑身体一条线，髋不下沉，左右两侧都做。", "髋下沉、身体前倾旋转。", ["平板支撑", "死虫式"], 3, 20, 45, 0, 0],
  /* ---------- 斜方 / 前臂 ---------- */
  ["哑铃耸肩", "traps", "哑铃", "入门", "肩膀直上直下，顶峰停一秒。", "绕肩画圈、借腿蹬力。", ["杠铃耸肩", "面拉"], 3, 10, 15, 2, 12],
  ["杠铃耸肩", "traps", "杠铃", "进阶", "杠贴大腿，耸到最高停顿慢放。", "弯肘借力、幅度太小。", ["哑铃耸肩", "农夫行走"], 3, 8, 12, 5, 40],
  ["哑铃腕弯举", "forearms", "哑铃", "入门", "前臂贴凳固定，只动手腕卷起。", "大臂参与、幅度过大拉伤。", ["农夫行走", "锤式弯举"], 3, 12, 20, 1, 4],
  ["农夫行走", "forearms", "哑铃", "进阶", "双手提重物挺胸行走，步伐稳。", "含胸驼背、步子太碎晃动。", ["哑铃腕弯举", "杠铃耸肩"], 3, 20, 40, 2, 16],
  ["绳索耸肩", "traps", "绳索", "入门", "双手握低位把手，肩直上直下，顶峰停顿。", "绕肩画圈、弯肘拉绳。", ["哑铃耸肩", "面拉"], 3, 12, 15, 2.5, 15],
  ["暂停杠铃耸肩", "traps", "杠铃", "挑战", "耸到最高停 3 秒慢放，杠贴大腿不弯肘。", "借腿蹬力、停顿时松肩。", ["哑铃耸肩", "农夫行走"], 3, 8, 12, 5, 40],
  ["握力器捏握", "forearms", "器械", "入门", "握力器完全捏合停 1 秒，左右手交替做满次数。", "只捏半程、甩手腕借力。", ["农夫行走", "哑铃腕弯举"], 3, 10, 15, 0, 0],
  ["杠铃卷腕", "forearms", "杠铃", "进阶", "前臂贴凳或大腿固定，手腕卷起杠铃顶峰停顿。", "大臂参与抬杠、幅度过大拉伤。", ["哑铃腕弯举", "农夫行走"], 3, 12, 20, 2.5, 10],
  ["负重农夫行走", "forearms", "哑铃", "挑战", "双手提更重哑铃挺胸快走，握不住就放下休息再续。", "含胸耸肩、步子太碎晃动。", ["杠铃耸肩", "哑铃腕弯举"], 3, 20, 40, 2, 20],
];

export const EXERCISE_CATALOG: CatalogExercise[] = ROWS.map(
  ([name, muscle, equipment, level, cue, mistake, alternatives,
    sets, repsMin, repsMax, inc, startWeight]) => ({
    name, muscle, pattern: PATTERN_BY_NAME[name] ?? "squat",
    equipment, level, cue, mistake, alternatives,
    sets, repsMin, repsMax, inc, startWeight,
  }),
);

/** B站教学视频搜索链接（详情页「看教学视频」按钮，网页回退用）。 */
export function bilibiliSearchUrl(name: string): string {
  return `https://search.bilibili.com/all?keyword=${encodeURIComponent(`${name} 教学`)}`;
}

/** B站 App 直达搜索 scheme（未装 App 时由原生层回退网页）。 */
export function bilibiliAppUrl(name: string): string {
  return `bilibili://search?keyword=${encodeURIComponent(`${name} 教学`)}`;
}

export function catalogByName(name: string): CatalogExercise | null {
  return EXERCISE_CATALOG.find((e) => e.name === name) ?? null;
}

/** 按肌群筛选 + 关键词搜索（名称/器械/肌群名）。 */
export function filterCatalog(
  muscle: MuscleId | "all", keyword: string, muscleName: (id: MuscleId) => string,
): CatalogExercise[] {
  const kw = keyword.trim().toLowerCase();
  return EXERCISE_CATALOG.filter((e) => {
    if (muscle !== "all" && e.muscle !== muscle) return false;
    if (!kw) return true;
    return e.name.toLowerCase().includes(kw)
      || e.equipment.toLowerCase().includes(kw)
      || muscleName(e.muscle).toLowerCase().includes(kw);
  });
}

/** 目录动作 → 计划动作定义（加入计划用）。 */
export function catalogToExerciseDef(e: CatalogExercise): ExerciseDef {
  return {
    exId: `lib-${e.name}`,
    name: e.name,
    sets: e.sets,
    reps: Math.round((e.repsMin + e.repsMax) / 2),
    repsMin: e.repsMin,
    repsMax: e.repsMax,
    inc: e.inc,
    startWeight: e.startWeight,
    note: e.cue,
    muscle: e.muscle,
    equipment: e.equipment,
  };
}

/** 难度档位序：入门 0 / 进阶 1 / 挑战 2，进阶退阶推导与详情页难度点共用。 */
export const LEVEL_ORDER: Record<ExerciseLevel, number> = {
  入门: 0, 进阶: 1, 挑战: 2,
};

export interface RelatedExercises {
  /** 显式替代动作（目录行里标注的，解析为目录对象） */
  alternatives: CatalogExercise[];
  /** 同肌群更高难度档（同动作模式优先，档位距离近优先），最多 3 个 */
  harder: CatalogExercise[];
  /** 同肌群更低难度档（同动作模式优先，档位距离近优先），最多 3 个 */
  easier: CatalogExercise[];
}

/**
 * 替代 / 进阶 / 退阶推导：替代用目录显式标注；
 * 进阶退阶按同肌群 + 难度档位推导，并剔除已在替代里出现的，
 * 避免详情页三行 chip 重复。入门档无退阶、挑战档无进阶（返回空数组，
 * 详情页给出减重/加负重的话术）。
 */
export function relatedExercises(
  e: CatalogExercise, catalog: CatalogExercise[] = EXERCISE_CATALOG,
): RelatedExercises {
  const byName = new Map(catalog.map((x) => [x.name, x]));
  const alternatives = [...new Set(e.alternatives)]
    .map((n) => byName.get(n))
    .filter((x): x is CatalogExercise => !!x && x.name !== e.name);
  const altNames = new Set(alternatives.map((x) => x.name));
  // 专属场景模式与原模式同族：进阶/退阶排序仍优先同族（如北欧→腿弯举）
  const FAMILIES: MovementPattern[][] = [
    ["nordic", "legcurl", "legcurlseated"],
    ["core", "cablecrunch", "legraise", "plank", "deadbug", "reversecrunch", "russiantwist", "sideplank"],
    ["row", "seatedrow", "chestrow"],
    ["curl", "preacher", "wristcurl"],
    ["pushdown", "overheadext", "frenchpress", "tricepkickback", "benchdip", "dip"],
    ["lateral", "frontraise"], ["pulldown", "straightarm"],
    ["abduction", "clamshell", "cableabduction"],
    ["revfly", "revflymachine", "cablerearfly"],
    ["calf", "seatedcalf", "legpresscalf"], ["squat", "cossack"],
    ["fly", "pecdeck", "cablefly"], ["carry", "gripper"],
  ];
  const sameFamily = (x: CatalogExercise) => x.pattern === e.pattern
    || FAMILIES.some((f) => f.includes(e.pattern) && f.includes(x.pattern));
  const rank = (x: CatalogExercise) => [
    sameFamily(x) ? 0 : 1,
    Math.abs(LEVEL_ORDER[x.level] - LEVEL_ORDER[e.level]),
    x.equipment === e.equipment ? 0 : 1,
    x.name,
  ] as const;
  const pick = (dir: 1 | -1) => {
    const sorted = catalog
      .filter((x) => x.muscle === e.muscle && x.name !== e.name
        && (LEVEL_ORDER[x.level] - LEVEL_ORDER[e.level]) * dir > 0)
      .sort((a, b) => {
        const ra = rank(a), rb = rank(b);
        for (let i = 0; i < 3; i++) if (ra[i] !== rb[i]) return Number(ra[i]) - Number(rb[i]);
        return String(ra[3]).localeCompare(String(rb[3]), "zh");
      });
    const fresh = sorted.filter((x) => !altNames.has(x.name));
    // 该方向的候选全被替代行占掉时（如唯一挑战档已是替代），
    // 允许替代补位，总比进阶/退阶行空着强。
    return (fresh.length ? fresh : sorted).slice(0, 3);
  };
  return { alternatives, harder: pick(1), easier: pick(-1) };
}

/** 绳索滑轮高度：按动作模式给具体档位说法。 */
const PULLEY_HEIGHT: Partial<Record<MovementPattern, string>> = {
  pulldown: "滑轮调到最高位，把手在头顶上方",
  row: "滑轮调到与肚脐同高，坐稳后绳索水平",
  facepull: "滑轮调到眉心高度，绳头朝脸拉",
  lateral: "滑轮调到最低位，绳从身体侧后方过",
  cablefly: "滑轮按目标调：与肩同高练中胸、调低向上合练上胸",
  pushdown: "滑轮调到最高位，肘夹身体两侧下压",
  curl: "滑轮调到最低位，站到绳索有张力的位置",
  kickback: "滑轮调到最低位，脚踝套环后退一步留张力",
  abduction: "滑轮调到最低位，脚踝套环，扶架站稳",
  core: "滑轮调到最高位，跪姿抱绳在头侧",
  shrug: "滑轮调到最低位，双手握把垂在体侧",
  revfly: "滑轮调到与肩同高，单臂横向打开",
  frontraise: "滑轮调到最低位，绳从腿间过向前抬",
  straightarm: "滑轮调到最高位，退一步让绳索斜向下有张力",
  cableabduction: "滑轮调到最低位，脚踝套环，扶架站稳",
  cablecrunch: "滑轮调到最高位，跪姿抱绳在头侧",
  overheadext: "滑轮调到最低位，背对滑轮绳过头顶",
  cablerearfly: "滑轮调到与肩同高，双手交叉握对侧把手",
  seatedrow: "滑轮调到与肚脐同高，坐稳后绳索水平",
};

/**
 * 器械设置提示：按器械类型生成具体调法（座椅/滑轮/护杠/卡扣等），
 * 特殊动作（史密斯、蝴蝶机、北欧、负重等）再加一条专属调法。
 * 详情页「器械设置」一节直接渲染，单测保证每个动作都有 ≥3 条。
 */
export function equipmentSetupTips(e: CatalogExercise): string[] {
  const tips: string[] = [];
  if (e.name.includes("史密斯")) {
    tips.push("史密斯机先空杆转腕试挂钩：限位销调到动作最低点下一格，力竭能挂回去。");
  }
  if (e.name.includes("蝴蝶机")) {
    tips.push("蝴蝶机座椅调到把手与胸同高，起始档位别拉太开，肩前不别扭为准。");
  }
  if (e.name.includes("倒蹬") || e.name.includes("腿举")) {
    tips.push("靠背角度调到腰能贴紧，限位先设浅一格试全程，确认尾骨不卷再加深。");
  }
  if (e.name.includes("北欧")) {
    tips.push("脚踝用压腿垫或搭档压稳，膝下垫厚软垫，前方放垫子接住身体。");
  }
  if (e.name.includes("保加利亚")) {
    tips.push("后脚搭的凳高约到膝盖下方，先徒手找前脚距离，站稳了再拿哑铃。");
  }
  if (e.name.includes("负重") && e.equipment === "徒手") {
    tips.push("负重用腰带挂片或背包贴紧上背，先从 2.5–5kg 起，晃动就先减重。");
  }
  if (e.name.includes("握力器")) {
    tips.push("握力器选能完全捏合 10 次左右的阻力档，太硬捏不满不如换轻一档。");
  }
  if (e.name.includes("农夫行走")) {
    tips.push("先清出一条直道再提铃，终点预留放下哑铃的位置，不在人堆里转弯。");
  }
  switch (e.equipment) {
    case "杠铃":
      tips.push("两侧杠铃片对称上好并上卡扣，先确认杆重（常见 20kg，短杆更轻）。");
      if (e.pattern === "squat" || e.pattern === "press" || e.pattern === "overhead") {
        tips.push("架高调到起杠不用踮脚，护杠/安全销设在动作最低点略下方。");
      } else if (e.pattern === "hinge") {
        tips.push("用大直径片让杠离地高度固定；片太小就在杠下垫片垫高到小腿中段。");
      } else {
        tips.push("握距对准杆上的滚花标记左右对称，空杆先走一遍轨迹再加片。");
      }
      tips.push(`起始约 ${e.startWeight}kg（含杆），第一组当热身，动作不变形再往上加。`);
      break;
    case "哑铃":
      tips.push("选一对同重哑铃，可调式先检查锁扣/插销，片不松动再上举。");
      tips.push(e.name.includes("单")
        ? `起始约 ${e.startWeight}kg 指单只，另一手扶稳保持躯干不旋转。`
        : `起始约 ${e.startWeight}kg 按单只理解，两只同重，放到位再开始计数。`);
      tips.push("起铃和放铃都走大腿借力，不弯腰直接从地上拎重哑铃。");
      break;
    case "器械":
      tips.push("配重插销插到底，座椅/靠垫调到关节对齐器械转轴（膝、肩、肘看动作）。");
      tips.push("限位或起始档先设保守一格，轻重量试全程不撞片、不别关节再加。");
      tips.push(`起始约 ${e.startWeight}kg 是插片总重，不同器械滑轮比不同，换机器重新试。`);
      break;
    case "绳索":
      tips.push(`${PULLEY_HEIGHT[e.pattern] ?? "滑轮调到与发力方向一致的高度"}，插销插到底。`);
      tips.push("把手选对：直杆/对握把/绳头/脚踝套环按动作换，握法决定肘的走向。");
      tips.push(`起始约 ${e.startWeight}kg，站位退到绳索全程有张力、回放不撞片的位置。`);
      break;
    default: // 徒手
      tips.push("地面铺垫防滑，支撑面（凳边、单杠、台阶）先推一推确认不晃。");
      tips.push("做不满次数就退一档：减小幅度、跪姿或扶墙，先保动作质量。");
      tips.push(e.startWeight > 0
        ? `起始负重约 ${e.startWeight}kg，能全程控制再按 ${e.inc}kg 往上加。`
        : "自重起步，次数到上限还轻松，再考虑负重或换进阶动作。");
      break;
  }
  return tips;
}

export interface ExerciseHistorySummary {
  /** 练过这个动作的场次（有打卡正式组才算） */
  sessions: number;
  totalSets: number;
  /** 历史最大重量（PR），没练过为 0 */
  maxWeight: number;
  maxWeightDate: string | null;
  /** 历史最佳估算 1RM */
  bestE1RM: number;
  bestE1RMDate: string | null;
  lastDate: string | null;
  /** 最近一次的正式组（重量×次数），详情页拼「最近记录」用 */
  lastSets: { weight: number; reps: number }[];
  /** 按日期合并的进步点（core/stats exerciseProgress），迷你曲线用 */
  points: ProgressPoint[];
}

/**
 * 个人历史汇总：场次/组数/最近记录直接数 sessions，
 * 最大重/PR/e1RM 与曲线点走 exerciseProgress（只算打卡正式组，热身不计）。
 * 身份口径与曲线/PR 榜一致走一跳别名：改名（同 exId）与同名不同 exId
 * 都算同一动作，场次/组数/最近记录不再只认当前名字而与曲线对不上。
 * 未来日期统一排除。
 */
export function exerciseHistorySummary(
  sessions: Session[], name: string, today = new Date(),
): ExerciseHistorySummary {
  const past = (sessions || []).filter((s) => !isFutureDate(s.date, today));
  const points = exerciseProgress(past, name, today);
  const aliases = exerciseAliases({ name }, past);
  let sessionCount = 0, totalSets = 0;
  let lastDate: string | null = null;
  let lastSets: { weight: number; reps: number }[] = [];
  // 同日多场按 id 降序：最近一场是后练的那场，lastSets 只取那一场不拼同日两场
  const sorted = past
    .map((s, i) => ({ s, i }))
    .sort((a, b) => b.s.date.localeCompare(a.s.date) || b.s.id - a.s.id || b.i - a.i)
    .map(({ s }) => s);
  for (const s of sorted) {
    const work = s.entries
      .filter((x) => entryMatchesAliases(x, aliases))
      .flatMap((x) => x.sets.filter((y) => y.done && !y.warmup));
    if (!work.length) continue;
    sessionCount++;
    totalSets += work.length;
    if (lastDate === null) {
      lastDate = s.date;
      lastSets = work.map((y) => ({ weight: +y.weight || 0, reps: +y.reps || 0 }));
    }
  }
  const maxWeight = points.reduce((a, p) => Math.max(a, p.maxWeight), 0);
  const bestE1RM = points.reduce((a, p) => Math.max(a, p.bestE1RM), 0);
  return {
    sessions: sessionCount,
    totalSets,
    maxWeight,
    maxWeightDate: points.find((p) => p.maxWeight === maxWeight && maxWeight > 0)?.date ?? null,
    bestE1RM,
    bestE1RMDate: points.find((p) => p.bestE1RM === bestE1RM && bestE1RM > 0)?.date ?? null,
    lastDate,
    lastSets,
    points,
  };
}
