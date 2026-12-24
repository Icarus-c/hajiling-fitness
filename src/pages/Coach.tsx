import { useMemo, useState } from "react";
import { coachReport, reviewText } from "../core/coach";
import { useApp } from "../store";

/**
 * 教练页：离线规则教练（本地计算，不接 AI API）+ 找哈基灵复盘（复制文本）。
 * 入口在首页刊头 topline 右侧的「教练」印章按钮，底栏五格不变。
 */
export function CoachPage() {
  const { state, go, toast } = useApp();
  const report = useMemo(() => coachReport(state), [state]);
  const { review: r, diagnoses, advice } = report;
  const [copied, setCopied] = useState(false);
  const text = useMemo(() => reviewText(state), [state]);

  const copyReview = async () => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      toast("复盘文本已复制，粘贴到 Muse 聊天里发给哈基灵");
    } catch {
      toast("复制失败，长按下面文本框手动复制");
    }
  };

  return (
    <>
      <div className="row between" style={{ marginBottom: 12 }}>
        <button className="btn small ghost" onClick={() => go("home")}>← 返回</button>
        <span className="serif" style={{ fontSize: 21, fontWeight: 900 }}>教练</span>
        <span className="tag ink">离线规则 · 不联网</span>
      </div>

      <div className="card">
        <div className="row between">
          <h3 className="serif" style={{ margin: 0 }}>本周复盘</h3>
          <span className="mono muted" style={{ fontSize: 11 }}>
            {r.weekStart} ~ {r.weekEnd}
          </span>
        </div>
        <div style={{ height: 10 }} />
        <div className="reviewgrid">
          <div className="reviewcell">
            <div className="lab">本周训练</div>
            <div className="val serif">{r.doneSessions}<small style={{ fontSize: 14 }}> / {r.plannedSessions} 次</small></div>
            <div className="sub">打卡 {r.totalSets} 组</div>
          </div>
          <div className="reviewcell">
            <div className="lab">蛋白质</div>
            <div className="val serif">
              {r.proteinDaysRecorded ? `${r.proteinDaysMet}/${r.proteinDaysRecorded}` : "—"}
              <small style={{ fontSize: 14 }}> 天达标</small>
            </div>
            <div className="sub">
              {r.proteinDaysRecorded
                ? `日均 ${r.proteinDailyAvg}g / 目标 ${state.settings.proteinTarget}g`
                : "本周没记录"}
            </div>
          </div>
          <div className="reviewcell">
            <div className="lab">体重周均</div>
            <div className="val serif">
              {r.weightWeekAvg !== null ? `${r.weightWeekAvg}kg` : "—"}
            </div>
            <div className="sub">
              {r.weightChange !== null
                ? `上周 ${r.weightPrevWeekAvg}kg，${r.weightChange >= 0 ? "+" : ""}${r.weightChange}kg`
                : "记录太少，算不出周均"}
            </div>
          </div>
          <div className="reviewcell">
            <div className="lab">距目标</div>
            <div className="val serif">{r.gapToTarget}<small style={{ fontSize: 14 }}> kg</small></div>
            <div className="sub">当前 {r.latestWeight}kg → 目标 {r.targetWeight}kg</div>
          </div>
        </div>
      </div>

      <div className="card">
        <h3 className="serif">动作诊断</h3>
        {diagnoses.map((d) => (
          <div className="diag" key={d.exId}>
            <span className={`klabel ${d.kind}`}>{d.label}</span>
            <div className="body">
              <div className="nm serif">{d.name}</div>
              {d.lastSummary && (
                <div className="last">上次 {d.lastDate} · {d.lastSummary}</div>
              )}
              <div className="reason">{d.reason}</div>
            </div>
          </div>
        ))}
      </div>

      <div className="card">
        <h3 className="serif">下周建议</h3>
        <ul className="ledger">
          {advice.map((a, i) => (
            <li key={i} style={{ alignItems: "flex-start" }}>
              <span className="no">{i + 1}</span>
              <span style={{ lineHeight: 1.6 }}>{a}</span>
            </li>
          ))}
        </ul>
      </div>

      <div className="card dark">
        <span className="tag">找哈基灵复盘</span>
        <p className="muted" style={{ marginTop: 8 }}>
          点下面按钮，把本周数据和诊断复制成一段文本，粘贴到 Muse 聊天里发给哈基灵，
          他结合你的情况再帮你调整。以后 Supabase 同步接上后，他可以直接看你的训练数据，
          就不用手动复制了。
        </p>
        <button className="btn redbtn" onClick={copyReview}>
          {copied ? "已复制，再复制一次" : "复制复盘文本"}
        </button>
        <div style={{ height: 10 }} />
        <textarea className="reviewtext" readOnly value={text} rows={10} />
      </div>
    </>
  );
}
