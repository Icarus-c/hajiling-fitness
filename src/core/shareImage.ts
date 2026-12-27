import { ART_FONT_FAMILY } from "./artFont";
import { workingSets } from "./logic";
import { milestones, weeklySummary } from "./p2";
import type { AppState, Session } from "./types";

/**
 * 分享图四款（拍板定版）：每日 02 大字海报 / 周总结 05 网点拼贴 /
 * 月历 06 日历格 / 成就 08 印章集。数据层纯函数可测，绘制层 canvas 1080×1350。
 * 每日大字用内嵌马善政书法体子集（artFont.ts，绘制前 ensureArtFont 加载），
 * 加载失败回退楷体/行楷系统栈。
 */

export const SHARE_W = 1080;
export const SHARE_H = 1350;
export const ART_FONT = `"${ART_FONT_FAMILY}","STXingkai","华文行楷","KaiTi","楷体","STKaiti","Noto Serif SC","Songti SC",serif`;
export const SERIF_FONT = `"Noto Serif SC","Songti SC","SimSun",serif`;
export const SANS_FONT = `"PingFang SC","Microsoft YaHei",sans-serif`;

const PAPER = "#f2ecdd";
const CARD = "#faf5e9";
const INK = "#29241d";
const RED = "#d9481f";
const MUTED = "#6b6257";
const LINE = "#c9bda3";

export interface DailyShare {
  date: string;
  routineName: string;
  exerciseCount: number;
  setCount: number;
  rows: { name: string; best: string }[];
  empty: boolean;
}

export function dailyShareData(state: AppState, date?: string): DailyShare {
  const sessions = state.sessions.slice()
    .sort((a, b) => b.date.localeCompare(a.date) || b.id - a.id);
  const session: Session | undefined = date
    ? sessions.find((s) => s.date === date)
    : sessions[0];
  if (!session) {
    return { date: date ?? "", routineName: "", exerciseCount: 0, setCount: 0, rows: [], empty: true };
  }
  const rows = session.entries.map((e) => {
    const sets = workingSets(e);
    const best = sets.slice().sort((a, b) => b.weight - a.weight || b.reps - a.reps)[0];
    return {
      name: e.name,
      best: best ? `${best.weight}kg × ${best.reps}` : "—",
    };
  }).filter((r) => r.best !== "—");
  return {
    date: session.date,
    routineName: session.name,
    exerciseCount: rows.length,
    setCount: session.entries.reduce((a, e) => a + workingSets(e).length, 0),
    rows: rows.slice(0, 6),
    empty: rows.length === 0,
  };
}

export interface WeeklyShare {
  weekNo: number;
  sessions: number;
  volume: number;
  gains: string[];
  start: string;
  end: string;
}

export function weeklyShareData(state: AppState, now = new Date()): WeeklyShare {
  const s = weeklySummary(state, now);
  const first = state.sessions.slice().sort((a, b) => a.date.localeCompare(b.date))[0];
  const weekNo = first
    ? Math.max(1, Math.floor((Date.parse(s.start) - Date.parse(first.date)) / (7 * 864e5)) + 1)
    : 1;
  // 本周各动作最大重量 vs 本周之前最大重量，涨了的列出来
  const before = new Map<string, number>();
  const during = new Map<string, number>();
  for (const sess of state.sessions) {
    const map = sess.date < s.start ? before : sess.date <= s.end ? during : null;
    if (!map) continue;
    for (const e of sess.entries) for (const set of workingSets(e)) {
      map.set(e.name, Math.max(map.get(e.name) ?? 0, set.weight));
    }
  }
  const gains = [...during.entries()]
    .filter(([name, w]) => before.has(name) && w > (before.get(name) ?? 0))
    .map(([name, w]) => `${name} +${Math.round((w - (before.get(name) ?? 0)) * 10) / 10}kg`)
    .slice(0, 3);
  return { weekNo, sessions: s.sessions, volume: s.volume, gains, start: s.start, end: s.end };
}

