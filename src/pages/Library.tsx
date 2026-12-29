import {
  lazy, Suspense, useEffect, useLayoutEffect, useMemo, useRef, useState,
} from "react";
import { front, back } from "muscle-map";
import { MuscleMap as MuscleMapView } from "muscle-map/react";
import {
  catalogByName, catalogToExerciseDef,
  equipmentSetupTips, exerciseHistorySummary, filterCatalog,
  LEVEL_ORDER, PATTERN_LABELS, relatedExercises, type CatalogExercise,
} from "../core/exercises";
import { openBilibiliSearch } from "../native/external";
import { ExerciseFigure } from "../components/ExerciseFigure";
import { MUSCLES, MUSCLE_BY_ID, type MuscleId } from "../core/muscle";
import { WEEK } from "../core/seed";
import {
  MUSCLE_MAP_PALETTES, muscleMapHighlightSingle,
} from "../core/muscleMap";
import { currentResolvedTheme, subscribeTheme } from "../core/theme";
import type { Session } from "../core/types";
import { useApp } from "../store";
import { useBackHandler } from "../components/useBackHandler";
import { exercise3DOf, isBuiltin3D } from "../core/exercise3d";

// 3D 演示懒加载：three 只在点开时进包，不拖慢动作库首屏。
const Exercise3D = lazy(() =>
  import("../components/Exercise3D").then((m) => ({ default: m.Exercise3D })));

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

/**
 * 肌群小图：与肌肉量页同一套 muscle-map 正/背底图，
 * 当前动作主肌群满档朱砂高亮、其余底色（core/muscleMap.ts 映射表）。
 * 纯展示不可点：渲染后摘掉库给区域加的按钮语义。
 */
function MuscleMiniMap({ muscle }: { muscle: MuscleId }) {
  const [theme, setTheme] = useState(currentResolvedTheme);
  useEffect(() => subscribeTheme((r) => setTheme(r)), []);
  const palette = MUSCLE_MAP_PALETTES[theme];
  const highlight = useMemo(() => muscleMapHighlightSingle(muscle), [muscle]);
  const wrapRef = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    wrapRef.current?.querySelectorAll<SVGPathElement>("[data-muscle]").forEach((path) => {
      path.removeAttribute("data-muscle");
      path.removeAttribute("role");
      path.removeAttribute("tabindex");
      path.removeAttribute("aria-label");
      path.style.pointerEvents = "none";
      path.style.cursor = "default";
    });
  });
  const figure = (side: "front" | "back") => (
    <figure className="libmuscle-fig">
      <MuscleMapView
        map={side === "front" ? front : back}
        highlight={highlight}
        colors={palette.colors}
        base={palette.base}
        body={palette.body}
        line={palette.line}
        lineWidth={3}
        className="musclebody"
        label={`${side === "front" ? "正面" : "背面"}人体图，高亮${MUSCLE_BY_ID[muscle].name}`}
      />
      <figcaption className="libmuscle-cap">{side === "front" ? "正面" : "背面"}</figcaption>
    </figure>
  );
  return (
    <div className="libmuscle" ref={wrapRef}>
      <div className="libmuscle-figs">
        {figure("front")}
        {figure("back")}
      </div>
      <p className="libmuscle-cap">
        主肌群 · <b className="libmuscle-name">{MUSCLE_BY_ID[muscle].name}</b>
      </p>
    </div>
  );
}

/** 详情小节标题：朱砂印章字 + 宋体标题，zine 纸感。 */
function SectionHead({ seal, title }: { seal: string; title: string }) {
  return (
    <h4 className="libsec-head">
      <span className="libsec-seal">{seal}</span>
      <span className="serif">{title}</span>
    </h4>
  );
}

function RelatedRow({ label, items, emptyText, onJump }: {
  label: string;
  items: CatalogExercise[];
  emptyText: string;
  onJump: (name: string) => void;
}) {
  return (
    <div className="librel-row">
      <span className="librel-label">{label}</span>
      {items.length ? (
        <span className="chiprow librel-chips">
          {items.map((x) => (
            <button key={x.name} className="chip" onClick={() => onJump(x.name)}>
              {x.name}
              <small className="librel-level">{x.level}</small>
            </button>
          ))}
        </span>
      ) : (
        <span className="librel-empty">{emptyText}</span>
      )}
    </div>
  );
}

