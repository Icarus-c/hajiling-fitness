import { useMemo, useState } from "react";
import {
  STAT_RANGES, e1rmExerciseNames, exerciseProgress, frequencyHeatmap,
  muscleShare, prList, prMuscles, prView, statsOverview,
  trainedExerciseNames, trainingStreak, volumeTrend, weekdayDistribution,
  type PRSort, type StatRange,
} from "../core/stats";
import { weeklyKcal, effectiveKcalTarget } from "../core/calories";
import type { MuscleId } from "../core/muscle";
import { e1rmTrend } from "../core/p2";
import { useApp } from "../store";

function fmtVolume(v: number): string {
  if (v >= 10000) return `${(v / 10000).toFixed(1)}万`;
  return `${Math.round(v)}`;
}

/** 周容量柱状图（SVG 自绘）+ 4 周移动平均线。 */
function VolumeChart({ range }: { range: StatRange }) {
  const { state } = useApp();
  const weeks = useMemo(
    () => volumeTrend(state.sessions, range), [state.sessions, range],
  );
  const max = Math.max(
    1, ...weeks.map((w) => Math.max(w.volume, w.ma4 ?? 0)),
  );
  const W = 340, H = 150, base = H - 22, top = 18;
  const slot = W / weeks.length;
  const y = (v: number) => base - ((base - top) * v) / max;
  const maPoints = weeks
    .map((w, i) => (w.ma4 === null ? null : `${i * slot + slot / 2},${y(w.ma4)}`))
    .filter((p): p is string => p !== null)
    .join(" ");
  const labelStep = range > 16 ? 4 : 1;
  return (
    <svg className="statsvg" viewBox={`0 0 ${W} ${H}`} role="img"
      aria-label={`近${range}周每周总容量与4周移动平均`}>
      {weeks.map((w, i) => {
        const h = w.volume > 0 ? Math.max(3, ((base - top) * w.volume) / max) : 0;
        const x = i * slot + slot * 0.22;
        const bw = slot * 0.56;
        return (
          <g key={w.start}>
            {h > 0 && (
              <rect x={x} y={base - h} width={bw} height={h} rx={2}
                className={i === weeks.length - 1 ? "statbar now" : "statbar"} />
            )}
            {w.volume > 0 && (i === weeks.length - 1 || w.volume === max) && (
              <text x={x + bw / 2} y={base - h - 5} textAnchor="middle" className="statlab">
                {fmtVolume(w.volume)}
              </text>
            )}
            {(i % labelStep === 0 || i === weeks.length - 1) && (
              <text x={x + bw / 2} y={H - 6} textAnchor="middle" className="statlab dim">
                {w.label}
              </text>
            )}
          </g>
        );
      })}
      {maPoints.includes(" ") && <polyline points={maPoints} className="statmaline" />}
      <line x1={0} y1={base} x2={W} y2={base} className="stataxis" />
    </svg>
  );
}

/** 容量卡小结：本周容量、与上周环比、4 周移动平均。 */
function VolumeSummary({ range }: { range: StatRange }) {
  const { state } = useApp();
  const weeks = useMemo(
    () => volumeTrend(state.sessions, range), [state.sessions, range],
  );
  const cur = weeks[weeks.length - 1];
  if (!cur) return null;
  const pct = cur.changePct;
  return (
    <div className="volsummary">
      <span>本周 <b>{fmtVolume(cur.volume)}kg</b></span>
      {pct === null ? (
        <span className="deltachip flat">环比 —（上周无容量）</span>
      ) : (
        <span className={`deltachip${pct > 0 ? " up" : pct < 0 ? " down" : " flat"}`}>
          环比 {pct > 0 ? "▲ +" : pct < 0 ? "▼ " : ""}{pct}%
        </span>
      )}
      {cur.ma4 !== null && <span>4 周均 <b>{fmtVolume(cur.ma4)}kg</b></span>}
    </div>
  );
}

