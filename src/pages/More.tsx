import { formatWeight, loadPrefs } from "../core/prefs";
import { useRef } from "react";
import { APP_VERSION } from "../core/seed";
import { PlateSheet, UpdateSheet, WeightSheet } from "../components/sheets";
import { useApp } from "../store";

const WEB_ENTRIES: [string, string][] = [
  ["动作库", "查动作要点与替代动作"],
  ["肌肉图", "看每块肌肉练了多少"],
  ["超级组编排", "把两个动作绑成一组"],
  ["数据分析", "容量、PR、体重趋势图表"],
];

export function MorePage() {
  const {
    state, latestWeight, toast, openSheet,
    importOpenGym, exportOpenGym, exportBackup, go,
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
        <h3 className="serif">设置</h3>
        <button className="menuitem" onClick={() => go("settings")}>
          <span>主题与目标<small>舷窗遮光板切换浅/深，休息、蛋白质、目标体重</small></span>
          <span>→</span>
        </button>
      </div>
      <div className="card">
        <h3 className="serif">网页重后台入口</h3>
        <p className="muted">这些放网页版，App 里点开跳转，更新不用发版。原型阶段先占位。</p>
        {WEB_ENTRIES.map(([name, desc]) => (
          <button key={name} className="menuitem" onClick={() => toast(`网页版后续接入：${name}`)}>
            <span>{name}<small>{desc}</small></span>
            <span>→</span>
          </button>
        ))}
      </div>
      <div className="card">
        <h3 className="serif">工具</h3>
        <button className="menuitem" onClick={() => openSheet(<PlateSheet target={60} />)}>
          <span>杠铃片计算<small>输入目标重量，算每边装什么片</small></span>
          <span>→</span>
        </button>
        <button className="menuitem" onClick={() => openSheet(<WeightSheet />)}>
          <span>记体重<small>当前 {formatWeight(latestWeight, loadPrefs().unit)}，目标 {formatWeight(state.settings.targetWeight, loadPrefs().unit)}</small></span>
          <span>→</span>
        </button>
        <button className="menuitem" onClick={() => openSheet(<UpdateSheet />)}>
          <span>检查更新<small>当前版本 v{APP_VERSION}，正式版打开自动检查</small></span>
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
          1 月开练前一周注册再接入，避免免费项目 7 天无活动被暂停。数据格式兼容 openGym JSON。
        </p>
        <div className="grid2">
          <button className="btn ghost" onClick={() => fileRef.current?.click()}>导入 openGym</button>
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
