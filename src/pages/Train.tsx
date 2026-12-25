import { useEffect, useRef, useState } from "react";
import { effectiveProteinTarget, epley1RM, nextRoutine } from "../core/logic";
import { WEEK } from "../core/seed";
import type { ActiveEntry } from "../core/types";
import { LedgerExercises } from "../components/bits";
import { PlateSheet } from "../components/sheets";
import { useApp } from "../store";
import { loadPrefs } from "../core/prefs";
import { coachReport } from "../core/coach";
import { acquireKeepAwake, releaseKeepAwake } from "../native/feedback";
import { elapsedSec, formatDuration, restProgress } from "../core/time";
import { supersetLabel } from "../core/superset";
import { warmupPlan } from "../core/warmup";
import { WarmupCard } from "../components/warmup";

/** 训练总时长：从 startedAt 每秒走字。 */
function ElapsedClock({ startedAt }: { startedAt: number }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const int = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(int);
  }, []);
  return (
    <span className="trainelapsed" aria-label="已练时长">
      已练 {formatDuration(elapsedSec(startedAt, now))}
    </span>
  );
}

/** 组间休息大号倒计时条：占下一个墨条的位置，卡片叠自动收缩，一屏不滚。 */
function RestBanner() {
  const { timer, timerPlus, timerSkip, timerPauseToggle } = useApp();
  if (!timer) return null;
  const urgent = !timer.paused && timer.leftSec <= 5;
  return (
    <div className={`restbanner${urgent ? " urgent" : ""}`} role="timer" aria-label="休息倒计时">
      <div className="restbanner-main">
        <span className="restbanner-lab">{timer.paused ? "已暂停" : urgent ? "准备，开始下一组" : "休息中"}</span>
        <span className="restbanner-time">{formatDuration(timer.leftSec)}</span>
        {timer.label && !urgent && <span className="restbanner-note">{timer.label}</span>}
      </div>
      <div className="restbanner-btns">
        <button className="btn small ghost restbanner-btn" onClick={timerPauseToggle}>{timer.paused ? "继续" : "暂停"}</button>
        <button className="btn small ghost restbanner-btn" onClick={timerPlus}>+15秒</button>
        <button className="btn small redbtn" onClick={timerSkip}>跳过</button>
      </div>
      <div className="restbanner-bar">
        <i style={{ width: `${Math.round(restProgress(timer.leftSec, timer.totalSec) * 100)}%` }} />
      </div>
    </div>
  );
}

function ExerciseCard({
  entry, index, onFly, ssLabel,
}: {
  entry: ActiveEntry;
  index: number;
  onFly: (dir: 1 | -1, skip: boolean) => void;
  ssLabel: string | null;
}) {
  const { toggleSet, setField, addSet, openSheet, toast, state } = useApp();
  const sug = entry.suggestion;
  const work = entry.sets.filter((x) => !x.warmup);
  const allDone = work.length > 0 && work.every((x) => x.done);
  const isLast = state.active ? index >= state.active.entries.length - 1 : true;

  return (
    <>
      <div className="exhead">
        <div className="exhead-main">
          <h3 className="serif">{index + 1}. {entry.name}
            {ssLabel && <> <span className="tag">{ssLabel}</span></>}
          </h3>
          <div className="muted exnote">{entry.note}</div>
        </div>
        <span className="tag ink">{entry.repsMin}–{entry.repsMax} 次</span>
      </div>
      <div className="suggest">
        <b>建议 {sug.weight}kg × {sug.reps} 次</b>
        <span className="muted"> · 估算 1RM 约 {epley1RM(sug.weight, sug.reps)}kg</span>
        <br />{sug.reason}
      </div>
      <div className="sethead">
        <span>组</span><span>重量 kg</span><span>次数</span><span>RIR</span><span>打卡</span>
      </div>
      <div className="setlist">
      {entry.sets.map((st, si) => (
        <div key={si}>
          <div className={`setrow${st.done ? " done" : ""}`}>
            <div className={`idx${st.warmup ? " warm" : ""}`}>{st.warmup ? "热身" : si + 1}</div>
            <div>
              <input
                type="number" step="0.5" min="0" defaultValue={st.weight}
                key={`w-${st.weight}`}
                onChange={(e) => setField(index, si, "weight", +e.target.value)}
              />
            </div>
            <div>
              <input
                type="number" step="1" min="0" defaultValue={st.reps}
                key={`r-${st.reps}`}
                onChange={(e) => setField(index, si, "reps", +e.target.value)}
              />
            </div>
            <div>
              <select
                value={st.rir}
                onChange={(e) => setField(index, si, "rir", +e.target.value)}
              >
                {[0, 1, 2, 3, 4, 5].map((v) => (
                  <option key={v} value={v}>{v}</option>
                ))}
              </select>
            </div>
            <button
              className={`check${st.done ? " on" : ""}`}
              aria-label="打卡"
              onClick={() => toggleSet(index, si)}
            >
              {st.done ? "✓" : ""}
            </button>
          </div>
          {st.pr && (
            <div style={{ padding: "4px 0" }}>
              <span className="prbadge">PR</span> <b>{st.pr.type} {st.pr.value}</b>
            </div>
          )}
        </div>
      ))}
      </div>
      <div className="chiprow">
        <button className="chip" onClick={() => addSet(index, true)}>+ 热身组</button>
        <button className="chip" onClick={() => addSet(index, false)}>+ 正式组</button>
        <button className="chip" onClick={() => openSheet(<PlateSheet target={sug.weight} />)}>
          杠铃片计算
        </button>
      </div>
      <div className="btnrow">
        <button
          className="btn ghost"
          onClick={() => {
            if (isLast) { toast("已经是最后一个动作了"); return; }
            onFly(-1, true);
          }}
        >
          器械被占，跳过
        </button>
        <button
          className={`btn ${allDone ? "redbtn" : "dim"}`}
          onClick={() => {
            if (!allDone) { toast("先把这个动作的组打完"); return; }
            onFly(1, false);
          }}
        >
          {allDone ? "做完了，下一个 →" : "打完组才能去下一个"}
        </button>
      </div>
    </>
  );
}

