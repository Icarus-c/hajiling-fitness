/**
 * App 内导航栈纯逻辑：页面栈 + 返回决策。
 * 系统返回键（Capacitor backButton / 浏览器 popstate）统一走这里判定：
 * 本地弹层（展开卡/引导/向导步骤）→ sheet 栈 → 页面栈 → 兜底父页 → 双击退出。
 */

export const NAV_STACK_CAP = 30;

/**
 * 跳转时更新页面栈：当前页入栈；目标已在栈中则截断到它之前
 * （防底栏来回切换把栈撑爆，语义是「回到那一页」）。
 * 同页跳转栈不变。
 */
export function pushNavStack<T>(stack: readonly T[], current: T, target: T): T[] {
  if (current === target) return [...stack];
  const idx = stack.lastIndexOf(target);
  if (idx >= 0) return stack.slice(0, idx);
  const next = [...stack, current];
  return next.length > NAV_STACK_CAP ? next.slice(next.length - NAV_STACK_CAP) : next;
}

export type BackAction =
  | "local" // 本地弹层/向导步骤已消费
  | "sheet" // 关一层 sheet
  | "page" // 回页面栈上一页
  | "parent" // 栈空但不在首页：回兜底父页
  | "exit-hint" // 首页第一次返回：提示再按一次退出
  | "exit"; // 首页 2 秒内第二次返回：退出

export interface BackContext {
  /** 本地返回处理器是否已消费（展开卡/引导气泡/向导步骤等） */
  localConsumed: boolean;
  sheetDepth: number;
  stackDepth: number;
  atHome: boolean;
  /** 距上次首页返回提示的毫秒数；从未提示过传 Infinity */
  msSinceExitHint: number;
}

export const EXIT_HINT_WINDOW_MS = 2000;

export function decideBack(ctx: BackContext): BackAction {
  if (ctx.localConsumed) return "local";
  if (ctx.sheetDepth > 0) return "sheet";
  if (ctx.stackDepth > 0) return "page";
  if (!ctx.atHome) return "parent";
  return ctx.msSinceExitHint <= EXIT_HINT_WINDOW_MS ? "exit" : "exit-hint";
}
