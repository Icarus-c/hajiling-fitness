import { useMemo, useState } from "react";
import {
  doneCounts, muscleRows, plannedCounts, weekRange,
  type MuscleId, type MuscleRow,
} from "../core/muscle";
import { useApp } from "../store";

/** 组数/目标下限比例 → 朱砂深浅（无绿）。 */
function fillOf(ratio: number): string {
  const pct = Math.round(ratio * 92);
  return `color-mix(in srgb, var(--red) ${pct}%, var(--dim-bg))`;
}

/**
 * 正/反人体图：自绘几何区块（椭圆/圆角矩形/简单路径拼人体轮廓），
 * 每块对应一个肌群，按本周组数比例朱砂着色。左右对称用镜像 transform。
 */
function BodyFigure({ side, rows }: { side: "front" | "back"; rows: MuscleRow[] }) {
  const ratio = (id: MuscleId) => rows.find((r) => r.def.id === id)?.ratio ?? 0;
  const f = (id: MuscleId) => ({ fill: fillOf(ratio(id)) });
  // 左右成对区块：画左侧，镜像出右侧
  const pair = (node: React.ReactNode, key: string) => (
    <g key={key}>
      {node}
      <g transform="translate(120,0) scale(-1,1)">{node}</g>
    </g>
  );
  return (
    <svg className="musclebody" viewBox="0 0 120 238" role="img"
      aria-label={side === "front" ? "正面肌肉图" : "背面肌肉图"}>
      {/* 头颈与躯干底形 */}
      <circle cx="60" cy="17" r="11" className="musclebase" />
      <rect x="55" y="26" width="10" height="9" rx="3" className="musclebase" />
      <path d="M42 36 Q60 30 78 36 L76 96 Q60 104 44 96 Z" className="musclebase" />
      {side === "front" ? (
        <>
          {pair(<ellipse cx="39" cy="45" rx="10" ry="8" style={f("frontDelt")} />, "fd")}
          {pair(<path d="M59 40 L45 42 Q41 55 48 61 L59 60 Z" style={f("chest")} />, "ch")}
          {pair(<rect x="27" y="52" width="11" height="27" rx="5.5" transform="rotate(6 32 65)" style={f("biceps")} />, "bi")}
          {pair(<rect x="24" y="81" width="10" height="27" rx="5" transform="rotate(4 29 94)" style={f("forearms")} />, "fa")}
          <rect x="50" y="63" width="20" height="34" rx="5" style={f("abs")} />
          <path d="M60 65 V95 M51 74 H69 M51 84 H69" className="muscleline" />
          {pair(<path d="M46 100 L58 100 L57 148 Q51 152 46 146 Z" style={f("quads")} />, "qu")}
          {pair(<path d="M47 154 L56 154 L55 196 Q51 200 47 194 Z" style={f("calves")} />, "ca")}
          {pair(<ellipse cx="51" cy="208" rx="6" ry="4" className="musclebase" />, "ft")}
        </>
      ) : (
        <>
          {pair(<ellipse cx="39" cy="45" rx="10" ry="8" style={f("rearDelt")} />, "rd")}
          <path d="M60 34 L46 40 L52 58 L60 52 L68 58 L74 40 Z" style={f("traps")} />
          {pair(<path d="M45 52 Q42 78 52 92 L59 88 L59 56 Z" style={f("back")} />, "bk")}
          {pair(<rect x="27" y="52" width="11" height="27" rx="5.5" transform="rotate(6 32 65)" style={f("triceps")} />, "tr")}
          {pair(<rect x="24" y="81" width="10" height="27" rx="5" transform="rotate(4 29 94)" style={f("forearms")} />, "fa")}
          {pair(<ellipse cx="52" cy="102" rx="9" ry="10" style={f("glutes")} />, "gl")}
          {pair(<path d="M46 114 L58 114 L57 148 Q51 152 46 146 Z" style={f("hamstrings")} />, "ha")}
          {pair(<path d="M47 154 L56 154 L55 196 Q51 200 47 194 Z" style={f("calves")} />, "ca")}
          {pair(<ellipse cx="51" cy="208" rx="6" ry="4" className="musclebase" />, "ft")}
        </>
      )}
    </svg>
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

export function MusclePage() {
  const { state, go } = useApp();
  const [week, setWeek] = useState<"this" | "last">("this");
  const [mode, setMode] = useState<"done" | "planned">("done");
  const [expanded, setExpanded] = useState(false);

  const range = useMemo(() => weekRange(week === "this" ? 0 : -1), [week]);
  const rows = useMemo(
    () => muscleRows(mode === "done" ? doneCounts(state.sessions, range) : plannedCounts(state.routines)),
    [state.sessions, state.routines, range, mode],
  );
  const totalSets = rows.reduce((a, r) => a + r.count, 0);
  const visible = expanded ? rows : rows.slice(0, SHOW_FIRST);
  const fmtDay = (s: string) => `${Number(s.slice(5, 7))}月${Number(s.slice(8, 10))}日`;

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
          {fmtDay(range.start)} 起的一周 · {mode === "done" ? "已完成" : "计划"}共 {totalSets} 组
        </p>
        <div className="musclefigures">
          <figure>
            <BodyFigure side="front" rows={rows} />
            <figcaption>正面</figcaption>
          </figure>
          <figure>
            <BodyFigure side="back" rows={rows} />
            <figcaption>背面</figcaption>
          </figure>
        </div>
        <div className="musclelegend" aria-hidden="true">
          <span>更少</span>
          {[0, 0.25, 0.5, 0.75, 1].map((r) => (
            <i key={r} style={{ background: fillOf(r) }} />
          ))}
          <span>更多</span>
        </div>
        {state.sessions.length === 0 && mode === "done" && (
          <p className="muted muscleempty">
            完成第一次训练，你的肌肉量图就会出现在这里。
            <button className="btn small musclego" onClick={() => go("train")}>去训练</button>
          </p>
        )}
      </div>

      <div className="card">
        <h3 className="serif">每肌群组数</h3>
        <ul className="musclelist">
          {visible.map(({ def, count }) => {
            const scale = def.target ? def.target[1] * 1.25 : Math.max(count, 1);
            return (
              <li key={def.id}>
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
    </>
  );
}