export function TrainPage() {
  const { state, go, startWorkout, trainIndex, advanceAfterFly, finishWorkout, discardWorkout, proteinToday, timer, warmupDoneFor, setWarmupDoneFor } =
    useApp();
  const [flying, setFlying] = useState<{ dir: 1 | -1 } | null>(null);
  const flyTimer = useRef<number | undefined>(undefined);
  const a = state.active;
  const activeKey = a ? a.startedAt : null;
  // 训练进行中且开了常亮偏好时申请 WakeLock，结束/离开训练页释放
  useEffect(() => {
    if (activeKey === null || !loadPrefs().keepAwake) return;
    acquireKeepAwake();
    return () => releaseKeepAwake();
  }, [activeKey]);

  if (!a) {
    const next = nextRoutine(state.routines, new Date());
    if (!next) {
      return (
        <div className="card">
          <span className="tag">还没计划</span>
          <h2 className="serif" style={{ marginTop: 8 }}>先选一套训练计划</h2>
          <p className="muted">新手全身、老手分化都有现成模板，也能导入你自己的计划。</p>
          <button className="btn redbtn" onClick={() => go("plan")}>去选计划</button>
        </div>
      );
    }
    const advice = coachReport(state).advice.slice(0, 2);
    const pTarget = effectiveProteinTarget(state);
    const proteinLeft = Math.max(0, pTarget - proteinToday);
    return (
      <div className="trainpre">
      <div className="card coachnote">
        <div className="coachnote-head">
          <span className="seal fill">练</span>
          <h3 className="serif">教练建议</h3>
          <button className="coachnote-more" onClick={() => go("coach")}>本周复盘 →</button>
        </div>
        <ul className="coachnote-list">
          {advice.map((t) => <li key={t}>{t}</li>)}
          <li>{pTarget === 0
            ? "记一次体重，蛋白质目标会自动算出来。"
            : proteinLeft > 0
              ? `今天蛋白质还差 ${proteinLeft}g，练完补一餐，把账记上。`
              : "今天蛋白质已达标，练完正常吃一餐就行。"}</li>
        </ul>
      </div>
      <div className="card trainstart">
        <div className="cheer">冲冲冲！💪</div>
        <span className="tag">下一次 · {WEEK[next.weekday]}</span>
        <h2 className="serif" style={{ marginTop: 8, fontSize: 24 }}>{next.name}</h2>
        <LedgerExercises routine={next} />
        <p className="muted">建议重量与理由会在开练后逐个动作显示。</p>
        <button className="btn" onClick={() => startWorkout(next.id)}>开始这一练</button>
        <div style={{ height: 10 }} />
        <button className="btn ghost" onClick={() => go("plan")}>换一套计划</button>
      </div>
      </div>
    );
  }

  const totalSets = a.entries.reduce((n, e) => n + e.sets.filter((x) => !x.warmup).length, 0);
  const doneSets = a.entries.reduce(
    (n, e) => n + e.sets.filter((x) => x.done && !x.warmup).length, 0,
  );
  const nextEntry = a.entries[trainIndex + 1];
  const layers = [trainIndex + 2, trainIndex + 1, trainIndex].filter(
    (i) => i < a.entries.length,
  );

  const onFly = (dir: 1 | -1, skip: boolean) => {
    if (flying) return;
    setFlying({ dir });
    window.clearTimeout(flyTimer.current);
    flyTimer.current = window.setTimeout(() => {
      setFlying(null);
      advanceAfterFly(skip);
    }, 320);
  };

  const showWarmup = doneSets === 0 && warmupDoneFor !== a.startedAt;
  if (showWarmup) {
    const first = a.entries[0];
    return (
      <div className="trainpage">
        <div className="trainhead">
          <button className="btn small ghost" onClick={() => go("home")}>← 返回</button>
          <span className="serif traintitle">
            今日训练<span className="trainname"> · {a.name}</span>
          </span>
          <ElapsedClock startedAt={a.startedAt} />
        </div>
        <WarmupCard
          items={warmupPlan(a.entries.map((e) => e.name),
            first ? { name: first.name, suggestedWeight: first.suggestion.weight } : null)}
          onSkip={() => setWarmupDoneFor(a.startedAt)}
          onDone={() => setWarmupDoneFor(a.startedAt)}
        />
        <div className="finishrow">
          <button className="btn ghost discardbtn" onClick={discardWorkout}>
            放弃这场
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="trainpage">
      <div className="trainhead">
        <button className="btn small ghost" onClick={() => go("home")}>← 返回</button>
        <span className="serif traintitle">
          今日训练<span className="trainname"> · {a.name}</span>
        </span>
        <ElapsedClock startedAt={a.startedAt} />
        <span className="tag ink">已打卡 {doneSets} / {totalSets} 组</span>
      </div>
      <div className="bar trainbar">
        <i style={{ width: `${totalSets ? Math.round((doneSets / totalSets) * 100) : 0}%` }} />
      </div>
      {timer ? <RestBanner /> : (
      <div className="nextbar">
        <span className="lab">下一个</span>
        {nextEntry ? (
          <>
            <span className="nm serif">{nextEntry.name}
              {supersetLabel(a.entries, trainIndex + 1) && (
                <> <span className="tag">{supersetLabel(a.entries, trainIndex + 1)}</span></>
              )}
            </span>
            <span className="meta">
              建议 {nextEntry.suggestion.weight}kg × {nextEntry.suggestion.reps} 次
            </span>
          </>
        ) : (
          <span className="nm serif">没有了，这是最后一个</span>
        )}
      </div>
      )}
      <div className="stack">
        {layers.map((i) => {
          const e = a.entries[i];
          const depth = i - trainIndex;
          if (depth === 0) {
            return (
              <div
                key={`${e.exId}-${i}`}
                className={`stackcard top${flying ? " fly" : ""}`}
                style={
                  flying
                    ? {
                        transform: `translateX(${115 * flying.dir}%) rotate(${7 * flying.dir}deg)`,
                        opacity: 0,
                      }
                    : undefined
                }
              >
                <ExerciseCard entry={e} index={i} onFly={onFly} ssLabel={supersetLabel(a.entries, i)} />
              </div>
            );
          }
          return (
            <div key={`${e.exId}-${i}`} className={`stackcard behind${depth}`}>
              {depth === 1 && <div className="nextlabel">下一个 · {e.name}</div>}
              <h3 className="serif" style={{ fontSize: 20 }}>{i + 1}. {e.name}
                {supersetLabel(a.entries, i) && (
                  <> <span className="tag">{supersetLabel(a.entries, i)}</span></>
                )}
              </h3>
              <p className="muted">建议 {e.suggestion.weight}kg × {e.suggestion.reps} 次</p>
            </div>
          );
        })}
      </div>
      <div className="finishrow">
        <button className="btn ghost discardbtn" onClick={discardWorkout}>
          放弃这场
        </button>
        <button className="btn redbtn finishbtn" onClick={() => finishWorkout()}>
          完成训练，记入账本
        </button>
      </div>
    </div>
  );
}
