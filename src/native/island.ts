import { Capacitor, registerPlugin } from "@capacitor/core";
import type { ActiveWorkout } from "../core/types";
import { pad2 } from "../core/format";
import {
  parseQueuedIslandActions, planIslandActions, trimProcessedIds,
  type IslandActionMode, type QueuedIslandAction,
} from "../core/islandActions";

export type { IslandActionMode, QueuedIslandAction };

/**
 * 小米灵动岛 / 焦点通知桥。
 * 原生侧 IslandPlugin（Java，由 scripts/apply-android-config.py 注入生成工程）
 * 发 ongoing 常驻通知并在 extras 塞 miui.focus.param，HyperOS SystemUI
 * 若认可就渲染上岛；不支持/无权限时退化为普通常驻通知。
 * Web / 非原生环境全部 no-op。
 */

/** 岛图标姿势：warmup=跑步机 / train=举杠铃 / rest=坐地 / default=头肩 */
export type IslandIconState = "warmup" | "train" | "rest" | "default";

export interface IslandContent {
  /** 通知标题：训练态=动作名（去英文括号后缀），休息态=休息·mm:ss */
  title: string;
  /** 通知正文：第N组，共M组·重量×次数（休息态带「下一个：动作名」） */
  text: string;
  /** 通知副行：短计划名（如「全身C」） */
  subText: string;
  /** 小岛摘要短状态：休息倒计时 mm:ss / 第N组 */
  smallText: string;
  /** 大岛左区大字：当前动作名 / 休息中 */
  bigLeftTitle: string;
  /** 大岛左区小字：第N/M组 · 短计划名 / 下一组动作 */
  bigLeftContent: string;
  /** 大岛右区朱砂高亮大字：已打卡 x/y / 休息倒计时 mm:ss */
  bigRightTitle: string;
  /** 大岛右区小字 */
  bigRightContent: string;
  /** 0-100，-1 表示不显示进度（按已打卡正式组占比） */
  progress: number;
  /** 操作按钮模式：workout=记录本组+下一个动作 / next=只下一个动作 /
   *  rest=暂停++15S+跳过 / restPaused=继续++15S+跳过 / none=无按钮 */
  actionMode: IslandActionMode;
  /** 图标姿势状态，原生按此选 island_icon_* 图 */
  iconState: IslandIconState;
  /** 当前训练 startedAt，随按钮动作带回，执行前核对防打错场次 */
  workoutStartedAt: number;
}

interface IslandShowResult {
  shown: boolean;
  notificationsEnabled?: boolean;
}

interface IslandPlugin {
  show(options: IslandContent): Promise<IslandShowResult>;
  update(options: IslandContent): Promise<IslandShowResult>;
  hide(): Promise<void>;
  /** 取走原生 SharedPreferences 里的点击动作队列并清空 */
  consumeActions(): Promise<{ actions: unknown }>;
  addListener(
    eventName: "islandAction",
    listener: (data: { id?: string; kind?: string }) => void,
  ): Promise<{ remove: () => Promise<void> }>;
}

export interface IslandResult {
  ok: boolean;
  error?: string;
  notificationsEnabled?: boolean;
}

const Island = registerPlugin<IslandPlugin>("Island");

const isNative = () => Capacitor.isNativePlatform();

export function formatMmSs(totalSec: number): string {
  const s = Math.max(0, Math.round(totalSec));
  return `${pad2(Math.floor(s / 60))}:${pad2(s % 60)}`;
}

/** 短计划名：「全身 C·深蹲/卧推/推举」→「全身C」，动作列表不进标题。 */
export function shortWorkoutName(name: string): string {
  const head = name.split(/[·•|/]/)[0].replace(/\s+/g, "").trim();
  return head || "训练";
}

/** 动作名去英文括号后缀：「绳索绳把坐姿划船 (Cable Rope Seated Row)」→「绳索绳把坐姿划船」。中文括号保留。 */
export function cleanExerciseName(name: string): string {
  const cleaned = name.replace(/\s*[（(][^）)]*[A-Za-z][^）)]*[）)]\s*$/, "").trim();
  return cleaned || name.trim() || "训练";
}

function fmtWeight(w: number): string {
  return Number.isInteger(w) ? String(w) : String(Math.round(w * 100) / 100);
}