export interface MonthlyShare {
  year: number;
  month: number; // 1-12
  firstWeekday: number; // 周一=0
  daysInMonth: number;
  trainedDays: number[];
  count: number;
}

export function monthlyShareData(state: AppState, now = new Date()): MonthlyShare {
  const year = now.getFullYear();
  const month = now.getMonth() + 1;
  const first = new Date(year, month - 1, 1);
  const daysInMonth = new Date(year, month, 0).getDate();
  const prefix = `${year}-${String(month).padStart(2, "0")}-`;
  const trainedDays = [...new Set(state.sessions
    .filter((s) => s.date.startsWith(prefix))
    .map((s) => Number(s.date.slice(8, 10))))].sort((a, b) => a - b);
  return {
    year, month,
    firstWeekday: (first.getDay() + 6) % 7,
    daysInMonth, trainedDays,
    count: state.sessions.filter((s) => s.date.startsWith(prefix)).length,
  };
}

export interface AchievementShare {
  stamps: { label: string; unlocked: boolean }[];
  unlockedCount: number;
  total: number;
}

const STAMP_LABELS: Record<string, string> = {
  first: "开练", s10: "十场", s30: "三十", s50: "五十", s100: "百场",
  w4: "连四周", w12: "连十二", v10: "十万", v50: "五十万",
};

export function achievementShareData(state: AppState, now = new Date()): AchievementShare {
  const list = milestones(state.sessions, now);
  return {
    stamps: list.map((m) => ({ label: STAMP_LABELS[m.id] ?? m.label.slice(0, 3), unlocked: m.unlocked })),
    unlockedCount: list.filter((m) => m.unlocked).length,
    total: list.length,
  };
}

type Ctx = CanvasRenderingContext2D;

function paper(ctx: Ctx) {
  ctx.fillStyle = PAPER;
  ctx.fillRect(0, 0, SHARE_W, SHARE_H);
}

/** 书法体大字：马善政毛笔字本身厚重，不描边不假粗，微倾斜排版。 */
function artText(ctx: Ctx, text: string, x: number, y: number, size: number, color: string) {
  ctx.save();
  ctx.translate(x, y);
  ctx.transform(1, 0, -0.02, 1.04, 0, 0);
  ctx.font = `400 ${size}px ${ART_FONT}`;
  ctx.fillStyle = color;
  ctx.fillText(text, 0, 0);
  ctx.restore();
}

function footer(ctx: Ctx, text: string) {
  ctx.fillStyle = MUTED;
  ctx.font = `34px ${SANS_FONT}`;
  ctx.textAlign = "left";
  ctx.fillText(text, 90, SHARE_H - 90);
}

export const SHARE_BG_COUNT = 16;
export function pickShareBgIndex(rand = Math.random): number {
  return Math.min(SHARE_BG_COUNT, Math.floor(rand() * SHARE_BG_COUNT) + 1);
}
/** 随机加载一张 zine 底图，失败返回 null 回退纯纸面。 */
export function loadShareBg(index = pickShareBgIndex()): Promise<HTMLImageElement | null> {
  if (typeof Image === "undefined") return Promise.resolve(null);
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = `share-bg-${index}.jpg`;
  });
}

