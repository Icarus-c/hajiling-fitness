import { useEffect, useRef, useState, type ReactNode, type TouchEvent } from "react";
import { nextRoutineForState } from "../core/p2";
import { createPortal } from "react-dom";
import { effectiveProteinTarget, isTrainingDay } from "../core/logic";
import { dateKey, WEEK } from "../core/seed";
import type { Routine } from "../core/types";
import { CountUp } from "../components/bits";
import { FoodSheet, WeightSheet } from "../components/sheets";
import { useBackHandler } from "../components/useBackHandler";
import { useApp } from "../store";
import { convertWeight, formatWeight, loadPrefs, unitLabel, updatePrefs } from "../core/prefs";
import { addDaysKey, backupReminder, BACKUP_SNOOZE_DAYS } from "../core/backupReminder";
import { monthCells, plannedInMonth } from "../core/calendar";
import { festivalOf } from "../core/festival";
import {
  proteinLast7Days, routineLedger, sessionPRs, sessionSummary,
  sessionsInMonth, trainingStreakWeeks, trendLabelIndexes, weekDayRows, weightTrend,
} from "../core/homeExpand";
import type { Session } from "../core/types";
import { ym } from "../core/format";
import { resolveGoal, weightProgress } from "../core/goal";
import { buildProfile } from "../core/profile";


/**
 * 首页卡片点击展开：点卡片空白处放大居中（遮罩压暗+轻模糊，overshoot 弹入），
 * 点遮罩/×/Esc 收回。展开层与原卡片渲染同一份 children，数据实时一致；
 * 卡内按钮不触发展开，展开态点按钮先收回再执行（开 sheet/跳页不被遮罩挡）。
 */
function ExpandableCard({
  className = "card", label, children, expandedContent, dataTour,
}: {
  className?: string;
  label: string;
  /** 新手引导气泡定位标记（data-tour 属性） */
  dataTour?: string;
  children: ReactNode;
  /** 展开态专属内容；不传则展开层渲染同一 children。 */
  expandedContent?: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  useBackHandler(open, () => { setOpen(false); return true; });
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    document.addEventListener("keydown", onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = prev;
    };
  }, [open ]);
  const hitInteractive = (e: { target: EventTarget | null }) =>
    (e.target as HTMLElement | null)?.closest?.("button,a,input,select,textarea,[data-no-expand]");
  return (
    <>
      <div
        className={`${className} expandable`}
        data-tour={dataTour}
        role="button"
        tabIndex={0}
        aria-label={`${label}，点击展开`}
        onClick={(e) => { if (!hitInteractive(e)) setOpen(true); }}
        onKeyDown={(e) => {
          if ((e.key === "Enter" || e.key === " ") && !hitInteractive(e)) {
            e.preventDefault();
            setOpen(true);
          }
        }}
      >
        {children}
      </div>
      {open && createPortal(
        <div className="cardoverlay" onClick={() => setOpen(false)}>
          <div
            className="cardoverlay-inner"
            role="dialog"
            aria-modal="true"
            aria-label={label}
            onClick={(e) => {
              e.stopPropagation();
              if (hitInteractive(e) && !(e.target as HTMLElement).closest(".cardclose,[data-keep-open]")) {
                setOpen(false);
              }
            }}
          >
            <div className={className}>{expandedContent ?? children}</div>
            <button
              className="cardclose"
              autoFocus
              aria-label="关闭"
              onClick={() => setOpen(false)}
            >
              ×
            </button>
          </div>
        </div>,
        document.body,
      )}
    </>
  );
}

