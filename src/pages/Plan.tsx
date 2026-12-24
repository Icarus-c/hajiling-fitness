import { nextRoutine } from "../core/logic";
import { WEEK } from "../core/seed";
import { LedgerExercises } from "../components/bits";
import { useApp } from "../store";

export function PlanPage() {
  const { state, selectedRoutine, setSelectedRoutine, startWorkout } = useApp();
  const next = nextRoutine(state.routines, new Date());
  const selected = selectedRoutine ?? next.id;
  return (
    <>
      <p className="muted" style={{ margin: "0 2px 12px" }}>
        周一 / 周三 / 周五全身 A·B·C，点一张卡选中，再开练。
      </p>
      {state.routines.map((r) => {
        const sel = r.id === selected;
        return (
          <div
            key={r.id}
            className={`card routine${sel ? " selected" : ""}`}
            onClick={() => setSelectedRoutine(r.id)}
          >
            <div className="row between">
              <div className="row">
                <span className="letter">{r.letter}</span>
                <div>
                  <div className="mono muted" style={{ fontSize: 11 }}>
                    {WEEK[r.weekday]} · {r.exercises.length} 个动作 ·{" "}
                    {r.exercises.reduce((a, e) => a + e.sets, 0)} 组
                  </div>
                  <div className="serif" style={{ fontSize: 19, fontWeight: 900 }}>{r.name}</div>
                  {r.id === next.id && <span className="tag">下一次</span>}
                </div>
              </div>
              <span className="seal serif">{WEEK[r.weekday].slice(1)}</span>
            </div>
            <div style={{ borderTop: "3px double currentColor", marginTop: 10 }} />
            <LedgerExercises routine={r} />
            {sel && (
              <div style={{ marginTop: 12 }}>
                <button
                  className="btn redbtn"
                  onClick={(e) => { e.stopPropagation(); startWorkout(r.id); }}
                >
                  开始这一练
                </button>
              </div>
            )}
          </div>
        );
      })}
    </>
  );
}
