import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { front, back } from "muscle-map";
import { MuscleMap } from "muscle-map/react";
import {
  MUSCLE_BY_ID, doneContributions, doneCounts, muscleDetail,
  muscleRecovery, muscleRows, plannedContributions, plannedCounts, weakMuscles,
  weekComparison, weekRange, type MuscleCounts, type MuscleId,
} from "../core/muscle";
import {
  MUSCLE_MAP_PALETTES, muscleIdOfRegion, muscleMapHighlight,
  type MuscleMapPalette,
} from "../core/muscleMap";
import { currentResolvedTheme, subscribeTheme } from "../core/theme";
import { useApp } from "../store";

const HEAT_TITLES = ["未练", "低于目标下限 40%", "目标下限的 40–69%", "目标下限的 70–99%", "已达目标下限"];

/**
 * 正/背人体肌群图：底图换 muscle-map 组件（真实解剖区域），
 * 着色仍按组数占目标下限的五档朱砂色阶（core/muscleMap.ts 映射表），
 * 点区域选中对应肌群看详情；同一份 highlight 给正/背两图，
 * 库按各视图实际存在的区域过滤（背面肌群在正面不亮）。
 */
function BodyFigure({ side, counts, highlight, palette, selected, onSelect }: {
  side: "front" | "back";
  counts: MuscleCounts;
  highlight: Record<string, number>;
  palette: MuscleMapPalette;
  selected: MuscleId;
  onSelect: (id: MuscleId) => void;
}) {
  const wrapRef = useRef<HTMLDivElement>(null);

  // 库把每个区域都做成按钮（含头/手/脚/颈等未映射区域）且 aria-label
  // 是英文区域名；这里在渲染后修正：未映射区域摘掉按钮语义与
  // data-muscle（同时退出库的方向键巡航）、不响应点按，已映射区域
  // 换中文标签（肌群名+组数）并给选中肌群描边高亮。
  // 库版本已精确锁定 1.2.2，data-muscle 是其渲染契约。
  useLayoutEffect(() => {
    const root = wrapRef.current;
    if (!root) return;
    root.querySelectorAll<SVGPathElement>("[data-muscle]").forEach((path) => {
      const id = muscleIdOfRegion(path.dataset.muscle ?? "");
      if (!id) {
        path.removeAttribute("data-muscle");
        path.removeAttribute("role");
        path.removeAttribute("tabindex");
        path.removeAttribute("aria-label");
        path.style.pointerEvents = "none";
        path.style.cursor = "default";
        return;
      }
      path.setAttribute(
        "aria-label",
        `${MUSCLE_BY_ID[id].name} ${counts[id]} 组，查看详情`,
      );
      path.setAttribute("aria-pressed", String(selected === id));
      if (selected === id) {
        path.style.stroke = palette.selected;
        path.style.strokeWidth = "5.5";
        path.style.filter = "drop-shadow(0 0 7px rgb(217 72 31 / .55))";
      } else {
        path.style.stroke = "";
        path.style.strokeWidth = "";
        path.style.filter = "";
      }
    });
  });

  return (
    <div ref={wrapRef} className="mdmapwrap">
      <MuscleMap
        map={side === "front" ? front : back}
        highlight={highlight}
        colors={palette.colors}
        base={palette.base}
        body={palette.body}
        line={palette.line}
        lineWidth={2.4}
        className="musclebody"
        label={side === "front" ? "正面肌肉图，点肌群看详情" : "背面肌肉图，点肌群看详情"}
        onSelect={(shape) => {
          const id = muscleIdOfRegion(shape.id);
          if (id) onSelect(id);
        }}
      />
    </div>
  );
}

function Seg<T extends string>({ value, options, onChange }: {
  value: T; options: [T, string][]; onChange: (v: T) => void;
}) {
  const idx = options.findIndex(([v]) => v === value);
  return (
    <div className="glassseg muscleseg" role="tablist">
      <span className="glassseg-lens" style={{ transform: `translateX(${idx * 100}%)` }} />
      {options.map(([v, label]) => (
        <button key={v} role="tab" aria-selected={v === value}
          className={v === value ? "on" : ""} onClick={() => onChange(v)}>
          {label}
        </button>
      ))}
    </div>
  );
}

