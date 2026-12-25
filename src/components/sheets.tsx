import { useEffect, useRef, useState } from "react";
import { effectiveProteinTarget, plateCalc } from "../core/logic";
import { APP_VERSION, WEEK } from "../core/seed";
import { useApp } from "../store";
import {
  convertWeight, formatWeight, fromDisplayWeight, loadPrefs, unitLabel,
  providerKey, providerModel,
} from "../core/prefs";
import { fileToCompressedBase64, recognizeMealPhoto } from "../core/ai";
import {
  checkForUpdate, type UpdateCheckResult, type VersionInfo,
} from "../core/update";

export function TrendSVG() {
  const { state } = useApp();
  const w = state.weighIns.slice().sort((a, b) => a.date.localeCompare(b.date));
  if (w.length < 2) return <p className="muted">再记一次体重，这里会出现趋势线。</p>;
  const vals = w.map((x) => x.weight);
  const min = Math.min(...vals) - 1;
  const max = Math.max(...vals, state.settings.targetWeight || 0) + 0.5;
  const pts = w
    .map((x, i) => `${(i / (w.length - 1)) * 300 + 10},${78 - ((x.weight - min) / (max - min)) * 66}`)
    .join(" ");
  const ty = 78 - ((state.settings.targetWeight - min) / (max - min)) * 66;
  return (
    <svg className="trend" viewBox="0 0 320 90">
      {state.settings.targetWeight > 0 && (
        <line x1="10" x2="310" y1={ty} y2={ty} stroke="#b23a2e" strokeDasharray="5 5" />
      )}
      <polyline points={pts} fill="none" stroke="currentColor" strokeWidth="3" />
    </svg>
  );
}

export function FoodSheet() {
  const { addFood, toast } = useApp();
  const [name, setName] = useState("");
  const [protein, setProtein] = useState("");
  const [kcal, setKcal] = useState("");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const nameRef = useRef<HTMLInputElement>(null);
  const photoRef = useRef<HTMLInputElement>(null);
  const prefs = loadPrefs();
  useEffect(() => { if (prefs.mealMode === "manual") nameRef.current?.focus(); }, [prefs.mealMode]);
  const onPhoto = async (f: File) => {
    const p = loadPrefs();
    if (!providerKey(p)) { toast("先去设置 · AI 配置填 API Key"); return; }
    setBusy(true);
    try {
      const b64 = await fileToCompressedBase64(f);
      const r = await recognizeMealPhoto(p.provider, providerKey(p), providerModel(p), b64, p.customBaseUrl);
      setName(r.name);
      setProtein(String(r.protein));
      if (r.kcal !== undefined) setKcal(String(r.kcal));
      setNote(r.note);
      toast("识别好了，核对一下再记上");
    } catch (e) {
      toast(e instanceof Error ? e.message : "识别失败，先手填吧");
    } finally {
      setBusy(false);
    }
  };
  return (
    <>
      <h2 className="serif">记一餐</h2>
      {prefs.mealMode === "photo" && (
        <>
          <button
            className="btn foodphoto"
            disabled={busy}
            onClick={() => {
              if (!providerKey(loadPrefs())) {
                toast("先去设置 · AI 配置填 API Key");
                return;
              }
              photoRef.current?.click();
            }}
          >
            {busy ? "识别中…" : "📷 拍照 / 选图识别"}
          </button>
          <input
            type="file"
            ref={photoRef}
            accept="image/*"
            capture="environment"
            style={{ display: "none" }}
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) void onPhoto(f);
              e.target.value = "";
            }}
          />
          {note && <p className="foodnote">估算依据：{note}</p>}
        </>
      )}
      <label>吃了什么</label>
      <input ref={nameRef} value={name} onChange={(e) => setName(e.target.value)} placeholder="如：鸡胸肉饭" />
      <div style={{ height: 10 }} />
      <div className="grid2">
        <div>
          <label>蛋白质（克）</label>
          <input type="number" min="0" step="1" value={protein} onChange={(e) => setProtein(e.target.value)} placeholder="如：35" />
        </div>
        <div>
          <label>热量（千卡，可空）</label>
          <input type="number" min="0" step="10" value={kcal} onChange={(e) => setKcal(e.target.value)} placeholder="如：650" />
        </div>
      </div>
      <div style={{ height: 14 }} />
      <button
        className="btn redbtn"
        onClick={() => {
          const p = +protein;
          if (!(p > 0)) { toast("填一下蛋白质克数"); return; }
          const k = +kcal;
          if (kcal.trim() && !(k > 0 && k <= 10000)) { toast("热量填个合理数字，或留空"); return; }
          addFood(name.trim() || "一餐", p, kcal.trim() ? k : undefined);
        }}
      >记上</button>
    </>
  );
}