function WeekCalendar({ next, isDay }: { next: Routine | null; isDay: boolean }) {
  const { state } = useApp();
  const now = new Date();
  const monday = new Date(now);
  monday.setDate(now.getDate() - ((now.getDay() + 6) % 7));
  const isRotation = state.settings.planMode === "rotation";
  // 轮换制不绑星期：不画星期训练日点，只标已练
  const trainWeekdays = new Set(
    isRotation ? [] : state.routines.map((r) => r.weekday));
  const doneDates = new Set(state.sessions.map((x) => String(x.date).slice(0, 10)));
  const cells = Array.from({ length: 7 }, (_, i) => {
    const d = new Date(monday);
    d.setDate(monday.getDate() + i);
    const wd = i + 1;
    const isToday = dateKey(d) === dateKey(now);
    const isTrain = trainWeekdays.has(wd);
    const done = doneDates.has(dateKey(d));
    return (
      <div key={wd} className={`${isToday ? "today" : ""}${isTrain ? "" : " rest"}`}>
        <div className="wd">{WEEK[wd].replace("周", "")}</div>
        <div className="dn">{d.getDate()}</div>
        <div className="mark">{done ? "✓" : isTrain ? "●" : ""}</div>
      </div>
    );
  });
  const line = state.active
    ? "训练进行中，接着练完这一场"
    : !next
      ? "还没选计划，去计划页挑一套模板"
      : isRotation
        ? `轮换制 · 下一次：${next.name}`
        : isDay
          ? `今天是训练日 · ${next.name}`
          : `今天休息日 · 下次训练 ${WEEK[next.weekday]}，${next.name}`;
  return (
    <ExpandableCard label="本周" dataTour="calendar" expandedContent={<MonthCalendar />}>
      <div className="row between">
        <span className="mono muted" style={{ fontSize: 11 }}>本周 · WEEK</span>
        <span className="mono muted" style={{ fontSize: 11 }}>
          {isRotation ? "轮换制 ✓ 已练" : "● 训练日 ✓ 已练"}
        </span>
      </div>
      <div className="weekcal">{cells}</div>
      <p className="muted" style={{ margin: "8px 0 0", textAlign: "center" }}>{line}</p>
    </ExpandableCard>
  );
}

/**
 * 日历卡展开态：当月真实月历，计划日朱砂点、已练朱砂对勾、今天实心圈。
 * ‹ › 在网格左右两侧垂直居中；左右滑翻月（左滑下个月、右滑上个月）；
 * 今天是中国节日时小结上方显示一行祝福。
 */
function MonthCalendar() {
  const { state } = useApp();
  const now = new Date();
  const [offset, setOffset] = useState(0);
  const [dir, setDir] = useState<0 | 1 | -1>(0); // 翻月方向，驱动滑入动画
  const touchStart = useRef<{ x: number; y: number } | null>(null);
  const view = new Date(now.getFullYear(), now.getMonth() + offset, 1);
  const isRotation = state.settings.planMode === "rotation";
  const trainWeekdays = new Set(
    isRotation ? [] : state.routines.map((r) => r.weekday));
  const doneDates = new Set(state.sessions.map((x) => String(x.date).slice(0, 10)));
  const cells = monthCells(view.getFullYear(), view.getMonth(), trainWeekdays, doneDates, now);
  const prefix = ym(view);
  const doneCount = state.sessions.filter((x) => String(x.date).startsWith(prefix)).length;
  const festival = offset === 0 ? festivalOf(now) : null;

  const goMonth = (delta: number) => {
    setDir(delta > 0 ? 1 : -1);
    setOffset((o) => o + delta);
  };
  const onTouchStart = (e: TouchEvent) => {
    const t = e.touches[0];
    touchStart.current = { x: t.clientX, y: t.clientY };
  };
  const onTouchEnd = (e: TouchEvent) => {
    const start = touchStart.current;
    touchStart.current = null;
    if (!start) return;
    const t = e.changedTouches[0];
    const dx = t.clientX - start.x;
    const dy = t.clientY - start.y;
    // 横向位移够大且以横向为主才翻月，纵向滚动不受影响
    if (Math.abs(dx) > 40 && Math.abs(dx) > Math.abs(dy)) {
      goMonth(dx < 0 ? 1 : -1);
    }
  };

  return (
    <div className="monthcal-wrap">
      <div className="row between">
        <span className="monthnav">
          <h3 className="serif" style={{ margin: 0, fontSize: 20 }}>
            {view.getFullYear()} 年 {view.getMonth() + 1} 月{offset === 0 ? " · 本月训练" : ""}
          </h3>
          {offset !== 0 && (
            <button className="monthnav-today" data-keep-open onClick={() => { setDir(0); setOffset(0); }}>回本月</button>
          )}
        </span>
        <span className="mono muted" style={{ fontSize: 11 }}>
          {isRotation ? "轮换制 ✓ 已练" : "● 计划训练 ✓ 已练"}
        </span>
      </div>
      <div
        className="monthcal-body"
        onTouchStart={onTouchStart}
        onTouchEnd={onTouchEnd}
      >
        <button
          className="monthcal-arrow left"
          data-keep-open
          aria-label="上个月"
          onClick={() => goMonth(-1)}
        >
          ‹
        </button>
        <div
          key={prefix}
          className={`monthcal-slide${dir === 1 ? " from-right" : dir === -1 ? " from-left" : ""}`}
        >
          <div className="monthcal-head">
            {["一", "二", "三", "四", "五", "六", "日"].map((w) => <span key={w}>{w}</span>)}
          </div>
          <div className="monthcal">
            {cells.map((c) => (
              <div
                key={c.key}
                className={`mcell${c.inMonth ? "" : " out"}${c.today ? " today" : ""}`}
                aria-label={`${c.key}${c.done ? "，已练" : c.planned ? "，计划训练" : ""}`}
              >
                <span className="mdn">{c.day}</span>
                <span className="mmark">{c.done ? "✓" : c.planned && c.inMonth ? "●" : ""}</span>
              </div>
            ))}
          </div>
        </div>
        <button
          className="monthcal-arrow right"
          data-keep-open
          aria-label="下个月"
          onClick={() => goMonth(1)}
        >
          ›
        </button>
      </div>
      {festival && <p className="festival-greeting">{festival.greeting}</p>}
      <p className="muted monthcal-sum">
        {isRotation
          ? `${offset === 0 ? "本月" : "该月"}已练 ${doneCount} 次 · 轮换制不按固定星期排`
          : `${offset === 0 ? "本月" : "该月"}已练 ${doneCount} 次 / 计划 ${plannedInMonth(cells)} 次`}
      </p>
    </div>
  );
}

