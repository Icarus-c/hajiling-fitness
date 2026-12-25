import { useMemo, useRef, useState } from "react";
import { coachReport } from "../core/coach";
import { EXERCISE_CATALOG } from "../core/exercises";
import { MUSCLES } from "../core/muscle";
import {
  coachMemoryAdvice, customToExerciseDef, deloadAdvice, MEASUREMENT_LABELS,
  measurementTrend, milestones, moveExercise, parseSmartAdd, weeklySummary,
  type MeasurementKey, type SmartAdd,
} from "../core/p2";
import { todayStr } from "../core/seed";
import type { CoachOutcome, ExerciseDef } from "../core/types";
import { listenOnce, sharePng, speak, speechRecognitionSupported } from "../native/voice";
import { loadPrefs, updatePrefs } from "../core/prefs";
import { useApp } from "../store";

/**
 * 手账工具（P2 附录页）：智能添加/自定义动作/计划编辑/围度/
 * 历史编辑补记/分享图/里程碑/教练记忆/减载提示集中一页。
 */

function num(v: string): number {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
}

function SmartAddCard() {
  const { state, updateState, toast } = useApp();
  const [text, setText] = useState("");
  const [parsed, setParsed] = useState<SmartAdd | null>(null);
  const [target, setTarget] = useState<"active" | "session" | "plan">(
    state.active ? "active" : "session",
  );
  const [listening, setListening] = useState(false);

  const parse = (t: string) => {
    const p = parseSmartAdd(t);
    setParsed(p);
    if (!p) toast("没解析出来，试试「卧推 3×5 @80」");
  };
  const listen = async () => {
    setListening(true);
    try {
      const heard = await listenOnce();
      setText(heard);
      parse(heard);
    } catch (e) {
      toast(e instanceof Error ? e.message : "语音识别失败，先用文字版");
    } finally {
      setListening(false);
    }
  };
  const confirm = () => {
    if (!parsed) return;
    const p = parsed;
    if (target === "active" && !state.active) { toast("没有进行中的训练，换个写入方式"); return; }
    if (target === "plan" && !state.routines.length) { toast("还没有计划，先去计划页选一套"); return; }
    updateState((draft) => {
      if (target === "active" && draft.active) {
        draft.active.entries.push({
          exId: `smart-${p.name}`, name: p.name, note: "智能添加",
          repsMin: Math.max(1, p.reps - 2), repsMax: p.reps + 2, inc: 2.5,
          suggestion: { weight: p.weight, reps: p.reps, kind: "first", reason: "智能添加预填" },
          sets: Array.from({ length: p.sets }, () => ({
            weight: p.weight, reps: p.reps, rir: 3, warmup: false, done: false, pr: null,
          })),
        });
      } else if (target === "session") {
        draft.sessions.push({
          id: Date.now(), date: todayStr(), name: "智能添加", routineId: "",
          entries: [{
            exId: `smart-${p.name}`, name: p.name,
            sets: Array.from({ length: p.sets }, () => ({
              weight: p.weight, reps: p.reps, rir: 3, warmup: false, done: true, pr: null,
            })),
          }],
        });
      } else if (draft.routines[0]) {
        draft.routines[0].exercises.push({
          exId: `smart-${p.name}`, name: p.name, sets: p.sets, reps: p.reps,
          repsMin: Math.max(1, p.reps - 2), repsMax: p.reps + 2,
          inc: 2.5, startWeight: p.weight, note: "智能添加",
        });
      }
    });
    setParsed(null);
    setText("");
    toast(`「${p.name}」已写入`);
  };

  return (
    <div className="card">
      <h3 className="serif">智能添加</h3>
      <p className="muted">一句话填卡片，如「卧推 3×5 @80」「深蹲 80kg 3组 每组5次」。识别后先确认再写入。</p>
      <div className="toolrow">
        <input value={text} onChange={(e) => setText(e.target.value)}
          placeholder="卧推 3×5 @80" aria-label="智能添加文字" />
        <button className="btn small ghost" onClick={listen} disabled={listening}>
          {listening ? "听着…" : "🎙 语音"}
        </button>
      </div>
      {!speechRecognitionSupported() && (
        <p className="muted small">这台设备 WebView 可能不支持语音识别（需麦克风权限），文字版照常可用。</p>
      )}
      <div style={{ height: 8 }} />
      <button className="btn" onClick={() => parse(text)}>解析</button>
      {parsed && (
        <div className="toolconfirm">
          <b className="serif">{parsed.name}</b>
          <span>{parsed.sets} 组 × {parsed.reps} 次 @ {parsed.weight}kg</span>
          <select value={target} onChange={(e) => setTarget(e.target.value as typeof target)}
            aria-label="写入方式">
            <option value="active">加入当前训练</option>
            <option value="session">记为今日训练</option>
            <option value="plan">加入计划第一天</option>
          </select>
          <button className="btn redbtn" onClick={confirm}>确认写入</button>
        </div>
      )}
    </div>
  );
}

