import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { placeBubble, type TourRect } from "../core/tour";
import { loadPrefs, updatePrefs } from "../core/prefs";
import { useApp } from "../store";
import { useBackHandler } from "./useBackHandler";

/**
 * 新手引导气泡（coach marks）：遮罩镂空圈出目标（box-shadow 大扩散法），
 * 朱砂虚线圈 + 手账纸气泡 + 小箭头指向目标，下一步/上一步/跳过。
 * 目标不存在或不可见（如简洁模式藏起的励志语）自动跳步。
 */

export interface TourStep {
  selector: string;
  title: string;
  text: string;
}

const PAD = 6;

function visibleRect(selector: string): TourRect | null {
  const el = document.querySelector(selector);
  if (!el) return null;
  const r = el.getBoundingClientRect();
  if (r.width < 4 || r.height < 4) return null;
  return { left: r.left, top: r.top, width: r.width, height: r.height };
}

function noMotion(): boolean {
  return loadPrefs().simpleMode
    || window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

export function Tour({ steps, open, onClose }: {
  steps: TourStep[];
  open: boolean;
  onClose: () => void;
}) {
  const [idx, setIdx] = useState(0);
  const [rect, setRect] = useState<TourRect | null>(null);
  const [bubbleH, setBubbleH] = useState(150);
  const bubbleRef = useRef<HTMLDivElement>(null);
  const idxRef = useRef(0);
  idxRef.current = idx;

  const measure = useCallback(() => {
    const step = steps[idxRef.current];
    if (!step) return;
    setRect(visibleRect(step.selector));
  }, [steps]);

  /** 从 from 起向 dir 找第一个目标可见的步骤；没有返回 -1。 */
  const findStep = useCallback((from: number, dir: 1 | -1): number => {
    for (let i = from; i >= 0 && i < steps.length; i += dir) {
      if (visibleRect(steps[i].selector)) return i;
    }
    return -1;
  }, [steps]);

  const goto = useCallback((target: number, dir: 1 | -1) => {
    const found = findStep(target, dir);
    if (found < 0) { onClose(); return; }
    setIdx(found);
  }, [findStep, onClose]);

  // 打开时从第一步开始（跳过不可见目标）
  useEffect(() => {
    if (!open) return;
    const first = findStep(0, 1);
    if (first < 0) { onClose(); return; }
    setIdx(first);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- 只在打开瞬间定位第一步，findStep/onClose 变化不重定位
  }, [open]);

  // 步骤变化：滚到目标附近再量位置（滚动动画期间延迟复量）
  useEffect(() => {
    if (!open) return;
    const el = document.querySelector(steps[idx]?.selector ?? "");
    el?.scrollIntoView({
      block: "center",
      behavior: noMotion() ? "auto" : "smooth",
    });
    measure();
    const t1 = window.setTimeout(measure, 120);
    const t2 = window.setTimeout(measure, 420);
    return () => { window.clearTimeout(t1); window.clearTimeout(t2); };
  }, [open, idx, steps, measure]);

  // resize / 任意滚动时重定位
  useEffect(() => {
    if (!open) return;
    window.addEventListener("resize", measure);
    window.addEventListener("scroll", measure, true);
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    document.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("resize", measure);
      window.removeEventListener("scroll", measure, true);
      document.removeEventListener("keydown", onKey);
    };
  }, [open, measure, onClose]);

  // 量气泡真实高度，定位随之修正
  useEffect(() => {
    const h = bubbleRef.current?.offsetHeight;
    if (h && Math.abs(h - bubbleH) > 2) setBubbleH(h);
  }, [open, idx, bubbleH]);

  if (!open || !rect) return null;
  const step = steps[idx];
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const bubbleW = Math.min(320, vw - 24);
  const pos = placeBubble(
    { left: rect.left - PAD, top: rect.top - PAD, width: rect.width + PAD * 2, height: rect.height + PAD * 2 },
    bubbleW, bubbleH, vw, vh,
  );
  const isLast = findStep(idx + 1, 1) < 0;
  const isFirst = findStep(idx - 1, -1) < 0;

  return createPortal(
    <div className="tourwrap" role="dialog" aria-modal="true" aria-label="新手引导">
      <div
        className="tourspot"
        style={{
          left: rect.left - PAD,
          top: rect.top - PAD,
          width: rect.width + PAD * 2,
          height: rect.height + PAD * 2,
        }}
      />
      <div
        ref={bubbleRef}
        className={`tourbubble ${pos.placement}`}
        style={{ left: pos.left, top: pos.top, width: bubbleW }}
      >
        <span className="tourarrow" style={{ left: pos.arrowLeft }} aria-hidden="true" />
        <div className="tourhead">
          <strong className="serif">{step.title}</strong>
          <span className="mono tourcount">{idx + 1} / {steps.length}</span>
        </div>
        <p className="tourtext">{step.text}</p>
        <div className="tourfoot">
          <button className="tourbtn ghost" onClick={onClose}>跳过</button>
          <span className="tourdots" aria-hidden="true">
            {steps.map((_, i) => (
              <i key={i} className={i === idx ? "on" : ""} />
            ))}
          </span>
          {!isFirst && (
            <button className="tourbtn ghost" onClick={() => goto(idx - 1, -1)}>上一步</button>
          )}
          <button
            className="tourbtn main"
            autoFocus
            onClick={() => (isLast ? onClose() : goto(idx + 1, 1))}
          >
            {isLast ? "知道了" : "下一步"}
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}

/* ================= 首页引导 ================= */

export const HOME_TOUR_STEPS: TourStep[] = [
  { selector: '[data-tour="quote"]', title: "每日一句", text: "每天一句，陪你开练" },
  { selector: '[data-tour="calendar"]', title: "本周日历", text: "点开看整月，节日有祝福" },
  { selector: '[data-tour="start"]', title: "开始训练", text: "今天练什么点这里开始" },
  { selector: '[data-tour="weight"]', title: "体重", text: "点开看趋势" },
  { selector: '[data-tour="protein"]', title: "蛋白质", text: "今天吃够没，点开看明细" },
  { selector: '[data-tour="coach"]', title: "教练", text: "点这里看教练建议" },
  { selector: '[data-tour="plus"]', title: "快捷记录", text: "快捷记录：记体重、记一餐、开始训练、语音记动作都在这，底部还有数据分析和肌肉量统计" },
];

/** 设置·关于「新手引导」重看：派发此事件，HomeTour 监听后打开。 */
export const TOUR_RESTART_EVENT = "hajiling-tour-restart";

/**
 * 首页首次引导：向导走完、进首页、没看过引导时自动弹（等开屏动画过去）。
 * 看完/跳过都记 prefs.tourDone；设置里可重看。简洁模式照常弹、无动画。
 */
export function HomeTour() {
  const { page, showOnboarding } = useApp();
  const [open, setOpen] = useState(false);

  useEffect(() => {
    if (page !== "home" || showOnboarding || open) return;
    const prefs = loadPrefs();
    if (!prefs.onboarded || prefs.tourDone) return;
    const t = window.setTimeout(() => setOpen(true), 1500);
    return () => window.clearTimeout(t);
  }, [page, showOnboarding, open]);

  useEffect(() => {
    const onRestart = () => setOpen(true);
    window.addEventListener(TOUR_RESTART_EVENT, onRestart);
    return () => window.removeEventListener(TOUR_RESTART_EVENT, onRestart);
  }, []);

  const close = useCallback(() => {
    updatePrefs({ tourDone: true });
    setOpen(false);
  }, []);
  useBackHandler(open, () => { close(); return true; });

  return <Tour steps={HOME_TOUR_STEPS} open={open} onClose={close} />;
}
