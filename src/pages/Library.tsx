import { useMemo, useState } from "react";
import {
  bilibiliSearchUrl, catalogByName, catalogToExerciseDef, filterCatalog,
  PATTERN_LABELS, type CatalogExercise,
} from "../core/exercises";
import { ExerciseFigure } from "../components/ExerciseFigure";
import { MUSCLES, MUSCLE_BY_ID, type MuscleId } from "../core/muscle";
import { WEEK } from "../core/seed";
import { useApp } from "../store";
import { useBackHandler } from "../components/useBackHandler";

function AddToPlanSheet({ exercise }: { exercise: CatalogExercise }) {
  const { state, applyRoutines, toast, closeSheet, go } = useApp();
  if (!state.routines.length) {
    return (
      <>
        <h2 className="serif">还没有训练计划</h2>
        <p className="muted">先去计划页选一套模板或导入计划，再回来加动作。</p>
        <button className="btn redbtn" onClick={() => { closeSheet(); go("plan"); }}>
          去选计划
        </button>
      </>
    );
  }
  const add = (routineId: string) => {
    const routines = structuredClone(state.routines);
    const r = routines.find((x) => x.id === routineId);
    if (!r) return;
    if (r.exercises.some((e) => e.name === exercise.name)) {
      toast(`「${exercise.name}」已经在 ${r.name} 里了`);
      return;
    }
    r.exercises.push(catalogToExerciseDef(exercise));
    applyRoutines(routines);
    closeSheet();
    toast(`已加入 ${r.name}：${exercise.name}`);
  };
  return (
    <>
      <div className="sheethead"><span className="kicker mono">加入计划 · ADD</span></div>
      <h2 className="serif" style={{ fontSize: 24 }}>{exercise.name} 加到哪一天？</h2>
      <p className="muted">
        默认 {exercise.sets} 组 × {exercise.repsMin}–{exercise.repsMax} 次，
        加入后开练时建议重量会自动算。
      </p>
      {state.routines.map((r) => (
        <button key={r.id} className="menuitem" onClick={() => add(r.id)}>
          <span>{r.name}<small>{WEEK[r.weekday]} · 现有 {r.exercises.length} 个动作</small></span>
          <span>＋</span>
        </button>
      ))}
    </>
  );
}

export function LibraryPage() {
  const { openSheet } = useApp();
  const [muscle, setMuscle] = useState<MuscleId | "all">("all");
  const [keyword, setKeyword] = useState("");
  const [openName, setOpenName] = useState<string | null>(null);
  useBackHandler(openName !== null, () => { setOpenName(null); return true; });
  const list = useMemo(
    () => filterCatalog(muscle, keyword, (id) => MUSCLE_BY_ID[id].name),
    [muscle, keyword],
  );

  const jumpTo = (name: string) => {
    const target = catalogByName(name);
    if (!target) return;
    setMuscle(target.muscle);
    setKeyword("");
    setOpenName(name);
  };

  return (
    <>
      <div className="card">
        <input
          type="search"
          placeholder="搜动作、器械或肌群，如：深蹲 / 绳索 / 背部"
          value={keyword}
          onChange={(e) => setKeyword(e.target.value)}
          aria-label="搜索动作"
        />
        <div className="chiprow libchips">
          <button
            className={`chip${muscle === "all" ? " on" : ""}`}
            onClick={() => setMuscle("all")}
          >
            全部
          </button>
          {MUSCLES.filter((m) => m.id !== "other").map((m) => (
            <button
              key={m.id}
              className={`chip${muscle === m.id ? " on" : ""}`}
              onClick={() => setMuscle(m.id)}
            >
              {m.name}
            </button>
          ))}
        </div>
        <p className="muted" style={{ marginBottom: 0 }}>
          共 {list.length} 个动作，点开看要点、常见错误和替代动作。
        </p>
      </div>
      {list.length === 0 && (
        <div className="card">
          <p className="muted">没找到这个动作，换个关键词或肌群试试。</p>
        </div>
      )}
      {list.map((e) => {
        const open = openName === e.name;
        return (
          <div key={e.name} className="card libcard">
            <button
              className="libhead"
              onClick={() => setOpenName(open ? null : e.name)}
              aria-expanded={open}
            >
              <span className="libhead-main">
                <span className="serif libname">{e.name}</span>
                <span className="libcue">{e.cue}</span>
              </span>
              <span className="libtags">
                <span className="tag">{MUSCLE_BY_ID[e.muscle].name}</span>
                <span className="tag ink">{e.equipment}</span>
                <span className="tag ink">{e.level}</span>
              </span>
            </button>
            {open && (
              <div className="libdetail">
                <div className="libfig">
                  <ExerciseFigure pattern={e.pattern} label={e.name} />
                  <p className="libfigcap">动作演示 · {PATTERN_LABELS[e.pattern]}</p>
                </div>
                <p><b>要点</b>　{e.cue}</p>
                <p><b>常见错误</b>　{e.mistake}</p>
                <p className="muted">
                  建议 {e.sets} 组 × {e.repsMin}–{e.repsMax} 次
                  {e.startWeight > 0 ? `，起始约 ${e.startWeight}kg` : "，徒手或自重"}
                </p>
                <div className="chiprow">
                  <span className="muted" style={{ alignSelf: "center" }}>替代：</span>
                  {e.alternatives.map((alt) => (
                    <button key={alt} className="chip" onClick={() => jumpTo(alt)}>
                      {alt}
                    </button>
                  ))}
                </div>
                <div className="libbtns">
                  <button
                    className="btn ghost"
                    onClick={() => window.open(
                      bilibiliSearchUrl(e.name), "_blank", "noopener,noreferrer",
                    )}
                  >
                    看教学视频 ↗
                  </button>
                  <button
                    className="btn redbtn"
                    onClick={() => openSheet(<AddToPlanSheet exercise={e} />)}
                  >
                    加入计划
                  </button>
                </div>
              </div>
            )}
          </div>
        );
      })}
    </>
  );
}
