import { useMemo } from "react";
import { buildProfile, type BigLift } from "../core/profile";
import { convertWeight, formatWeight, loadPrefs, unitLabel } from "../core/prefs";
import { useApp } from "../store";

/**
 * 数字档案大页：身体 / 力量 / 训练总量 / 肌群 / 每月变化 / 目标。
 * 全部复用现有账本聚合（core/profile），不另存数据；有啥显示啥，
 * 没记的项明说没记，不编造（体脂无字段就不出现）。
 */

function SectionHead({ no, title, kicker }: { no: string; title: string; kicker: string }) {
  return (
    <div className="profile-head">
      <span className="seal fill serif profile-seal">{no}</span>
      <h2 className="serif">{title}</h2>
      <span className="mono muted profile-kicker">{kicker}</span>
    </div>
  );
}

function deltaText(v: number | null, unit = ""): string {
  if (v === null) return "";
  if (v === 0) return " · 持平";
  return ` · ${v > 0 ? "+" : ""}${v}${unit}`;
}

function liftValue(lift: BigLift): string {
  const pr = lift.pr;
  if (!pr) return "还没练过";
  if (lift.key === "pullup" && pr.bodyweight) return `徒手 ${pr.maxReps} 次`;
  return `${pr.maxWeight}kg · e1RM ${pr.bestE1RM}kg`;
}

function liftDate(lift: BigLift): string {
  const pr = lift.pr;
  if (!pr) return "练一次这里就有数";
  const date = lift.key === "pullup" && pr.bodyweight ? pr.maxRepsDate : pr.maxWeightDate;
  return `${lift.exerciseName} · ${date}${pr.recent ? " · 近30天新纪录" : ""}`;
}

