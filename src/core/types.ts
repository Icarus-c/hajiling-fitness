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
}

export interface SessionEntry {
  exId: string;
  name: string;
  sets: SetEntry[];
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
}

export interface Settings {
  heightCm: number;
  targetWeight: number;
  proteinTarget: number;
  restSec: number;
}

export interface AppState {
  version: string;
  settings: Settings;
  routines: Routine[];
  weighIns: WeighIn[];
  sessions: Session[];
  food: FoodEntry[];
  active: ActiveWorkout | null;
}