export function WeightSheet() {
  const { latestWeight, saveWeight, toast } = useApp();
  const unit = loadPrefs().unit;
  const [val, setVal] = useState(latestWeight > 0 ? String(convertWeight(latestWeight, unit)) : "");
  return (
    <>
      <h2 className="serif">记体重</h2>
      <label>体重（{unitLabel(unit)}）</label>
      <input
        type="number"
        min={unit === "jin" ? 60 : 30}
        max={unit === "jin" ? 400 : 200}
        step={unit === "jin" ? 0.2 : 0.1}
        value={val}
        onChange={(e) => setVal(e.target.value)}
      />
      <div style={{ height: 14 }} />
      <button
        className="btn redbtn"
        onClick={() => {
          const w = fromDisplayWeight(+val, unit);
          if (!(w >= 30 && w <= 200)) { toast("填一下体重"); return; }
          saveWeight(w);
        }}
      >记上</button>
    </>
  );
}

export function TrendSheet() {
  const { state, latestWeight, openSheet } = useApp();
  return (
    <>
      <div className="sheethead"><span className="kicker mono">体重趋势 · WEIGHT</span></div>
      <div className="sheettitle serif">趋势与设置<span className="period">。</span></div>
      <TrendSVG />
      <ul className="ledger">
        <li><span>当前体重</span><span className="dots" /><span className="val">{latestWeight > 0 ? formatWeight(latestWeight, loadPrefs().unit) : "未记"}</span></li>
        <li><span>目标体重</span><span className="dots" /><span className="val">{state.settings.targetWeight > 0 ? formatWeight(state.settings.targetWeight, loadPrefs().unit) : "未设"}</span></li>
        <li><span>身高</span><span className="dots" /><span className="val">{state.settings.heightCm > 0 ? `${state.settings.heightCm} cm` : "未填"}</span></li>
        <li><span>蛋白质目标</span><span className="dots" /><span className="val">{effectiveProteinTarget(state) > 0 ? `${effectiveProteinTarget(state)} g/天` : "记体重后自动算"}</span></li>
        <li><span>组间休息</span><span className="dots" /><span className="val">{state.settings.restSec} 秒</span></li>
      </ul>
      <div style={{ height: 12 }} />
      <button className="btn" onClick={() => openSheet(<WeightSheet />)}>记一次体重</button>
    </>
  );
}

export function PlateSheet({ target: initialTarget }: { target: number }) {
  const { closeSheet } = useApp();
  const [target, setTarget] = useState(String(initialTarget));
  const [bar, setBar] = useState("20");
  const r = plateCalc(+target || 0, +bar || 20);
  return (
    <>
      <h2 className="serif">杠铃片计算</h2>
      <div className="grid2">
        <div>
          <label>目标总重 kg</label>
          <input type="number" step="2.5" value={target} onChange={(e) => setTarget(e.target.value)} />
        </div>
        <div>
          <label>空杆 kg</label>
          <input type="number" step="5" value={bar} onChange={(e) => setBar(e.target.value)} />
        </div>
      </div>
      <div style={{ marginTop: 14 }}>
        <div className="suggest">
          <b>每边装：{r.perSide.length ? `${r.perSide.join(" + ")} kg` : "不用装片"}</b>
          <br />实际总重 {r.achievable}kg
          {r.remainder > 0 ? `，还差 ${r.remainder * 2}kg（片不够细，凑不齐）` : "，正好。"}
        </div>
      </div>
      <button className="btn" onClick={closeSheet}>知道了</button>
    </>
  );
}

/** 有新版时的弹层内容（手动检查与启动自动检查共用）。 */
export function UpdateAvailable({ info }: { info: VersionInfo }) {
  const { closeSheet } = useApp();
  const open = (url: string) => {
    window.open(url, "_blank", "noopener,noreferrer");
    closeSheet();
  };
  return (
    <>
      <h2 className="serif">有新版 v{info.version}</h2>
      <p className="muted">
        当前版本 v{APP_VERSION}。下载后覆盖安装即可，同签名数据不丢。
      </p>
      {info.notes && <p className="muted" style={{ whiteSpace: "pre-wrap" }}>{info.notes}</p>}
      <button className="btn redbtn" onClick={() => open(info.apkUrl)}>下载更新</button>
      {info.mirrorUrl && (
        <button className="btn ghost" onClick={() => open(info.mirrorUrl!)}>
          镜像下载（直链慢时用）
        </button>
      )}
      <button className="btn ghost" onClick={closeSheet}>稍后</button>
    </>
  );
}

