/**
 * 新手引导气泡定位纯逻辑：给定目标矩形与气泡尺寸，
 * 决定气泡放目标下方还是上方、横向钳制不出屏、箭头对准目标中心。
 */

export interface TourRect {
  left: number;
  top: number;
  width: number;
  height: number;
}

export interface BubblePlacement {
  /** 气泡在目标的下方（箭头朝上）还是上方（箭头朝下） */
  placement: "below" | "above";
  left: number;
  top: number;
  /** 箭头中心距气泡左边缘的 px（已钳制在气泡内） */
  arrowLeft: number;
}

export function placeBubble(
  rect: TourRect,
  bubbleW: number,
  bubbleH: number,
  viewportW: number,
  viewportH: number,
  gap = 14,
  margin = 12,
): BubblePlacement {
  const spaceBelow = viewportH - (rect.top + rect.height) - gap - margin;
  const spaceAbove = rect.top - gap - margin;
  // 下方放得下优先下方；都放不下选空间大的一侧（气泡会被钳进屏内）
  const placement: "below" | "above" =
    spaceBelow >= bubbleH || spaceBelow >= spaceAbove ? "below" : "above";

  const rawTop = placement === "below"
    ? rect.top + rect.height + gap
    : rect.top - gap - bubbleH;
  const top = Math.min(
    Math.max(rawTop, margin),
    Math.max(margin, viewportH - margin - bubbleH),
  );

  const centerX = rect.left + rect.width / 2;
  const left = Math.min(
    Math.max(centerX - bubbleW / 2, margin),
    Math.max(margin, viewportW - margin - bubbleW),
  );
  const arrowLeft = Math.min(Math.max(centerX - left, 18), Math.max(18, bubbleW - 18));
  return { placement, left, top, arrowLeft };
}