/* ================= 首页卡片展开态（逐张重设计） ================= */

/** 展开态通用小标题：mono 小字 + 朱砂短线。 */
function ExpandHead({ kicker, title, right }: { kicker: string; title: string; right?: string }) {
  return (
    <>
      <div className="row between">
        <span className="mono muted" style={{ fontSize: 11 }}>{kicker}</span>
        {right && <span className="mono muted" style={{ fontSize: 11 }}>{right}</span>}
      </div>
      <h2 className="serif expand-title">{title}</h2>
    </>
  );
}

/** 1. 今日/下一次训练展开：计划全貌账本 + 教练一句话。进行中则显示已打卡进度。 */
function TrainingExpanded({ routine, isDay, onStart }: {
  routine: Routine | null; isDay: boolean; onStart: () => void;
}) {
  const { state, latestWeight: bw, go } = useApp();
  if (state.active) {
    const doneTotal = state.active.entries.reduce(
      (n, e) => n + e.sets.filter((x) => x.done && !x.warmup).length, 0);
    const planTotal = state.active.entries.reduce(
      (n, e) => n + e.sets.filter((x) => !x.warmup).length, 0);
    return (
      <div>
        <ExpandHead kicker="训练进行中 · IN PROGRESS" title={state.active.name}
          right={`已打卡 ${doneTotal}/${planTotal} 组`} />
        <ul className="ledger expand-ledger">
          {state.active.entries.map((e, i) => {
            const done = e.sets.filter((x) => x.done && !x.warmup).length;
            const total = e.sets.filter((x) => !x.warmup).length;
            return (
              <li key={e.exId + i}>
                <span className="no">{i + 1}</span>
                <span className="grow">
                  {e.name}
                  <small className="expand-sub">建议 {e.suggestion.weight}kg × {e.suggestion.reps} 次</small>
                </span>
                <span className="dots" />
                <span className="val mono">{done >= total ? "✓ 做完" : `${done}/${total} 组`}</span>
              </li>
            );
          })}
        </ul>
        <p className="suggest">教练：练到哪算哪，器械被占就跳过先做下一个，别站着等。</p>
        <button className="btn" onClick={() => go("train")}>继续训练</button>
      </div>
    );
  }
  if (!routine) return null;
  const rows = routineLedger(routine, state.sessions, bw);
  const stuck = rows.filter((r) => r.kind === "deload");
  const add = rows.filter((r) => r.kind === "add");
  const coachLine = !state.sessions.length
    ? "教练：第一练只做一件事——动作做标准，重量宁轻勿重，留 RIR 3。"
    : stuck.length
      ? `教练：${stuck.map((r) => r.name).join("、")}卡住了，这次按建议减载，别硬顶。`
      : add.length
        ? `教练：${add.map((r) => r.name).join("、")}可以加重了，按建议加，次数掉回下限正常。`
        : "教练：按建议重量走，每组留 RIR 2–3，次数先往上限爬。";
  return (
    <div>
      <ExpandHead kicker={`${isDay ? "今日训练" : "下一次训练"} · ${state.settings.planMode === "rotation" ? "轮换制" : WEEK[routine.weekday]}`}
        title={routine.name} right={`${rows.length} 个动作`} />
      <ul className="ledger expand-ledger">
        {rows.map((r, i) => (
          <li key={r.exId + i}>
            <span className="no">{i + 1}</span>
            <span className="grow">
              {r.name}
              <small className="expand-sub">{r.last ?? "还没练过，首次保守起步"}</small>
            </span>
            <span className="dots" />
            <span className="val expand-val">
              {r.setsReps}
              <small className="expand-sub red">{r.suggestion}</small>
            </span>
          </li>
        ))}
      </ul>
      <p className="suggest">{coachLine}</p>
      <button className="btn" onClick={onStart}>
        {isDay ? "开始今日训练" : "开始下次训练"}
      </button>
    </div>
  );
}

