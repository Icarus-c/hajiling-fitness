import { formatWeight, loadPrefs } from "../core/prefs";
import { useRef } from "react";
import { APP_VERSION } from "../core/seed";
import { PlateSheet, UpdateSheet, WeightSheet } from "../components/sheets";
import { useApp } from "../store";

export function MorePage() {
  const {
    state, latestWeight, openSheet,
    importOpenGym, exportOpenGym, exportBackup, go, toast,
  } = useApp();
  const fileRef = useRef<HTMLInputElement>(null);
  const sessions = state.sessions.slice().sort((a, b) => b.date.localeCompare(a.date));
  return (
    <>
      <div className="card">
        <h3 className="serif">教练</h3>
        <button className="menuitem" onClick={() => go("coach")}>
          <span>本周复盘与动作诊断<small>离线规则教练，数据都在本机算</small></span>
          <span>→</span>
        </button>
      </div>
      <div className="card">
        <h3 className="serif">肌肉量统计</h3>
        <button className="menuitem" onClick={() => go("muscle")}>
          <span>肌肉图与周组数<small>正反人体图按本周组数着色，每肌群对照目标范围</small></span>
          <span>→</span>
        </button>
      </div>
      <div className="card">
        <h3 className="serif">使用教程</h3>
        <button className="menuitem" onClick={() => go("tutorial")}>
          <span>七章小抄<small>第一次用、训练、饮食、教练、AI 配置、数据备份</small></span>
          <span>→</span>
        </button>
      </div>
      <div className="card">
        <h3 className="serif">动作库</h3>
        <button className="menuitem" onClick={() => go("library")}>
          <span>查动作要点与替代动作<small>按肌群筛选、搜索，点开就能加入计划</small></span>
          <span>→</span>
        </button>
      </div>
      <div className="card">
        <h3 className="serif">超级组编排</h3>
        <button className="menuitem" onClick={() => go("superset")}>
          <span>把两个动作绑成一组<small>连做不休息，训练时自动切换</small></span>
          <span>→</span>
        </button>
      </div>
      <div className="card">
        <h3 className="serif">数据分析</h3>
        <button className="menuitem" onClick={() => go("stats")}>
          <span>容量趋势、进步曲线与 PR<small>周容量、频率热力、每动作最大重量</small></span>
          <span>→</span>
        </button>
      </div>
      <div className="card">
        <h3 className="serif">进度照片</h3>
        <button className="menuitem" onClick={() => go("photos")}>
          <span>按日期存照片，两张滑杆对比<small>只存本机，不进备份 JSON</small></span>
          <span>→</span>
        </button>
      </div>
      <div className="card">
        <h3 className="serif">手账工具</h3>
        <button className="menuitem" onClick={() => go("tools")}>
          <span>智能添加、围度、计划编辑、分享图<small>自定义动作、历史补记、里程碑、教练记忆都在这</small></span>
          <span>→</span>
        </button>
      </div>
      <div className="card">
        <h3 className="serif">网页重后台</h3>
        <button className="menuitem" onClick={() => toast("网页版筹备中，同步上线后这里直达")}>
          <span>电脑上编排计划<small>动作库、肌肉图、超级组编排，数据与 App 同步</small></span>
          <span>→</span>
        </button>
      </div>
      <div className="card">
        <h3 className="serif">工具</h3>
        <button className="menuitem" onClick={() => openSheet(<PlateSheet target={60} />)}>
          <span>杠铃片计算<small>输入目标重量，算每边装什么片</small></span>
          <span>→</span>
        </button>
        <button className="menuitem" onClick={() => openSheet(<WeightSheet />)}>
          <span>记体重<small>{latestWeight > 0 ? `当前 ${formatWeight(latestWeight, loadPrefs().unit)}` : "还没记过"}{state.settings.targetWeight > 0 ? `，目标 ${formatWeight(state.settings.targetWeight, loadPrefs().unit)}` : ""}</small></span>
          <span>→</span>
        </button>
        <button className="menuitem" onClick={() => openSheet(<UpdateSheet />)}>
          <span>检查更新<small>当前版本 v{APP_VERSION}，每天自动检查一次，也可手动查</small></span>
          <span>→</span>
        </button>
      </div>
      <div className="card">
        <h3 className="serif">历史记录</h3>
        {sessions.length === 0 ? (
          <p className="muted">还没有训练记录。开练后这里是你的账本。</p>
        ) : (
          <ul className="ledger">
            {sessions.map((s) => (
              <li key={s.id}>
                <span>{s.date} · {s.name}</span>
                <span className="dots" />
                <span className="val">
                  {s.entries.reduce(
                    (a, e) => a + e.sets.filter((x) => x.done && !x.warmup).length, 0,
                  )} 组
                </span>
              </li>
            ))}
          </ul>
        )}
      </div>
      <div className="card">
        <h3 className="serif">数据与同步</h3>
        <p className="muted">
          当前：本地存储。正式版：本地优先 + Supabase 同步接口已预留，
          1 月开练前一周注册再接入，避免免费项目 7 天无活动被暂停。数据格式兼容 openGym JSON。进度照片文件不随备份 JSON 导出，只存本机。
        </p>
        <div className="grid2">
          <button className="btn ghost" onClick={() => fileRef.current?.click()}>导入我的数据</button>
          <button className="btn ghost" onClick={exportOpenGym}>导出 openGym 计划</button>
        </div>
        <div style={{ height: 10 }} />
        <button className="btn ghost" onClick={exportBackup}>导出完整备份 JSON</button>
        <input
          type="file"
          ref={fileRef}
          accept=".json,application/json"
          style={{ display: "none" }}
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) importOpenGym(f);
            e.target.value = "";
          }}
        />
      </div>
    </>
  );
}