/** 周均热量柱状图（日均，只除有热量记录的天；虚线=目标热量）。 */
function KcalChart() {
  const { state } = useApp();
  const weeks = useMemo(() => weeklyKcal(state.food, 12), [state.food]);
  const target = effectiveKcalTarget(state);
  const max = Math.max(1, target, ...weeks.map((w) => w.avg));
  const W = 340, H = 150, base = H - 22, top = 18;
  const slot = W / weeks.length;
  const targetY = target > 0 ? base - ((base - top) * target) / max : null;
  if (!weeks.some((w) => w.days > 0)) {
    return <p className="muted">记餐时带上热量，这里会出现周均趋势。拍照识别会自动估。</p>;
  }
  return (
    <svg className="statsvg" viewBox={`0 0 ${W} ${H}`} role="img" aria-label="近12周周均热量">
      {weeks.map((w, i) => {
        const h = w.avg > 0 ? Math.max(3, ((base - top) * w.avg) / max) : 0;
        const x = i * slot + slot * 0.22;
        const bw = slot * 0.56;
        return (
          <g key={w.start}>
            {h > 0 && (
              <rect x={x} y={base - h} width={bw} height={h} rx={2}
                className={i === weeks.length - 1 ? "statbar now" : "statbar"} />
            )}
            {w.avg > 0 && i === weeks.length - 1 && (
              <text x={x + bw / 2} y={base - h - 5} textAnchor="middle" className="statlab">
                {w.avg}
              </text>
            )}
            <text x={x + bw / 2} y={H - 6} textAnchor="middle" className="statlab dim">
              {w.label}
            </text>
          </g>
        );
      })}
      {targetY !== null && (
        <line x1={0} x2={W} y1={targetY} y2={targetY} className="statline" strokeDasharray="5 5" />
      )}
      <line x1={0} y1={base} x2={W} y2={base} className="stataxis" />
    </svg>
  );
}

function KcalCard() {
  const { state } = useApp();
  const target = effectiveKcalTarget(state);
  return (
    <div className="card">
      <h3 className="serif">周均热量 · 近 12 周</h3>
      <KcalChart />
      <p className="muted" style={{ marginBottom: 0 }}>
        每柱是该周日均千卡（只算记了热量的天）{target > 0 ? `，虚线是目标 ${target} 千卡/天` : ""}。
      </p>
    </div>
  );
}

/** 单动作最大重量进步曲线（SVG 自绘）。 */
function ProgressChart({ name }: { name: string }) {
  const { state } = useApp();
  const points = useMemo(
    () => exerciseProgress(state.sessions, name), [state.sessions, name],
  );
  if (!points.length) return <p className="muted">这个动作还没有记录。</p>;
  if (points.length === 1) {
    return (
      <p className="muted">
        {points[0].date} 首次记录：最大 {points[0].maxWeight}kg，
        估算 1RM {points[0].bestE1RM}kg。再练几次曲线就出来了。
      </p>
    );
  }
  const W = 340, H = 160, padL = 34, padR = 10, padT = 16, padB = 24;
  const vals = points.map((p) => p.maxWeight);
  const min = Math.min(...vals), max = Math.max(...vals);
  const span = Math.max(2.5, max - min);
  const lo = min - span * 0.15, hi = max + span * 0.15;
  const x = (i: number) => padL + ((W - padL - padR) * i) / (points.length - 1);
  const y = (v: number) => padT + ((H - padT - padB) * (hi - v)) / (hi - lo);
  const line = points.map((p, i) => `${x(i)},${y(p.maxWeight)}`).join(" ");
  const labelIdx = new Set([0, points.length - 1,
    vals.indexOf(max), vals.indexOf(min)]);
  return (
    <svg className="statsvg" viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`${name}最大重量进步曲线`}>
      <line x1={padL} y1={H - padB} x2={W - padR} y2={H - padB} className="stataxis" />
      <polyline points={line} className="statline" />
      {points.map((p, i) => (
        <g key={p.date}>
          <circle cx={x(i)} cy={y(p.maxWeight)} r={3.2} className="statdot" />
          {labelIdx.has(i) && (
            <text x={x(i)} y={y(p.maxWeight) - 8} textAnchor="middle" className="statlab">
              {p.maxWeight}
            </text>
          )}
        </g>
      ))}
      <text x={x(0)} y={H - 6} textAnchor="middle" className="statlab dim">
        {points[0].date.slice(5)}
      </text>
      <text x={x(points.length - 1)} y={H - 6} textAnchor="middle" className="statlab dim">
        {points[points.length - 1].date.slice(5)}
      </text>
    </svg>
  );
}

