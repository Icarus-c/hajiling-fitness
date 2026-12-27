import { useEffect, useRef, useState } from "react";
import { alternativesFor, nextRoutineForState, type AlternativeOption } from "../core/p2";
import { effectiveProteinTarget, epley1RM, latestWeightOf, suggest } from "../core/logic";
import { dateKey, WEEK } from "../core/seed";
import type { ActiveEntry } from "../core/types";
import { PlateSheet } from "../components/sheets";
import { useApp } from "../store";
import { loadPrefs } from "../core/prefs";
import { coachReport } from "../core/coach";
import { acquireKeepAwake, releaseKeepAwake } from "../native/feedback";
import { elapsedSec, formatDuration, restProgress } from "../core/time";
import { supersetLabel } from "../core/superset";
import { warmupPlan } from "../core/warmup";
import { replaceActiveEntry } from "../core/workoutMachine";
import { clampPain, painKind, painLabel } from "../core/pain";
import { WarmupCard } from "../components/warmup";
import {
  formatSetInput, parseSetInput, shouldSyncSetInput, type SetInputKind,
} from "../core/setInput";

/**
 * 重量/次数输入：稳定 DOM 节点（key 不绑值），本地文本受控。
 * 打字中间态（"62."、删空）只留本地不写盘；合法数值才提交；
 * 外部值变化（建议刷新/打卡后）在未聚焦时同步，编辑中不抢字、不失焦。
 */
