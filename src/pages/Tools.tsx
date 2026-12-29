import { useMemo, useRef, useState } from "react";
import { coachReport } from "../core/coach";
import { EXERCISE_CATALOG } from "../core/exercises";
import { MUSCLES } from "../core/muscle";
import {
  coachMemoryAdvice, customToExerciseDef, deloadAdvice, MEASUREMENT_LABELS,
  measurementTrend, milestones,
  type MeasurementKey,
} from "../core/p2";
import { moveExercise, sanitizeSupersets } from "../core/superset";
import { todayStr } from "../core/seed";
import { ensureArtFont } from "../core/artFont";
import { drawShare, loadShareBg, shareBgPath, SHARE_H, SHARE_W, type ShareKind } from "../core/shareImage";
import type { CoachOutcome, ExerciseDef } from "../core/types";
import { sharePng, speak } from "../native/voice";
import { SmartAddCard } from "../components/SmartAdd";
import { loadPrefs, updatePrefs } from "../core/prefs";
import { useApp } from "../store";
import { recomputeAllPRs } from "../core/logic";

/**
 * 手账工具（P2 附录页）：智能添加/自定义动作/计划编辑/围度/
 * 历史编辑补记/分享图/里程碑/教练记忆/减载提示集中一页。
 */

function num(v: string): number {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
}

/** 与备份校验同源的写入约束：UI 写进账本的数值重启后必须读得回来。 */
function clampInt(v: number, min: number, max: number, def: number): number {
  return Number.isFinite(v) ? Math.min(max, Math.max(min, Math.round(v))) : def;
}