export function UpdateSheet() {
  const { closeSheet, toast } = useApp();
  const [result, setResult] = useState<UpdateCheckResult | null>(null);
  useEffect(() => {
    let alive = true;
    checkForUpdate().then((r) => {
      if (!alive) return;
      setResult(r);
      if (r.status === "latest") toast("已是最新版本");
      if (r.status === "error") toast("连不上更新服务器，检查一下网络");
    });
    return () => { alive = false; };
  }, [toast]);
  if (result?.status === "update") return <UpdateAvailable info={result.info} />;
  return (
    <>
      <h2 className="serif">检查更新</h2>
      <p className="muted">
        当前版本 v{APP_VERSION}。打开 App 时每天自动检查一次，有新版会弹窗提醒，
        点下载覆盖安装，数据不丢。
      </p>
      <p className="muted">
        {!result && "正在检查…"}
        {result?.status === "latest" && `已是最新版本（服务器 v${result.info.version}）。`}
        {result?.status === "error" && "没连上更新服务器，检查一下网络再试。"}
      </p>
      <button className="btn" onClick={closeSheet}>知道了</button>
    </>
  );
}

/** 加号快捷记录层（紧凑一屏，与空间一致）。 */
export function QuickLogSheet() {
  const {
    state, latestWeight, proteinToday, openSheet, closeSheet, go,
    startWorkout, importOpenGym,
  } = useApp();
  const fileRef = useRef<HTMLInputElement>(null);
  const now = new Date();
  const dow = ((now.getDay() + 6) % 7) + 1;
  const sorted = state.routines.slice().sort((a, b) => a.weekday - b.weekday);
  const next = sorted.find((r) => r.weekday === dow) || sorted.find((r) => r.weekday > dow) || sorted[0];
  const when = !next ? "" : next.weekday === dow ? "今天" : (next.weekday - dow + 7) % 7 === 1 ? "明天" : WEEK[next.weekday];

  return (
    <>
      <div className="sheethead"><span className="kicker mono">快捷记录 · QUICK LOG</span></div>
      <div className="sheettitle serif">记一笔<span className="period">。</span></div>
      <div className="quickgrid">
        <button className="tile" onClick={() => openSheet(<WeightSheet />)}>
          <svg className="ic-red" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M12 3v3M5 6h14M12 6v12M8 21h8M5 6l-2.2 5a3.4 3.4 0 0 0 4.4 0L5 6zM19 6l-2.2 5a3.4 3.4 0 0 0 4.4 0L19 6z" /></svg>
          <div className="t serif">记体重</div>
          <div className="s">{latestWeight > 0 ? `现在 ${formatWeight(latestWeight, loadPrefs().unit)}` : "还没记过"}{state.settings.targetWeight > 0 ? ` · 目标 ${formatWeight(state.settings.targetWeight, loadPrefs().unit)}` : ""}</div>
        </button>
        <button className="tile" onClick={() => openSheet(<FoodSheet />)}>
          <svg className="ic-gold" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round"><path d="M12 3c3.2 0 6.5 5.2 6.5 10a6.5 6.5 0 1 1-13 0C5.5 8.2 8.8 3 12 3z" /><circle cx="12" cy="13.5" r="3" /></svg>
          <div className="t serif">记一餐</div>
          <div className="s">今日蛋白质 {proteinToday}{effectiveProteinTarget(state) > 0 ? ` / ${effectiveProteinTarget(state)}` : ""} g</div>
        </button>
        <button className="tile" onClick={() => { closeSheet(); if (next) startWorkout(next.id); else go("plan"); }}>
          <svg className="ic-red" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round"><path d="M6.5 6.5v11M3.5 9v6M17.5 6.5v11M20.5 9v6M6.5 12h11" /></svg>
          <div className="t serif">开始训练</div>
          <div className="s">{next ? `${when} · ${next.name}` : "先去选一套计划"}</div>
        </button>
        <button className="tile" onClick={() => fileRef.current?.click()}>
          <svg className="ic-gold" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z" /><path d="M14 3v5h5M12 17v-6M9.5 13.5L12 11l2.5 2.5" /></svg>
          <div className="t serif">导入我的数据</div>
          <div className="s">备份 / openGym / 计划 JSON</div>
        </button>
      </div>
      <button className="dashitem" onClick={() => openSheet(<TrendSheet />)}>
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M3 17l6-6 4 4 8-8M15 7h6v6" /></svg>
        <span>体重趋势与设置</span><span className="arrow">›</span>
      </button>
      <button className="dashitem" onClick={() => openSheet(<PlateSheet target={60} />)}>
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round"><circle cx="12" cy="12" r="8.5" /><circle cx="12" cy="12" r="2.6" /></svg>
        <span>杠铃片计算</span><span className="arrow">›</span>
      </button>
      <button className="dashitem" onClick={() => { closeSheet(); go("more"); }}>
        <span style={{ color: "var(--red)" }} className="mono">§</span>
        <span>附录 · 更多</span><span className="arrow">›</span>
      </button>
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
    </>
  );
}
