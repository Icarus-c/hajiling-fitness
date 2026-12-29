import { clampInt, clampNumber } from "./backup";
import { sanitizeSupersets } from "./superset";
import type { Routine } from "./types";

/**
 * 简单计划格式导入（给任意 AI 转格式用）：
 * {"routines":[{"name":"全身A","weekday":1,
 *   "exercises":[{"name":"杠铃深蹲","sets":3,"reps":"6-10"}]}]}
 * 宽容解析：剥代码块、从混杂文字提取 JSON、中文星期、reps 多种写法、
 * exercises 别名 ex/动作。坏格式抛带原因的 Error。
 */

export const PLAN_IMPORT_PROMPT = `请把我的健身计划转换成下面这个 JSON 格式，只输出 JSON，不要任何解释文字：

{"routines":[{"name":"训练日名称","weekday":1,"exercises":[{"name":"动作名","sets":3,"reps":"6-10"}]}]}

规则：
- routines 是数组，每个元素是一个训练日
- name：训练日名称，如「全身A」「推·胸肩」
- weekday：星期几，周一=1 … 周日=7
- exercises：动作数组，name 写中文动作名，sets 是组数（数字），reps 是次数区间字符串如 "6-10"，固定次数就写 "8"
- 超级组（可选）：动作加 "supersetWith":true 表示与下一个动作连做
- 我的计划如下：
（把你的计划粘贴在这里）`;

const WEEKDAY_CN: Record<string, number> = {
  一: 1, 二: 2, 三: 3, 四: 4, 五: 5, 六: 6, 日: 7, 天: 7,
};

function parseWeekday(v: unknown): number | null {
  // 必须整数：1.6 不四舍五入成周二
  if (typeof v === "number" && Number.isInteger(v) && v >= 1 && v <= 7) return v;
  if (typeof v === "string") {
    const s = v.trim();
    if (/^[1-7]$/.test(s)) return Number(s);
    const m = s.match(/[周星期礼拜]([一二三四五六日天])/);
    if (m) return WEEKDAY_CN[m[1]];
    if (WEEKDAY_CN[s]) return WEEKDAY_CN[s];
  }
  return null;
}

function parseReps(v: unknown): { min: number; max: number } | null {
  let min: number;
  let max: number;
  if (typeof v === "number" && Number.isFinite(v) && v > 0) {
    min = max = Math.round(v);
  } else if (typeof v === "string") {
    const nums = v.match(/\d+/g)?.map(Number) ?? [];
    if (nums.length >= 2) { min = Math.min(nums[0], nums[1]); max = Math.max(nums[0], nums[1]); }
    else if (nums.length === 1) { min = max = nums[0]; }
    else return null;
  } else return null;
  if (min < 1 || max > 999) return null; // 0 次/超界写法拒绝，回退默认区间
  return { min, max };
}

/** 从混杂文字里提取 JSON：先剥代码块，再找第一个 { 到最后一个 }。 */
export function extractJson(text: string): unknown {
  let s = text.trim();
  const fence = s.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fence) s = fence[1].trim();
  try {
    return JSON.parse(s);
  } catch { /* 继续尝试截取 */ }
  const start = s.indexOf("{");
  const end = s.lastIndexOf("}");
  if (start >= 0 && end > start) {
    try {
      return JSON.parse(s.slice(start, end + 1));
    } catch { /* 落到报错 */ }
  }
  throw new Error("没找到能解析的 JSON，把 AI 输出的整段粘贴进来再试");
}

export function parsePlanImport(text: string): Routine[] {
  const json = extractJson(text) as Record<string, unknown>;
  const rawRoutines = (json?.routines ?? json?.计划) as unknown;
  if (!Array.isArray(rawRoutines) || !rawRoutines.length) {
    throw new Error("格式不对：需要 {\"routines\":[...]}，至少一个训练日");
  }
  const letters = ["A", "B", "C", "D", "E", "F", "G"];
  const routines = rawRoutines.map((r, i): Routine => {
    const o = (r ?? {}) as Record<string, unknown>;
    const name = typeof o.name === "string" && o.name.trim()
      ? o.name.trim() : `训练日 ${i + 1}`;
    const weekday = parseWeekday(o.weekday ?? o.星期 ?? o.day);
    if (!weekday) {
      throw new Error(`「${name}」的 weekday 不对：写 1–7（周一=1）或「周一」`);
    }
    const rawEx = (o.exercises ?? o.ex ?? o.动作) as unknown;
    if (!Array.isArray(rawEx) || !rawEx.length) {
      throw new Error(`「${name}」没有动作：exercises 至少一个动作`);
    }
    const exercises = rawEx.map((e, j) => {
      const eo = (e ?? {}) as Record<string, unknown>;
      const exName = typeof eo.name === "string" && eo.name.trim()
        ? eo.name.trim()
        : typeof eo.名称 === "string" && eo.名称.trim() ? eo.名称.trim() : "";
      if (!exName) throw new Error(`「${name}」第 ${j + 1} 个动作缺 name`);
      const rawSets = typeof eo.sets === "number" ? eo.sets
        : typeof eo.组数 === "number" ? eo.组数 : 3;
      const sets = clampInt(rawSets, 1, 50, 3);
      const reps = parseReps(eo.reps ?? eo.次数) ?? { min: 8, max: 12 };
      const rawWeight = typeof eo.weight === "number" && Number.isFinite(eo.weight)
        ? eo.weight : 20;
      const weight = clampNumber(Math.round(rawWeight * 100) / 100, 0, 9999, 20);
      const inc = typeof eo.inc === "number" && Number.isFinite(eo.inc)
        ? clampNumber(eo.inc, 0, 50, 2.5) : 2.5;
      return {
        exId: `imp-${exName}`,
        name: exName,
        sets,
        reps: Math.min(reps.max, Math.max(reps.min, Math.round((reps.min + reps.max) / 2))),
        repsMin: reps.min,
        repsMax: reps.max,
        inc,
        startWeight: weight,
        note: typeof eo.note === "string" ? eo.note : "",
        ...(typeof eo.muscle === "string" && eo.muscle.trim()
          ? { muscle: eo.muscle.trim() } : {}),
        ...(typeof eo.equipment === "string" && eo.equipment
          ? { equipment: eo.equipment } : {}),
        ...(eo.supersetWith === true || eo.superset === true || eo.超级组 === true
          ? { supersetWith: true } : {}),
      };
    });
    return {
      id: `imp-${weekday}-${i}`,
      name, weekday,
      letter: letters[i] ?? String(i + 1),
      exercises: sanitizeSupersets(exercises),
    };
  });
  return routines;
}
