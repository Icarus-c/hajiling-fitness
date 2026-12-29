/**
 * TalktoFit 3D 动作映射：113 个目录动作逐个对到 talktofit-3d-exercises
 * （锁定 commit，见 TALKTOFIT_COMMIT）catalog 条目。exact=false 为近似
 * 映射（目录里没有同款，用最接近的变式演示，界面明示「近似演示」）。
 * shares/mistakes 摘自上游 catalog.json（MIT，致谢见设置·关于），
 * mistakes.label 已译中文。常规 16 个（计划 13 + 硬拉/引体/俯卧撑）
 * 双模型全依赖构建时内置；其余按需下载（CDN gzip 传输）并缓存。
 */

export interface Exercise3DMistake {
  id: string;
  region: string;
  label: string;
}

export interface Exercise3DEntry {
  /** TalktoFit catalog id */
  id: string;
  /** true=同款动作；false=近似变式演示 */
  exact: boolean;
  /** 各肌群发力占比（播放器高亮强度，顺序与 clip 肌群组一致） */
  shares: number[];
  mistakes: Exercise3DMistake[];
}

/** 上游锁定版本：数据/播放器都按此 commit，不跟 main 漂。 */
export const TALKTOFIT_COMMIT = "61230a8e997d0199d31db7978fc77ba22f13c1dd";

/** 按需下载源（jsDelivr 优先，raw 兜底；均为锁定 commit）。 */
export const TALKTOFIT_REMOTE_BASES = [
  `https://cdn.jsdelivr.net/gh/cihataykas/talktofit-3d-exercises@${TALKTOFIT_COMMIT}/data`,
  `https://raw.githubusercontent.com/cihataykas/talktofit-3d-exercises/${TALKTOFIT_COMMIT}/data`,
] as const;

/** 内置常规动作 id（双模型 + rig/皮肤/器械，构建时拉取进 public/talktofit）。 */
export const BUILTIN_3D_IDS: ReadonlySet<string> = new Set([
  "barbell-squat", "barbell-bench-press", "barbell-bent-over-row",
  "standing-dumbbell-overhead-press", "lying-leg-curl",
  "barbell-romanian-deadlift", "lat-pulldown", "barbell-incline-bench-press",
  "machine-leg-press", "dumbbell-lateral-raise", "machine-seated-cable-row",
  "cable-rope-pushdown", "barbell-curl", "barbell-deadlift",
  "pull-ups", "push-up",
]);

