import { useEffect, useRef } from "react";
import { useApp, type Page } from "../store";
import { QuickLogSheet } from "./sheets";

const TABS: { page: Page; label: string }[] = [
  { page: "home", label: "首页" },
  { page: "plan", label: "计划" },
  { page: "train", label: "训练" },
  { page: "food", label: "饮食" },
];

/**
 * 液态玻璃底栏：玻璃透镜放大标签文字，弹簧滑动，只点不拖（定版）。
 * 透镜内是放大 1.18 倍的标签层，位移公式 translateX(-1.18*lensX) 保证对齐。
 */
export function GlassTabBar() {
  const { page, go, sheet, openSheet, closeSheet } = useApp();
  const navRef = useRef<HTMLElement>(null);
  const lensRef = useRef<HTMLDivElement>(null);
  const innerRef = useRef<HTMLDivElement>(null);
  const spanRefs = useRef<Record<string, HTMLSpanElement | null>>({});
  const btnRefs = useRef<Record<string, HTMLButtonElement | null>>({});
  const anim = useRef({
    x: null as number | null, w: 0, vel: 0, targetX: 0, targetW: 0,
    raf: 0, last: 0,
  });

  const applyLens = (scale: number, opacity: number) => {
    const lens = lensRef.current;
    const inner = innerRef.current;
    if (!lens || !inner) return;
    const a = anim.current;
    lens.style.width = `${a.w}px`;
    lens.style.transform = `translateX(${a.x ?? 0}px) scale(${scale})`;
    lens.style.opacity = String(opacity);
    inner.style.transformOrigin = `${a.w / 2}px 50%`;
    inner.style.transform = `translateX(${-1.18 * (a.x ?? 0)}px) scale(1.18)`;
  };

  const syncLabels = () => {
    const nav = navRef.current;
    const inner = innerRef.current;
    if (!nav || !inner) return;
    const navRect = nav.getBoundingClientRect();
    inner.style.width = `${navRect.width}px`;
    TABS.forEach(({ page: pg }) => {
      const btn = btnRefs.current[pg];
      const span = spanRefs.current[pg];
      if (!btn || !span) return;
      const br = btn.getBoundingClientRect();
      span.style.left = `${br.left - navRect.left + br.width / 2}px`;
    });
  };

  const moveLens = (pg: Page) => {
    const nav = navRef.current;
    const lens = lensRef.current;
    if (!nav || !lens) return;
    const btn = btnRefs.current[pg];
    if (!btn) {
      lens.style.opacity = "0"; // 非标签页（附录/教练）透镜收起
      return;
    }
    const navRect = nav.getBoundingClientRect();
    const btnRect = btn.getBoundingClientRect();
    const a = anim.current;
    a.targetW = btnRect.width + 34;
    a.targetX = btnRect.left - navRect.left + btnRect.width / 2 - a.targetW / 2;
    syncLabels();
    if (a.x === null) {
      a.x = a.targetX;
      a.w = a.targetW;
      applyLens(1, 1);
      return;
    }
    if (!a.raf) {
      a.last = performance.now();
      const frame = (t: number) => {
        const dt = Math.min(0.032, (t - a.last) / 1000 || 0.016);
        a.last = t;
        const stiffness = 220;
        const damping = 28;
        const force = (a.targetX - (a.x ?? 0)) * stiffness - a.vel * damping;
        a.vel += force * dt;
        a.x = (a.x ?? 0) + a.vel * dt;
        a.w += (a.targetW - a.w) * Math.min(1, dt * 14);
        const stretch = Math.min(0.14, Math.abs(a.vel) / 2400);
        applyLens(1 + stretch, Math.max(0.82, 1 - stretch * 0.9));
        if (Math.abs(a.targetX - (a.x ?? 0)) > 0.4 || Math.abs(a.vel) > 4) {
          a.raf = requestAnimationFrame(frame);
        } else {
          a.x = a.targetX;
          a.vel = 0;
          applyLens(1, 1);
          a.raf = 0;
        }
      };
      a.raf = requestAnimationFrame(frame);
    }
  };

  useEffect(() => {
    moveLens(page);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- moveLens 读 ref 内的最新几何，只随 page 变化触发
  }, [page]);

  useEffect(() => {
    const onResize = () => {
      anim.current.x = null;
      moveLens(page);
    };
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- moveLens 读 ref 内的最新几何，只随 page 变化触发
  }, [page]);

  const sheetOpen = sheet !== null;
  const plusOpen = sheetOpen;
  const plusHighlight = page === "more" || page === "coach";

  return (
    <nav
      className="glass"
      role="tablist"
      aria-label="主导航"
      ref={navRef}
      onContextMenu={(e) => e.preventDefault()}
      onKeyDown={(e) => {
        if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
        const i = TABS.findIndex((t) => t.page === page);
        if (i < 0) return;
        const n = (i + (e.key === "ArrowRight" ? 1 : -1) + TABS.length) % TABS.length;
        go(TABS[n].page);
        btnRefs.current[TABS[n].page]?.focus();
      }}
    >
      <div id="lens" ref={lensRef}>
        <div id="lensInner" ref={innerRef}>
          {TABS.map(({ page: pg, label }) => (
            <span key={pg} ref={(el) => { spanRefs.current[pg] = el; }}>{label}</span>
          ))}
        </div>
      </div>
      <button
        data-page="home" role="tab" aria-selected={page === "home"}
        className={page === "home" ? "on" : ""}
        ref={(el) => { btnRefs.current.home = el; }}
        onClick={() => go("home")}
      >首页</button>
      <button
        data-page="plan" role="tab" aria-selected={page === "plan"}
        className={page === "plan" ? "on" : ""}
        ref={(el) => { btnRefs.current.plan = el; }}
        onClick={() => go("plan")}
      >计划</button>
      <button
        className={`plus${plusOpen ? " open" : ""}${plusHighlight && !plusOpen ? " highlight" : ""}`}
        aria-label="记一笔"
        data-tour="plus"
        onClick={() => (sheetOpen ? closeSheet() : openSheet(<QuickLogSheet />))}
      >+</button>
      <button
        data-page="train" role="tab" aria-selected={page === "train"}
        className={page === "train" ? "on" : ""}
        ref={(el) => { btnRefs.current.train = el; }}
        onClick={() => go("train")}
      >训练</button>
      <button
        data-page="food" role="tab" aria-selected={page === "food"}
        className={page === "food" ? "on" : ""}
        ref={(el) => { btnRefs.current.food = el; }}
        onClick={() => go("food")}
      >饮食</button>
    </nav>
  );
}