/** 频率热力格子，列数随所选时间范围。 */
function Heatmap({ range }: { range: StatRange }) {
  const { state } = useApp();
  const cols = useMemo(
    () => frequencyHeatmap(state.sessions, range), [state.sessions, range],
  );
  const maxVol = Math.max(1, ...cols.flat().map((c) => c.volume));
  return (
    <>
      <div className="heatwrap" role="img" aria-label={`近${range}周训练频率`}>
        <div className="heatdays" aria-hidden="true">
          {["一", "二", "三", "四", "五", "六", "日"].map((d) => <span key={d}>{d}</span>)}
        </div>
        <div className="heatgrid" style={{
          gridTemplateColumns: `repeat(${range}, 1fr)`,
          maxWidth: range === 4 ? 176 : undefined,
          marginInline: range === 4 ? "auto" : undefined,
        }}>
          {cols.map((col, ci) => (
            <div key={ci} className="heatcol">
              {col.map((c) => (
                <i
                  key={c.date}
                  title={c.future ? c.date : `${c.date} · ${c.count} 场 · 容量 ${fmtVolume(c.volume)}kg`}
                  className={c.future ? "heatcell future" : "heatcell"}
                  style={c.count > 0 ? {
                    background: `color-mix(in srgb, var(--red) ${25 + Math.round(75 * Math.min(1, c.volume / maxVol))}%, var(--dim-bg))`,
                  } : undefined}
                />
              ))}
            </div>
          ))}
        </div>
      </div>
      <div className="musclelegend">
        <span>少</span>
        {[0, 25, 50, 75, 100].map((p) => (
          <i key={p} style={{
            background: p === 0 ? "var(--dim-bg)"
              : `color-mix(in srgb, var(--red) ${p}%, var(--dim-bg))`,
          }} />
        ))}
        <span>多</span>
      </div>
    </>
  );
}

/** 估算 1RM 趋势（Epley）：全部带重量动作可选，深蹲/卧推/硬拉优先排前。 */
function E1rmCard() {
  const { state } = useApp();
  const names = useMemo(() => e1rmExerciseNames(state.sessions), [state.sessions]);
  const [picked, setPicked] = useState<string | null>(null);
  const current = picked && names.includes(picked) ? picked : names[0];
  const points = useMemo(
    () => (current ? e1rmTrend(state.sessions, current) : []),
    [state.sessions, current],
  );
  if (!names.length) return null;
  const W = 340, H = 150, padL = 34, padR = 10, padT = 18, padB = 24;
  const vals = points.map((p) => p.e1rm);
  const min = Math.min(...vals), max = Math.max(...vals);
  const span = Math.max(2.5, max - min);
  const lo = min - span * 0.15, hi = max + span * 0.15;
  const x = (i: number) => points.length === 1 ? W / 2
    : padL + ((W - padL - padR) * i) / (points.length - 1);
  const y = (v: number) => padT + ((H - padT - padB) * (hi - v)) / (hi - lo);
  return (
    <div className="card">
      <h3 className="serif">估算 1RM 趋势</h3>
      <div className="chiprow libchips">
        {names.slice(0, 8).map((n) => (
          <button key={n} className={`chip${n === current ? " on" : ""}`}
            onClick={() => setPicked(n)}>{n}</button>
        ))}
      </div>
      {names.length > 8 && (
        <label className="statselect">
          全部动作（共 {names.length} 个）
          <select value={current} onChange={(e) => setPicked(e.target.value)}
            aria-label="选择 e1RM 动作">
            {names.map((n) => <option key={n} value={n}>{n}</option>)}
          </select>
        </label>
      )}
      {points.length === 1 ? (
        <p className="muted">{points[0].date} {current} 估算 1RM {points[0].e1rm}kg，再练几次曲线就出来了。</p>
      ) : (
        <svg className="statsvg" viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`${current}估算1RM趋势`}>
          <line x1={padL} y1={H - padB} x2={W - padR} y2={H - padB} className="stataxis" />
          <polyline points={points.map((p, i) => `${x(i)},${y(p.e1rm)}`).join(" ")} className="statline" />
          {points.map((p, i) => (
            <g key={p.date}>
              <circle cx={x(i)} cy={y(p.e1rm)} r={3.2} className="statdot" />
              {(i === 0 || i === points.length - 1 || p.e1rm === max) && (
                <text x={x(i)} y={y(p.e1rm) - 8} textAnchor="middle" className="statlab">{p.e1rm}</text>
              )}
            </g>
          ))}
          <text x={x(0)} y={H - 6} textAnchor="middle" className="statlab dim">{points[0].date.slice(5)}</text>
          <text x={x(points.length - 1)} y={H - 6} textAnchor="middle" className="statlab dim">
            {points[points.length - 1].date.slice(5)}
          </text>
        </svg>
      )}
      <p className="muted" style={{ marginBottom: 0 }}>按 Epley 公式由每场最佳组估算，只看趋势别当实测极限。</p>
    </div>
  );
}