/** 2. 体重展开（深色卡内）：趋势大图 + 四格数据 + 最近称重账本。 */
function WeightExpanded({ onLog }: { onLog: () => void }) {
  const { state, latestWeight: w } = useApp();
  const unit = loadPrefs().unit;
  const tw = state.settings.targetWeight;
  const sorted = state.weighIns.slice().sort((a, b) => a.date.localeCompare(b.date));
  const start = sorted.length ? sorted[0].weight : w;
  const hasTarget = tw > 0;
  const wp = weightProgress({ current: w, target: tw, start, goal: resolveGoal(state) });
  const W = 320, H = 150;
  const trend = weightTrend(sorted, hasTarget ? tw : (w || 60), W, H, 16);
  const line = trend.points.map((pt) => `${pt.x},${pt.y}`).join(" ");
  const recent = sorted.slice(-5).reverse();
  const stats: [string, string][] = [
    ["当前", w > 0 ? formatWeight(w, unit) : "未记"],
    ["起始", sorted.length ? formatWeight(start, unit) : "—"],
    ["目标", hasTarget ? formatWeight(tw, unit) : "未设"],
    ["还差", !hasTarget || wp.gapKg === null ? "—" : wp.reached ? "已达标" : formatWeight(wp.gapKg, unit)],
  ];
  return (
    <div>
      <div className="row between">
        <span className="mono" style={{ fontSize: 11, color: "#cdbfa6" }}>体重趋势 · BODYWEIGHT</span>
        {hasTarget && (
          <span className="seal fill serif" style={{ width: "auto", padding: "0 10px", fontSize: 14 }}>
            目标 {formatWeight(tw, unit)}
          </span>
        )}
      </div>
      {trend.points.length ? (
        <svg className="expand-chart" viewBox={`0 0 ${W} ${H}`} role="img"
          aria-label={`体重趋势，当前 ${formatWeight(w, unit)}，目标 ${formatWeight(tw, unit)}`}>
          {hasTarget && (
            <>
              <line x1={8} x2={W - 8} y1={trend.targetY} y2={trend.targetY}
                className="chart-target" />
              <text x={W - 10} y={trend.targetY - 5} textAnchor="end" className="chart-label">
                目标 {convertWeight(tw, unit)}
              </text>
            </>
          )}
          {trend.points.length > 1 && <polyline points={line} className="chart-line" />}
          {trend.points.map((pt) => (
            <circle key={pt.date + pt.weight} cx={pt.x} cy={pt.y} r={4} className="chart-dot" />
          ))}
          {trend.points.map((pt, i) => trendLabelIndexes(trend.points).has(i) && (
            <text key={"lab" + pt.date + pt.weight}
              x={Math.min(W - 18, Math.max(18, pt.x))}
              y={pt.y < 26 ? pt.y + 17 : pt.y - 9}
              textAnchor="middle" className="chart-point-label">
              {convertWeight(pt.weight, unit)}
            </text>
          ))}
          <text x={trend.points[0].x} y={H - 2} textAnchor="middle" className="chart-label">
            {trend.points[0].date.slice(5)}
          </text>
          {trend.points.length > 1 && (
            <text x={trend.points[trend.points.length - 1].x} y={H - 2}
              textAnchor="middle" className="chart-label">
              {trend.points[trend.points.length - 1].date.slice(5)}
            </text>
          )}
        </svg>
      ) : (
        <p className="muted">还没称过重，记一次，这里就开始画趋势线。</p>
      )}
      {trend.points.length === 1 && (
        <p className="muted" style={{ textAlign: "center", margin: "2px 0 0" }}>
          只有一个点，多称几次就连成线。看周平均，不看单日涨跌。
        </p>
      )}
      <div className="expand-stats">
        {stats.map(([k, v]) => (
          <div key={k} className="expand-stat">
            <span className="mono">{k}</span>
            <strong className="serif">{v}</strong>
          </div>
        ))}
      </div>
      {recent.length > 0 && (
        <ul className="ledger expand-ledger">
          {recent.map((x) => {
            const idx = sorted.findIndex((y) => y.id === x.id);
            const prev = idx > 0 ? sorted[idx - 1] : null;
            const delta = prev ? Math.round((x.weight - prev.weight) * 10) / 10 : null;
            return (
              <li key={x.id}>
                <span className="mono muted">{x.date}</span>
                <span className="dots" />
                <span className="val mono">
                  {formatWeight(x.weight, unit)}
                  {delta !== null && delta !== 0 && (
                    <small className={delta > 0 ? "red" : "muted"}>
                      {" "}{delta > 0 ? "+" : ""}{convertWeight(delta, unit)}
                    </small>
                  )}
                </span>
              </li>
            );
          })}
        </ul>
      )}
      <button className="btn redbtn" style={{ marginTop: 12 }} onClick={onLog}>记一次体重</button>
    </div>
  );
}