export function drawDailyShare(ctx: Ctx, d: DailyShare, bg?: HTMLImageElement | null) {
  paper(ctx);
  if (bg) {
    ctx.drawImage(bg, 0, 0, SHARE_W, SHARE_H);
    // 下半数据区垫半透纸色，保证叠字可读又不盖插画
    const g = ctx.createLinearGradient(0, 620, 0, SHARE_H);
    g.addColorStop(0, "rgba(242,236,221,0)");
    g.addColorStop(0.35, "rgba(242,236,221,.82)");
    g.addColorStop(1, "rgba(242,236,221,.96)");
    ctx.fillStyle = g;
    ctx.fillRect(0, 620, SHARE_W, SHARE_H - 620);
  }
  ctx.fillStyle = RED;
  ctx.fillRect(0, 0, SHARE_W, 26);
  ctx.textAlign = "left";
  if (d.empty) {
    artText(ctx, "还没练", 90, 560, 300, INK);
    ctx.fillStyle = MUTED;
    ctx.font = `40px ${SANS_FONT}`;
    ctx.fillText("练完一场，这里就是你的大字海报。", 90, 680);
    footer(ctx, "二十斤 FITNESS JOURNAL");
    return;
  }
  artText(ctx, "练", 70, 720, 560, INK);
  artText(ctx, "完", 640, 640, 330, RED);
  ctx.fillStyle = INK;
  ctx.font = `900 46px ${SERIF_FONT}`;
  ctx.fillText(`${d.routineName} · ${d.exerciseCount} 个动作 · ${d.setCount} 组`, 90, 820);
  ctx.font = `34px ${SANS_FONT}`;
  ctx.fillStyle = MUTED;
  ctx.fillText(d.date, 90, 872);
  d.rows.forEach((r, i) => {
    const y = 960 + i * 64;
    if (y > SHARE_H - 170) return;
    ctx.fillStyle = MUTED;
    ctx.font = `38px ${SANS_FONT}`;
    ctx.textAlign = "left";
    ctx.fillText(r.name, 90, y);
    ctx.fillStyle = INK;
    ctx.font = `900 42px ${SERIF_FONT}`;
    ctx.textAlign = "right";
    ctx.fillText(r.best, SHARE_W - 90, y);
    ctx.textAlign = "left";
  });
  footer(ctx, "二十斤 FITNESS JOURNAL");
}

export function drawWeeklyShare(ctx: Ctx, d: WeeklyShare) {
  paper(ctx);
  // 网点
  ctx.fillStyle = "rgba(217,72,31,.35)";
  for (let x = 640; x < SHARE_W - 40; x += 42) {
    for (let y = 60; y < 640; y += 42) {
      ctx.beginPath(); ctx.arc(x, y, 7, 0, Math.PI * 2); ctx.fill();
    }
  }
  ctx.fillStyle = CARD;
  ctx.fillRect(70, 90, 690, 430);
  ctx.strokeStyle = INK; ctx.lineWidth = 3;
  ctx.strokeRect(70, 90, 690, 430);
  ctx.textAlign = "left";
  ctx.fillStyle = RED;
  ctx.font = `700 40px ${SANS_FONT}`;
  ctx.fillText(`WEEK ${String(d.weekNo).padStart(2, "0")}`, 130, 190);
  artText(ctx, `第${d.weekNo}周`, 120, 360, 150, INK);
  ctx.fillStyle = MUTED;
  ctx.font = `42px ${SANS_FONT}`;
  ctx.fillText(d.sessions > 0 ? `练了 ${d.sessions} 次 · 没偷懒` : "这周还没练", 130, 450);
  // 墨块
  ctx.fillStyle = INK;
  ctx.fillRect(180, 620, 830, 460);
  ctx.fillStyle = "#c9bda3";
  ctx.font = `40px ${SANS_FONT}`;
  ctx.fillText("本周容量", 250, 720);
  ctx.fillStyle = CARD;
  ctx.font = `900 150px ${SERIF_FONT}`;
  ctx.fillText(`${d.volume.toLocaleString()}kg`, 240, 900);
  ctx.font = `40px ${SANS_FONT}`;
  ctx.fillText(d.gains.length ? d.gains.join(" · ") : `${d.start} ~ ${d.end}`, 250, 990);
  // 周印章
  ctx.save();
  ctx.translate(950, 1100); ctx.rotate(0.05);
  ctx.fillStyle = RED;
  ctx.fillRect(-62, -62, 124, 124);
  ctx.fillStyle = CARD;
  ctx.font = `400 76px ${ART_FONT}`;
  ctx.textAlign = "center";
  ctx.fillText("周", 0, 28);
  ctx.restore();
  footer(ctx, "二十斤 · 健身手账");
}

