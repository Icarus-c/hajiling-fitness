import { useEffect, useRef, useState } from "react";
import type { Routine } from "../core/types";
import { useApp } from "../store";
import { formatDuration } from "../core/time";
import { supersetLabel } from "../core/superset";

/** 数字计数动画（800ms ease-out，减动效时直接显示）。 */
export function CountUp({ value, decimals = 0 }: { value: number; decimals?: number }) {
  const [display, setDisplay] = useState(0);
  const raf = useRef(0);
  useEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      setDisplay(value);
      return;
    }
    const t0 = performance.now();
    const frame = (t: number) => {
      const k = Math.min(1, (t - t0) / 800);
      const e = 1 - Math.pow(1 - k, 3);
      setDisplay(value * e);
      if (k < 1) raf.current = requestAnimationFrame(frame);
    };
    raf.current = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(raf.current);
  }, [value]);
  return <span>{display.toFixed(decimals)}</span>;
}

export function LedgerExercises({ routine }: { routine: Routine }) {
  return (
    <ul className="ledger">
      {routine.exercises.map((e, i) => (
        <li key={`${e.exId}-${i}`}>
          <span className="no">{i + 1}</span>
          <span>{e.name}
            {supersetLabel(routine.exercises, i) && (
              <> <span className="tag">{supersetLabel(routine.exercises, i)}</span></>
            )}
          </span>
          <span className="dots" />
          <span className="val">{e.sets} 组 × {e.repsMin}–{e.repsMax} 次</span>
        </li>
      ))}
    </ul>
  );
}

export function RestTimer() {
  const { timer, timerPlus, timerSkip, timerPauseToggle, page } = useApp();
  // 训练页内有大号休息条，全局浮层只在其他页面显示，避免重复
  if (!timer || page === "train") return null;
  const left = timer.leftSec;
  return (
    <div id="timer" className="on">
      <div className="row between">
        <div>
          <div className="muted" style={{ color: "#cdbfa6" }}>{timer.paused ? "已暂停" : "休息中"}</div>
          <div className="t">
            {formatDuration(left)}
          </div>
        </div>
        <div className="row">
          <button
            className="btn small ghost"
            style={{ color: "#fff8ea", borderColor: "#fff8ea" }}
            onClick={timerPauseToggle}
          >{timer.paused ? "继续" : "暂停"}</button>
          <button
            className="btn small ghost"
            style={{ color: "#fff8ea", borderColor: "#fff8ea" }}
            onClick={timerPlus}
          >+15秒</button>
          <button className="btn small redbtn" onClick={timerSkip}>跳过</button>
        </div>
      </div>
    </div>
  );
}

export function Toast() {
  const { toastMsg } = useApp();
  if (!toastMsg) return null;
  return <div id="toast" style={{ display: "block" }}>{toastMsg}</div>;
}

export function SheetHost() {
  const { sheet, closeSheet } = useApp();
  if (!sheet) return null;
  return (
    <div
      className="sheetwrap on"
      onClick={(e) => { if (e.target === e.currentTarget) closeSheet(); }}
    >
      <div className="sheet">
        {sheet}
        <button className="closebtn sheetclose" onClick={closeSheet} aria-label="关闭">✕</button>
      </div>
    </div>
  );
}
