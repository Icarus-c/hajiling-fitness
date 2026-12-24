import { WEEK } from "../core/seed";
import { supersetLabel, supersetRole, toggleSuperset } from "../core/superset";
import { useApp } from "../store";

/**
 * 超级组编排：把计划里相邻两个动作绑成一组。
 * 训练时 A1 打卡后不休息直接切 A2，A2 打卡才休息。
 */
export function SupersetPage() {
  const { state, applyRoutines, toast, go } = useApp();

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

  const toggle = (routineId: string, index: number) => {
    const routines = structuredClone(state.routines);
    const r = routines.find((x) => x.id === routineId);
    if (!r) return;
    const before = !!r.exercises[index].supersetWith;
    r.exercises = toggleSuperset(r.exercises, index);
    const after = !!r.exercises[index].supersetWith;
    if (before === after) {
      toast("相邻动作已经绑了超级组，先解开再绑");
      return;
    }
    applyRoutines(routines);
    toast(after
      ? `已绑超级组：${r.exercises[index].name} + ${r.exercises[index + 1].name}`
      : "已解开超级组");
  };

  return (
    <>
      <div className="card">
        <h3 className="serif">怎么练</h3>
        <p className="muted" style={{ margin: 0 }}>
          点两个动作之间的链环绑成超级组。训练时第一个动作（A1）打卡后
          <b>不休息</b>，直接切到第二个（A2）连做；A2 打卡才开始休息，
          休息完切回 A1 做下一轮。省时间、泵感强，适合孤立动作配对。
        </p>
      </div>
      {state.routines.map((r) => (
        <div key={r.id} className="card">
          <div className="row between">
            <div>
              <div className="mono muted" style={{ fontSize: 11 }}>
                {WEEK[r.weekday]} · {r.exercises.length} 个动作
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
              return (
                <div key={`${e.exId}-${i}`}>
                  <div className={`ssrow${label ? " inss" : ""}`}>
                    <span className="no">{i + 1}</span>
                    <span className="ssname">{e.name}</span>
                    {label && <span className="tag">{label}</span>}
                    <span className="dots" />
                    <span className="val">{e.sets} 组 × {e.repsMin}–{e.repsMax} 次</span>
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
        </div>
      ))}
    </>
  );
}