/** 3. 蛋白质展开：今日大数字 + 每一餐账本 + 近 7 天柱状图。 */
function ProteinExpanded({ onLog }: { onLog: () => void }) {
  const { state, proteinToday: p } = useApp();
  const target = effectiveProteinTarget(state);
  const pct = target > 0 ? Math.min(100, Math.round((p / target) * 100)) : 0;
  const todayKey = dateKey(new Date());
  const meals = state.food.filter((f) => f.date === todayKey);
  const days = proteinLast7Days(state.food);
  const W = 320, H = 128, pad = 16;
  const maxV = Math.max(target, ...days.map((d) => d.protein)) * 1.15;
  const barW = (W - pad * 2) / 7;
  const y = (v: number) => H - 22 - (v / maxV) * (H - 44);
  return (
    <div>
      <ExpandHead kicker="今日蛋白质 · PROTEIN" title="今天吃够了吗"
        right={target === 0 ? "先记体重" : p >= target ? "已达标 ✓" : `还差 ${target - p}g`} />
      <div className="serif expand-bignum">
        {p}<small> / {target}g</small>
      </div>
      <div className="bar"><i style={{ width: `${pct}%` }} /></div>
      {meals.length ? (
        <ul className="ledger expand-ledger">
          {meals.map((m) => (
            <li key={m.id}>
              <span>{m.name}</span>
              <span className="dots" />
              <span className="val mono">{m.protein}g</span>
            </li>
          ))}
        </ul>
      ) : (
        <p className="muted">{target > 0 ? `今天还没记一餐。先吃够 ${target}g，记一餐花十秒。` : "今天还没记一餐。先记一次体重，蛋白质目标会自动算。"}</p>
      )}
      <div className="mono muted" style={{ fontSize: 11, marginTop: 14 }}>近 7 天 · 虚线是目标 {target}g</div>
      <svg className="expand-chart" viewBox={`0 0 ${W} ${H}`} role="img"
        aria-label="近 7 天蛋白质柱状图">
        <line x1={8} x2={W - 8} y1={y(target)} y2={y(target)} className="chart-target light" />
        {days.map((d, i) => {
          const cx = pad + barW * i + barW / 2;
          const top = y(Math.max(d.protein, 0));
          return (
            <g key={d.date}>
              <rect x={cx - barW * 0.3} y={top} width={barW * 0.6}
                height={Math.max(2, H - 22 - top)}
                className={d.isToday ? "chart-bar today" : "chart-bar"} />
              <text x={cx} y={top - 4} textAnchor="middle" className="chart-label ink">
                {d.protein || ""}
              </text>
              <text x={cx} y={H - 6} textAnchor="middle" className="chart-label ink">
                {d.isToday ? "今" : WEEK[d.weekday].replace("周", "")}
              </text>
            </g>
          );
        })}
      </svg>
      <button className="btn" style={{ marginTop: 10 }} onClick={onLog}>记一餐</button>
    </div>
  );
}

