import { describe, expect, it } from "vitest";
import { placeBubble } from "../src/core/tour";
import { parsePrefs } from "../src/core/prefs";

const VW = 390;
const VH = 800;
const BW = 320;
const BH = 150;

describe("placeBubble 气泡上下判断", () => {
  it("目标在上半屏：气泡放下方，箭头对准中心", () => {
    const p = placeBubble({ left: 16, top: 60, width: 358, height: 80 }, BW, BH, VW, VH);
    expect(p.placement).toBe("below");
    expect(p.top).toBe(60 + 80 + 14);
    // 目标中心 195，气泡居中 left=35，箭头在气泡内 160
    expect(p.left).toBe(35);
    expect(p.arrowLeft).toBe(160);
  });

  it("目标贴底（如底栏加号）：气泡放上方", () => {
    const p = placeBubble({ left: 167, top: 700, width: 56, height: 56 }, BW, BH, VW, VH);
    expect(p.placement).toBe("above");
    expect(p.top).toBe(700 - 14 - BH);
    expect(p.arrowLeft).toBe(195 - p.left);
  });

  it("目标靠左边缘：气泡钳制不出屏，箭头仍指向目标", () => {
    const p = placeBubble({ left: 8, top: 100, width: 60, height: 40 }, BW, BH, VW, VH);
    expect(p.left).toBe(12);
    expect(p.arrowLeft).toBe(38 - 12);
  });

  it("目标靠右边缘（如教练印章）：气泡右钳制，箭头不溢出", () => {
    const p = placeBubble({ left: 330, top: 40, width: 48, height: 36 }, BW, BH, VW, VH);
    expect(p.left).toBe(VW - 12 - BW);
    expect(p.arrowLeft).toBeLessThanOrEqual(BW - 18);
    expect(p.arrowLeft).toBe(354 - p.left);
  });

  it("上下都放不下（大目标）：选空间大的一侧且钳进屏内", () => {
    const p = placeBubble({ left: 16, top: 300, width: 358, height: 400 }, BW, BH, VW, VH);
    // 下方空间 800-700-14-12=74，上方 300-14-12=274 → 上方
    expect(p.placement).toBe("above");
    expect(p.top).toBeGreaterThanOrEqual(12);
    expect(p.top + BH).toBeLessThanOrEqual(VH - 12);
  });

  it("气泡比视口还宽时 left 不为负", () => {
    const p = placeBubble({ left: 0, top: 0, width: 100, height: 50 }, 500, BH, VW, VH);
    expect(p.left).toBe(12);
  });
});

describe("prefs tourDone", () => {
  it("默认未看过，坏值回退 false", () => {
    expect(parsePrefs(null).tourDone).toBe(false);
    expect(parsePrefs('{"tourDone":"yes"}').tourDone).toBe(false);
    expect(parsePrefs('{"tourDone":true}').tourDone).toBe(true);
  });
});
