import { useMemo, useState } from "react";
import {
  exerciseProgress, frequencyHeatmap, prList, statsOverview,
  trainedExerciseNames, weeklyVolume,
} from "../core/stats";
import { weeklyKcal, effectiveKcalTarget } from "../core/calories";
import { coreExerciseNames, e1rmTrend } from "../core/p2";
import { useApp } from "../store";

function fmtVolume(v: number): string {
  if (v >= 10000) return `${(v / 10000).toFixed(1)}万`;
  return `${Math.round(v)}`;
}

/** 周容量柱状图（SVG 自绘）。 */
function VolumeChart() {
  const { state } = useApp();
  const weeks = useMemo(() => weeklyVolume(state.sessions, 12), [state.sessions]);
  const max = Math.max(1, ...weeks.map((w) => w.volume));
  const W = 340, H = 150, base = H - 22, top = 18;
  const slot = W / weeks.length;
  return (
    <svg className="statsvg" viewBox={`0 0 ${W} ${H}`} role="img" aria-label="近12周每周总容量">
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
            <text x={x + bw / 2} y={H - 6} textAnchor="middle" className="statlab dim">
              {w.label}
            </text>
          </g>
        );
      })}
      <line x1={0} y1={base} x2={W} y2={base} className="stataxis" />
    </svg>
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

/** 近 12 周频率热力格子。 */
function Heatmap() {
  const { state } = useApp();
  const cols = useMemo(() => frequencyHeatmap(state.sessions, 12), [state.sessions]);
  const maxVol = Math.max(1, ...cols.flat().map((c) => c.volume));
  return (
    <>
      <div className="heatwrap" role="img" aria-label="近12周训练频率">
        <div className="heatdays" aria-hidden="true">
          {["一", "二", "三", "四", "五", "六", "日"].map((d) => <span key={d}>{d}</span>)}
        </div>
        <div className="heatgrid">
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

/** 核心动作估算 1RM 趋势（Epley），深蹲/卧推/硬拉优先。 */
function E1rmCard() {
  const { state } = useApp();
  const names = useMemo(() => coreExerciseNames(state.sessions).slice(0, 8), [state.sessions]);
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
      <h3 className="serif">估算 1RM 趋势 · 核心动作</h3>
      <div className="chiprow libchips">
        {names.map((n) => (
          <button key={n} className={`chip${n === current ? " on" : ""}`}
            onClick={() => setPicked(n)}>{n}</button>
        ))}
      </div>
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

export function StatsPage() {
  const { state, go } = useApp();
  const overview = useMemo(() => statsOverview(state.sessions), [state.sessions]);
  const names = useMemo(() => trainedExerciseNames(state.sessions), [state.sessions]);
  const prs = useMemo(() => prList(state.sessions), [state.sessions]);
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
      </div>
      <div className="card">
        <h3 className="serif">每周总容量 · 近 12 周</h3>
        <VolumeChart />
        <p className="muted" style={{ marginBottom: 0 }}>朱砂柱是本周。容量稳步往上走，就是在变强。</p>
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
      <div className="card">
        <h3 className="serif">训练频率 · 近 12 周</h3>
        <Heatmap />
      </div>
      <div className="card">
        <h3 className="serif">PR 榜</h3>
        {prs.length === 0 ? (
          <p className="muted">还没有带重量的记录，练起来就有了。</p>
        ) : (
          <ul className="ledger">
            {prs.map((p) => (
              <li key={p.name}>
                <span className="prbadge">PR</span>
                <span>{p.name}</span>
                <span className="dots" />
                <span className="val">
                  {p.maxWeight}kg · 1RM≈{p.bestE1RM}kg
                  <small className="muted"> {p.maxWeightDate.slice(5)}</small>
                </span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </>
  );
}