export function drawMonthlyShare(ctx: Ctx, d: MonthlyShare) {
  paper(ctx);
  ctx.textAlign = "left";
  ctx.fillStyle = INK;
  ctx.font = `900 92px ${SERIF_FONT}`;
  ctx.fillText(`${d.year} · ${d.month}月`, 90, 170);
  ctx.save();
  ctx.translate(950, 130); ctx.rotate(0.05);
  ctx.fillStyle = RED;
  ctx.fillRect(-52, -52, 104, 104);
  ctx.fillStyle = CARD;
  ctx.font = `400 64px ${ART_FONT}`;
  ctx.textAlign = "center";
  ctx.fillText("练", 0, 24);
  ctx.restore();
  const week = ["一", "二", "三", "四", "五", "六", "日"];
  const cell = 118, gap = 14, x0 = 90, y0 = 250;
  ctx.font = `36px ${SANS_FONT}`;
  week.forEach((w, i) => {
    ctx.fillStyle = MUTED;
    ctx.textAlign = "center";
    ctx.fillText(w, x0 + i * (cell + gap) + cell / 2, y0);
  });
  for (let day = 1; day <= d.daysInMonth; day++) {
    const idx = d.firstWeekday + day - 1;
    const x = x0 + (idx % 7) * (cell + gap);
    const y = y0 + 30 + Math.floor(idx / 7) * (cell + gap);
    const trained = d.trainedDays.includes(day);
    ctx.fillStyle = trained ? RED : CARD;
    ctx.strokeStyle = trained ? RED : LINE;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.roundRect(x, y, cell, cell, 10);
    ctx.fill(); ctx.stroke();
    ctx.fillStyle = trained ? CARD : MUTED;
    ctx.font = `900 46px ${SERIF_FONT}`;
    ctx.textAlign = "center";
    ctx.fillText(String(day), x + cell / 2, y + cell / 2 + 17);
  }
  const rows = Math.ceil((d.firstWeekday + d.daysInMonth) / 7);
  const by = y0 + 30 + rows * (cell + gap) + 110;
  ctx.textAlign = "left";
  ctx.fillStyle = INK;
  ctx.font = `900 76px ${SERIF_FONT}`;
  ctx.fillText(`本月训练 ${d.count} 次`, 90, by);
  ctx.fillStyle = MUTED;
  ctx.font = `38px ${SANS_FONT}`;
  ctx.fillText("红格子是练过的日子。", 90, by + 70);
}

export function drawAchievementShare(ctx: Ctx, d: AchievementShare) {
  paper(ctx);
  ctx.textAlign = "left";
  artText(ctx, "成就印章", 90, 200, 120, INK);
  const cell = 240, gap = 90, x0 = 110, y0 = 320;
  d.stamps.forEach((s, i) => {
    const x = x0 + (i % 3) * (cell + gap);
    const y = y0 + Math.floor(i / 3) * (cell + gap);
    ctx.save();
    ctx.translate(x + cell / 2, y + cell / 2);
    if (s.unlocked) ctx.rotate(i % 2 ? 0.03 : -0.03);
    ctx.fillStyle = s.unlocked ? RED : CARD;
    ctx.strokeStyle = s.unlocked ? RED : LINE;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.roundRect(-cell / 2, -cell / 2, cell, cell, 12);
    ctx.fill(); ctx.stroke();
    ctx.fillStyle = s.unlocked ? CARD : MUTED;
    ctx.font = `400 ${s.label.length > 2 ? 62 : 84}px ${ART_FONT}`;
    ctx.textAlign = "center";
    ctx.fillText(s.label, 0, s.label.length > 2 ? 22 : 30);
    ctx.restore();
  });
  footer(ctx, `已集 ${d.unlockedCount} / ${d.total} · 二十斤`);
}

export type ShareKind = "daily" | "weekly" | "monthly" | "achievement";

export function drawShare(ctx: Ctx, kind: ShareKind, state: AppState, now = new Date(), bg?: HTMLImageElement | null) {
  if (kind === "daily") drawDailyShare(ctx, dailyShareData(state), bg);
  else if (kind === "weekly") drawWeeklyShare(ctx, weeklyShareData(state, now));
  else if (kind === "monthly") drawMonthlyShare(ctx, monthlyShareData(state, now));
  else drawAchievementShare(ctx, achievementShareData(state, now));
}