export const EXERCISE_3D: Record<string, Exercise3DEntry> = {
  "杠铃卧推": { id: "barbell-bench-press", exact: true, shares: [1.0, 0.6, 0.6], mistakes: [{ id: "flare", region: "elbows", label: "肘部外张" }, { id: "half", region: "chest", label: "只下放半程" }, { id: "hips", region: "hips", label: "臀部离凳" }] },
  "上斜杠铃卧推": { id: "barbell-incline-bench-press", exact: true, shares: [0.9, 0.8, 0.6], mistakes: [{ id: "flare", region: "elbows", label: "肘部外张" }, { id: "half", region: "chest", label: "只下放半程" }] },
  "上斜哑铃卧推": { id: "dumbbell-incline-bench-press", exact: true, shares: [0.9, 0.8, 0.6], mistakes: [{ id: "flare", region: "elbows", label: "肘部外张" }, { id: "half", region: "chest", label: "只下放半程" }] },
  "哑铃卧推": { id: "dumbbell-bench-press", exact: true, shares: [1.0, 0.6, 0.6], mistakes: [{ id: "flare", region: "elbows", label: "肘部外张" }, { id: "half", region: "chest", label: "只下放半程" }, { id: "hips", region: "hips", label: "臀部离凳" }] },
  "器械推胸": { id: "machine-chest-press", exact: true, shares: [1.0, 0.6, 0.6], mistakes: [{ id: "half", region: "elbows", label: "只做半程" }, { id: "off", region: "back", label: "背离靠垫" }, { id: "neck", region: "neck", label: "低头" }] },
  "绳索夹胸": { id: "cable-pec-fly", exact: true, shares: [1.0, 0.5], mistakes: [{ id: "bent", region: "elbows", label: "弯肘变成推" }, { id: "slouch", region: "back", label: "含胸驼背" }, { id: "tempo", region: "torso", label: "动作太快" }] },
  "哑铃飞鸟": { id: "dumbbell-chest-fly", exact: true, shares: [1.0, 0.5, 0.25], mistakes: [{ id: "bent", region: "elbows", label: "弯肘变成推" }, { id: "far", region: "shoulders", label: "放得太低" }, { id: "hips", region: "hips", label: "臀部离凳" }] },
  "俯卧撑": { id: "push-up", exact: true, shares: [1.0, 0.8, 0.7, 0.4], mistakes: [{ id: "sag", region: "hips", label: "塌腰" }, { id: "pike", region: "hips", label: "臀部太高" }, { id: "half", region: "elbows", label: "只下放半程" }] },
  "下斜杠铃卧推": { id: "decline-barbell-bench-press", exact: true, shares: [1.0, 0.6, 0.4], mistakes: [{ id: "flare", region: "elbows", label: "肘部外张" }, { id: "half", region: "chest", label: "只下放半程" }] },
  "蝴蝶机夹胸": { id: "machine-pec-fly", exact: true, shares: [1.0, 0.5], mistakes: [{ id: "bent", region: "elbows", label: "弯肘变成推" }, { id: "slouch", region: "back", label: "含胸驼背" }, { id: "tempo", region: "torso", label: "动作太快" }] },
  "上斜绳索夹胸": { id: "cable-low-to-high-fly", exact: false, shares: [0.9, 0.8], mistakes: [{ id: "bent", region: "elbows", label: "弯肘变成推" }, { id: "slouch", region: "back", label: "含胸驼背" }, { id: "tempo", region: "torso", label: "动作太快" }] },
  "跪姿俯卧撑": { id: "bodyweight-knee-push-ups", exact: true, shares: [1.0, 0.8, 0.7, 0.4], mistakes: [{ id: "sag", region: "hips", label: "塌腰" }, { id: "pike", region: "hips", label: "臀部太高" }, { id: "half", region: "elbows", label: "只下放半程" }] },
  "负重俯卧撑": { id: "push-up", exact: false, shares: [1.0, 0.8, 0.7, 0.4], mistakes: [{ id: "sag", region: "hips", label: "塌腰" }, { id: "pike", region: "hips", label: "臀部太高" }, { id: "half", region: "elbows", label: "只下放半程" }] },
  "杠铃划船": { id: "barbell-bent-over-row", exact: true, shares: [1.0, 0.9, 0.6, 0.6, 0.5, 0.4], mistakes: [{ id: "back", region: "back", label: "弓背" }, { id: "swing", region: "back", label: "身体猛起借力" }, { id: "half", region: "elbows", label: "拉得不够后" }] },
  "哑铃划船": { id: "dumbbell-single-arm-row", exact: true, shares: [1.0, 0.9, 0.6, 0.6, 0.5, 0.4], mistakes: [{ id: "back", region: "back", label: "弓背" }, { id: "swing", region: "back", label: "身体猛起借力" }, { id: "half", region: "elbows", label: "拉得不够后" }] },
  "坐姿绳索划船": { id: "machine-seated-cable-row", exact: true, shares: [1.0, 0.9, 0.6, 0.6, 0.5, 0.4], mistakes: [{ id: "swing", region: "back", label: "后仰太多" }, { id: "slouch", region: "back", label: "含胸驼背" }, { id: "shrug", region: "shoulders", label: "耸肩" }] },
  "高位下拉": { id: "lat-pulldown", exact: true, shares: [1.0, 0.7, 0.6, 0.4, 0.4, 0.3], mistakes: [{ id: "swing", region: "back", label: "后仰太多" }, { id: "half", region: "elbows", label: "拉得不够低" }, { id: "shrug", region: "shoulders", label: "耸肩" }] },
  "引体向上": { id: "pull-ups", exact: true, shares: [1.0, 0.8, 0.7, 0.4, 0.5, 0.3], mistakes: [{ id: "half", region: "elbows", label: "下巴没过杆" }, { id: "kick", region: "hips", label: "蹬腿借力" }, { id: "neck", region: "neck", label: "伸脖子够杆" }] },
  "直臂下压": { id: "straight-arm-lat-pulldown", exact: true, shares: [1.0, 0.4, 0.3, 0.3, 0.3], mistakes: [{ id: "bent", region: "elbows", label: "弯肘变成下压" }, { id: "slouch", region: "back", label: "含胸驼背" }, { id: "swing", region: "back", label: "摆动借力" }] },
  "T杠划船": { id: "landmine-t-bar-rows", exact: true, shares: [1.0, 0.9, 0.6, 0.6, 0.5, 0.4], mistakes: [{ id: "back", region: "back", label: "弓背" }, { id: "swing", region: "back", label: "身体猛起借力" }, { id: "half", region: "elbows", label: "拉得不够后" }] },
  "胸托划船": { id: "chest-supported-dumbbell-row", exact: false, shares: [1.0, 0.9, 0.6, 0.6, 0.5, 0.4], mistakes: [{ id: "half", region: "elbows", label: "拉得不够后" }, { id: "neck", region: "neck", label: "头后仰" }, { id: "shrug", region: "shoulders", label: "耸肩" }] },
  "对握高位下拉": { id: "neutral-grip-lat-pulldown", exact: true, shares: [1.0, 0.7, 0.8, 0.4], mistakes: [{ id: "swing", region: "back", label: "后仰太多" }, { id: "half", region: "elbows", label: "拉得不够低" }, { id: "shrug", region: "shoulders", label: "耸肩" }] },
  "单臂绳索划船": { id: "cable-seated-single-arm-row", exact: true, shares: [1.0, 0.9, 0.6, 0.6, 0.5, 0.4], mistakes: [{ id: "swing", region: "back", label: "后仰太多" }, { id: "slouch", region: "back", label: "含胸驼背" }, { id: "shrug", region: "shoulders", label: "耸肩" }] },
  "器械划船": { id: "machine-neutral-row", exact: true, shares: [1.0, 0.9, 0.6, 0.6, 0.5, 0.4], mistakes: [{ id: "half", region: "elbows", label: "拉得不够后" }, { id: "slouch", region: "back", label: "含胸驼背" }, { id: "shrug", region: "shoulders", label: "耸肩" }] },
  "反握杠铃划船": { id: "underhand-barbell-row", exact: true, shares: [1.0, 0.9, 0.8, 0.5, 0.4], mistakes: [{ id: "back", region: "back", label: "弓背" }, { id: "swing", region: "back", label: "身体猛起借力" }, { id: "half", region: "elbows", label: "拉得不够后" }] },
  "负重引体向上": { id: "weighted-pull-ups", exact: true, shares: [1.0, 0.8, 0.7, 0.4, 0.5, 0.3], mistakes: [{ id: "half", region: "elbows", label: "下巴没过杆" }, { id: "neck", region: "neck", label: "伸脖子够杆" }, { id: "tempo", region: "torso", label: "动作太快" }] },
  "杠铃深蹲": { id: "barbell-squat", exact: true, shares: [1.0, 0.9, 0.5, 0.4, 0.35], mistakes: [{ id: "knees", region: "knees", label: "膝盖内扣" }, { id: "lean", region: "torso", label: "胸部前扑" }, { id: "half", region: "hips", label: "蹲得太浅" }] },
  "腿举机": { id: "machine-leg-press", exact: true, shares: [1.0, 0.8, 0.4, 0.35], mistakes: [{ id: "knees", region: "knees", label: "膝盖内扣" }, { id: "half", region: "knees", label: "只下放半程" }] },
  "哈克深蹲": { id: "machine-hack-squat", exact: true, shares: [1.0, 0.75, 0.35], mistakes: [{ id: "knees", region: "knees", label: "膝盖内扣" }, { id: "half", region: "hips", label: "下得不够深" }, { id: "tempo", region: "torso", label: "动作太快" }] },
  "哑铃分腿蹲": { id: "dumbbell-goblet-split-squat", exact: false, shares: [1.0, 0.9, 0.45, 0.4, 0.3, 0.3], mistakes: [{ id: "knees", region: "knees", label: "膝盖内扣" }, { id: "lean", region: "torso", label: "躯干压向前腿" }, { id: "half", region: "knees", label: "后膝下得不够" }] },
  "器械腿屈伸": { id: "machine-leg-extension", exact: true, shares: [1.0], mistakes: [{ id: "half", region: "knees", label: "膝盖没伸直" }, { id: "lift", region: "back", label: "背离靠垫" }, { id: "tempo", region: "torso", label: "动作太快" }] },
  "史密斯深蹲": { id: "smith-machine-squat", exact: true, shares: [1.0, 0.85, 0.4, 0.3], mistakes: [{ id: "knees", region: "knees", label: "膝盖内扣" }, { id: "lean", region: "torso", label: "胸部前扑" }, { id: "half", region: "hips", label: "蹲得太浅" }] },
  "哑铃箭步蹲": { id: "dumbbell-alternating-forward-lunge", exact: true, shares: [1.0, 0.9, 0.45, 0.4, 0.3, 0.3], mistakes: [{ id: "knees", region: "knees", label: "膝盖内扣" }, { id: "lean", region: "torso", label: "躯干压向前腿" }, { id: "half", region: "knees", label: "后膝下得不够" }] },
  "自重深蹲": { id: "bodyweight-squat", exact: true, shares: [1.0, 0.85, 0.5, 0.35], mistakes: [{ id: "knees", region: "knees", label: "膝盖内扣" }, { id: "heels", region: "feet", label: "脚跟离地" }, { id: "back", region: "back", label: "弓背" }] },
  "保加利亚分腿蹲": { id: "dumbbell-bulgarian-split-squat", exact: true, shares: [1.0, 0.9, 0.45, 0.4, 0.3, 0.3], mistakes: [{ id: "knees", region: "knees", label: "膝盖内扣" }, { id: "lean", region: "torso", label: "躯干压向前腿" }, { id: "half", region: "knees", label: "后膝下得不够" }] },
  "杠铃颈前深蹲": { id: "front-squat", exact: true, shares: [1.0, 0.8, 0.4, 0.4, 0.35], mistakes: [{ id: "knees", region: "knees", label: "膝盖内扣" }, { id: "lean", region: "torso", label: "胸部前扑" }, { id: "half", region: "hips", label: "蹲得太浅" }] },
  "哥萨克深蹲": { id: "dumbbell-cossack-squat", exact: true, shares: [1.0, 0.9, 0.85, 0.35], mistakes: [{ id: "knees", region: "knees", label: "膝盖内扣" }, { id: "back", region: "back", label: "弓背" }, { id: "half", region: "hips", label: "下得不够深" }] },
  "倒蹬机": { id: "machine-leg-press", exact: false, shares: [1.0, 0.8, 0.4, 0.35], mistakes: [{ id: "knees", region: "knees", label: "膝盖内扣" }, { id: "half", region: "knees", label: "只下放半程" }] },
  "罗马尼亚硬拉": { id: "barbell-romanian-deadlift", exact: true, shares: [1.0, 0.9, 0.65, 0.4, 0.35, 0.3], mistakes: [{ id: "back", region: "back", label: "弓背" }, { id: "squat", region: "knees", label: "变成深蹲不是髋铰链" }, { id: "over", region: "back", label: "顶部后仰" }] },
  "哑铃罗马尼亚硬拉": { id: "deficit-dumbbell-romanian-deadlift", exact: false, shares: [1.0, 0.9, 0.65, 0.4, 0.35, 0.3], mistakes: [{ id: "back", region: "back", label: "弓背" }, { id: "squat", region: "knees", label: "变成深蹲不是髋铰链" }, { id: "over", region: "back", label: "顶部后仰" }] },
  "杠铃硬拉": { id: "barbell-deadlift", exact: true, shares: [1.0, 0.9, 0.75, 0.6, 0.45, 0.4, 0.4], mistakes: [{ id: "back", region: "back", label: "弓背" }, { id: "squat", region: "hips", label: "起始臀位太低" }, { id: "over", region: "back", label: "顶部后仰" }] },
  "器械腿弯举": { id: "lying-leg-curl", exact: true, shares: [1.0, 0.35, 0.3], mistakes: [{ id: "half", region: "knees", label: "只做半程" }, { id: "lift", region: "hips", label: "抬臀借力" }, { id: "tempo", region: "torso", label: "动作太快" }] },
  "坐姿腿弯举": { id: "seated-leg-curl", exact: true, shares: [1.0, 0.3], mistakes: [{ id: "half", region: "knees", label: "只做半程" }, { id: "lean", region: "torso", label: "前倾借力" }, { id: "tempo", region: "torso", label: "动作太快" }] },
  "山羊挺身": { id: "back-extension", exact: true, shares: [1.0, 0.9, 0.8], mistakes: [{ id: "over", region: "back", label: "起得过高反弓" }, { id: "neck", region: "neck", label: "头后仰" }, { id: "tempo", region: "torso", label: "动作太快" }] },
  "哑铃直腿硬拉": { id: "dumbbell-stiff-leg-deadlift", exact: true, shares: [1.0, 0.9, 0.65, 0.4, 0.35, 0.3], mistakes: [{ id: "back", region: "back", label: "弓背" }, { id: "squat", region: "knees", label: "变成深蹲不是髋铰链" }, { id: "over", region: "back", label: "顶部后仰" }] },
  "直腿硬拉": { id: "barbell-stiff-leg-deadlifts", exact: true, shares: [1.0, 0.9, 0.65, 0.4, 0.35, 0.3], mistakes: [{ id: "back", region: "back", label: "弓背" }, { id: "squat", region: "knees", label: "变成深蹲不是髋铰链" }, { id: "over", region: "back", label: "顶部后仰" }] },
  "单腿罗马尼亚硬拉": { id: "single-leg-dumbbell-romanian-deadlift", exact: true, shares: [1.0, 0.9, 0.65, 0.4, 0.35, 0.3, 0.4], mistakes: [{ id: "back", region: "back", label: "弓背" }, { id: "squat", region: "knees", label: "变成深蹲不是髋铰链" }, { id: "over", region: "back", label: "顶部后仰" }] },
  "北欧腿弯举": { id: "nordic-hamstring-curl", exact: true, shares: [1.0, 0.4, 0.3, 0.3], mistakes: [{ id: "hips", region: "hips", label: "屈髋借力" }, { id: "half", region: "knees", label: "停得太早" }] },
  "臀推": { id: "barbell-hip-thrust", exact: true, shares: [1.0, 0.7, 0.3, 0.3], mistakes: [{ id: "half", region: "hips", label: "顶髋不到位" }, { id: "arch", region: "back", label: "腰部反弓" }, { id: "tempo", region: "torso", label: "动作太快" }] },
  "臀桥": { id: "glute-bridge", exact: true, shares: [1.0, 0.7, 0.3, 0.3], mistakes: [{ id: "half", region: "hips", label: "顶髋不到位" }, { id: "arch", region: "back", label: "腰部反弓" }, { id: "tempo", region: "torso", label: "动作太快" }] },
  "坐姿髋外展": { id: "machine-hip-abduction", exact: true, shares: [1.0, 0.8], mistakes: [{ id: "half", region: "knees", label: "打开幅度一半" }, { id: "slouch", region: "back", label: "含胸驼背" }, { id: "tempo", region: "torso", label: "动作太快" }] },
  "绳索后踢": { id: "cable-kickback", exact: true, shares: [1.0, 0.6], mistakes: [{ id: "arch", region: "back", label: "腰部反弓" }, { id: "open", region: "hips", label: "骨盆旋开" }, { id: "half", region: "hips", label: "腿踢一半" }] },
  "蚌式开合": { id: "banded-clamshell", exact: false, shares: [1.0, 0.9], mistakes: [{ id: "half", region: "knees", label: "打开幅度一半" }, { id: "roll", region: "hips", label: "骨盆后翻" }, { id: "tempo", region: "torso", label: "动作太快" }] },
  "单腿臀桥": { id: "single-leg-glute-bridge", exact: true, shares: [1.0, 0.8, 0.4, 0.3], mistakes: [{ id: "half", region: "hips", label: "顶髋不到位" }, { id: "arch", region: "back", label: "腰部反弓" }, { id: "tempo", region: "torso", label: "动作太快" }] },
  "史密斯臀推": { id: "barbell-hip-thrust", exact: false, shares: [1.0, 0.7, 0.3, 0.3], mistakes: [{ id: "half", region: "hips", label: "顶髋不到位" }, { id: "arch", region: "back", label: "腰部反弓" }, { id: "tempo", region: "torso", label: "动作太快" }] },
  "站姿绳索髋外展": { id: "standing-cable-hip-abduction", exact: true, shares: [1.0, 0.7], mistakes: [{ id: "side", region: "torso", label: "身体侧倾" }, { id: "slouch", region: "back", label: "含胸驼背" }, { id: "tempo", region: "torso", label: "动作太快" }] },
  "单腿臀推": { id: "dumbbell-single-leg-hip-thrust", exact: true, shares: [1.0, 0.8, 0.4], mistakes: [{ id: "half", region: "hips", label: "顶髋不到位" }, { id: "arch", region: "back", label: "腰部反弓" }, { id: "tempo", region: "torso", label: "动作太快" }] },
  "哑铃站姿推举": { id: "standing-dumbbell-overhead-press", exact: true, shares: [1.0, 0.7, 0.7, 0.3], mistakes: [{ id: "arch", region: "back", label: "腰部反弓" }, { id: "half", region: "elbows", label: "没推到顶" }, { id: "front", region: "arms", label: "重量前漂" }] },
  "杠铃推举": { id: "barbell-overhead-press", exact: true, shares: [1.0, 0.7, 0.7, 0.3], mistakes: [{ id: "arch", region: "back", label: "腰部反弓" }, { id: "half", region: "elbows", label: "没推到顶" }, { id: "front", region: "arms", label: "重量前漂" }] },
  "器械推肩": { id: "selectorized-overhead-press-machine", exact: true, shares: [1.0, 0.7, 0.7, 0.3], mistakes: [{ id: "arch", region: "back", label: "腰部反弓" }, { id: "half", region: "elbows", label: "没推到顶" }, { id: "tempo", region: "torso", label: "动作太快" }] },
  "哑铃前平举": { id: "dumbbell-front-raise", exact: true, shares: [1.0, 0.4, 0.3], mistakes: [{ id: "swing", region: "back", label: "摆动借力" }, { id: "high", region: "shoulders", label: "抬得太高" }, { id: "bent", region: "elbows", label: "肘弯太多" }] },
  "阿诺德推举": { id: "arnold-press", exact: true, shares: [1.0, 0.7, 0.7, 0.3], mistakes: [{ id: "arch", region: "back", label: "腰部反弓" }, { id: "half", region: "elbows", label: "没推到顶" }, { id: "front", region: "arms", label: "重量前漂" }] },
  "绳索前平举": { id: "cable-front-raise", exact: true, shares: [1.0, 0.4, 0.3], mistakes: [{ id: "swing", region: "back", label: "摆动借力" }, { id: "high", region: "shoulders", label: "抬得太高" }, { id: "bent", region: "elbows", label: "肘弯太多" }] },
  "坐姿哑铃推举": { id: "dumbbell-seated-overhead-press", exact: true, shares: [1.0, 0.7, 0.7, 0.3], mistakes: [{ id: "arch", region: "back", label: "腰部反弓" }, { id: "half", region: "elbows", label: "没推到顶" }, { id: "front", region: "arms", label: "重量前漂" }] },
  "借力杠铃推举": { id: "dumbbell-push-press", exact: false, shares: [1.0, 0.8, 0.8, 0.6, 0.5], mistakes: [{ id: "arch", region: "back", label: "腰部反弓" }, { id: "half", region: "elbows", label: "没推到顶" }, { id: "front", region: "arms", label: "重量前漂" }] },
  "哑铃侧平举": { id: "dumbbell-lateral-raise", exact: true, shares: [1.0, 0.4, 0.4], mistakes: [{ id: "swing", region: "back", label: "摆动借力" }, { id: "high", region: "shoulders", label: "抬得太高" }, { id: "bent", region: "elbows", label: "肘弯太多" }] },
  "绳索侧平举": { id: "cable-low-single-arm-lateral-raise", exact: false, shares: [1.0, 0.4, 0.4], mistakes: [{ id: "swing", region: "back", label: "摆动借力" }, { id: "high", region: "shoulders", label: "抬得太高" }, { id: "bent", region: "elbows", label: "肘弯太多" }] },
  "器械侧平举": { id: "machine-lateral-raise", exact: true, shares: [1.0, 0.3, 0.4], mistakes: [{ id: "shrug", region: "shoulders", label: "耸肩" }, { id: "high", region: "shoulders", label: "抬得太高" }, { id: "bent", region: "elbows", label: "肘弯太多" }] },
  "单臂绳索侧平举": { id: "cable-low-single-arm-lateral-raise", exact: true, shares: [1.0, 0.4, 0.4], mistakes: [{ id: "swing", region: "back", label: "摆动借力" }, { id: "high", region: "shoulders", label: "抬得太高" }, { id: "bent", region: "elbows", label: "肘弯太多" }] },
  "绳索交叉侧平举": { id: "cable-low-single-arm-lateral-raise", exact: false, shares: [1.0, 0.4, 0.4], mistakes: [{ id: "swing", region: "back", label: "摆动借力" }, { id: "high", region: "shoulders", label: "抬得太高" }, { id: "bent", region: "elbows", label: "肘弯太多" }] },
  "暂停哑铃侧平举": { id: "dumbbell-lateral-raise", exact: false, shares: [1.0, 0.4, 0.4], mistakes: [{ id: "swing", region: "back", label: "摆动借力" }, { id: "high", region: "shoulders", label: "抬得太高" }, { id: "bent", region: "elbows", label: "肘弯太多" }] },
  "面拉": { id: "cable-rope-face-pulls", exact: true, shares: [1.0, 0.8, 0.7, 0.3], mistakes: [{ id: "low", region: "elbows", label: "肘部下掉" }, { id: "swing", region: "back", label: "后仰拉" }, { id: "shrug", region: "shoulders", label: "耸肩" }] },
  "反向飞鸟": { id: "reverse-pec-deck", exact: true, shares: [1.0, 0.7, 0.4], mistakes: [{ id: "bent", region: "elbows", label: "弯肘变成推" }, { id: "far", region: "shoulders", label: "手臂打开过头" }, { id: "tempo", region: "torso", label: "动作太快" }] },
  "绳索后束飞鸟": { id: "cable-crossover-rear-delt-fly", exact: true, shares: [1.0, 0.7, 0.4, 0.4], mistakes: [{ id: "bent", region: "elbows", label: "弯肘变成划船" }, { id: "swing", region: "back", label: "后仰借力" }, { id: "shrug", region: "shoulders", label: "耸肩" }] },
  "哑铃俯身飞鸟": { id: "dumbbell-rear-delt-fly", exact: true, shares: [1.0, 0.7, 0.4, 0.4], mistakes: [{ id: "bent", region: "elbows", label: "弯肘变成划船" }, { id: "swing", region: "back", label: "胸部上抬借力" }, { id: "shrug", region: "shoulders", label: "耸肩" }] },
  "单臂绳索后束飞鸟": { id: "cable-crossover-rear-delt-fly", exact: false, shares: [1.0, 0.7, 0.4, 0.4], mistakes: [{ id: "bent", region: "elbows", label: "弯肘变成划船" }, { id: "swing", region: "back", label: "后仰借力" }, { id: "shrug", region: "shoulders", label: "耸肩" }] },
  "杠铃弯举": { id: "barbell-curl", exact: true, shares: [1.0, 0.5], mistakes: [{ id: "swing", region: "back", label: "摆动借力" }, { id: "drift", region: "elbows", label: "肘部前漂" }, { id: "wrists", region: "wrists", label: "手腕后折" }] },
  "哑铃弯举": { id: "dumbbell-curl", exact: true, shares: [1.0, 0.5], mistakes: [{ id: "swing", region: "back", label: "摆动借力" }, { id: "drift", region: "elbows", label: "肘部前漂" }, { id: "wrists", region: "wrists", label: "手腕后折" }] },
  "锤式弯举": { id: "dumbbell-hammer-curl", exact: true, shares: [0.9, 0.8], mistakes: [{ id: "swing", region: "back", label: "摆动借力" }, { id: "drift", region: "elbows", label: "肘部前漂" }, { id: "wrists", region: "wrists", label: "手腕后折" }] },
  "绳索弯举": { id: "cable-bar-curl", exact: true, shares: [1.0, 0.5], mistakes: [{ id: "swing", region: "back", label: "摆动借力" }, { id: "drift", region: "elbows", label: "肘部前漂" }, { id: "wrists", region: "wrists", label: "手腕后折" }] },
  "牧师凳弯举": { id: "machine-preacher-curl", exact: true, shares: [1.0, 0.5], mistakes: [{ id: "half", region: "elbows", label: "只做半程" }, { id: "shrug", region: "shoulders", label: "耸肩" }, { id: "tempo", region: "torso", label: "动作太快" }] },
  "哑铃交替弯举": { id: "dumbbell-curl", exact: false, shares: [1.0, 0.5], mistakes: [{ id: "swing", region: "back", label: "摆动借力" }, { id: "drift", region: "elbows", label: "肘部前漂" }, { id: "wrists", region: "wrists", label: "手腕后折" }] },
  "靠墙杠铃弯举": { id: "barbell-curl", exact: false, shares: [1.0, 0.5], mistakes: [{ id: "swing", region: "back", label: "摆动借力" }, { id: "drift", region: "elbows", label: "肘部前漂" }, { id: "wrists", region: "wrists", label: "手腕后折" }] },
  "绳索下压": { id: "cable-rope-pushdown", exact: true, shares: [1.0, 0.25], mistakes: [{ id: "drift", region: "elbows", label: "肘部前漂" }, { id: "lean", region: "torso", label: "身体压重量借力" }, { id: "half", region: "elbows", label: "手臂没伸直" }] },
  "双杠臂屈伸": { id: "parallel-bar-dips", exact: true, shares: [1.0, 0.9, 0.6], mistakes: [{ id: "half", region: "elbows", label: "只下放半程" }, { id: "shrug", region: "shoulders", label: "耸肩" }, { id: "flare", region: "elbows", label: "肘部外张" }] },
  "过头臂屈伸": { id: "dumbbell-seated-overhead-tricep-extension", exact: false, shares: [1.0], mistakes: [{ id: "wide", region: "elbows", label: "肘部外张" }, { id: "arch", region: "back", label: "腰部反弓" }, { id: "half", region: "elbows", label: "手臂没伸直" }] },
  "杠铃法式臂屈伸": { id: "barbell-skullcrusher", exact: true, shares: [1.0], mistakes: [{ id: "wide", region: "elbows", label: "肘部张开" }, { id: "half", region: "elbows", label: "只做半程" }, { id: "hips", region: "hips", label: "臀部离凳" }] },
  "器械臂屈伸": { id: "machine-dips", exact: true, shares: [1.0, 0.7, 0.5], mistakes: [{ id: "half", region: "elbows", label: "只下放半程" }, { id: "shrug", region: "shoulders", label: "耸肩" }, { id: "flare", region: "elbows", label: "肘部外张" }] },
  "凳上臂屈伸": { id: "bench-dips", exact: true, shares: [1.0, 0.6, 0.4], mistakes: [{ id: "half", region: "elbows", label: "只下放半程" }, { id: "shrug", region: "shoulders", label: "耸肩" }, { id: "flare", region: "elbows", label: "肘部外张" }] },
  "绳索过头臂屈伸": { id: "cable-rope-overhead-tricep-extension", exact: true, shares: [1.0], mistakes: [{ id: "wide", region: "elbows", label: "肘部外张" }, { id: "arch", region: "back", label: "腰部反弓" }, { id: "half", region: "elbows", label: "手臂没伸直" }] },
  "俯身哑铃臂屈伸": { id: "dumbbell-tricep-kickback", exact: true, shares: [1.0, 0.3], mistakes: [{ id: "drop", region: "elbows", label: "肘部下掉" }, { id: "swing", region: "back", label: "身体猛起借力" }, { id: "half", region: "elbows", label: "手臂没伸直" }] },
  "站姿提踵": { id: "standing-calf-raise-machine", exact: true, shares: [1.0], mistakes: [{ id: "half", region: "feet", label: "提踵幅度一半" }, { id: "soft", region: "torso", label: "身体前晃" }, { id: "tempo", region: "torso", label: "动作太快" }] },
  "坐姿提踵": { id: "machine-seated-calf-raise", exact: true, shares: [1.0], mistakes: [{ id: "half", region: "feet", label: "提踵幅度一半" }, { id: "soft", region: "torso", label: "身体前晃" }, { id: "tempo", region: "torso", label: "动作太快" }] },
  "腿举机提踵": { id: "calf-press", exact: true, shares: [1.0], mistakes: [{ id: "half", region: "feet", label: "只做半程" }, { id: "tempo", region: "torso", label: "动作太快" }] },
  "单腿站姿提踵": { id: "single-leg-standing-calf-raise", exact: true, shares: [1.0], mistakes: [{ id: "half", region: "feet", label: "提踵幅度一半" }, { id: "soft", region: "torso", label: "身体前晃" }, { id: "tempo", region: "torso", label: "动作太快" }] },
  "负重单腿提踵": { id: "dumbbell-single-leg-calf-raise", exact: true, shares: [1.0], mistakes: [{ id: "half", region: "feet", label: "提踵幅度一半" }, { id: "soft", region: "torso", label: "身体前晃" }, { id: "tempo", region: "torso", label: "动作太快" }] },
  "绳索卷腹": { id: "kneeling-cable-crunch", exact: true, shares: [1.0, 0.3], mistakes: [{ id: "hips", region: "hips", label: "臀后坐借力" }, { id: "flat", region: "back", label: "背没卷起来" }] },
  "卷腹": { id: "crunches", exact: true, shares: [1.0, 0.3], mistakes: [{ id: "neck", region: "neck", label: "抱头拉脖子" }, { id: "half", region: "torso", label: "只做半程" }, { id: "tempo", region: "torso", label: "动作太快" }] },
  "悬垂举腿": { id: "hanging-leg-raise", exact: true, shares: [1.0, 0.9, 0.3], mistakes: [{ id: "half", region: "hips", label: "腿抬太低" }, { id: "swing", region: "torso", label: "身体摆动" }] },
  "平板支撑": { id: "front-plank-on-elbows", exact: true, shares: [1.0, 0.4, 0.3, 0.3], mistakes: [{ id: "sag", region: "hips", label: "塌腰" }, { id: "pike", region: "hips", label: "臀部太高" }, { id: "neck", region: "neck", label: "低头" }] },
  "死虫式": { id: "dead-bug", exact: true, shares: [1.0, 0.5, 0.2], mistakes: [{ id: "arch", region: "back", label: "腰离地面" }, { id: "neck", region: "neck", label: "下巴贴胸借力" }, { id: "tempo", region: "torso", label: "动作太快" }] },
  "反向卷腹": { id: "reverse-crunch", exact: true, shares: [1.0, 0.4], mistakes: [{ id: "arch", region: "back", label: "腰离地面" }, { id: "neck", region: "neck", label: "下巴贴胸借力" }, { id: "tempo", region: "torso", label: "动作太快" }] },
  "俄罗斯转体": { id: "bodyweight-russian-twist", exact: true, shares: [1.0, 0.9, 0.4], mistakes: [{ id: "arms", region: "torso", label: "只有手臂在动" }, { id: "neck", region: "neck", label: "低头" }, { id: "tempo", region: "torso", label: "动作太快" }] },
  "侧平板支撑": { id: "elbow-side-plank", exact: true, shares: [1.0, 0.9, 0.4, 0.5], mistakes: [{ id: "sag", region: "hips", label: "臀部下沉" }, { id: "roll", region: "torso", label: "胸部前翻" }, { id: "neck", region: "neck", label: "低头" }] },
  "哑铃耸肩": { id: "dumbbell-shrug", exact: true, shares: [1.0, 0.4, 0.3], mistakes: [{ id: "roll", region: "shoulders", label: "肩部前卷" }, { id: "half", region: "shoulders", label: "耸肩幅度太小" }, { id: "neck", region: "neck", label: "头前探" }] },
  "杠铃耸肩": { id: "barbell-shrug", exact: true, shares: [1.0, 0.4, 0.3], mistakes: [{ id: "roll", region: "shoulders", label: "肩部前卷" }, { id: "half", region: "shoulders", label: "耸肩幅度太小" }, { id: "neck", region: "neck", label: "头前探" }] },
  "哑铃腕弯举": { id: "dumbbell-wrist-curl", exact: true, shares: [1.0], mistakes: [{ id: "half", region: "wrists", label: "只做半程" }, { id: "lift", region: "elbows", label: "前臂离开大腿" }, { id: "tempo", region: "torso", label: "动作太快" }] },
  "农夫行走": { id: "dumbbell-farmer-carry", exact: true, shares: [1.0, 0.8, 0.7, 0.4, 0.4], mistakes: [{ id: "side", region: "torso", label: "身体侧倾" }, { id: "slouch", region: "back", label: "含胸驼背" }, { id: "shrug", region: "shoulders", label: "耸肩" }] },
  "绳索耸肩": { id: "cable-30-degree-shrug", exact: false, shares: [1.0, 0.7, 0.4], mistakes: [{ id: "roll", region: "shoulders", label: "肩部前卷" }, { id: "half", region: "shoulders", label: "耸肩幅度太小" }, { id: "neck", region: "neck", label: "头前探" }] },
  "暂停杠铃耸肩": { id: "barbell-shrug", exact: false, shares: [1.0, 0.4, 0.3], mistakes: [{ id: "roll", region: "shoulders", label: "肩部前卷" }, { id: "half", region: "shoulders", label: "耸肩幅度太小" }, { id: "neck", region: "neck", label: "头前探" }] },
  "握力器捏握": { id: "plate-pinch", exact: false, shares: [1.0, 0.4], mistakes: [{ id: "slouch", region: "back", label: "含胸驼背" }, { id: "shrug", region: "shoulders", label: "耸肩" }] },
  "杠铃卷腕": { id: "barbell-wrist-curl", exact: true, shares: [1.0], mistakes: [{ id: "half", region: "wrists", label: "只做半程" }, { id: "lift", region: "elbows", label: "前臂离开大腿" }, { id: "tempo", region: "torso", label: "动作太快" }] },
  "负重农夫行走": { id: "dumbbell-farmer-carry", exact: false, shares: [1.0, 0.8, 0.7, 0.4, 0.4], mistakes: [{ id: "side", region: "torso", label: "身体侧倾" }, { id: "slouch", region: "back", label: "含胸驼背" }, { id: "shrug", region: "shoulders", label: "耸肩" }] },
};

export function exercise3DOf(name: string): Exercise3DEntry | null {
  return EXERCISE_3D[name] ?? null;
}

export function isBuiltin3D(entry: Exercise3DEntry): boolean {
  return BUILTIN_3D_IDS.has(entry.id);
}
