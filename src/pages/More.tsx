import type { ReactNode } from "react";
import { formatWeight, loadPrefs, updatePrefs } from "../core/prefs";
import { bumpMoreCount, sortMoreEntries, type MoreEntryId } from "../core/moreOrder";
import { APP_VERSION } from "../core/seed";
import { PlateSheet, UpdateSheet, WeightSheet } from "../components/sheets";
import { useApp } from "../store";

/**
 * 附录页入口：默认按预估使用频率/重要性排序，
 * 开「按使用频率排序」后按本机点击次数实时降序（同次数保持默认顺序）。
 * 教练入口在首页，不重复；教程/历史/数据同步在设置页。
 */
export function MorePage() {
  const { state, latestWeight, openSheet, go, toast } = useApp();
  const prefs = loadPrefs();

  /** 点入口先记一次使用，再执行动作。 */
  const hit = (id: MoreEntryId, action: () => void) => () => {
    updatePrefs({ moreUseCounts: bumpMoreCount(loadPrefs().moreUseCounts, id) });
    action();
  };

  const cards: Record<MoreEntryId, ReactNode> = {
    library: (
      <div className="card" key="library">
        <h3 className="serif">动作库</h3>
        <button className="menuitem" onClick={hit("library", () => go("library"))}>
          <span>查动作要点与替代动作<small>按肌群筛选、搜索，点开就能加入计划</small></span>
          <span>→</span>
        </button>
      </div>
    ),
    stats: (
      <div className="card" key="stats">
        <h3 className="serif">数据分析</h3>
        <button className="menuitem" onClick={hit("stats", () => go("stats"))}>
          <span>容量趋势、进步曲线与 PR<small>周容量、频率热力、每动作最大重量</small></span>
          <span>→</span>
        </button>
      </div>
    ),
    muscle: (
      <div className="card" key="muscle">
        <h3 className="serif">肌肉量统计</h3>
        <button className="menuitem" onClick={hit("muscle", () => go("muscle"))}>
          <span>肌肉图与周组数<small>正反人体图按本周组数着色，每肌群对照目标范围</small></span>
          <span>→</span>
        </button>
      </div>
    ),
    tools: (
      <div className="card" key="tools">
        <h3 className="serif">手账工具</h3>
        <button className="menuitem" onClick={hit("tools", () => go("tools"))}>
          <span>智能添加、围度、计划编辑、分享图<small>自定义动作、历史补记、里程碑、教练记忆都在这</small></span>
          <span>→</span>
        </button>
      </div>
    ),
    photos: (
      <div className="card" key="photos">
        <h3 className="serif">进度照片</h3>
        <button className="menuitem" onClick={hit("photos", () => go("photos"))}>
          <span>按日期存照片，两张滑杆对比<small>只存本机，不进备份 JSON</small></span>
          <span>→</span>
        </button>
      </div>
    ),
    superset: (
      <div className="card" key="superset">
        <h3 className="serif">超级组编排</h3>
        <button className="menuitem" onClick={hit("superset", () => go("superset"))}>
          <span>把两个动作绑成一组<small>连做不休息，训练时自动切换</small></span>
          <span>→</span>
        </button>
      </div>
    ),
    utility: (
      <div className="card" key="utility">
        <h3 className="serif">工具</h3>
        <button className="menuitem" onClick={hit("utility", () => openSheet(<PlateSheet target={60} />))}>
          <span>杠铃片计算<small>输入目标重量，算每边装什么片</small></span>
          <span>→</span>
        </button>
        <button className="menuitem" onClick={hit("utility", () => openSheet(<WeightSheet />))}>
          <span>记体重<small>{latestWeight > 0 ? `当前 ${formatWeight(latestWeight, prefs.unit)}` : "还没记过"}{state.settings.targetWeight > 0 ? `，目标 ${formatWeight(state.settings.targetWeight, prefs.unit)}` : ""}</small></span>
          <span>→</span>
        </button>
        <button className="menuitem" onClick={hit("utility", () => openSheet(<UpdateSheet />))}>
          <span>检查更新<small>当前版本 v{APP_VERSION}，每天自动检查一次，也可手动查</small></span>
          <span>→</span>
        </button>
      </div>
    ),
    web: (
      <div className="card" key="web">
        <h3 className="serif">网页重后台</h3>
        <button className="menuitem" onClick={hit("web", () => toast("网页版筹备中，同步上线后这里直达"))}>
          <span>电脑上编排计划<small>动作库、肌肉图、超级组编排，数据与 App 同步</small></span>
          <span>→</span>
        </button>
      </div>
    ),
  };

  return <>{sortMoreEntries(prefs.moreUseCounts, prefs.moreSortByUse).map((id) => cards[id])}</>;
}