/** 个人历史迷你曲线：按日期的最大重量折线（单点也画点）。 */
function MiniCurve({ points, name }: {
  points: { date: string; maxWeight: number }[];
  name: string;
}) {
  const W = 320, H = 96, padL = 30, padR = 12, padT = 16, padB = 20;
  const vals = points.map((p) => p.maxWeight);
  const min = Math.min(...vals), max = Math.max(...vals);
  const span = Math.max(2.5, max - min);
  const lo = min - span * 0.2, hi = max + span * 0.2;
  const x = (i: number) => (points.length === 1
    ? W / 2
    : padL + ((W - padL - padR) * i) / (points.length - 1));
  const y = (v: number) => padT + ((H - padT - padB) * (hi - v)) / (hi - lo);
  const line = points.map((p, i) => `${x(i)},${y(p.maxWeight)}`).join(" ");
  return (
    <svg className="libcurve" viewBox={`0 0 ${W} ${H}`} role="img"
      aria-label={`${name}最大重量进步曲线`}>
      <line x1={padL} y1={H - padB} x2={W - padR} y2={H - padB} className="libcurve-axis" />
      {points.length > 1 && <polyline points={line} className="libcurve-line" />}
      {points.map((p, i) => (
        <circle key={p.date} cx={x(i)} cy={y(p.maxWeight)} r={3.4} className="libcurve-dot" />
      ))}
      <text x={x(points.length - 1)} y={y(max) - 7} textAnchor="middle" className="libcurve-lab">
        {max}kg
      </text>
      <text x={x(0)} y={H - 5} textAnchor="middle" className="libcurve-lab">
        {points[0].date.slice(5)}
      </text>
      {points.length > 1 && (
        <text x={x(points.length - 1)} y={H - 5} textAnchor="middle" className="libcurve-lab">
          {points[points.length - 1].date.slice(5)}
        </text>
      )}
    </svg>
  );
}

function HistoryBlock({ exercise, sessions }: {
  exercise: CatalogExercise;
  sessions: Session[];
}) {
  const h = useMemo(
    () => exerciseHistorySummary(sessions, exercise.name),
    [sessions, exercise.name],
  );
  if (!h.sessions) {
    return (
      <p className="libempty">
        还没练过这个动作。加入计划练一次，这里就会有你的场次、PR 和进步曲线。
      </p>
    );
  }
  const fmtDate = (d: string | null) => (d ? d.slice(5).replace("-", "/") : "—");
  const lastText = h.lastSets
    .map((s) => (s.weight > 0 ? `${s.weight}kg×${s.reps}` : `自重×${s.reps}`))
    .join(" · ");
  const stats: [string, string, string][] = [
    ["练过场次", `${h.sessions}`, `共 ${h.totalSets} 组正式组`],
    ["最大重量 PR", h.maxWeight > 0 ? `${h.maxWeight}kg` : "自重",
      h.maxWeightDate ? `${fmtDate(h.maxWeightDate)} 达成` : "徒手动作看次数"],
    ["估算 1RM", h.bestE1RM > 0 ? `${h.bestE1RM}kg` : "—",
      h.bestE1RMDate ? `${fmtDate(h.bestE1RMDate)} 最佳` : "有负重记录后估算"],
    ["最近一次", fmtDate(h.lastDate), lastText],
  ];
  return (
    <div className="libhist">
      <div className="libhist-grid">
        {stats.map(([lab, num, sub]) => (
          <div key={lab} className="libhist-stat">
            <span className="libhist-lab">{lab}</span>
            <span className="libhist-num serif">{num}</span>
            <span className="libhist-sub">{sub}</span>
          </div>
        ))}
      </div>
      {h.maxWeight > 0 ? (
        <MiniCurve points={h.points} name={exercise.name} />
      ) : (
        <p className="libhist-note">徒手动作没有重量曲线，看最近记录的次数往上走就是进步。</p>
      )}
    </div>
  );
}