const SHOW_FIRST = 5;
const STATUS_TEXT = {
  below: "未达下限",
  in: "在目标范围内",
  above: "超过上限",
  none: "无目标",
} as const;

export function MusclePage() {
  const { state, go } = useApp();
  const [week, setWeek] = useState<"this" | "last">("this");
  const [mode, setMode] = useState<"done" | "planned">("done");
  const [expanded, setExpanded] = useState(false);
  const [selected, setSelected] = useState<MuscleId>("chest");
  // 底图颜色是具体 hex（SVG 属性不吃 var()），按明暗主题切换配色
  const [theme, setTheme] = useState(currentResolvedTheme);
  useEffect(() => subscribeTheme((r) => setTheme(r)), []);
  const palette = MUSCLE_MAP_PALETTES[theme];

  const thisRange = useMemo(() => weekRange(0), []);
  const lastRange = useMemo(() => weekRange(-1), []);
  const range = week === "this" ? thisRange : lastRange;
  const thisDone = useMemo(() => doneCounts(state.sessions, thisRange), [state.sessions, thisRange]);
  const lastDone = useMemo(() => doneCounts(state.sessions, lastRange), [state.sessions, lastRange]);
  const planned = useMemo(() => plannedCounts(state.routines), [state.routines]);
  const counts = mode === "planned" ? planned : week === "this" ? thisDone : lastDone;
  const highlight = useMemo(() => muscleMapHighlight(counts), [counts]);

  const rows = useMemo(() => muscleRows(counts), [counts]);
  const totalSets = rows.reduce((a, r) => a + r.count, 0);
  const visible = expanded ? rows : rows.slice(0, SHOW_FIRST);
  const fmtDay = (s: string) => `${Number(s.slice(5, 7))}月${Number(s.slice(8, 10))}日`;

  const detail = muscleDetail(selected, counts[selected], thisDone[selected], lastDone[selected]);
  const contribs = useMemo(
    () => (mode === "planned"
      ? plannedContributions(state.routines, selected)
      : doneContributions(state.sessions, range, selected)),
    [mode, state.routines, state.sessions, range, selected],
  );
  const maxContrib = Math.max(1, ...contribs.map((c) => c.sets));
  const comparison = useMemo(() => weekComparison(thisDone, lastDone), [thisDone, lastDone]);
  const maxDelta = Math.max(1, ...comparison.map((c) => Math.abs(c.delta)));
  const weak = useMemo(() => weakMuscles(counts), [counts]);
  const recovery = useMemo(() => muscleRecovery(state.sessions), [state.sessions]);
  const selRecovery = recovery.find((r) => r.def.id === selected);

  const countLabel = mode === "planned" ? "计划每周" : week === "this" ? "本周已完成" : "上周已完成";
  const deltaText = detail.delta > 0 ? `+${detail.delta}` : detail.delta < 0 ? `${detail.delta}` : "持平";

  const select = (id: MuscleId) => {
    setSelected(id);
    if (rows.findIndex((r) => r.def.id === id) >= SHOW_FIRST) setExpanded(true);
  };

  return (
    <>
      <div className="card">
        <div className="musclecontrols">
          <Seg value={mode} onChange={setMode}
            options={[["done", "已完成"], ["planned", "已计划"]]} />
          <Seg value={week} onChange={setWeek}
            options={[["last", "上周"], ["this", "本周"]]} />
        </div>
        <p className="muted muscleweek">
          {mode === "planned"
            ? `计划为每周总量，不分周 · 共 ${totalSets} 组`
            : `${fmtDay(range.start)} 起的一周 · 已完成共 ${totalSets} 组`}
        </p>
        <div className="musclefigures">
          <figure>
            <BodyFigure side="front" counts={counts} highlight={highlight} palette={palette}
              selected={selected} onSelect={select} />
            <figcaption>正面</figcaption>
          </figure>
          <figure>
            <BodyFigure side="back" counts={counts} highlight={highlight} palette={palette}
              selected={selected} onSelect={select} />
            <figcaption>背面</figcaption>
          </figure>
        </div>
        <div className="musclelegend">
          <span>未练</span>
          {palette.colors.map((color, level) => (
            <i key={level} title={HEAT_TITLES[level]} style={{ background: color }} />
          ))}
          <span>达下限</span>
        </div>
        <p className="muted mdhint">点图上的肌群（或下方列表）看该肌群详情；颜色越深，离目标下限越近。</p>
        {state.sessions.length === 0 && mode === "done" && (
          <p className="muted muscleempty">
            完成第一次训练，你的肌肉量图就会出现在这里。
            <button className="btn small musclego" onClick={() => go("train")}>去训练</button>
          </p>
        )}
      </div>

      <div className="card mdetail" aria-live="polite">
        <div className="mddetailhead">
          <h3 className="serif">{detail.def.name}</h3>
          <span className="mdstatus">{STATUS_TEXT[detail.status]}</span>
        </div>
        <div className="mdstats">
          <div className="mdstat">
            <span>{countLabel}</span>
            <b className="mono">{detail.count} 组</b>
          </div>
          <div className="mdstat">
            <span>每周目标</span>
            <b className="mono">
              {detail.def.target ? `${detail.def.target[0]}–${detail.def.target[1]} 组` : "—"}
            </b>
          </div>
          <div className="mdstat">
            <span>离目标下限</span>
            <b className="mono">
              {!detail.def.target ? "—" : detail.gap > 0 ? `还差 ${detail.gap} 组` : "已达下限"}
            </b>
          </div>
          <div className="mdstat">
            <span>恢复状态</span>
            <b className="mono">
              {selRecovery
                ? selRecovery.daysSince === null
                  ? selRecovery.label
                  : `${selRecovery.label} · ${selRecovery.daysSince === 0 ? "今天练过" : `${selRecovery.daysSince} 天前练过`}`
                : "—"}
            </b>
          </div>
          <div className="mdstat">
            <span>本周 vs 上周（已完成）</span>
            <b className="mono">{detail.thisWeek} / {detail.lastWeek} 组（{deltaText}）</b>
          </div>
        </div>
        <h4 className="mdcontribtitle">
          贡献动作排行
          <span className="muted">
            {mode === "planned" ? "（来自训练计划）" : `（来自${week === "this" ? "本周" : "上周"}训练记录）`}
          </span>
        </h4>
        {contribs.length === 0 ? (
          <p className="muted">
            {mode === "planned"
              ? "计划里还没有练到这个肌群的动作。"
              : "这段时间还没有练到这个肌群的记录。"}
          </p>
        ) : (
          <ul className="mdcontrib">
            {contribs.map((c) => (
              <li key={c.name} className="mdcontribrow">
                <span className="mdcontribname">{c.name}</span>
                <span className="mdcontribbar">
                  <i style={{ width: `${(c.sets / maxContrib) * 100}%` }} />
                </span>
                <span className="mdcontribsets mono">{c.sets} 组</span>
              </li>
            ))}
          </ul>
        )}
      </div>

      <div className="card">
        <h3 className="serif">每肌群组数</h3>
        <ul className="musclelist">
          {visible.map(({ def, count }) => {
            const scale = def.target ? def.target[1] * 1.25 : Math.max(count, 1);
            const gap = def.target ? Math.max(0, def.target[0] - count) : 0;
            return (
              <li key={def.id}>
                <button
                  className={`mdrowbtn${selected === def.id ? " mdselected" : ""}`}
                  aria-pressed={selected === def.id}
                  onClick={() => select(def.id)}
                >
                  <span className="musclename">{def.name}</span>
                  <span className="musclebar">
                    {def.target && (
                      <i className="muscleband" style={{
                        left: `${(def.target[0] / scale) * 100}%`,
                        width: `${((def.target[1] - def.target[0]) / scale) * 100}%`,
                      }} />
                    )}
                    <i className="musclemark" style={{
                      left: `${Math.min(100, (count / scale) * 100)}%`,
                    }} />
                  </span>
                  <span className="musclecount mono">
                    {count}{def.target ? ` / ${def.target[0]}-${def.target[1]}` : " 组"}
                  </span>
                  {def.target && (
                    <span className={`mdgap${gap === 0 ? " mdgapok" : ""}`}>
                      {gap > 0 ? `差 ${gap}` : "达标"}
                    </span>
                  )}
                </button>
              </li>
            );
          })}
        </ul>
        {rows.length > SHOW_FIRST && (
          <button className="musclemore" onClick={() => setExpanded(!expanded)}>
            {expanded ? "收起 ⌃" : "显示更多 ⌄"}
          </button>
        )}
        <p className="muted musclelegend2">
          <i className="musclebandkey" /> 目标范围
          <i className="musclemarkkey" /> {mode === "done" ? "已完成" : "已计划"}
          · 目标为通用增肌周组数建议，仅作参考
        </p>
      </div>

      <div className="card">
        <h3 className="serif">本周 vs 上周</h3>
        <p className="muted">已完成组数对比，涨得最多的排前面；条向右为本周更多，向左为更少。</p>
        <div className="mdcomphead" aria-hidden="true">
          <span>肌群</span><span>上周</span><span /><span>本周</span><span>差值</span>
        </div>
        <ul className="mdcompare">
          {comparison.map(({ def, thisWeek, lastWeek, delta }) => {
            const w = (Math.abs(delta) / maxDelta) * 50;
            return (
              <li key={def.id}>
                <button
                  className={`mdcomprow${selected === def.id ? " mdselected" : ""}`}
                  aria-pressed={selected === def.id}
                  onClick={() => select(def.id)}
                >
                  <span className="mdcompname">{def.name}</span>
                  <span className="mdcompnum mono">{lastWeek}</span>
                  <span className="mdcompbar">
                    {delta !== 0 && (
                      <i
                        className={`mdcompfill ${delta > 0 ? "mdpos" : "mdneg"}`}
                        style={{
                          left: `${delta > 0 ? 50 : 50 - w}%`,
                          width: `${w}%`,
                        }}
                      />
                    )}
                  </span>
                  <span className="mdcompnum mono">{thisWeek}</span>
                  <span className={`mdcompdelta mono${delta > 0 ? " mdpos" : delta < 0 ? " mdneg" : ""}`}>
                    {delta > 0 ? `+${delta}` : delta}
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      </div>

      <div className="card">
        <h3 className="serif">恢复状态</h3>
        <p className="muted">按上次练到的日子估算：今昨练过先歇，2–4 天可再练，5 天以上久未练。酸痛明显就再多歇一天。</p>
        <ul className="mdweak">
          {recovery.filter((r) => r.daysSince !== null).map((r) => (
            <li key={r.def.id}>
              <button
                className={`mdweakrow${selected === r.def.id ? " mdselected" : ""}`}
                aria-pressed={selected === r.def.id}
                onClick={() => select(r.def.id)}
              >
                <span className="mdweakname">{r.def.name}</span>
                <span className="mdweakgap mono">
                  {r.label} · {r.daysSince === 0 ? "今天" : `${r.daysSince} 天前`} · 上次 {r.lastSets} 组
                </span>
                <span className="mdweaksug mdweakdate mono">{r.lastDate}</span>
              </button>
            </li>
          ))}
        </ul>
        {recovery.every((r) => r.daysSince === null) && (
          <p className="muted">还没练过，第一次训练后这里会显示各肌群恢复情况。</p>
        )}
      </div>

      <div className="card">
        <h3 className="serif">弱项提示</h3>
        <p className="muted">
          {mode === "planned"
            ? "计划里低于目标下限的肌群，按缺口从大到小排。"
            : week === "this"
              ? "本周低于目标下限的肌群，按缺口从大到小排；本周还没过完，差额会随训练减少。"
              : "上周低于目标下限的肌群，按缺口从大到小排。"}
        </p>
        {weak.length === 0 ? (
          <p className="mdweakok">全部肌群都达到目标下限，练得很均衡。</p>
        ) : (
          <ul className="mdweak">
            {weak.map(({ def, count, gap, suggestion }) => (
              <li key={def.id}>
                <button
                  className={`mdweakrow${selected === def.id ? " mdselected" : ""}`}
                  aria-pressed={selected === def.id}
                  onClick={() => select(def.id)}
                >
                  <span className="mdweakname">{def.name}</span>
                  <span className="mdweakgap mono">
                    还差 {gap} 组（{count}/{def.target?.[0]}）
                  </span>
                  <span className="mdweaksug">{suggestion}</span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </>
  );
}