/** 时间范围切换：影响周容量、肌群占比与频率热力。 */
function RangeSwitch({ range, onChange }: {
  range: StatRange;
  onChange: (r: StatRange) => void;
}) {
  return (
    <div className="statrange" role="group" aria-label="时间范围">
      <span className="statrange-lab">时间范围</span>
      {STAT_RANGES.map((r) => (
        <button key={r} className={r === range ? "on" : ""}
          aria-pressed={r === range} onClick={() => onChange(r)}>
          近 {r} 周
        </button>
      ))}
    </div>
  );
}

/** 连续周数 + 本周进度（目标场次 = 计划训练日数，无计划按 3 场）。 */
function StreakStrip() {
  const { state } = useApp();
  const goal = state.routines.length > 0 ? state.routines.length : 3;
  const s = useMemo(
    () => trainingStreak(state.sessions, new Date(), goal),
    [state.sessions, goal],
  );
  return (
    <div className="streakrow">
      <div className="streaknum">
        <b>{s.streakWeeks}</b><span>连续周</span>
      </div>
      <div className="streakmain">
        <div className="streaklab">
          <span>
            本周 {s.thisWeekSessions}/{s.weeklyGoal} 场
            {s.progress >= 1 ? " · 本周目标达成" : s.trainedThisWeek ? "" : " · 本周还没练"}
          </span>
          <span className="muted">最长连练 {s.bestStreakWeeks} 周</span>
        </div>
        <div className="streakbar" role="img"
          aria-label={`本周进度 ${s.thisWeekSessions}/${s.weeklyGoal} 场`}>
          <i style={{ width: `${Math.round(s.progress * 100)}%` }} />
        </div>
      </div>
    </div>
  );
}