/** 4. 本周训练展开：逐日行 + 连续周数/本月小结。 */
function WeekExpanded({ onPlan }: { onPlan: () => void }) {
  const { state } = useApp();
  const isRotation = state.settings.planMode === "rotation";
  const rows = weekDayRows(state.routines, state.sessions);
  // 与首页「本周训练」同口径：本周场次数（字符串日期比较，排除未来补记），
  // 不用有训练的天数，避免折叠/展开数字跳变。
  const now = new Date();
  const monday = new Date(now);
  monday.setDate(now.getDate() - ((now.getDay() + 6) % 7));
  const weekStartKey = dateKey(monday);
  const todayKey = dateKey(now);
  const doneThisWeek = state.sessions.filter(
    (x) => x.date >= weekStartKey && x.date <= todayKey).length;
  const streak = trainingStreakWeeks(state.sessions);
  const monthCount = sessionsInMonth(state.sessions);
  return (
    <div>
      <ExpandHead kicker="本周训练 · THIS WEEK" title="这一周练了几次"
        right={`${doneThisWeek} / ${state.routines.length} 次`} />
      <ul className="ledger expand-ledger">
        {rows.map((r) => (
          <li key={r.date} className={r.isToday ? "expand-today" : ""}>
            <span className="no" style={{ minWidth: 34 }}>{WEEK[r.weekday]}</span>
            <span className="mono muted">{r.date.slice(5)}</span>
            <span className="grow">
              {isRotation ? (r.done ? "已练" : "—") : r.planName ?? "休息日"}
            </span>
            <span className="dots" />
            <span className="val mono">
              {r.done ? <span className="red">✓ 已练</span>
                : isRotation ? "—"
                : r.planName && r.isPast ? "未练"
                : r.planName && r.isToday ? "● 今天练"
                : r.planName ? "● 计划"
                : "—"}
            </span>
          </li>
        ))}
      </ul>
      <p className="muted expand-sum">
        {state.sessions.length
          ? `连续有训练 ${streak} 周 · 本月已练 ${monthCount} 次。漏一次不用加倍补，按节奏走。`
          : "还没开练。选好计划，第一次只求动作标准。"}
      </p>
      <button className="btn ghost" onClick={onPlan}>看计划</button>
    </div>
  );
}

/** 5. 最近一次训练展开：全明细账本 + 总组数/总容量 + PR 标注。 */
function LatestSessionExpanded({ session, onHistory }: {
  session: Session; onHistory: () => void;
}) {
  const { state } = useApp();
  const sum = sessionSummary(session);
  const prs = sessionPRs(session, state.sessions);
  return (
    <div>
      <ExpandHead kicker="最近一次训练 · LAST SESSION" title={session.name}
        right={session.date} />
      <div className="expand-stats three">
        <div className="expand-stat"><span className="mono">总组数</span>
          <strong className="serif">{sum.totalSets} 组</strong></div>
        <div className="expand-stat"><span className="mono">总容量</span>
          <strong className="serif">{sum.totalVolume} kg</strong></div>
        <div className="expand-stat"><span className="mono">动作</span>
          <strong className="serif">{sum.exerciseCount} 个</strong></div>
      </div>
      {session.entries.map((e, i) => (
        <div key={e.exId + i} className="expand-entry">
          <div className="row between">
            <strong className="serif">
              <span className="no red mono">{i + 1} </span>{e.name}
            </strong>
            {prs.has(e.exId) && <span className="seal fill serif expand-pr">PR</span>}
          </div>
          <ul className="ledger expand-ledger compact">
            {e.sets.map((s, j) => (
              <li key={j} className={s.done ? "" : "expand-undone"}>
                <span className="mono muted">{s.warmup ? "热身" : `第 ${e.sets.slice(0, j + 1).filter((x) => !x.warmup).length} 组`}</span>
                <span className="dots" />
                <span className="val mono">
                  {s.done ? `${s.weight}kg × ${s.reps}` : "未完成"}
                  {s.pr && <small className="red"> {s.pr.type}</small>}
                </span>
              </li>
            ))}
          </ul>
        </div>
      ))}
      <button className="btn ghost" style={{ marginTop: 12 }} onClick={onHistory}>看全部历史</button>
    </div>
  );
}


/** 备份提醒条：距上次导出 >30 天出现，可导出或延后 7 天。 */
function BackupReminderBanner() {
  const { state, exportBackup } = useApp();
  const [hidden, setHidden] = useState(false);
  const today = dateKey(new Date());
  const r = backupReminder(state, loadPrefs(), today);
  if (hidden || !r.show) return null;
  return (
    <div className="card" role="status">
      <span className="tag">备份提醒</span>
      <p style={{ margin: "8px 0" }}>
        {r.never
          ? `账本记了 ${r.days} 天还没导出过备份。数据只存本机，导出一份 JSON 防丢${(state.progressPhotos?.length ?? 0) > 0 ? "（进度照片文件不随 JSON，换机不恢复）" : ""}。`
          : `距上次导出备份已 ${r.days} 天。再导出一份新的，换机/误删都不怕${(state.progressPhotos?.length ?? 0) > 0 ? "（进度照片文件不随 JSON）" : ""}。`}
      </p>
      <div className="btnrow">
        <button className="btn redbtn" onClick={() => { exportBackup(); setHidden(true); }}>
          现在导出
        </button>
        <button
          className="btn ghost"
          onClick={() => {
            updatePrefs({ backupSnoozeUntil: addDaysKey(today, BACKUP_SNOOZE_DAYS) });
            setHidden(true);
          }}
        >
          7 天后再说
        </button>
      </div>
    </div>
  );
}