function ExerciseDetail({ exercise: e, sessions, onJump, onAdd }: {
  exercise: CatalogExercise;
  sessions: Session[];
  onJump: (name: string) => void;
  onAdd: () => void;
}) {
  const related = useMemo(() => relatedExercises(e), [e]);
  const entry3d = exercise3DOf(e.name);
  const [show3d, setShow3d] = useState(false);
  const tips = useMemo(() => equipmentSetupTips(e), [e]);
  const unit = e.name.includes("平板") ? "秒" : e.name.includes("农夫行走") ? "米" : "次";
  const dots = "●".repeat(LEVEL_ORDER[e.level] + 1) + "○".repeat(2 - LEVEL_ORDER[e.level]);
  const meta: [string, string][] = [
    ["建议组次", `${e.sets} 组 × ${e.repsMin}–${e.repsMax} ${unit}`],
    ["起始重量", e.startWeight > 0 ? `约 ${e.startWeight}kg` : "徒手 / 自重"],
    ["器械", e.equipment],
    ["难度", `${e.level} ${dots}`],
  ];
  return (
    <div className="libdetail">
      <div className="libdetail-hero">
        <MuscleMiniMap muscle={e.muscle} />
        <div className="libfig">
          <ExerciseFigure pattern={e.pattern} label={e.name} />
          <p className="libfigcap">动作演示 · {PATTERN_LABELS[e.pattern]}</p>
        </div>
      </div>
      <div className="libmeta">
        {meta.map(([lab, val]) => (
          <div key={lab} className="libmeta-item">
            <span className="libmeta-lab">{lab}</span>
            <span className="libmeta-val">{val}</span>
          </div>
        ))}
      </div>

      <section className="libsec">
        <SectionHead seal="要" title="要点" />
        <p>{e.cue}</p>
        <SectionHead seal="错" title="常见错误" />
        <p>{e.mistake}</p>
      </section>

      {entry3d && (
        <section className="libsec">
          <SectionHead seal="三" title="3D 演示" />
          {show3d ? (
            <Suspense fallback={<p className="libempty">加载 3D 播放器中…</p>}>
              <Exercise3D entry={entry3d} name={e.name} onClose={() => setShow3d(false)} />
            </Suspense>
          ) : (
            <button className="btn ghost ex3d-open" onClick={() => setShow3d(true)}>
              打开 3D 演示（可旋转 · 慢放 · 错误姿势对照）
              <small>
                {isBuiltin3D(entry3d)
                  ? "内置模型，离线可看"
                  : "首次打开下载约 60KB，之后缓存离线可看"}
                {!entry3d.exact && " · 近似演示"}
              </small>
            </button>
          )}
        </section>
      )}

      <section className="libsec">
        <SectionHead seal="调" title={`器械设置 · ${e.equipment}`} />
        <ul className="libtips">
          {tips.map((tip) => <li key={tip}>{tip}</li>)}
        </ul>
      </section>

      <section className="libsec">
        <SectionHead seal="换" title="替代 / 进阶 / 退阶" />
        <div className="librel">
          <RelatedRow label="替代" items={related.alternatives} onJump={onJump}
            emptyText="暂无标注替代，换同肌群动作即可。" />
          <RelatedRow label="进阶" items={related.harder} onJump={onJump}
            emptyText="已是挑战档：加负重、加暂停或放慢离心就是进阶。" />
          <RelatedRow label="退阶" items={related.easier} onJump={onJump}
            emptyText="已是入门档：减重、减幅度或扶墙借力先找感觉。" />
        </div>
      </section>

      <section className="libsec">
        <SectionHead seal="史" title="我的历史" />
        <HistoryBlock exercise={e} sessions={sessions} />
      </section>

      <div className="libbtns">
        <button
          className="btn ghost"
          onClick={() => void openBilibiliSearch(e.name)}
        >
          B站看教学视频 ↗
        </button>
        <button className="btn redbtn" onClick={onAdd}>
          加入计划
        </button>
      </div>
    </div>
  );
}

export function LibraryPage() {
  const { state, openSheet } = useApp();
  const [muscle, setMuscle] = useState<MuscleId | "all">("all");
  const [keyword, setKeyword] = useState("");
  const [openName, setOpenName] = useState<string | null>(null);
  const cardRefs = useRef(new Map<string, HTMLDivElement>());
  useBackHandler(openName !== null, () => { setOpenName(null); return true; });
  // 切到下一个动作（点卡片或详情里点替代/进阶/退阶）滚回该动作开头：
  // 详情是内嵌展开，不滚的话视口停在上一个动作尾部，看不到新动作标题。
  // 用 offsetTop 累加算文档坐标，不受入场动画 transform 影响；
  // 原生端顶部留状态栏高度，免得卡片头被状态栏压住。关闭时不滚。
  useEffect(() => {
    if (!openName) return;
    const el = cardRefs.current.get(openName);
    if (!el) return;
    let top = 0;
    let node: HTMLElement | null = el;
    while (node) { top += node.offsetTop; node = node.offsetParent as HTMLElement | null; }
    const offset = document.documentElement.classList.contains("native") ? 52 : 12;
    window.scrollTo({ top: Math.max(0, top - offset) });
  }, [openName]);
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
          共 {list.length} 个动作，点开看肌群图、要点、器械调法和你的历史。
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
          <div key={e.name} className="card libcard"
            ref={(el) => {
              if (el) cardRefs.current.set(e.name, el);
              else cardRefs.current.delete(e.name);
            }}>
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
              <ExerciseDetail
                exercise={e}
                sessions={state.sessions}
                onJump={jumpTo}
                onAdd={() => openSheet(<AddToPlanSheet exercise={e} />)}
              />
            )}
          </div>
        );
      })}
    </>
  );
}
