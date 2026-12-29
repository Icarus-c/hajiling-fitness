import { useEffect, useMemo, useState } from "react";
import { markCoachSeen } from "../core/coachBadge";
import {
  aiCoachPrompt, aiWeeklyReportPrompt, coachReport, filterAiCoachOutput, reviewText,
} from "../core/coach";
import { coachMemoryAdvice, deloadAdvice } from "../core/p2";
import { effectiveProteinTarget } from "../core/logic";
import { askAiCoach } from "../core/ai";
import { resolveProviderAiKey } from "../native/secrets";
import { useApp } from "../store";
import { convertWeight, formatWeight, loadPrefs, storedCoachProviderKey, coachProviderModel, unitLabel } from "../core/prefs";

/**
 * 教练页：离线规则教练（本地计算）+ 找哈基灵复盘（复制文本）。
 * 设置 · AI 配置里切到 AI 教练后，顶部多一张卡，用所选服务商生成建议；
 * 离线模式与原来完全一致。入口在首页刊头「教练」印章按钮，底栏五格不变。
 */
export function CoachPage() {
  const { state, goBack, toast } = useApp();
  const report = useMemo(() => coachReport(state), [state]);
  const prefs = loadPrefs();
  const unit = prefs.unit;
  const [aiText, setAiText] = useState("");
  const [aiLoading, setAiLoading] = useState(false);
  const [weeklyText, setWeeklyText] = useState("");
  const [weeklyLoading, setWeeklyLoading] = useState(false);
  const askAi = async () => {
    if (aiLoading) return;
    if (!storedCoachProviderKey(prefs)) { toast("先去设置 · AI 配置的教练块填 API Key"); return; }
    if (prefs.coachProvider === "custom" && !prefs.coachCustomBaseUrl.trim()) {
      toast("先去设置 · AI 配置的教练块填接口地址"); return;
    }
    if (prefs.coachProvider === "custom" && !coachProviderModel(prefs).trim()) {
      toast("先去设置 · AI 配置的教练块填模型名"); return;
    }
    setAiLoading(true);
    try {
      // Key 在 prefs 里是密文，调用前才解密（旧明文会先自动迁移）
      const key = await resolveProviderAiKey("coach");
      // 展示前本地业务复核：超离线上限/疼痛加重/另编营养目标的行过滤掉
      setAiText(filterAiCoachOutput(await askAiCoach(
        prefs.coachProvider, key, coachProviderModel(prefs),
        aiCoachPrompt(state), prefs.coachCustomBaseUrl,
      ), state));
    } catch (e) {
      toast(e instanceof Error ? e.message : "AI 教练没回话，先看离线建议吧");
    } finally {
      setAiLoading(false);
    }
  };
  const askWeekly = async () => {
    if (weeklyLoading) return;
    if (!storedCoachProviderKey(prefs)) { toast("先去设置 · AI 配置的教练块填 API Key"); return; }
    if (prefs.coachProvider === "custom" && !prefs.coachCustomBaseUrl.trim()) {
      toast("先去设置 · AI 配置的教练块填接口地址"); return;
    }
    if (prefs.coachProvider === "custom" && !coachProviderModel(prefs).trim()) {
      toast("先去设置 · AI 配置的教练块填模型名"); return;
    }
    setWeeklyLoading(true);
    try {
      const key = await resolveProviderAiKey("coach");
      setWeeklyText(filterAiCoachOutput(await askAiCoach(
        prefs.coachProvider, key, coachProviderModel(prefs),
        aiWeeklyReportPrompt(state), prefs.coachCustomBaseUrl,
      ), state));
    } catch (e) {
      toast(e instanceof Error ? e.message : "AI 周报没生成，先看离线复盘吧");
    } finally {
      setWeeklyLoading(false);
    }
  };
  const { review: r, diagnoses, advice } = report;
  const [copied, setCopied] = useState(false);
  // 进教练页即视为看过，清除首页「新建议」徽章
  useEffect(() => { markCoachSeen(); }, []);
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
        <button className="btn small ghost" onClick={goBack}>← 返回</button>
        <span className="serif" style={{ fontSize: 21, fontWeight: 900 }}>教练</span>
        <span className="tag ink">{prefs.coachMode === "ai" ? "AI 教练 · 联网" : "离线规则 · 不联网"}</span>
      </div>

      {prefs.coachMode === "ai" && (
        <div className="card">
          <h3 className="serif" style={{ marginTop: 0 }}>AI 教练</h3>
          {aiText && (
            <p style={{ whiteSpace: "pre-wrap", lineHeight: 1.7, marginTop: 0 }}>{aiText}</p>
          )}
          <button className="btn redbtn" onClick={askAi} disabled={aiLoading}>
            {aiLoading ? "教练思考中…" : aiText ? "重新生成" : "让 AI 教练看看"}
          </button>
          <p className="muted" style={{ marginBottom: 0, fontSize: 12.5 }}>
            点生成会把摘要发给设置里选的 AI 服务商：身高、当前/目标体重与方向、
            热量与蛋白质目标、近 4 周与本周训练次数、各动作最近一次表现和下次上限、
            疼痛/卡住动作、近 7 天蛋白质日均、体重周均趋势和离线教练建议。
            不发逐组原始记录、餐名明细和照片；API Key 只作鉴权头发给该服务商。
            AI 回复展示前会本地复核，超上限或让疼痛动作加重的句子会被过滤。
          </p>
          <div style={{ height: 12 }} />
          <h3 className="serif" style={{ marginTop: 0 }}>AI 周报</h3>
          {weeklyText && (
            <p style={{ whiteSpace: "pre-wrap", lineHeight: 1.7, marginTop: 0 }}>{weeklyText}</p>
          )}
          <button className="btn" onClick={askWeekly} disabled={weeklyLoading}>
            {weeklyLoading ? "周报生成中…" : weeklyText ? "重新生成周报" : "生成本周 AI 周报"}
          </button>
          <p className="muted" style={{ marginBottom: 0, fontSize: 12.5 }}>
            按本周完成/亮点/问题/下周安排四节写，停滞动作会单独点名。
            发送内容与上面 AI 教练同一份摘要（外加本周周期与停滞动作名单），
            同样不发原始记录、餐名和照片，回复同样先本地复核再展示。
          </p>
        </div>
      )}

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
                ? `日均 ${r.proteinDailyAvg}g${effectiveProteinTarget(state) > 0 ? ` / 目标 ${effectiveProteinTarget(state)}g` : ""}`
                : "本周没记录"}
            </div>
          </div>
          <div className="reviewcell">
            <div className="lab">体重周均</div>
            <div className="val serif">
              {r.weightWeekAvg !== null ? formatWeight(r.weightWeekAvg, unit) : "—"}
            </div>
            <div className="sub">
              {r.weightChange !== null
                ? `上周 ${formatWeight(r.weightPrevWeekAvg ?? 0, unit)}，${r.weightChange >= 0 ? "+" : ""}${convertWeight(r.weightChange, unit)}${unitLabel(unit)}`
                : "记录太少，算不出周均"}
            </div>
          </div>
          <div className="reviewcell">
            <div className="lab">距目标{r.direction ? ` · ${r.direction === "gain" ? "增肌" : r.direction === "cut" ? "减脂" : "维持"}` : ""}</div>
            <div className="val serif">{r.targetWeight > 0 && r.latestWeight > 0 ? <>{convertWeight(Math.abs(r.gapToTarget), unit)}<small style={{ fontSize: 14 }}> {unitLabel(unit)}</small></> : "—"}</div>
            <div className="sub">{r.latestWeight > 0 ? `当前 ${formatWeight(r.latestWeight, unit)}${r.targetWeight > 0 ? ` → 目标 ${formatWeight(r.targetWeight, unit)}` : "，目标未设"}` : "还没记体重"}</div>
          </div>
        </div>
      </div>

      <div className="card">
        <h3 className="serif">减载与记忆</h3>
        <p className="muted">
          {deloadAdvice(state.sessions).shouldDeload
            ? <b style={{ color: "var(--red)" }}>建议减载周：</b> : null}
          {deloadAdvice(state.sessions).reason}
        </p>
        <p className="muted" style={{ marginBottom: 0 }}>
          {coachMemoryAdvice(state.coachMemories ?? [], state.sessions)}
          {" "}保存/标记执行情况在附录「手账工具」。
        </p>
      </div>

      <div className="card">
        <h3 className="serif">动作诊断</h3>
        {diagnoses.length === 0 && (
          <p className="muted">还没选计划。去计划页挑一套模板，动作诊断就会出现在这里。</p>
        )}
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