/** 数字档案入口：固定在首页最开头（账号位），不设开关。 */
function ProfileEntry() {
  const { state, go } = useApp();
  const unit = loadPrefs().unit;
  const p = buildProfile(state);
  const summary = [
    p.body.weightKg > 0 ? formatWeight(p.body.weightKg, unit) : null,
    p.totals.sessions > 0 ? `已练 ${p.totals.sessions} 场` : null,
    p.goal.goalLabel !== "未定" ? `目标${p.goal.goalLabel}` : null,
  ].filter(Boolean).join(" · ") || "身体 · 力量 · 训练 · 目标，一页看全";
  return (
    <button type="button" className="profile-entry" onClick={() => go("profile")}
      aria-label="打开数字档案">
      <span className="seal fill serif profile-entry-seal">档</span>
      <span className="profile-entry-main">
        <b className="serif">数字档案</b>
        <small>{summary}</small>
      </span>
      <span className="profile-entry-arrow" aria-hidden="true">→</span>
    </button>
  );
}

export function HomePage() {
  const { state, latestWeight: w, proteinToday: p, go, startWorkout, openSheet } = useApp();
  const now = new Date();
  const next = nextRoutineForState(state, now);
  // 轮换制没有「今天是训练日」：统一按「下一次训练」展示
  const isDay = state.settings.planMode === "rotation"
    ? false : isTrainingDay(state.routines, now);
  const target = effectiveProteinTarget(state);
  const pct = target > 0 ? Math.min(100, Math.round((p / target) * 100)) : 0;
  const tw = state.settings.targetWeight;
  const unit = loadPrefs().unit;
  const startW = state.weighIns.length
    ? state.weighIns.slice().sort((a, b) => a.date.localeCompare(b.date))[0].weight
    : w;
  const wp = weightProgress({ current: w, target: tw, start: startW, goal: resolveGoal(state) });
  const wpct = wp.pct;
  const weekStart = new Date(now);
  weekStart.setDate(now.getDate() - ((now.getDay() + 6) % 7));
  // 字符串日期比较（避开 new Date("YYYY-MM-DD") 的 UTC 解析陷阱），排除未来补记
  const weekSessions = state.sessions.filter(
    (x) => x.date >= dateKey(weekStart) && x.date <= dateKey(now)).length;
  const latestSession = state.sessions.length
    ? state.sessions.slice()
      .sort((a, b) => b.date.localeCompare(a.date) || b.id - a.id)[0]
    : null;
  const activeDone = state.active
    ? state.active.entries.reduce((n, e) => n + e.sets.filter((s) => s.done).length, 0)
    : 0;

  return (
    <>
      <ProfileEntry />
      <BackupReminderBanner />
      <WeekCalendar next={next} isDay={isDay} />
      {state.active ? (
        <ExpandableCard label="训练进行中" dataTour="start" expandedContent={<TrainingExpanded routine={next} isDay={isDay} onStart={() => next && startWorkout(next.id)} />}>
          <span className="tag">训练进行中</span>
          <h2 className="serif" style={{ marginTop: 8 }}>{state.active.name}</h2>
          <p className="muted">已打卡 {activeDone} 组，接着练。</p>
          <button className="btn" onClick={() => go("train")}>继续训练</button>
        </ExpandableCard>
      ) : !next ? (
        <div className="card" data-tour="start">
          <span className="tag">还没计划</span>
          <h2 className="serif" style={{ marginTop: 8, fontSize: 24 }}>先选一套训练计划</h2>
          <p className="muted">新手全身、老手分化都有现成模板，也能导入你自己的计划。</p>
          <button className="btn redbtn" onClick={() => go("plan")}>去选计划</button>
        </div>
      ) : (
        <ExpandableCard label={isDay ? "今日训练" : "下一次训练"} dataTour="start" expandedContent={<TrainingExpanded routine={next} isDay={isDay} onStart={() => startWorkout(next.id)} />}>
          <div className="row between">
            <span className="tag">{isDay ? "今日训练" : "下一次训练"}</span>
            <span className="mono muted">{state.settings.planMode === "rotation" ? "轮换制" : WEEK[next.weekday]}</span>
          </div>
          <h2 className="serif" style={{ marginTop: 8, fontSize: 24 }}>{next.name}</h2>
          <p className="muted" style={{ margin: "4px 0" }}>
            {next.exercises.map((e) => e.name).join(" · ")}
          </p>
          <p className="muted">
            {next.exercises.length} 个动作 · 共 {next.exercises.reduce((a, e) => a + e.sets, 0)} 组，点卡片看完整清单与建议重量。
          </p>
          <button className="btn" onClick={() => startWorkout(next.id)}>
            {isDay ? "开始今日训练" : "开始下次训练"}
          </button>
        </ExpandableCard>
      )}
      <ExpandableCard className="card dark" label="体重" dataTour="weight" expandedContent={<WeightExpanded onLog={() => openSheet(<WeightSheet />)} />}>
        <div className="row between">
          <span className="mono" style={{ fontSize: 11, color: "#cdbfa6" }}>体重 BODYWEIGHT</span>
          {tw > 0 && (
            <span className="seal fill serif" style={{ width: "auto", padding: "0 10px", fontSize: 14 }}>
              目标 {formatWeight(tw, unit)}
            </span>
          )}
        </div>
        <div className="serif" style={{ fontSize: 42, fontWeight: 900, lineHeight: 1.15 }}>
          <CountUp value={convertWeight(w, unit)} decimals={1} />
          <small style={{ fontSize: 18 }}> {unitLabel(unit)}</small>
        </div>
        <div className="bar" style={{ background: "rgba(250,245,233,.18)", borderColor: "transparent" }}>
          <i style={{ width: `${wpct}%` }} />
        </div>
        <p className="muted">
          {w === 0
            ? "还没记过体重，记一次，趋势和蛋白质目标就都有了。"
            : `${state.settings.heightCm > 0 ? `${state.settings.heightCm}cm · ` : ""}${tw > 0 && wp.gapKg !== null ? (wp.reached ? "已达标，" : `还差 ${formatWeight(wp.gapKg, unit)}，`) : ""}看周平均不看单日涨跌。`}
        </p>
        <button className="btn redbtn" onClick={() => openSheet(<WeightSheet />)}>记一次体重</button>
      </ExpandableCard>
      <div className="grid2">
        <ExpandableCard label="今日蛋白质" dataTour="protein" expandedContent={<ProteinExpanded onLog={() => openSheet(<FoodSheet />)} />}>
          <div className="mono muted" style={{ fontSize: 11 }}>今日蛋白质</div>
          <div className="serif" style={{ fontSize: 32, fontWeight: 900 }}>
            <CountUp value={p} />
            <small style={{ fontSize: 14 }}>{target > 0 ? ` / ${target}g` : " g"}</small>
          </div>
          <div className="bar"><i style={{ width: `${pct}%` }} /></div>
          <p className="muted">{target === 0 ? "记体重后自动算目标" : p >= target ? "吃够了，满格。" : `还差 ${target - p}g`}</p>
          <button className="btn ghost small" onClick={() => openSheet(<FoodSheet />)}>记一餐</button>
        </ExpandableCard>
        <ExpandableCard label="本周训练" expandedContent={<WeekExpanded onPlan={() => go("plan")} />}>
          <div className="mono muted" style={{ fontSize: 11 }}>本周训练</div>
          <div className="serif" style={{ fontSize: 32, fontWeight: 900 }}>
            <CountUp value={weekSessions} />
            <small style={{ fontSize: 14 }}> / {state.routines.length} 次</small>
          </div>
          <p className="muted">
            {state.routines.length === 0 ? "还没选计划，去计划页挑一套。" : state.sessions.length ? "按计划练，练完记账。" : "还没开练，第一次只求动作标准。"}
          </p>
          <button className="btn ghost small" onClick={() => go("plan")}>看计划</button>
        </ExpandableCard>
      </div>
      {latestSession && (
        <ExpandableCard label="最近一次训练" expandedContent={<LatestSessionExpanded session={latestSession} onHistory={() => go("history")} />}>
          <h3 className="serif">最近一次训练</h3>
          <p className="muted">
            {latestSession.date} · {latestSession.name} · 共{" "}
            {latestSession.entries.reduce(
              (a, e) => a + e.sets.filter((x) => x.done && !x.warmup).length, 0,
            )} 组
          </p>
          <button className="btn ghost" onClick={() => go("history")}>看全部历史</button>
        </ExpandableCard>
      )}
    </>
  );
}
