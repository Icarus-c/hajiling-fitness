import { isTrainingDay, nextRoutine } from "../core/logic";
import { dateKey, WEEK } from "../core/seed";
import type { Routine } from "../core/types";
import { CountUp, LedgerExercises } from "../components/bits";
import { FoodSheet, WeightSheet } from "../components/sheets";
import { useApp } from "../store";
import { convertWeight, formatWeight, loadPrefs, unitLabel } from "../core/prefs";

function WeekCalendar({ next, isDay }: { next: Routine; isDay: boolean }) {
  const { state } = useApp();
  const now = new Date();
  const monday = new Date(now);
  monday.setDate(now.getDate() - ((now.getDay() + 6) % 7));
  const trainWeekdays = new Set(state.routines.map((r) => r.weekday));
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
    : isDay
      ? `今天是训练日 · ${next.name}`
      : `今天休息日 · 下次训练 ${WEEK[next.weekday]}，${next.name}`;
  return (
    <div className="card">
      <div className="row between">
        <span className="mono muted" style={{ fontSize: 11 }}>本周 · WEEK</span>
        <span className="mono muted" style={{ fontSize: 11 }}>● 训练日 ✓ 已练</span>
      </div>
      <div className="weekcal">{cells}</div>
      <p className="muted" style={{ margin: "8px 0 0", textAlign: "center" }}>{line}</p>
    </div>
  );
}

export function HomePage() {
  const { state, latestWeight: w, proteinToday: p, go, startWorkout, openSheet } = useApp();
  const now = new Date();
  const next = nextRoutine(state.routines, now);
  const isDay = isTrainingDay(state.routines, now);
  const target = state.settings.proteinTarget;
  const pct = Math.min(100, Math.round((p / target) * 100));
  const tw = state.settings.targetWeight;
  const unit = loadPrefs().unit;
  const wpct = Math.max(0, Math.min(100, Math.round(((w - 50) / (tw - 50)) * 100)));
  const weekStart = new Date(now);
  weekStart.setDate(now.getDate() - ((now.getDay() + 6) % 7));
  weekStart.setHours(0, 0, 0, 0);
  const weekSessions = state.sessions.filter((x) => new Date(x.date) >= weekStart).length;
  const latestSession = state.sessions.length
    ? state.sessions.slice().sort((a, b) => b.date.localeCompare(a.date))[0]
    : null;
  const activeDone = state.active
    ? state.active.entries.reduce((n, e) => n + e.sets.filter((s) => s.done).length, 0)
    : 0;

  return (
    <>
      <WeekCalendar next={next} isDay={isDay} />
      {state.active ? (
        <div className="card">
          <span className="tag">训练进行中</span>
          <h2 className="serif" style={{ marginTop: 8 }}>{state.active.name}</h2>
          <p className="muted">已打卡 {activeDone} 组，接着练。</p>
          <button className="btn" onClick={() => go("train")}>继续训练</button>
        </div>
      ) : (
        <div className="card">
          <div className="row between">
            <span className="tag">{isDay ? "今日训练" : "下一次训练"}</span>
            <span className="mono muted">{WEEK[next.weekday]}</span>
          </div>
          <h2 className="serif" style={{ marginTop: 8, fontSize: 24 }}>{next.name}</h2>
          <LedgerExercises routine={next} />
          <p className="muted">打开就预填建议重量与次数，并写明理由。首次按 {formatWeight(w, unit)} 体重保守估算。</p>
          <button className="btn" onClick={() => startWorkout(next.id)}>
            {isDay ? "开始今日训练" : "提前开始这一练"}
          </button>
        </div>
      )}
      <div className="card dark">
        <div className="row between">
          <span className="mono" style={{ fontSize: 11, color: "#cdbfa6" }}>体重 BODYWEIGHT</span>
          <span className="seal fill serif" style={{ width: "auto", padding: "0 10px", fontSize: 14 }}>
            目标 {formatWeight(tw, unit)}
          </span>
        </div>
        <div className="serif" style={{ fontSize: 56, fontWeight: 900, lineHeight: 1.15 }}>
          <CountUp value={convertWeight(w, unit)} decimals={1} />
          <small style={{ fontSize: 18 }}> {unitLabel(unit)}</small>
        </div>
        <div className="bar" style={{ background: "rgba(250,245,233,.18)", borderColor: "transparent" }}>
          <i style={{ width: `${wpct}%` }} />
        </div>
        <p className="muted">
          {state.settings.heightCm}cm · 还差 {formatWeight(Math.round((tw - w) * 10) / 10, unit)}，看周平均不看单日涨跌。
        </p>
        <button className="btn redbtn" onClick={() => openSheet(<WeightSheet />)}>记一次体重</button>
      </div>
      <div className="grid2">
        <div className="card">
          <div className="mono muted" style={{ fontSize: 11 }}>今日蛋白质</div>
          <div className="serif" style={{ fontSize: 32, fontWeight: 900 }}>
            <CountUp value={p} />
            <small style={{ fontSize: 14 }}> / {target}g</small>
          </div>
          <div className="bar"><i style={{ width: `${pct}%` }} /></div>
          <p className="muted">{p >= target ? "吃够了，满格。" : `还差 ${target - p}g`}</p>
          <button className="btn ghost small" onClick={() => openSheet(<FoodSheet />)}>记一餐</button>
        </div>
        <div className="card">
          <div className="mono muted" style={{ fontSize: 11 }}>本周训练</div>
          <div className="serif" style={{ fontSize: 32, fontWeight: 900 }}>
            <CountUp value={weekSessions} />
            <small style={{ fontSize: 14 }}> / 3 次</small>
          </div>
          <p className="muted">
            {state.sessions.length ? "周一三五各一练，练完记账。" : "还没开练，1 月和兄弟一起去。先把饭吃够。"}
          </p>
          <button className="btn ghost small" onClick={() => go("plan")}>看计划</button>
        </div>
      </div>
      {latestSession && (
        <div className="card">
          <h3 className="serif">最近一次训练</h3>
          <p className="muted">
            {latestSession.date} · {latestSession.name} · 共{" "}
            {latestSession.entries.reduce(
              (a, e) => a + e.sets.filter((x) => x.done && !x.warmup).length, 0,
            )} 组
          </p>
          <button className="btn ghost" onClick={() => go("more")}>看全部历史</button>
        </div>
      )}
    </>
  );
}