/**
 * 岛上文案拼装（纯函数，可单测）。
 * 对齐 openGym 参考展开态三行：训练态 动作名 / 短计划名 /
 * 第N组，共M组·重量×次数；休息态 休息·mm:ss / 短计划名 /
 * 下一个：动作名，第N组，共M组·重量×次数。
 * 小岛摘要：图标 + 短状态（休息 mm:ss / 第N组）。
 * restLeftSec 非 null = 组间休息中，restPaused = 休息已暂停。
 */
export function islandContentForWorkout(
  active: ActiveWorkout,
  trainIndex: number,
  restLeftSec: number | null,
  restPaused = false,
  warmupPending = false,
): IslandContent {
  const entries = active.entries;
  const idx = Math.min(Math.max(trainIndex, 0), Math.max(entries.length - 1, 0));
  const entry = entries[idx];
  const workSets = entries.flatMap((e) => e.sets.filter((s) => !s.warmup));
  const doneSets = workSets.filter((s) => s.done).length;
  const progress = workSets.length
    ? Math.round((doneSets / workSets.length) * 100)
    : -1;
  const short = shortWorkoutName(active.name);
  const work = entry ? entry.sets.filter((s) => !s.warmup) : [];
  const firstUndone = work.findIndex((s) => !s.done);
  const setNo = firstUndone >= 0 ? firstUndone + 1 : Math.max(work.length, 1);
  const totalSets = Math.max(work.length, 1);
  // 当前组预填重量×次数（全打完用最后一组，无正式组用建议值）
  const curSet = firstUndone >= 0 ? work[firstUndone] : work[work.length - 1];
  const loadLabel = curSet
    ? `${fmtWeight(curSet.weight)}×${curSet.reps}`
    : entry
      ? `${fmtWeight(entry.suggestion.weight)}×${entry.suggestion.reps}`
      : "";
  const setLabel = `第${setNo}组，共${totalSets}组 · ${loadLabel}`;
  const exName = entry ? cleanExerciseName(entry.name) : short;

  if (restLeftSec !== null) {
    const mmss = formatMmSs(restLeftSec);
    // 当前动作已全打完时「下一个」指向下一个未练完动作（绕回前面漏练的），
    // 不能把刚做完的最后一组再报成下一组；全场练完就明说。
    let preview = entry ? `下一个：${exName}，${setLabel}` : "休息中";
    if (entry && firstUndone < 0) {
      const undoneAt = (i: number) =>
        entries[i].sets.some((x) => !x.warmup && !x.done);
      let target = -1;
      for (let i = idx + 1; i < entries.length && target < 0; i++) {
        if (undoneAt(i)) target = i;
      }
      for (let i = 0; i < idx && target < 0; i++) {
        if (undoneAt(i)) target = i;
      }
      if (target >= 0) {
        const te = entries[target];
        const tw = te.sets.filter((x) => !x.warmup);
        const tu = tw.findIndex((x) => !x.done);
        preview = `下一个：${cleanExerciseName(te.name)}，第${tu + 1}组，共${Math.max(tw.length, 1)}组 · ${fmtWeight(tw[tu].weight)}×${tw[tu].reps}`;
      } else {
        preview = "全部动作已练完";
      }
    }
    return {
      title: restPaused ? `已暂停 · ${mmss}` : `休息 · ${mmss}`,
      text: preview,
      subText: short,
      smallText: mmss,
      bigLeftTitle: restPaused ? "已暂停" : "休息",
      bigLeftContent: preview,
      bigRightTitle: mmss,
      bigRightContent: restPaused ? "已暂停" : "休息倒计时",
      progress,
      actionMode: restPaused ? "restPaused" : "rest",
      iconState: "rest",
      workoutStartedAt: active.startedAt,
    };
  }

  if (!entry) {
    return {
      title: short, text: "训练进行中",
      subText: `已打卡 ${doneSets}/${workSets.length} 组`,
      smallText: "训练中",
      bigLeftTitle: short, bigLeftContent: "训练进行中",
      bigRightTitle: `${doneSets}/${workSets.length}`,
      bigRightContent: "已打卡组",
      progress,
      actionMode: "none",
      iconState: warmupPending && doneSets === 0 ? "warmup" : "default",
      workoutStartedAt: active.startedAt,
    };
  }
  return {
    title: exName,
    text: setLabel,
    subText: short,
    smallText: `第${setNo}组`,
    bigLeftTitle: exName,
    bigLeftContent: short,
    bigRightTitle: `第${setNo}/${totalSets}组`,
    bigRightContent: loadLabel,
    progress,
    // 当前动作全打完只给「下一个动作」，防误打下一动作的组
    actionMode: firstUndone >= 0 ? "workout" : "next",
    // 热身卡未完成且还没打卡正式组：跑步机图；打卡后自动切举杠铃
    iconState: warmupPending && doneSets === 0 ? "warmup" : "train",
    workoutStartedAt: active.startedAt,
  };
}

