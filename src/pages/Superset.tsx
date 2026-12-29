import { useState } from "react";
import { WEEK } from "../core/seed";
import {
  MUSCLE_SHORT, addSupersetTemplate, antagonistSuggestions,
  applySupersetTemplate, bindAntagonistPair, exerciseMuscle,
  loadSupersetTemplates, moveExercise, removeSupersetTemplate,
  saveSupersetTemplates, supersetLabel, supersetPairCount, supersetRole,
  toggleSuperset, type AntagonistSuggestion, type SupersetTemplate,
} from "../core/superset";
import type { ExerciseDef, Routine } from "../core/types";
import { useApp } from "../store";

/**
 * 超级组编排：把计划里相邻两个动作绑成一组。
 * 训练时 A1 打卡后不休息直接切 A2，A2 打卡才休息。
 * 详细版：拖拽/上下移排序、拮抗肌群配对推荐、编排模板存取。
 */
export function SupersetPage() {
  const { state, applyRoutines, toast, go } = useApp();
  const [templates, setTemplates] = useState<SupersetTemplate[]>(
    () => loadSupersetTemplates());
  const [savingFor, setSavingFor] = useState<string | null>(null);
  const [tplName, setTplName] = useState("");
  const [applyTarget, setApplyTarget] = useState<Record<string, string>>({});
  const [drag, setDrag] = useState<{ routineId: string; index: number } | null>(null);
  const [dropAt, setDropAt] = useState<{ routineId: string; index: number } | null>(null);

  if (!state.routines.length) {
    return (
      <div className="card">
        <span className="tag">还没计划</span>
        <h2 className="serif" style={{ marginTop: 8 }}>先有计划，才能编超级组</h2>
        <p className="muted">去计划页选一套模板或导入你的计划，再回来把相邻动作绑成一组。</p>
        <button className="btn redbtn" onClick={() => go("plan")}>去选计划</button>
      </div>
    );
  }

  const persistTemplates = (next: SupersetTemplate[]) => {
    setTemplates(next);
    if (!saveSupersetTemplates(next)) {
      toast("模板没存上：设备存储可能已满，先导出备份再试");
    }
  };

  /** 改某个计划的动作列表并落盘；fn 返回新列表（与原列表相同引用=没改）。 */
  const updateRoutine = (
    routineId: string,
    fn: (exercises: ExerciseDef[]) => ExerciseDef[],
  ): { before: ExerciseDef[]; after: ExerciseDef[] } | null => {
    const routines = structuredClone(state.routines);
    const r = routines.find((x) => x.id === routineId);
    if (!r) return null;
    const before = r.exercises;
    const after = fn(before);
    if (after === before) return { before, after };
    r.exercises = after;
    applyRoutines(routines);
    return { before, after };
  };

  const toggle = (routineId: string, index: number) => {
    const res = updateRoutine(routineId, (exs) => toggleSuperset(exs, index));
    if (!res) return;
    const was = !!res.before[index].supersetWith;
    const now = !!res.after[index].supersetWith;
    if (was === now) {
      toast("相邻动作已经绑了超级组，先解开再绑");
      return;
    }
    toast(now
      ? `已绑超级组：${res.after[index].name} + ${res.after[index + 1].name}`
      : "已解开超级组");
  };

  const move = (routineId: string, from: number, to: number) => {
    const res = updateRoutine(routineId, (exs) => moveExercise(exs, from, to));
    if (!res || res.after === res.before) return;
    const lost = supersetPairCount(res.before) - supersetPairCount(res.after);
    if (lost > 0) toast(`顺序已调整，${lost} 组超级组被拆开（搭档分开了）`);
  };

  const bindSuggestion = (routine: Routine, s: AntagonistSuggestion) => {
    const res = updateRoutine(routine.id,
      (exs) => bindAntagonistPair(exs, s.a, s.b));
    if (!res || res.after === res.before) {
      toast("没绑上：这两个动作状态变了，刷新再看");
      return;
    }
    const lost = supersetPairCount(res.before) + 1 - supersetPairCount(res.after);
    toast(`已绑超级组：${routine.exercises[s.a].name} + ${routine.exercises[s.b].name}`
      + (s.adjacent ? "" : "（已自动挪到相邻）")
      + (lost > 0 ? `，另有 ${lost} 组被拆开` : ""));
  };

  const saveTemplate = (routine: Routine) => {
    const name = tplName.trim() || `${routine.name}超级组`;
    const res = addSupersetTemplate(templates, name, routine.exercises);
    if (!res) {
      toast("模板名不能为空");
      return;
    }
    persistTemplates(res.list);
    setSavingFor(null);
    setTplName("");
    toast(`已存模板「${res.template.name}」：${res.template.pairs.length} 组配对`);
  };

  const applyTemplate = (tpl: SupersetTemplate) => {
    const routineId = applyTarget[tpl.id] ?? state.routines[0].id;
    const routine = state.routines.find((r) => r.id === routineId);
    if (!routine) return;
    if (supersetPairCount(routine.exercises) > 0
      && !window.confirm(
        `把模板「${tpl.name}」应用到「${routine.name}」？会重排动作顺序并替换现有超级组。`)) {
      return;
    }
    const result = applySupersetTemplate(routine.exercises, tpl);
    updateRoutine(routine.id, () => result.exercises);
    toast(result.matched === 0
      ? `「${routine.name}」里没有模板中的动作，没应用上`
      : `已应用到「${routine.name}」：匹配 ${result.matched} 个动作，`
        + `绑上 ${result.pairsApplied}/${result.pairsTotal} 组`);
  };

  const deleteTemplate = (tpl: SupersetTemplate) => {
    if (!window.confirm(`删掉模板「${tpl.name}」？计划本身不受影响。`)) return;
    persistTemplates(removeSupersetTemplate(templates, tpl.id));
    toast(`已删模板「${tpl.name}」`);
  };

  return (
    <>
      <div className="card">
        <h3 className="serif">怎么练</h3>
        <p className="muted" style={{ margin: 0 }}>
          点两个动作之间的链环绑成超级组。训练时第一个动作（A1）打卡后
          <b>不休息</b>，直接切到第二个（A2）连做；A2 打卡才开始休息，
          休息完切回 A1 做下一轮。省时间、泵感强，适合孤立动作配对。
          拖动手柄（或点 ↑↓）可调顺序，拆散的超级组会自动解开。
        </p>
      </div>
      {state.routines.map((r) => {
        const suggestions = antagonistSuggestions(r.exercises);
        return (
          <div key={r.id} className="card">
            <div className="row between">
              <div>
                <div className="mono muted" style={{ fontSize: 11 }}>
                  {state.settings.planMode === "rotation"
                    ? `轮换 ${r.letter}` : WEEK[r.weekday]} · {r.exercises.length} 个动作
                </div>
                <div className="serif" style={{ fontSize: 19, fontWeight: 900 }}>{r.name}</div>
              </div>
              <span className="seal serif">{r.letter}</span>
            </div>
            <div style={{ borderTop: "3px double currentColor", marginTop: 10 }} />
            <div className="sslist">
              {r.exercises.map((e, i) => {
                const label = supersetLabel(r.exercises, i);
                const role = supersetRole(r.exercises, i);
                const canLink = i < r.exercises.length - 1
                  && (role === "first"
                    || (role === null && supersetRole(r.exercises, i + 1) === null));
                const isDragging = drag?.routineId === r.id && drag.index === i;
                const isDrop = dropAt?.routineId === r.id && dropAt.index === i
                  && drag?.routineId === r.id && drag.index !== i;
                return (
                  <div
                    key={`${e.exId}-${i}`}
                    className={`ssd-drag${isDragging ? " ssd-dragging" : ""}${isDrop ? " ssd-drop" : ""}`}
                    onDragOver={(ev) => {
                      if (drag?.routineId !== r.id) return;
                      ev.preventDefault();
                      setDropAt({ routineId: r.id, index: i });
                    }}
                    onDrop={(ev) => {
                      ev.preventDefault();
                      if (drag?.routineId === r.id) move(r.id, drag.index, i);
                      setDrag(null);
                      setDropAt(null);
                    }}
                  >
                    <div
                      className={`ssrow${label ? " inss" : ""}`}
                      draggable
                      onDragStart={(ev) => {
                        setDrag({ routineId: r.id, index: i });
                        ev.dataTransfer.effectAllowed = "move";
                        ev.dataTransfer.setData("text/plain", e.name);
                      }}
                      onDragEnd={() => { setDrag(null); setDropAt(null); }}
                    >
                      <span className="ssd-handle" aria-hidden="true">⠿</span>
                      <span className="no">{i + 1}</span>
                      <span className="ssmain">
                        <span className="sstitle">
                          <span className="ssname">{e.name}</span>
                          <span className="ssd-muscle">
                            {MUSCLE_SHORT[exerciseMuscle(e)]}
                          </span>
                        </span>
                        <span className="ssmeta">
                          {label && <span className="tag sstag">{label}</span>}
                          <span className="val">
                            {e.sets} 组 × {e.repsMin}–{e.repsMax} 次
                          </span>
                        </span>
                      </span>
                      <span className="ssd-moves">
                        <button
                          type="button"
                          className="ssd-movebtn"
                          disabled={i === 0}
                          onClick={() => move(r.id, i, i - 1)}
                          aria-label={`把${e.name}上移`}
                        >↑</button>
                        <button
                          type="button"
                          className="ssd-movebtn"
                          disabled={i === r.exercises.length - 1}
                          onClick={() => move(r.id, i, i + 1)}
                          aria-label={`把${e.name}下移`}
                        >↓</button>
                      </span>
                    </div>
                    {i < r.exercises.length - 1 && (
                      <div className="sslinkrow">
                        <button
                          className={`sslink${role === "first" ? " on" : ""}`}
                          disabled={!canLink}
                          onClick={() => toggle(r.id, i)}
                          aria-label={role === "first" ? "解开超级组" : "与下一个动作绑超级组"}
                        >
                          {role === "first" ? "⛓ 已绑超级组，点解开" : "＋ 与下一个绑超级组"}
                        </button>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
            {suggestions.length > 0 && (
              <div className="ssd-suggest">
                <h4 className="serif">拮抗配对推荐</h4>
                <p className="muted" style={{ margin: "0 0 2px", fontSize: 12.5 }}>
                  对侧肌群连做互不抢力；不相邻的一键绑会自动挪到相邻。
                </p>
                {suggestions.map((s) => (
                  <div key={`${s.a}-${s.b}`} className="ssd-suggestrow">
                    <span className="ssd-pair">
                      {r.exercises[s.a].name} ＋ {r.exercises[s.b].name}
                    </span>
                    <span className="ssd-reason">{s.reason}</span>
                    <button
                      type="button"
                      className="ssd-bindbtn"
                      onClick={() => bindSuggestion(r, s)}
                    >
                      一键绑
                    </button>
                  </div>
                ))}
              </div>
            )}
            <div className="ssd-cardfoot">
              {savingFor === r.id ? (
                <div className="ssd-tplform" style={{ marginTop: 0, flex: 1 }}>
                  <input
                    value={tplName}
                    onChange={(ev) => setTplName(ev.target.value)}
                    placeholder={`${r.name}超级组`}
                    aria-label="模板名"
                    maxLength={40}
                  />
                  <button type="button" className="btn small redbtn"
                    onClick={() => saveTemplate(r)}>保存</button>
                  <button type="button" className="btn small ghost"
                    onClick={() => { setSavingFor(null); setTplName(""); }}>取消</button>
                </div>
              ) : (
                <button type="button" className="btn small ghost"
                  onClick={() => setSavingFor(r.id)}>
                  把当前编排存为模板
                </button>
              )}
            </div>
          </div>
        );
      })}
      <div className="card">
        <h3 className="serif">编排模板</h3>
        {templates.length === 0 ? (
          <p className="ssd-empty">
            还没有模板。编好某个计划的顺序和超级组后，点「把当前编排存为模板」，
            以后一键套到其他计划（按动作名匹配）。
          </p>
        ) : templates.map((tpl) => (
          <div key={tpl.id} className="ssd-tplrow">
            <span style={{ fontWeight: 800 }}>{tpl.name}</span>
            <span className="ssd-tplmeta">
              {tpl.order.length} 个动作 · {tpl.pairs.length} 组配对
            </span>
            <span className="ssd-tplactions">
              <select
                className="ssd-select"
                value={applyTarget[tpl.id] ?? state.routines[0].id}
                onChange={(ev) => setApplyTarget(
                  (prev) => ({ ...prev, [tpl.id]: ev.target.value }))}
                aria-label={`把模板${tpl.name}应用到哪个计划`}
              >
                {state.routines.map((r) => (
                  <option key={r.id} value={r.id}>{r.name}</option>
                ))}
              </select>
              <button type="button" className="btn small redbtn"
                onClick={() => applyTemplate(tpl)}>应用</button>
              <button type="button" className="btn small ghost"
                onClick={() => deleteTemplate(tpl)}>删除</button>
            </span>
          </div>
        ))}
      </div>
    </>
  );
}