export function ProfilePage() {
  const { state, go } = useApp();
  const unit = loadPrefs().unit;
  const p = useMemo(() => buildProfile(state), [state]);
  const { body, totals, goal } = p;
  const ready = p.recovery.filter((r) => r.status === "ready" || r.status === "fresh");
  const recovering = p.recovery.filter((r) => r.status === "recovering");

  return (
    <>
      <div className="card dark profile-hero">
        <div className="row between">
          <span className="mono profile-hero-kicker">数字档案 · DIGITAL PROFILE</span>
          <span className="seal fill serif profile-hero-seal">档</span>
        </div>
        <div className="serif profile-hero-weight">
          {body.weightKg > 0 ? formatWeight(body.weightKg, unit) : "未记体重"}
        </div>
        <p className="muted" style={{ margin: 0 }}>
          {[
            body.heightCm > 0 ? `${body.heightCm}cm` : null,
            body.bmi !== null ? `BMI ${body.bmi}` : null,
            goal.goalLabel !== "未定" ? `目标${goal.goalLabel}` : null,
            totals.sessions > 0 ? `已练 ${totals.sessions} 场` : null,
          ].filter(Boolean).join(" · ") || "记一次体重、练一场，档案就开始长了。"}
        </p>
      </div>

      <section className="card">
        <SectionHead no="身" title="身体" kicker="BODY" />
        <ul className="ledger">
          <li><span>身高</span><span className="dots" />
            <span className="val mono">{body.heightCm > 0 ? `${body.heightCm} cm` : "未记"}</span></li>
          <li><span>体重</span><span className="dots" />
            <span className="val mono">
              {body.weightKg > 0 ? formatWeight(body.weightKg, unit) : "未记"}
              {body.weightDeltaKg !== null && body.startWeightKg !== null
                && body.weightDeltaKg !== 0
                ? `（起始 ${formatWeight(body.startWeightKg, unit)}${deltaText(convertWeight(body.weightDeltaKg, unit), unitLabel(unit))}）`
                : ""}
            </span></li>
          {body.bmi !== null && (
            <li><span>BMI</span><span className="dots" />
              <span className="val mono">{body.bmi}</span></li>
          )}
          {body.measurements.map((m) => (
            <li key={m.key}><span>{m.label}</span><span className="dots" />
              <span className="val mono">{m.value} cm <small className="muted">{m.date}</small></span></li>
          ))}
        </ul>
        {body.measurements.length === 0 && (
          <p className="muted">围度还没记过，去手账工具里量一次腰围/臂围，这里就显示。</p>
        )}
      </section>

      <section className="card">
        <SectionHead no="力" title="力量" kicker="BIG FOUR PR" />
        <div className="profile-lifts">
          {p.lifts.map((lift) => (
            <div key={lift.key} className="profile-lift">
              <span className="mono muted">{lift.label}</span>
              <strong className="serif">{liftValue(lift)}</strong>
              <small className="muted">{liftDate(lift)}</small>
            </div>
          ))}
        </div>
        <p className="muted">e1RM 是按组数次数估算的一次最大重量，只作纵向对比。</p>
      </section>

      <section className="card">
        <SectionHead no="练" title="训练总量" kicker="TOTAL WORK" />
        <div className="expand-stats">
          <div className="expand-stat"><span className="mono">总场次</span>
            <strong className="serif">{totals.sessions} 场</strong></div>
          <div className="expand-stat"><span className="mono">总组数</span>
            <strong className="serif">{totals.totalSets} 组</strong></div>
          <div className="expand-stat"><span className="mono">总容量</span>
            <strong className="serif">{Math.round(totals.totalVolume).toLocaleString()}kg</strong></div>
          <div className="expand-stat"><span className="mono">连续周</span>
            <strong className="serif">{totals.streakWeeks} 周</strong></div>
        </div>
        <ul className="ledger">
          <li><span>第一场</span><span className="dots" />
            <span className="val mono">{totals.firstDate ?? "还没开练"}</span></li>
          <li><span>最近一场</span><span className="dots" />
            <span className="val mono">{totals.lastDate ?? "—"}</span></li>
          <li><span>最长连续</span><span className="dots" />
            <span className="val mono">{totals.bestStreakWeeks} 周</span></li>
        </ul>
      </section>

      <section className="card">
        <SectionHead no="肌" title="肌群" kicker="MUSCLES · 近4周" />
        {p.muscleShare4w.rows.length ? (
          <ul className="ledger">
            {p.muscleShare4w.rows.map((r) => (
              <li key={r.id}>
                <span>{r.name}</span>
                <span className="profile-muscle-bar" aria-hidden="true">
                  <i style={{ width: `${Math.round(r.share * 100)}%` }} />
                </span>
                <span className="val mono">
                  {r.perWeek} 组/周
                  {r.target ? <small className="muted"> 目标 {r.target[0]}–{r.target[1]}</small> : null}
                </span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="muted">近 4 周还没练过，练一场这里按肌群排开。</p>
        )}
        {(ready.length > 0 || recovering.length > 0) && (
          <p className="muted">
            {recovering.length > 0
              ? `恢复中：${recovering.map((r) => r.def.name).join("、")}。`
              : ""}
            {ready.length > 0
              ? `可再练：${ready.slice(0, 6).map((r) => r.def.name).join("、")}${ready.length > 6 ? "等" : ""}。`
              : ""}
          </p>
        )}
        <button className="btn ghost" onClick={() => go("muscle")}>看肌肉图详情</button>
      </section>

      <section className="card">
        <SectionHead no="变" title="每月变化" kicker="MONTHLY · 近6月" />
        <ul className="ledger profile-months">
          {p.months.slice().reverse().map((m) => (
            <li key={m.month}>
              <span className="profile-month-main">
                <b className="serif">{m.month}</b>
                <small className="muted">
                  {m.sessions > 0
                    ? `${m.sessions} 场 · ${m.sets} 组 · 容量 ${m.volume.toLocaleString()}kg`
                    : "没练"}
                  {m.weightKg !== null
                    ? ` · 体重 ${formatWeight(m.weightKg, unit)}${deltaText(m.weightDeltaKg === null ? null : convertWeight(m.weightDeltaKg, unit), unitLabel(unit))}`
                    : ""}
                </small>
                <small className="muted">
                  {([
                    ["卧推", m.lifts.bench, m.liftDeltas.bench, "kg"],
                    ["深蹲", m.lifts.squat, m.liftDeltas.squat, "kg"],
                    ["硬拉", m.lifts.deadlift, m.liftDeltas.deadlift, "kg"],
                    ["引体", m.lifts.pullup, m.liftDeltas.pullup, m.pullupUnit ?? ""],
                  ] as const)
                    .filter(([, v]) => v !== null)
                    .map(([label, v, d, u]) => `${label} ${v}${u}${deltaText(d, u)}`)
                    .join(" · ") || "四大项本月没练"}
                </small>
              </span>
            </li>
          ))}
        </ul>
        <p className="muted">力量是本月最好一组估算 e1RM；引体自重按单组次数、负重按外挂重量，两种口径不混算，变化只与同口径上月比。</p>
      </section>

      <section className="card">
        <SectionHead no="目" title="目标" kicker="GOAL" />
        <ul className="ledger">
          <li><span>方向</span><span className="dots" />
            <span className="val mono">{goal.goalLabel}</span></li>
          <li><span>目标体重</span><span className="dots" />
            <span className="val mono">
              {goal.targetWeightKg > 0 ? formatWeight(goal.targetWeightKg, unit) : "未设"}
              {goal.progress.gapKg !== null
                ? goal.progress.reached ? " · 已达标" : ` · 还差 ${formatWeight(goal.progress.gapKg, unit)}`
                : ""}
            </span></li>
          <li><span>蛋白质目标</span><span className="dots" />
            <span className="val mono">{goal.proteinTarget > 0 ? `${goal.proteinTarget}g/天` : "记体重后自动算"}</span></li>
          <li><span>热量目标</span><span className="dots" />
            <span className="val mono">
              {goal.kcalTarget > 0 ? `${goal.kcalTarget} kcal/天 · ${goal.kcalLabel}` : "记体重后自动算"}
            </span></li>
        </ul>
        {goal.targetWeightKg > 0 && body.weightKg > 0 && (
          <div className="bar profile-goal-bar" aria-label={`目标进度 ${goal.progress.pct}%`}>
            <i style={{ width: `${goal.progress.pct}%` }} />
          </div>
        )}
        <button className="btn ghost" style={{ marginTop: 12 }} onClick={() => go("settings")}>
          去设置改目标
        </button>
      </section>
    </>
  );
}
