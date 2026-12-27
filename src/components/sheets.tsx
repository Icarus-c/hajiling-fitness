import { useEffect, useRef, useState } from "react";
import { effectiveProteinTarget, plateCalc } from "../core/logic";
import { APP_VERSION, WEEK } from "../core/seed";
import { useApp } from "../store";
import {
  convertWeight, formatWeight, fromDisplayWeight, loadPrefs, unitLabel,
  providerModel, storedProviderKey,
} from "../core/prefs";
import { fileToCompressedBase64, recognizeMealPhoto } from "../core/ai";
import { SmartAddCard } from "./SmartAdd";
import { resolveProviderAiKey } from "../native/secrets";
import {
  checkForUpdate, type UpdateCheckResult, type VersionInfo,
} from "../core/update";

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
    if (!storedProviderKey(p)) { toast("先去设置 · AI 配置填 API Key"); return; }
    setBusy(true);
    try {
      // Key 在 prefs 里是密文，调用前才解密（旧明文会先自动迁移）
      const key = await resolveProviderAiKey("meal");
      const b64 = await fileToCompressedBase64(f);
      const r = await recognizeMealPhoto(p.provider, key, providerModel(p), b64, p.customBaseUrl);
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
              if (!storedProviderKey(loadPrefs())) {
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

/** 加号快捷记录层：只留高频四项（体重/一餐/训练/语音记动作）。
 * 导入数据在设置 · 数据，杠铃片在附录工具，附录入口在计划页右上角。 */
export function QuickLogSheet() {
  const {
    state, latestWeight, proteinToday, openSheet, closeSheet, go, startWorkout,
  } = useApp();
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
        <button className="tile" onClick={() => { closeSheet(); if (state.active) go("train"); else if (next) startWorkout(next.id); else go("plan"); }}>
          <svg className="ic-red" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round"><path d="M6.5 6.5v11M3.5 9v6M17.5 6.5v11M20.5 9v6M6.5 12h11" /></svg>
          <div className="t serif">{state.active ? "继续训练" : next && next.weekday === dow ? "开始今日训练" : "开始下次训练"}</div>
          <div className="s">{next ? `${when} · ${next.name}` : "先去选一套计划"}</div>
        </button>
        <button className="tile" onClick={() => openSheet(<SmartAddCard inSheet />)}>
          <svg className="ic-gold" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><rect x="9" y="3" width="6" height="11" rx="3" /><path d="M5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21M8.5 21h7" /></svg>
          <div className="t serif">语音记动作</div>
          <div className="s">说一句，如「卧推三组五次八十公斤」</div>
        </button>
      </div>
    </>
  );
}