function isValidDateStr(s: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const [y, m, d] = s.split("-").map(Number);
  const dt = new Date(y, m - 1, d);
  return dt.getFullYear() === y && dt.getMonth() === m - 1 && dt.getDate() === d;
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
              <button className="chip" onClick={() => {
                if (!window.confirm(`删掉自定义动作「${e.name}」？计划里已加入的同名动作不受影响。`)) return;
                updateState((draft) => {
                  draft.customExercises = (draft.customExercises ?? []).filter((x) => x.id !== e.id);
                });
              }}>删除</button>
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
      const ex = r?.exercises[idx];
      if (!ex) return;
      Object.assign(ex, patch);
      // 不变量兜底：任何入口都写不出越界值或 repsMin > repsMax，
      // 与备份校验范围一致（组数 1–50、次数 1–999、起始 0–9999）。
      ex.sets = clampInt(ex.sets, 1, 50, 3);
      ex.repsMin = clampInt(ex.repsMin, 1, 999, 8);
      ex.repsMax = clampInt(ex.repsMax, 1, 999, 12);
      if (ex.repsMin > ex.repsMax) ex.repsMax = ex.repsMin;
      ex.startWeight = Number.isFinite(ex.startWeight)
        ? Math.min(9999, Math.max(0, Math.round(ex.startWeight * 100) / 100)) : 20;
      ex.inc = Number.isFinite(ex.inc) ? Math.min(50, Math.max(0, ex.inc)) : 2.5;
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
    if (routine.exercises.some((x) => x.name === def.name)) {
      toast("这个训练日已经有这个动作了"); return;
    }
    updateState((draft) => {
      const r = draft.routines.find((x) => x.id === routine.id);
      if (r) r.exercises = sanitizeSupersets([...r.exercises, def]);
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
                      // 删后 sanitize：被删动作的搭档不能与新邻居误绑/留末尾标记
                      if (r) r.exercises = sanitizeSupersets(
                        r.exercises.filter((_, j) => j !== i));
                    });
                  }}>删</button>
                </span>
              </div>
              <div className="toolgrid4">
                <label>组数<input type="number" value={e.sets} min={1} max={50}
                  onChange={(ev) => patchExercise(i, { sets: clampInt(num(ev.target.value), 1, 50, e.sets) })} /></label>
                <label>次数下限<input type="number" value={e.repsMin} min={1} max={999}
                  onChange={(ev) => {
                    const lo = clampInt(num(ev.target.value), 1, 999, e.repsMin);
                    patchExercise(i, { repsMin: lo, repsMax: Math.max(lo, e.repsMax) });
                  }} /></label>
                <label>次数上限<input type="number" value={e.repsMax} min={1} max={999}
                  onChange={(ev) => {
                    const hi = clampInt(num(ev.target.value), 1, 999, e.repsMax);
                    patchExercise(i, { repsMin: Math.min(e.repsMin, hi), repsMax: hi });
                  }} /></label>
                <label>起始 kg<input type="number" value={e.startWeight} min={0} max={9999} step={0.5}
                  onChange={(ev) => patchExercise(i, {
                    startWeight: Math.min(9999, Math.max(0, num(ev.target.value))),
                  })} /></label>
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
    if (!isValidDateStr(date)) { toast("先选一个有效日期（不能清空日期）"); return; }
    const entry = { id: Date.now(), date } as { id: number; date: string } & Partial<Record<MeasurementKey, number>>;
    for (const k of Object.keys(vals) as MeasurementKey[]) {
      if (!vals[k].trim()) continue;
      const v = Number(vals[k]);
      if (!Number.isFinite(v) || v < 20 || v > 250) {
        toast(`${MEASUREMENT_LABELS[k]}请填 20–250 cm 之间的合理数值`);
        return;
      }
      entry[k] = Math.round(v * 10) / 10;
    }
    if (Object.keys(entry).length <= 2) { toast("至少填一项围度"); return; }
    // 同日补记逐字段合并（P1-03）：只覆盖这次填的项，先前填的其它围度不丢、id 不变
    const existing = (state.measurements ?? []).find((m) => m.date === date);
    updateState((draft) => {
      const prev = (draft.measurements ?? []).find((m) => m.date === date);
      const merged = { ...prev, ...entry, id: prev?.id ?? entry.id, date };
      draft.measurements = prev
        ? (draft.measurements ?? []).map((m) => (m.date === date ? merged : m))
        : [...(draft.measurements ?? []), merged];
    });
    toast(existing ? "同日围度已合并补记（没填的项保留原值）" : "围度记上了");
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
                  <button className="chip" onClick={() => {
                    if (!window.confirm(`删掉 ${m.date} 的围度记录？`)) return;
                    updateState((draft) => {
                      draft.measurements = (draft.measurements ?? []).filter((x) => x.id !== m.id);
                    });
                  }}>删</button>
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
              onChange={(e) => {
                if (!isValidDateStr(e.target.value)) return;
                updateState((draft) => {
                  const s = draft.sessions.find((x) => x.id === session.id);
                  if (s) s.date = e.target.value;
                  // 改日期会改变全账先后，PR 整账重算
                  recomputeAllPRs(draft.sessions);
                });
              }} />
            <button className="btn small ghost" onClick={() => {
              if (!window.confirm(`删掉 ${session.date} 这场训练？`)) return;
              updateState((draft) => {
                draft.sessions = draft.sessions.filter((x) => x.id !== session.id);
                recomputeAllPRs(draft.sessions);
              });
              setSessionId(null);
              toast("已删除这场训练");
            }}>删除整场</button>
          </div>
          {session.entries.map((entry, ei) => (
            <div className="planeditrow" key={`${entry.exId}-${ei}`}>
              <div className="row between">
                <b>{entry.name}</b>
                <button className="chip" onClick={() => {
                  if (!window.confirm(
                    `从这场历史记录里删掉「${entry.name}」的全部 ${entry.sets.length} 组？不可撤销。`,
                  )) return;
                  updateState((draft) => {
                    const s = draft.sessions.find((x) => x.id === session.id);
                    if (s) s.entries = s.entries.filter((_, j) => j !== ei);
                    recomputeAllPRs(draft.sessions);
                  });
                  toast(`已删「${entry.name}」`);
                }}>删动作</button>
              </div>
              {entry.sets.map((set, si) => (
                <div className="toolgrid4" key={si}>
                  <label>{set.warmup ? "热身组" : `第${entry.sets.slice(0, si + 1).filter((x) => !x.warmup).length}组`} kg<input type="number" value={set.weight} min={0} max={9999}
                    onChange={(e) => updateState((draft) => {
                      const s = draft.sessions.find((x) => x.id === session.id);
                      if (s) {
                        const st = s.entries[ei].sets[si];
                        st.weight = Math.min(9999, Math.max(0, num(e.target.value)));
                        // 改早场会影响之后所有场的 PR，整账重算（含同日先练那场）
                        recomputeAllPRs(draft.sessions);
                      }
                    })} /></label>
                  <label>次数<input type="number" value={set.reps} min={0} max={999}
                    onChange={(e) => updateState((draft) => {
                      const s = draft.sessions.find((x) => x.id === session.id);
                      if (s) {
                        const st = s.entries[ei].sets[si];
                        st.reps = clampInt(num(e.target.value), 0, 999, 0);
                        recomputeAllPRs(draft.sessions);
                      }
                    })} /></label>
                  <label>打卡<select value={set.done ? "1" : "0"}
                    onChange={(e) => updateState((draft) => {
                      const s = draft.sessions.find((x) => x.id === session.id);
                      if (s) {
                        const st = s.entries[ei].sets[si];
                        st.done = e.target.value === "1";
                        recomputeAllPRs(draft.sessions);
                      }
                    })}>
                    <option value="1">已打卡</option><option value="0">未打卡</option>
                  </select></label>
                  <button className="chip" onClick={() => {
                    const label = set.warmup ? "热身组"
                      : `第${entry.sets.slice(0, si + 1).filter((x) => !x.warmup).length}组`;
                    if (!window.confirm(
                      `删掉「${entry.name}」${label}（${set.weight}kg × ${set.reps}）？不可撤销。`,
                    )) return;
                    updateState((draft) => {
                      const s = draft.sessions.find((x) => x.id === session.id);
                      if (s) s.entries[ei].sets = s.entries[ei].sets.filter((_, j) => j !== si);
                      recomputeAllPRs(draft.sessions);
                    });
                  }}>删组</button>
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
          if (!isValidDateStr(bwDate)) { toast("请选有效的体重日期，不能清空"); return; }
          const weightKg = num(bw);
          if (!(weightKg >= 20 && weightKg <= 300)) {
            toast("体重请填 20–300 kg 之间的数值"); return;
          }
          updateState((draft) => {
            draft.weighIns = [...draft.weighIns.filter((w) => w.date !== bwDate),
              { id: Date.now(), date: bwDate, weight: Math.round(weightKg * 100) / 100 }];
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
        if (!isValidDateStr(foodDate)) { toast("请选有效的饮食日期，不能清空"); return; }
        if (!foodName.trim()) { toast("填餐名"); return; }
        const p = num(protein);
        if (!(p > 0 && p <= 500)) { toast("蛋白质填 0–500 克之间的数字"); return; }
        if (kcal.trim() && !(num(kcal) > 0 && num(kcal) <= 10000)) {
          toast("热量填 0–10000 之间的数字，或留空"); return;
        }
        updateState((draft) => {
          draft.food.push({
            id: Date.now(), date: foodDate, name: foodName.trim(),
            protein: Math.round(p),
            ...(kcal.trim() ? { kcal: Math.round(num(kcal)) } : {}),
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
  const [kind, setKind] = useState<ShareKind>("daily");
  const [ready, setReady] = useState(false);
  const draw = async (k: ShareKind = kind) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    await ensureArtFont();
    const bg = await loadShareBg(shareBgPath(k, state));
    canvas.width = SHARE_W; canvas.height = SHARE_H;
    drawShare(ctx, k, state, new Date(), bg);
    setReady(true);
  };
  const pick = (k: ShareKind) => { setKind(k); setReady(false); void draw(k); };
  const share = async () => {
    const canvas = canvasRef.current;
    if (!canvas || !ready) { void draw(); toast("图生成好了，再点一次分享"); return; }
    canvas.toBlob(async (blob) => {
      if (!blob) { toast("生成图片失败"); return; }
      try {
        const how = await sharePng(blob, `ershijin-${kind}-${todayStr()}.png`);
        toast(how === "shared"
          ? "已打开系统保存/分享面板，选「保存图片」或发送给文件助手"
          : "已触发浏览器下载，请确认图片已保存");
      } catch {
        toast("分享取消或失败，可长按预览图保存");
      }
    }, "image/png");
  };
  const tabs: [ShareKind, string][] = [
    ["daily", "每日打卡"], ["weekly", "周总结"], ["monthly", "月历"], ["achievement", "成就印章"],
  ];
  return (
    <div className="card">
      <h3 className="serif">分享图</h3>
      <p className="muted">每日十六张随机、周五十三张按周序号、月历按月、成就五十张随机，本机生成真实数据。先生成预览，再分享/保存。</p>
      <div className="chiprow">
        {tabs.map(([k, label]) => (
          <button key={k} className={`chip${kind === k ? " on" : ""}`} onClick={() => pick(k)}>{label}</button>
        ))}
      </div>
      <canvas ref={canvasRef} className="sharecanvas" width={SHARE_W} height={SHARE_H} />
      <div className="toolrow" style={{ marginTop: 10 }}>
        <button className="btn ghost" onClick={() => void draw()}>生成预览</button>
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
        <p className="muted small">耳机语音：训练中双击耳机开始语音识别，识别后在屏幕上确认（设置·二训练可关）；休息结束可自动语音播报。FreeBuds 5i 真机待验。</p>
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