/** 训练量按肌群占比：周均组数条（朱砂色阶）+ 占比 + 目标参考。 */
function MuscleShareCard({ range }: { range: StatRange }) {
  const { state } = useApp();
  const data = useMemo(
    () => muscleShare(state.sessions, range), [state.sessions, range],
  );
  const maxShare = Math.max(0.01, ...data.rows.map((r) => r.share));
  return (
    <div className="card">
      <h3 className="serif">训练量按肌群 · 近 {range} 周</h3>
      {data.rows.length === 0 ? (
        <p className="muted">这个范围里还没有正式组记录。</p>
      ) : (
        <>
          <ul className="sharelist">
            {data.rows.map((r) => (
              <li key={r.id} className="sharerow">
                <span className="sharename">{r.name}</span>
                <span className="sharebar">
                  <i style={{
                    width: `${Math.max(3, Math.round((r.share / maxShare) * 100))}%`,
                    background: `color-mix(in srgb, var(--red) ${30 + Math.round(70 * (r.share / maxShare))}%, var(--dim-bg))`,
                  }} />
                </span>
                <span className="shareval">
                  {r.perWeek} 组/周 · {Math.round(r.share * 100)}%
                  {r.target && <small> 目标 {r.target[0]}–{r.target[1]}</small>}
                </span>
              </li>
            ))}
          </ul>
          <p className="muted" style={{ marginBottom: 0 }}>
            共 {data.totalSets} 组正式组，周均按首场至今 {data.spanWeeks} 周平均；
            目标为通用增肌参考区间，只看比例别硬凑。
          </p>
        </>
      )}
    </div>
  );
}

