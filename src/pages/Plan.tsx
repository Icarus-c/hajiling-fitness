import { useState } from "react";
import { nextRoutineForState } from "../core/p2";
import { WEEK } from "../core/seed";
import { LedgerExercises } from "../components/bits";
import { PlanImportBox, TemplateLibrary } from "../components/planTools";
import { useApp } from "../store";
import { useBackHandler } from "../components/useBackHandler";

export function PlanPage() {
  const { state, selectedRoutine, setSelectedRoutine, startWorkout, openSheet } = useApp();
  const [showTemplates, setShowTemplates] = useState(false);
  const [expandedId, setExpandedId] = useState<string | null>(null);
  useBackHandler(showTemplates, () => { setShowTemplates(false); return true; });
  const next = nextRoutineForState(state, new Date());
  const selected = selectedRoutine ?? next?.id;

  if (!state.routines.length && !showTemplates) {
    return (
      <>
        <div className="card">
          <span className="tag">还没计划</span>
          <h2 className="serif" style={{ marginTop: 8 }}>选一套开始</h2>
          <p className="muted">新手全身、老手分化，现成模板一键采用；有自己的计划也能导入。</p>
          <button className="btn redbtn" onClick={() => setShowTemplates(true)}>看模板库</button>
          <div style={{ height: 10 }} />
          <button className="btn ghost"
            onClick={() => openSheet(<><h2 className="serif">导入计划</h2><PlanImportBox /></>)}>
            导入我的计划
          </button>
        </div>
      </>
    );
  }

  return (
    <>
      <div className="row between" style={{ margin: "0 2px 12px" }}>
        <p className="muted" style={{ margin: 0 }}>
          {showTemplates ? "模板库：新手/老手两组，点「用这套」替换当前计划。" : "点一张卡选中，再开练。"}
        </p>
        <button className="chip" onClick={() => setShowTemplates(!showTemplates)}>
          {showTemplates ? "← 我的计划" : "模板库"}
        </button>
      </div>
      {showTemplates ? (
        <>
          <TemplateLibrary />
          <div className="card">
            <h3 className="serif">导入自己的计划</h3>
            <PlanImportBox />
          </div>
        </>
      ) : state.routines.map((r) => {
        const sel = r.id === selected;
        const expanded = expandedId === null ? r.id === next?.id : expandedId === r.id;
        return (
          <div
            key={r.id}
            className={`card routine${sel ? " selected" : ""}`}
            onClick={() => { setSelectedRoutine(r.id); setExpandedId(expanded ? "" : r.id); }}
          >
            <div className="row between">
              <div className="row">
                <span className="letter">{r.letter}</span>
                <div>
                  <div className="mono muted" style={{ fontSize: 11 }}>
                    {state.settings.planMode === "rotation" ? "轮换" : WEEK[r.weekday]} · {r.exercises.length} 个动作 ·{" "}
                    {r.exercises.reduce((a, e) => a + e.sets, 0)} 组
                  </div>
                  <div className="serif" style={{ fontSize: 19, fontWeight: 900 }}>{r.name}</div>
                  {next && r.id === next.id && <span className="tag">下一次</span>}
                </div>
              </div>
              <span className="seal serif">
                {state.settings.planMode === "rotation"
                  ? r.letter : WEEK[r.weekday].slice(1)}
              </span>
            </div>
            {expanded ? (
              <>
                <div style={{ borderTop: "3px double currentColor", marginTop: 10 }} />
                <LedgerExercises routine={r} />
              </>
            ) : (
              <p className="muted" style={{ margin: "8px 0 0" }}>
                {r.exercises.map((e) => e.name).join(" · ")}（点开看清单）
              </p>
            )}
            {sel && expanded && (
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
