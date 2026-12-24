import { useRef, useState } from "react";
import { epley1RM, nextRoutine } from "../core/logic";
import { WEEK } from "../core/seed";
import type { ActiveEntry } from "../core/types";
import { LedgerExercises } from "../components/bits";
import { PlateSheet } from "../components/sheets";
import { useApp } from "../store";

function ExerciseCard({
  entry, index, onFly,
}: {
  entry: ActiveEntry;
  index: number;
  onFly: (dir: 1 | -1, skip: boolean) => void;
}) {
  const { toggleSet, setField, addSet, openSheet, toast, state } = useApp();
  const sug = entry.suggestion;
  const work = entry.sets.filter((x) => !x.warmup);
  const allDone = work.length > 0 && work.every((x) => x.done);
  const isLast = state.active ? index >= state.active.entries.length - 1 : true;

  return (
    <>
      <div className="exhead">
        <div>
          <h3 className="serif" style={{ fontSize: 20 }}>{index + 1}. {entry.name}</h3>
          <div className="muted">{entry.note}</div>
        </div>
        <span className="tag ink">{entry.repsMin}–{entry.repsMax} 次</span>
      </div>
      <div className="suggest">
        <b>建议 {sug.weight}kg × {sug.reps} 次</b>
        <br />{sug.reason}
        <br />
        <span className="muted">估算 1RM 约 {epley1RM(sug.weight, sug.reps)}kg</span>
      </div>
      <div className="sethead">
        <span>组</span><span>重量 kg</span><span>次数</span><span>RIR</span><span>打卡</span>
      </div>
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
            <div style={{ padding: "6px 0" }}>
              <span className="prbadge">PR</span> <b>{st.pr.type} {st.pr.value}</b>
            </div>
          )}
        </div>
      ))}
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
  const { state, go, startWorkout, trainIndex, advanceAfterFly, finishWorkout, discardWorkout } =
    useApp();
  const [flying, setFlying] = useState<{ dir: 1 | -1 } | null>(null);
  const flyTimer = useRef<number | undefined>(undefined);
  const a = state.active;

  if (!a) {
    const next = nextRoutine(state.routines, new Date());
    return (
      <div className="card">
        <span className="tag">下一次 · {WEEK[next.weekday]}</span>
        <h2 className="serif" style={{ marginTop: 8, fontSize: 24 }}>{next.name}</h2>
        <LedgerExercises routine={next} />
        <p className="muted">建议重量与理由会在开练后逐个动作显示。</p>
        <button className="btn" onClick={() => startWorkout(next.id)}>开始这一练</button>
        <div style={{ height: 10 }} />
        <button className="btn ghost" onClick={() => go("plan")}>换一套计划</button>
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

  return (
    <>
      <div className="row between" style={{ marginBottom: 12 }}>
        <button className="btn small ghost" onClick={() => go("home")}>← 返回</button>
        <span className="serif" style={{ fontSize: 21, fontWeight: 900 }}>今日训练</span>
        <span className="tag ink">已打卡 {doneSets} / {totalSets} 组</span>
      </div>
      <h2 className="serif" style={{ margin: "0 0 4px", fontSize: 26 }}>{a.name}</h2>
      <div className="bar" style={{ margin: "8px 0 14px" }}>
        <i style={{ width: `${totalSets ? Math.round((doneSets / totalSets) * 100) : 0}%` }} />
      </div>
      <div className="nextbar">
        <span className="lab">下一个</span>
        {nextEntry ? (
          <>
            <span className="nm serif">{nextEntry.name}</span>
            <span className="meta">
              建议 {nextEntry.suggestion.weight}kg × {nextEntry.suggestion.reps} 次
            </span>
          </>
        ) : (
          <span className="nm serif">没有了，这是最后一个</span>
        )}
      </div>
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
                <ExerciseCard entry={e} index={i} onFly={onFly} />
              </div>
            );
          }
          return (
            <div key={`${e.exId}-${i}`} className={`stackcard behind${depth}`}>
              {depth === 1 && <div className="nextlabel">下一个 · {e.name}</div>}
              <h3 className="serif" style={{ fontSize: 20 }}>{i + 1}. {e.name}</h3>
              <p className="muted">建议 {e.suggestion.weight}kg × {e.suggestion.reps} 次</p>
            </div>
          );
        })}
      </div>
      <div className="finishbar">
        <button className="btn redbtn" onClick={() => finishWorkout()}>
          完成训练，记入账本
        </button>
      </div>
      <div style={{ height: 10 }} />
      <button className="btn ghost" onClick={discardWorkout}>放弃这场训练</button>
    </>
  );
}