/** 星期分布：周一到周日场次条，今天高亮。 */
function WeekdayBars() {
  const { state } = useApp();
  const rows = useMemo(
    () => weekdayDistribution(state.sessions), [state.sessions],
  );
  const max = Math.max(1, ...rows.map((r) => r.sessions));
  return (
    <div className="weekdaydist">
      <h4 className="serif weekdaytitle">星期分布 · 全部历史</h4>
      <ul className="sharelist">
        {rows.map((r) => (
          <li key={r.weekday} className={`sharerow wdrow${r.isToday ? " today" : ""}`}>
            <span className="sharename">周{r.label}{r.isToday ? " · 今" : ""}</span>
            <span className="sharebar">
              <i style={{
                width: r.sessions ? `${Math.max(3, Math.round((r.sessions / max) * 100))}%` : "0%",
                background: `color-mix(in srgb, var(--red) ${30 + Math.round(70 * (r.sessions / max))}%, var(--dim-bg))`,
              }} />
            </span>
            <span className="shareval">
              {r.sessions} 场 · {Math.round(r.share * 100)}%
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

const PR_SORTS: { id: PRSort; label: string }[] = [
  { id: "recent", label: "最近达成" },
  { id: "weight", label: "最大重量" },
  { id: "e1rm", label: "估算 1RM" },
];

/** PR 榜：近 30 天新 PR 标记 + 按肌群筛选 + 排序切换。 */
function PrCard() {
  const { state } = useApp();
  const prs = useMemo(() => prList(state.sessions), [state.sessions]);
  const muscles = useMemo(() => prMuscles(prs), [prs]);
  const [muscle, setMuscle] = useState<MuscleId | "all">("all");
  const [sort, setSort] = useState<PRSort>("recent");
  const currentMuscle = muscle === "all" || muscles.some((m) => m.id === muscle)
    ? muscle : "all";
  const view = useMemo(
    () => prView(prs, currentMuscle, sort), [prs, currentMuscle, sort],
  );
  const recentCount = prs.filter((p) => p.recent).length;
  return (
    <div className="card">
      <h3 className="serif">PR 榜</h3>
      {prs.length === 0 ? (
        <p className="muted">还没有记录，练起来就有了（徒手动作按次数上榜）。</p>
      ) : (
        <>
          <div className="chiprow libchips" role="group" aria-label="按肌群筛选 PR">
            <button className={`chip${currentMuscle === "all" ? " on" : ""}`}
              onClick={() => setMuscle("all")}>全部肌群</button>
            {muscles.map((m) => (
              <button key={m.id} className={`chip${currentMuscle === m.id ? " on" : ""}`}
                onClick={() => setMuscle(m.id)}>
                {m.name} {m.count}
              </button>
            ))}
          </div>
          <div className="chiprow prsort" role="group" aria-label="PR 排序">
            {PR_SORTS.map((s) => (
              <button key={s.id} className={`chip${sort === s.id ? " on" : ""}`}
                aria-pressed={sort === s.id} onClick={() => setSort(s.id)}>
                {s.label}
              </button>
            ))}
          </div>
          <ul className="ledger">
            {view.map((p) => (
              <li key={p.name}>
                <span className="prbadge">PR</span>
                <span>{p.name}</span>
                {p.recent && <span className="prnew">新 · 近30天</span>}
                <span className="dots" />
                <span className="val">
                  {p.bodyweight
                    ? <>徒手 {p.maxReps}次<small className="muted"> {p.maxRepsDate.slice(5)}</small></>
                    : <>{p.maxWeight}kg · 1RM≈{p.bestE1RM}kg<small className="muted"> {p.maxWeightDate.slice(5)}</small></>}
                </span>
              </li>
            ))}
          </ul>
          <p className="muted" style={{ marginBottom: 0 }}>
            {recentCount > 0
              ? `近 30 天有 ${recentCount} 个动作刷新了纪录（重量 / 1RM / 徒手次数）。`
              : "近 30 天还没有新 PR，稳住节奏下一次就破。"}
          </p>
        </>
      )}
    </div>
  );
}

export function StatsPage() {
  const { state, go } = useApp();
  const overview = useMemo(() => statsOverview(state.sessions), [state.sessions]);
  const names = useMemo(() => trainedExerciseNames(state.sessions), [state.sessions]);
  const [range, setRange] = useState<StatRange>(12);
  const [picked, setPicked] = useState<string | null>(null);
  const current = picked && names.includes(picked) ? picked : names[0];

  if (!state.sessions.length) {
    const hasKcal = state.food.some((f) => typeof f.kcal === "number" && f.kcal > 0);
    return (
      <>
      {hasKcal && <KcalCard />}
      <div className="card">
        <span className="tag">还没数据</span>
        <h2 className="serif" style={{ marginTop: 8 }}>练完第一场，账本就活了</h2>
        <p className="muted">
          总容量趋势、每个动作的重量进步、训练频率和 PR，
          都会从你的训练记录里自动算出来。
        </p>
        <button className="btn redbtn" onClick={() => go("train")}>去训练</button>
      </div>
      </>
    );
  }

  return (
    <>
      <div className="card">
        <h3 className="serif">总账</h3>
        <div className="statgrid">
          <div><div className="big">{overview.sessions}</div><div className="muted">总训练次数</div></div>
          <div><div className="big">{overview.totalSets}</div><div className="muted">总组数</div></div>
          <div>
            <div className="big">{fmtVolume(overview.totalVolume)}<small>kg</small></div>
            <div className="muted">总容量（重量×次数）</div>
          </div>
          <div>
            <div className="big" style={{ fontSize: 22, paddingTop: 8 }}>
              {overview.firstDate?.slice(5)} 起
            </div>
            <div className="muted">最近 {overview.lastDate}</div>
          </div>
        </div>
        <StreakStrip />
      </div>
      <RangeSwitch range={range} onChange={setRange} />
      <div className="card">
        <h3 className="serif">每周总容量 · 近 {range} 周</h3>
        <VolumeChart range={range} />
        <VolumeSummary range={range} />
        <p className="muted" style={{ marginBottom: 0 }}>
          朱砂柱是本周，墨线是 4 周移动平均；环比是本周至今对上周全周，
          周没过完时偏低正常，看均线更稳。
        </p>
      </div>
      <KcalCard />
      <E1rmCard />
      <div className="card">
        <h3 className="serif">动作进步曲线</h3>
        <div className="chiprow libchips">
          {names.slice(0, 12).map((n) => (
            <button
              key={n}
              className={`chip${n === current ? " on" : ""}`}
              onClick={() => setPicked(n)}
            >
              {n}
            </button>
          ))}
        </div>
        {current && <ProgressChart name={current} />}
        <p className="muted" style={{ marginBottom: 0 }}>
          {current} 每次训练的最大重量（kg）。
        </p>
      </div>
      <MuscleShareCard range={range} />
      <div className="card">
        <h3 className="serif">训练频率 · 近 {range} 周</h3>
        <Heatmap range={range} />
        <WeekdayBars />
      </div>
      <PrCard />
    </>
  );
}