function CustomExerciseCard() {
  const { state, updateState, toast } = useApp();
  const [name, setName] = useState("");
  const [muscle, setMuscle] = useState("chest");
  const [equipment, setEquipment] = useState("器械");
  const custom = state.customExercises ?? [];
  const add = () => {
    if (!name.trim()) { toast("先填动作名"); return; }
    if (custom.some((e) => e.name === name.trim())
      || EXERCISE_CATALOG.some((e) => e.name === name.trim())) {
      toast("已经有这个动作了"); return;
    }
    updateState((draft) => {
      draft.customExercises = [...(draft.customExercises ?? []), {
        id: `custom-${Date.now()}`, name: name.trim(), muscle, equipment: equipment.trim() || "自定义",
      }];
    });
    setName("");
    toast("自定义动作已保存，训练换动作和计划编辑里都能选");
  };
  return (
    <div className="card">
      <h3 className="serif">自定义动作</h3>
      <div className="toolgrid">
        <input value={name} onChange={(e) => setName(e.target.value)} placeholder="动作名" aria-label="自定义动作名" />
        <select value={muscle} onChange={(e) => setMuscle(e.target.value)} aria-label="肌群">
          {MUSCLES.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
        </select>
        <input value={equipment} onChange={(e) => setEquipment(e.target.value)} placeholder="器械" aria-label="器械" />
      </div>
      <div style={{ height: 8 }} />
      <button className="btn" onClick={add}>保存自定义动作</button>
      {custom.length > 0 && (
        <ul className="ledger">
          {custom.map((e) => (
            <li key={e.id}>
              <span>{e.name}<small className="muted"> {MUSCLES.find((m) => m.id === e.muscle)?.name ?? e.muscle} · {e.equipment}</small></span>
              <span className="dots" />
              <button className="chip" onClick={() => updateState((draft) => {
                draft.customExercises = (draft.customExercises ?? []).filter((x) => x.id !== e.id);
              })}>删除</button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function PlanEditorCard() {
  const { state, updateState, toast, syncReminders } = useApp();
  const [routineId, setRoutineId] = useState<string | null>(null);
  const [addName, setAddName] = useState("");
  const routine = state.routines.find((r) => r.id === routineId) ?? state.routines[0];
  const mode = state.settings.planMode ?? "weekday";
  const setMode = (m: "weekday" | "rotation") => {
    updateState((draft) => { draft.settings.planMode = m; });
    toast(m === "rotation" ? "已切轮换制：按 A/B/C 顺序接，不绑星期" : "已切星期制");
    void syncReminders();
  };
  const patchExercise = (idx: number, patch: Partial<ExerciseDef>) => {
    if (!routine) return;
    updateState((draft) => {
      const r = draft.routines.find((x) => x.id === routine.id);
      if (r?.exercises[idx]) Object.assign(r.exercises[idx], patch);
    });
  };
  const addExercise = () => {
    if (!routine || !addName) return;
    const cat = EXERCISE_CATALOG.find((e) => e.name === addName);
    const custom = (state.customExercises ?? []).find((e) => e.name === addName);
    const def: ExerciseDef | null = cat ? {
      exId: `lib-${cat.name}`, name: cat.name, sets: cat.sets, reps: cat.repsMin,
      repsMin: cat.repsMin, repsMax: cat.repsMax, inc: cat.inc,
      startWeight: cat.startWeight, note: cat.cue, muscle: cat.muscle, equipment: cat.equipment,
    } : custom ? customToExerciseDef(custom) : null;
    if (!def) return;
    updateState((draft) => {
      draft.routines.find((x) => x.id === routine.id)?.exercises.push(def);
    });
    setAddName("");
    toast(`「${def.name}」已加入 ${routine.name}`);
  };
  return (
    <div className="card">
      <h3 className="serif">计划编辑 · 轮换制</h3>
      <div className="chiprow">
        <button className={`chip${mode === "weekday" ? " on" : ""}`} onClick={() => setMode("weekday")}>按星期</button>
        <button className={`chip${mode === "rotation" ? " on" : ""}`} onClick={() => setMode("rotation")}>A/B/C 轮换</button>
      </div>
      <p className="muted small">轮换制不绑星期：练完哪个下次接下一个，首页/训练页/提醒都按轮换走（提醒隔天一次）。</p>
      {!routine ? <p className="muted">还没有计划，先去计划页选一套。</p> : (
        <>
          <select value={routine.id} onChange={(e) => setRoutineId(e.target.value)} aria-label="选择训练日">
            {state.routines.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
          </select>
          <div style={{ height: 8 }} />
          {routine.exercises.map((e, i) => (
            <div className="planeditrow" key={`${e.exId}-${i}`}>
              <div className="row between">
                <b>{i + 1}. {e.name}</b>
                <span className="toolbtns">
                  <button className="chip" aria-label="上移" onClick={() => updateState((draft) => {
                    const r = draft.routines.find((x) => x.id === routine.id);
                    if (r) r.exercises = moveExercise(r.exercises, i, i - 1);
                  })}>↑</button>
                  <button className="chip" aria-label="下移" onClick={() => updateState((draft) => {
                    const r = draft.routines.find((x) => x.id === routine.id);
                    if (r) r.exercises = moveExercise(r.exercises, i, i + 1);
                  })}>↓</button>
                  <button className="chip" onClick={() => {
                    if (!window.confirm(`从计划删掉「${e.name}」？`)) return;
                    updateState((draft) => {
                      const r = draft.routines.find((x) => x.id === routine.id);
                      if (r) r.exercises = r.exercises.filter((_, j) => j !== i);
                    });
                  }}>删</button>
                </span>
              </div>
              <div className="toolgrid4">
                <label>组数<input type="number" value={e.sets} min={1} max={20}
                  onChange={(ev) => patchExercise(i, { sets: Math.max(1, num(ev.target.value)) })} /></label>
                <label>次数下限<input type="number" value={e.repsMin} min={1}
                  onChange={(ev) => patchExercise(i, { repsMin: Math.max(1, num(ev.target.value)) })} /></label>
                <label>次数上限<input type="number" value={e.repsMax} min={1}
                  onChange={(ev) => patchExercise(i, { repsMax: Math.max(1, num(ev.target.value)) })} /></label>
                <label>起始 kg<input type="number" value={e.startWeight} min={0}
                  onChange={(ev) => patchExercise(i, { startWeight: Math.max(0, num(ev.target.value)) })} /></label>
              </div>
            </div>
          ))}
          <div className="toolrow">
            <select value={addName} onChange={(e) => setAddName(e.target.value)} aria-label="添加动作">
              <option value="">选动作加入…</option>
              {(state.customExercises ?? []).map((e) => (
                <option key={e.id} value={e.name}>{e.name}（自定义）</option>
              ))}
              {EXERCISE_CATALOG.map((e) => <option key={e.name} value={e.name}>{e.name}</option>)}
            </select>
            <button className="btn small" onClick={addExercise} disabled={!addName}>加入</button>
          </div>
        </>
      )}
    </div>
  );
}

function MeasurementCard() {
  const { state, updateState, toast } = useApp();
  const [date, setDate] = useState(todayStr());
  const [vals, setVals] = useState<Record<MeasurementKey, string>>({
    waist: "", arm: "", chest: "", thigh: "",
  });
  const [key, setKey] = useState<MeasurementKey>("waist");
  const trend = measurementTrend(state.measurements ?? [], key);
  const save = () => {
    const entry = { id: Date.now(), date } as { id: number; date: string } & Partial<Record<MeasurementKey, number>>;
    (Object.keys(vals) as MeasurementKey[]).forEach((k) => {
      const v = num(vals[k]);
      if (v > 0) entry[k] = v;
    });
    if (Object.keys(entry).length <= 2) { toast("至少填一项围度"); return; }
    updateState((draft) => {
      draft.measurements = [...(draft.measurements ?? []).filter((m) => m.date !== date), entry];
    });
    toast("围度记上了");
  };
  const max = Math.max(1, ...trend.map((p) => p.value));
  const min = Math.min(...trend.map((p) => p.value), max);
  const points = trend.map((p, i) => {
    const x = trend.length === 1 ? 170 : 20 + (300 * i) / (trend.length - 1);
    const y = 95 - (70 * (p.value - min)) / Math.max(1, max - min);
    return `${x},${y}`;
  }).join(" ");
  return (
    <div className="card">
      <h3 className="serif">围度记录</h3>
      <input type="date" value={date} onChange={(e) => setDate(e.target.value)} aria-label="围度日期" />
      <div className="toolgrid4" style={{ marginTop: 8 }}>
        {(Object.keys(MEASUREMENT_LABELS) as MeasurementKey[]).map((k) => (
          <label key={k}>{MEASUREMENT_LABELS[k]} cm
            <input type="number" inputMode="decimal" value={vals[k]}
              onChange={(e) => setVals({ ...vals, [k]: e.target.value })} />
          </label>
        ))}
      </div>
      <div style={{ height: 8 }} />
      <button className="btn" onClick={save}>保存围度</button>
      <div className="chiprow">
        {(Object.keys(MEASUREMENT_LABELS) as MeasurementKey[]).map((k) => (
          <button key={k} className={`chip${key === k ? " on" : ""}`} onClick={() => setKey(k)}>
            {MEASUREMENT_LABELS[k]}
          </button>
        ))}
      </div>
      {trend.length === 0
        ? <p className="muted">还没记{MEASUREMENT_LABELS[key]}，量一次填上面。</p>
        : (
          <>
            <svg className="statsvg" viewBox="0 0 340 115" role="img" aria-label={`${MEASUREMENT_LABELS[key]}趋势`}>
              {trend.length > 1 && <polyline points={points} className="statline" />}
              {trend.map((p, i) => {
                const x = trend.length === 1 ? 170 : 20 + (300 * i) / (trend.length - 1);
                const y = 95 - (70 * (p.value - min)) / Math.max(1, max - min);
                return (
                  <g key={p.date}>
                    <circle cx={x} cy={y} r={3.2} className="statdot" />
                    <text x={x} y={y - 8} textAnchor="middle" className="statlab">{p.value}</text>
                    <text x={x} y={112} textAnchor="middle" className="statlab dim">{p.date.slice(5)}</text>
                  </g>
                );
              })}
            </svg>
            <ul className="ledger">
              {(state.measurements ?? []).slice().sort((a, b) => b.date.localeCompare(a.date)).map((m) => (
                <li key={m.id}>
                  <span>{m.date}</span><span className="dots" />
                  <span className="val">
                    {(Object.keys(MEASUREMENT_LABELS) as MeasurementKey[])
                      .filter((k) => m[k]).map((k) => `${MEASUREMENT_LABELS[k]}${m[k]}`).join(" · ")}
                  </span>
                  <button className="chip" onClick={() => updateState((draft) => {
                    draft.measurements = (draft.measurements ?? []).filter((x) => x.id !== m.id);
                  })}>删</button>
                </li>
              ))}
            </ul>
          </>
        )}
    </div>
  );
}

function HistoryCard() {
  const { state, updateState, toast } = useApp();
  const sessions = state.sessions.slice().sort((a, b) => b.date.localeCompare(a.date) || b.id - a.id);
  const [sessionId, setSessionId] = useState<number | null>(null);
  const session = sessions.find((s) => s.id === sessionId) ?? sessions[0];
  const [bwDate, setBwDate] = useState(todayStr());
  const [bw, setBw] = useState("");
  const [foodDate, setFoodDate] = useState(todayStr());
  const [foodName, setFoodName] = useState("");
  const [protein, setProtein] = useState("");
  const [kcal, setKcal] = useState("");

  return (
    <div className="card">
      <h3 className="serif">历史编辑 · 补记</h3>
      {session ? (
        <>
          <select value={session.id} onChange={(e) => setSessionId(Number(e.target.value))} aria-label="选择训练记录">
            {sessions.map((s) => <option key={s.id} value={s.id}>{s.date} · {s.name}</option>)}
          </select>
          <div className="toolrow" style={{ marginTop: 8 }}>
            <input type="date" value={session.date} aria-label="训练日期"
              onChange={(e) => updateState((draft) => {
                const s = draft.sessions.find((x) => x.id === session.id);
                if (s && e.target.value) s.date = e.target.value;
              })} />
            <button className="btn small ghost" onClick={() => {
              if (!window.confirm(`删掉 ${session.date} 这场训练？`)) return;
              updateState((draft) => {
                draft.sessions = draft.sessions.filter((x) => x.id !== session.id);
              });
              setSessionId(null);
              toast("已删除这场训练");
            }}>删除整场</button>
          </div>
          {session.entries.map((entry, ei) => (
            <div className="planeditrow" key={`${entry.exId}-${ei}`}>
              <div className="row between">
                <b>{entry.name}</b>
                <button className="chip" onClick={() => updateState((draft) => {
                  const s = draft.sessions.find((x) => x.id === session.id);
                  if (s) s.entries = s.entries.filter((_, j) => j !== ei);
                })}>删动作</button>
              </div>
              {entry.sets.map((set, si) => (
                <div className="toolgrid4" key={si}>
                  <label>第{si + 1}组 kg<input type="number" value={set.weight}
                    onChange={(e) => updateState((draft) => {
                      const s = draft.sessions.find((x) => x.id === session.id);
                      if (s) s.entries[ei].sets[si].weight = Math.max(0, num(e.target.value));
                    })} /></label>
                  <label>次数<input type="number" value={set.reps}
                    onChange={(e) => updateState((draft) => {
                      const s = draft.sessions.find((x) => x.id === session.id);
                      if (s) s.entries[ei].sets[si].reps = Math.max(0, Math.round(num(e.target.value)));
                    })} /></label>
                  <label>打卡<select value={set.done ? "1" : "0"}
                    onChange={(e) => updateState((draft) => {
                      const s = draft.sessions.find((x) => x.id === session.id);
                      if (s) s.entries[ei].sets[si].done = e.target.value === "1";
                    })}>
                    <option value="1">已打卡</option><option value="0">未打卡</option>
                  </select></label>
                  <button className="chip" onClick={() => updateState((draft) => {
                    const s = draft.sessions.find((x) => x.id === session.id);
                    if (s) s.entries[ei].sets = s.entries[ei].sets.filter((_, j) => j !== si);
                  })}>删组</button>
                </div>
              ))}
            </div>
          ))}
        </>
      ) : <p className="muted">还没有训练记录。</p>}
      <div style={{ borderTop: "3px double currentColor", margin: "14px 0" }} />
      <h4 className="serif" style={{ margin: "0 0 8px" }}>补记体重 / 饮食（历史日期）</h4>
      <div className="toolrow">
        <input type="date" value={bwDate} onChange={(e) => setBwDate(e.target.value)} aria-label="补记体重日期" />
        <input type="number" inputMode="decimal" value={bw} onChange={(e) => setBw(e.target.value)}
          placeholder="体重 kg" aria-label="补记体重" />
        <button className="btn small" onClick={() => {
          if (!(num(bw) > 0)) { toast("填体重"); return; }
          updateState((draft) => {
            draft.weighIns = [...draft.weighIns.filter((w) => w.date !== bwDate),
              { id: Date.now(), date: bwDate, weight: num(bw) }];
          });
          toast("体重补记上了");
        }}>补体重</button>
      </div>
      <div className="toolgrid" style={{ marginTop: 8 }}>
        <input type="date" value={foodDate} onChange={(e) => setFoodDate(e.target.value)} aria-label="补记饮食日期" />
        <input value={foodName} onChange={(e) => setFoodName(e.target.value)} placeholder="餐名" aria-label="补记餐名" />
        <input type="number" value={protein} onChange={(e) => setProtein(e.target.value)} placeholder="蛋白质 g" aria-label="补记蛋白质" />
        <input type="number" value={kcal} onChange={(e) => setKcal(e.target.value)} placeholder="热量 kcal" aria-label="补记热量" />
      </div>
      <div style={{ height: 8 }} />
      <button className="btn ghost" onClick={() => {
        if (!foodName.trim() || !(num(protein) > 0)) { toast("填餐名和蛋白质"); return; }
        updateState((draft) => {
          draft.food.push({
            id: Date.now(), date: foodDate, name: foodName.trim(), protein: num(protein),
            ...(num(kcal) > 0 ? { kcal: Math.round(num(kcal)) } : {}),
          });
        });
        toast("饮食补记上了");
      }}>补一餐</button>
    </div>
  );
}

function ShareCard() {
  const { state, toast } = useApp();
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [ready, setReady] = useState(false);
  const summary = useMemo(() => weeklySummary(state), [state]);
  const draw = () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    const W = 750, H = 1000;
    canvas.width = W; canvas.height = H;
    ctx.fillStyle = "#f2ecdd"; ctx.fillRect(0, 0, W, H);
    ctx.strokeStyle = "#29241d"; ctx.lineWidth = 4; ctx.strokeRect(28, 28, W - 56, H - 56);
    ctx.fillStyle = "#d9481f"; ctx.fillRect(52, 52, 92, 92);
    ctx.fillStyle = "#faf5e9"; ctx.font = "900 52px serif"; ctx.textAlign = "center";
    ctx.fillText("斤", 98, 118);
    ctx.fillStyle = "#29241d"; ctx.textAlign = "left";
    ctx.font = "900 64px serif"; ctx.fillText("二十斤", 168, 112);
    ctx.font = "28px sans-serif"; ctx.fillStyle = "#6b6257";
    ctx.fillText(`本周手账 · ${summary.start} ~ ${summary.end}`, 56, 196);
    ctx.strokeStyle = "#29241d"; ctx.beginPath(); ctx.moveTo(56, 224); ctx.lineTo(W - 56, 224); ctx.stroke();
    const rows: [string, string][] = [
      ["训练", `${summary.sessions} 场 · ${summary.sets} 组`],
      ["总容量", `${summary.volume.toLocaleString()} kg`],
      ["蛋白质日均", summary.proteinAvg ? `${summary.proteinAvg} g` : "未记录"],
      ["体重变化", summary.weightChange === null ? "记录太少"
        : `${summary.weightChange >= 0 ? "+" : ""}${summary.weightChange} kg`],
      ["主练动作", summary.topExercise ?? "—"],
    ];
    rows.forEach(([k, v], i) => {
      const y = 310 + i * 112;
      ctx.fillStyle = "#6b6257"; ctx.font = "28px sans-serif"; ctx.fillText(k, 56, y);
      ctx.fillStyle = "#29241d"; ctx.font = "900 46px serif"; ctx.fillText(v, 56, y + 52);
      ctx.strokeStyle = "#c9bda3"; ctx.setLineDash([4, 6]);
      ctx.beginPath(); ctx.moveTo(56, y + 76); ctx.lineTo(W - 56, y + 76); ctx.stroke();
      ctx.setLineDash([]);
    });
    ctx.fillStyle = "#d9481f"; ctx.font = "900 34px serif";
    ctx.fillText("别和别人比，和上周的自己比。", 56, H - 72);
    setReady(true);
  };
  const share = async () => {
    const canvas = canvasRef.current;
    if (!canvas || !ready) { draw(); toast("图生成好了，再点一次分享"); return; }
    canvas.toBlob(async (blob) => {
      if (!blob) { toast("生成图片失败"); return; }
      try {
        const how = await sharePng(blob, `ershijin-week-${summary.start}.png`);
        toast(how === "shared" ? "已打开系统分享" : "图片已下载保存");
      } catch {
        toast("分享取消或失败，可长按预览图保存");
      }
    }, "image/png");
  };
  return (
    <div className="card">
      <h3 className="serif">本周手账分享图</h3>
      <p className="muted">zine 纸质风 PNG，本机生成。先生成预览，再分享/保存。</p>
      <canvas ref={canvasRef} className="sharecanvas" width={750} height={1000} />
      <div className="toolrow" style={{ marginTop: 10 }}>
        <button className="btn ghost" onClick={draw}>生成预览</button>
        <button className="btn redbtn" onClick={() => void share()}>分享 / 保存 PNG</button>
      </div>
    </div>
  );
}

function MilestoneCard() {
  const { state } = useApp();
  const list = milestones(state.sessions);
  return (
    <div className="card">
      <h3 className="serif">里程碑印章</h3>
      <div className="stampgrid">
        {list.map((m) => (
          <div key={m.id} className={`stamp${m.unlocked ? " on" : ""}`} title={m.detail}>
            <span className="stampseal serif">{m.label.slice(0, 2)}</span>
            <b>{m.label}</b>
            <small>{m.detail}</small>
          </div>
        ))}
      </div>
    </div>
  );
}

function CoachMemoryCard() {
  const { state, updateState, toast } = useApp();
  const advice = useMemo(() => coachReport(state).advice, [state]);
  const memories = (state.coachMemories ?? []).slice()
    .sort((a, b) => b.date.localeCompare(a.date) || b.id - a.id);
  const save = () => {
    updateState((draft) => {
      draft.coachMemories = [...(draft.coachMemories ?? []), {
        id: Date.now(), date: todayStr(), advice: advice.slice(0, 4),
      }];
    });
    toast("本周建议已存进教练记忆");
  };
  const mark = (id: number, outcome: CoachOutcome) => updateState((draft) => {
    const m = (draft.coachMemories ?? []).find((x) => x.id === id);
    if (m) m.outcome = outcome;
  });
  return (
    <div className="card">
      <h3 className="serif">教练记忆</h3>
      <p className="muted">{coachMemoryAdvice(state.coachMemories ?? [], state.sessions)}</p>
      <button className="btn" onClick={save}>保存本周建议</button>
      {memories.slice(0, 3).map((m) => (
        <div className="planeditrow" key={m.id}>
          <b>{m.date}</b>
          <ul className="ledger">
            {m.advice.map((a) => <li key={a}><span>{a}</span></li>)}
          </ul>
          <div className="chiprow">
            {([["followed", "执行了"], ["partial", "执行一部分"], ["skipped", "没执行"]] as [CoachOutcome, string][])
              .map(([v, label]) => (
                <button key={v} className={`chip${m.outcome === v ? " on" : ""}`}
                  onClick={() => mark(m.id, v)}>{label}</button>
              ))}
          </div>
        </div>
      ))}
    </div>
  );
}

export function ToolsPage() {
  const { state, toast } = useApp();
  const [restSpeech, setRestSpeech] = useState(() => loadPrefs().restSpeech);
  const deload = deloadAdvice(state.sessions);
  return (
    <>
      <div className="card">
        <h3 className="serif">减载检测</h3>
        <p className="muted" style={{ marginBottom: 0 }}>
          {deload.shouldDeload ? <b style={{ color: "var(--red)" }}>建议减载周。</b> : null}
          {deload.reason}
        </p>
        <div className="chiprow">
          <button className="chip" onClick={() => {
            toast(speak("休息结束，开始下一组") ? "已播报（耳机里听听）" : "这台设备不支持语音播报");
          }}>试听休息播报</button>
          <button className={`chip${restSpeech ? " on" : ""}`} onClick={() => {
            const next = !restSpeech;
            setRestSpeech(next);
            updatePrefs({ restSpeech: next });
            toast(next ? "休息结束自动播报已开" : "休息播报已关");
          }}>休息自动播报{restSpeech ? " · 开" : " · 关"}</button>
        </div>
        <p className="muted small">耳机联动：训练中可用耳机播放/暂停键打卡当前组、下一曲跳过动作（媒体键转发，FreeBuds 5i 真机待验）；休息结束可自动语音播报（上方开关）。</p>
      </div>
      <SmartAddCard />
      <CustomExerciseCard />
      <PlanEditorCard />
      <MeasurementCard />
      <HistoryCard />
      <ShareCard />
      <MilestoneCard />
      <CoachMemoryCard />
    </>
  );
}
