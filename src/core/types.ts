export interface ExerciseDef {
  exId: string;
  name: string;
  sets: number;
  reps: number;
  repsMin: number;
  repsMax: number;
  inc: number;
  startWeight: number;
  note: string;
  /** 自定义/库外动作肌群 id；缺省按名称推断（旧数据兼容） */
  muscle?: string;
  equipment?: string;
  /** true=与下一个动作组成超级组连做；缺省=无超级组（旧数据兼容） */
  supersetWith?: boolean;
}

export interface Routine {
  id: string;
  name: string;
  weekday: number; // 周一=1 … 周日=7
  letter: string;
  exercises: ExerciseDef[];
}

export interface Suggestion {
  weight: number;
  reps: number;
  kind: "first" | "add" | "reps" | "hold" | "deload";
  reason: string;
}

export interface PR {
  type: string;
  value: string;
}

export interface SetEntry {
  weight: number;
  reps: number;
  rir: number;
  warmup: boolean;
  done: boolean;
  pr: PR | null;
  /** 疼痛 0–10；缺省=旧记录没记/不疼 */
  painLevel?: number;
}

export interface SessionEntry {
  exId: string;
  name: string;
  sets: SetEntry[];
  /** 训练当时主肌群 id 快照；缺省按名称推断（旧记录兼容） */
  muscle?: string;
  /** 本场动作备注快照（器械设置等）；缺省=无（旧记录兼容） */
  note?: string;
  /** 训练当时是否与下一个动作组成超级组；缺省=无（旧记录兼容） */
  supersetWith?: boolean;
}

export interface ActiveEntry extends SessionEntry {
  note: string;
  repsMin: number;
  repsMax: number;
  inc: number;
  suggestion: Suggestion;
}

export interface Session {
  id: number;
  date: string; // YYYY-MM-DD
  name: string;
  routineId: string;
  entries: SessionEntry[];
}

export interface ActiveWorkout {
  routineId: string;
  name: string;
  date: string;
  startedAt: number;
  entries: ActiveEntry[];
}

export interface WeighIn {
  id: number;
  date: string;
  weight: number;
}

export interface FoodEntry {
  id: number;
  date: string;
  name: string;
  protein: number;
  /** 热量 kcal；缺省=旧记录没记热量，合计时按 0 */
  kcal?: number;
}

/** 进度照片元数据：文件本体在 App 数据目录，状态里只存相对路径，绝不存 base64。 */
export interface ProgressPhoto {
  id: number;
  date: string;
  /** 相对路径，如 progress-photos/123.jpg（Directory.Data 下） */
  path: string;
}

/** 长期目标：增肌/减脂/维持。显式保存优先于目标体重推断。 */
export type GoalType = "gain" | "lose" | "maintain";

export interface CustomExercise {
  id: string;
  name: string;
  muscle: string;
  equipment: string;
}

export interface Measurement {
  id: number;
  date: string;
  waist?: number;
  arm?: number;
  chest?: number;
  thigh?: number;
}

export type CoachOutcome = "followed" | "partial" | "skipped";

export interface CoachMemory {
  id: number;
  date: string;
  advice: string[];
  outcome?: CoachOutcome;
  note?: string;
}

export type PlanMode = "weekday" | "rotation";

export interface Settings {
  /** 计划模式：按星期 / A-B-C 轮换；缺省 weekday（旧账本兼容） */
  planMode?: PlanMode;
  /** 显式目标；缺省=按目标体重与当前体重推断（旧账本兼容） */
  goal?: GoalType;
  heightCm: number;
  targetWeight: number;
  proteinTarget: number;
  /** 手动目标热量 kcal/天；缺省或 0=按方向自动估算（core/calories） */
  kcalTarget?: number;
  restSec: number;
}

export interface AppState {
  version: string;
  settings: Settings;
  routines: Routine[];
  weighIns: WeighIn[];
  sessions: Session[];
  food: FoodEntry[];
  /** 进度照片元数据；缺省=旧账本无照片 */
  progressPhotos?: ProgressPhoto[];
  customExercises?: CustomExercise[];
  measurements?: Measurement[];
  coachMemories?: CoachMemory[];
  active: ActiveWorkout | null;
}