function SetNumberInput({
  value, kind, label, onCommit,
}: {
  value: number;
  kind: SetInputKind;
  label: string;
  onCommit: (v: number) => void;
}) {
  const [text, setText] = useState(() => formatSetInput(value));
  const focusedRef = useRef(false);
  useEffect(() => {
    if (shouldSyncSetInput(focusedRef.current)) setText(formatSetInput(value));
  }, [value]);
  return (
    <input
      type="text"
      inputMode={kind === "weight" ? "decimal" : "numeric"}
      pattern={kind === "weight" ? "[0-9]*[.,]?[0-9]*" : "[0-9]*"}
      value={text}
      aria-label={label}
      onFocus={(e) => {
        focusedRef.current = true;
        e.target.select();
      }}
      onChange={(e) => {
        setText(e.target.value);
        const v = parseSetInput(e.target.value, kind);
        if (v !== null) onCommit(v);
      }}
      onBlur={() => {
        focusedRef.current = false;
        const v = parseSetInput(text, kind);
        if (v !== null) {
          onCommit(v);
          setText(formatSetInput(v));
        } else {
          // 中间态/非法：回退到 store 里的值，不写坏数据
          setText(formatSetInput(value));
        }
      }}
    />
  );
}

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
  const { toggleSet, setField, addSet, openSheet, closeSheet, toast, state, updateState, setTrainIndex } = useApp();
  const [openPain, setOpenPain] = useState<number | null>(null);
  const sug = entry.suggestion;
  const work = entry.sets.filter((x) => !x.warmup);
  const allDone = work.length > 0 && work.every((x) => x.done);
  const isLast = state.active ? index >= state.active.entries.length - 1 : true;
  const replaceWith = (alt: AlternativeOption) => {
    const def = {
      exId: alt.exId,
      name: alt.name, sets: Math.max(1, work.length), reps: alt.repsMin,
      repsMin: alt.repsMin, repsMax: alt.repsMax, inc: alt.inc,
      startWeight: alt.startWeight, note: `${alt.equipment} · 替代 ${entry.name}`,
      muscle: alt.muscle, equipment: alt.equipment,
    };
    const suggestion = suggest(def, state.sessions, latestWeightOf(state));
    const doneWork = work.filter((x) => x.done).length;
    let focus = index;
    updateState((draft) => {
      if (!draft.active?.entries[index]) return;
      const old = draft.active.entries[index];
      const r = replaceActiveEntry(draft.active.entries, index, {
        ...old,
        exId: def.exId, name: def.name, note: def.note, muscle: def.muscle,
        repsMin: def.repsMin, repsMax: def.repsMax, inc: def.inc, suggestion,
        sets: Array.from({ length: def.sets }, () => ({
          weight: suggestion.weight, reps: suggestion.reps, rir: 3,
          warmup: false, done: false, pr: null,
        })),
      });
      draft.active.entries = r.entries;
      focus = r.focusIndex;
    });
    if (focus !== index) setTrainIndex(focus);
    closeSheet();
    toast(doneWork > 0
      ? `已换成「${alt.name}」：${entry.name}已打卡 ${doneWork} 组保留，只补剩余组`
      : `已换成「${alt.name}」，组数保留、重量按建议预填`);
  };
  const openReplace = () => {
    const alts = alternativesFor(entry.name, state.customExercises ?? [], entry.muscle);
    openSheet(
      <>
        <h2 className="serif">换同肌群动作</h2>
        <p className="muted">器械被占就换一个练同一块肌肉，含自定义动作。已打卡的组保留在原动作，只换剩余组。</p>
        {alts.length === 0 && <p className="muted">没有可替代动作，去附录手账工具加自定义动作。</p>}
        <ul className="ledger">
          {alts.slice(0, 12).map((alt) => (
            <li key={alt.name}>
              <span>{alt.name}<small className="muted"> {alt.equipment}{alt.custom ? " · 自定义" : ""}</small></span>
              <span className="dots" />
              <button className="chip" onClick={() => replaceWith(alt)}>换这个</button>
            </li>
          ))}
        </ul>
      </>,
    );
  };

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
              <SetNumberInput
                value={st.weight}
                kind="weight"
                label={`第 ${si + 1} 组重量 kg`}
                onCommit={(v) => setField(index, si, "weight", v)}
              />
            </div>
            <div>
              <SetNumberInput
                value={st.reps}
                kind="reps"
                label={`第 ${si + 1} 组次数`}
                onCommit={(v) => setField(index, si, "reps", v)}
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
          {!st.warmup && (
            <div className="painrow">
              <button
                type="button"
                className={`painbtn${painKind(clampPain(st.painLevel ?? 0)) === "high" ? " high" : clampPain(st.painLevel ?? 0) > 0 ? " some" : ""}`}
                aria-expanded={openPain === si}
                onClick={() => setOpenPain(openPain === si ? null : si)}
              >
                疼痛 {clampPain(st.painLevel ?? 0) > 0 ? `${clampPain(st.painLevel ?? 0)}/10 ${painLabel(clampPain(st.painLevel ?? 0))}` : "记一下"}
              </button>
              {openPain === si && (
                <span className="painpick" role="radiogroup" aria-label={`第 ${si + 1} 组疼痛 0 到 10`}>
                  {[0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((v) => (
                    <button key={v} type="button" role="radio"
                      aria-checked={clampPain(st.painLevel ?? 0) === v}
                      className={`painnum${clampPain(st.painLevel ?? 0) === v ? " on" : ""}${v >= 5 ? " high" : ""}`}
                      onClick={() => { setField(index, si, "painLevel", v); setOpenPain(null); }}>
                      {v}
                    </button>
                  ))}
                </span>
              )}
            </div>
          )}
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
        <button className="chip" onClick={openReplace}>换动作</button>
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
  const { state, go, goBack, startWorkout, trainIndex, advanceAfterFly, finishWorkout, discardWorkout, proteinToday, timer, warmupDoneFor, setWarmupDoneFor } =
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
    const next = nextRoutineForState(state, new Date());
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
    const advice = coachReport(state).advice.slice(0, 1);
    const proteinRecordedToday = state.food.some((f) => f.date === dateKey(new Date()));
    const pTarget = effectiveProteinTarget(state);
    const proteinLeft = Math.max(0, pTarget - proteinToday);
    return (
      <div className="trainpre">
      <div className="card trainstart">
        <span className="tag">下一次 · {state.settings.planMode === "rotation" ? "轮换制" : WEEK[next.weekday]}</span>
        <h2 className="serif" style={{ marginTop: 8, fontSize: 24 }}>{next.name}</h2>
        <p className="muted" style={{ margin: "4px 0" }}>
          {next.exercises.map((e) => e.name).join(" · ")}
        </p>
        <p className="muted">
          {next.exercises.length} 个动作 · 共 {next.exercises.reduce((a, e) => a + e.sets, 0)} 组。建议重量与理由开练后逐个显示。
        </p>
        <button className="btn" onClick={() => startWorkout(next.id)}>开始下次训练</button>
        <div style={{ height: 10 }} />
        <button className="btn ghost" onClick={() => go("plan")}>换一套计划</button>
      </div>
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
            : !proteinRecordedToday
              ? `今天还没记蛋白质（目标 ${pTarget}g）——没记不等于没吃，练完记一餐就行。`
              : proteinLeft > 0
                ? `今天已记蛋白质 ${proteinToday}g，还差 ${proteinLeft}g，练完补一餐。`
                : "今天蛋白质已达标，练完正常吃一餐就行。"}</li>
        </ul>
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
          <button className="btn small ghost" onClick={goBack}>← 返回</button>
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
        <button className="btn small ghost" onClick={goBack}>← 返回</button>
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