/**
 * 发上岛通知并返回结果。训练中调用方忽略失败不打扰；
 * 设置页测试按钮用返回值报错定位。
 */
export async function showTrainingIsland(content: IslandContent): Promise<IslandResult> {
  if (!isNative()) return { ok: false, error: "网页预览没有原生通知，装 App 后再测" };
  try {
    const r = await Island.show(content);
    return { ok: true, notificationsEnabled: r?.notificationsEnabled };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : String(e) };
  }
}

/** 设置页「测试上岛通知」：发一条测试常驻通知。 */
export async function testIslandNotification(): Promise<IslandResult> {
  return showTrainingIsland({
    title: "二十斤",
    text: "上岛通知测试",
    subText: "看到这条说明通知通道通了",
    smallText: "测试",
    bigLeftTitle: "二十斤",
    bigLeftContent: "上岛通知测试",
    bigRightTitle: "OK",
    bigRightContent: "通知通道",
    progress: 50,
    actionMode: "none",
    iconState: "default",
    workoutStartedAt: 0,
  });
}

export async function updateIsland(content: IslandContent): Promise<void> {
  if (!isNative()) return;
  try { await Island.update(content); } catch { /* 静默 */ }
}

export async function hideIsland(): Promise<void> {
  if (!isNative()) return;
  try { await Island.hide(); } catch { /* 静默 */ }
}

/* ---------- 操作按钮动作消费 ----------
 * 点击先落原生 SharedPreferences 队列（进程被杀不丢），JS 在
 * 启动 / 回前台 / 收到插件事件时统一 drain：去重+过期过滤后执行。
 * 已执行 id 存 localStorage，同一点击绝不执行两次。 */

const PROCESSED_KEY = "hajiling-island-processed-actions";

function loadProcessedIds(): string[] {
  try {
    const raw = localStorage.getItem(PROCESSED_KEY);
    const parsed: unknown = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed)
      ? parsed.filter((x): x is string => typeof x === "string")
      : [];
  } catch {
    return [];
  }
}

function saveProcessedIds(ids: string[]): void {
  try {
    localStorage.setItem(PROCESSED_KEY, JSON.stringify(trimProcessedIds(ids)));
  } catch { /* 存不下也不挡执行，本次内存去重仍在 */ }
}

let draining = false;

/**
 * 消费原生队列并逐个执行 handler。返回实际执行个数。
 * 并发调用（事件+回前台同时触发）只跑一个，其余直接返回 0；
 * 队列已取走的动作不会丢——先标记已处理再执行，防重复优先于防丢失。
 */
export async function drainIslandActions(
  handler: (action: QueuedIslandAction) => void,
): Promise<number> {
  if (!isNative() || draining) return 0;
  draining = true;
  try {
    const { actions } = await Island.consumeActions();
    const queue = parseQueuedIslandActions(actions);
    if (!queue.length) return 0;
    const processed = loadProcessedIds();
    const plan = planIslandActions(queue, processed, Date.now());
    // 只把真正执行了的 id 记入已处理：被截断/节流丢弃的点击不进
    // 长期黑名单，后续同 id 的正常点击不被永久吞掉
    saveProcessedIds([...processed, ...plan.toExecute.map((a) => a.id)]);
    for (const action of plan.toExecute) handler(action);
    return plan.toExecute.length;
  } catch {
    return 0; // 插件未就绪/旧包无此方法：静默，下次回前台再试
  } finally {
    draining = false;
  }
}

/**
 * 监听原生点击事件（进程活着时即时触发 drain）。
 * 返回取消订阅函数；非原生环境 no-op。
 */
export function onIslandAction(callback: () => void): () => void {
  if (!isNative()) return () => {};
  let removed = false;
  let handle: { remove: () => Promise<void> } | null = null;
  Island.addListener("islandAction", () => callback())
    .then((h) => {
      if (removed) void h.remove();
      else handle = h;
    })
    .catch(() => { /* 旧包无事件：靠启动/回前台 drain 兜底 */ });
  return () => {
    removed = true;
    if (handle) void handle.remove();
  };
}
