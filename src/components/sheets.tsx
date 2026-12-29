import { useEffect, useRef, useState } from "react";
import { effectiveProteinTarget, plateCalc } from "../core/logic";
import { nextRoutineForState } from "../core/p2";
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
import {
  cancelUpdateDownload, clearPendingDownload, downloadPercent,
  downloadProgressLabel, getUpdateDownloadStatus, installDownloadedUpdate,
  isAndroidNative, loadPendingDownload, startUpdateDownload,
  type DownloadStatus,
} from "../native/updateDownload";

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
          <input type="number" min="0" max="500" step="1" value={protein} onChange={(e) => setProtein(e.target.value)} placeholder="如：35" />
        </div>
        <div>
          <label>热量（千卡，可空）</label>
          <input type="number" min="0" max="10000" step="10" value={kcal} onChange={(e) => setKcal(e.target.value)} placeholder="如：650" />
        </div>
      </div>
      <div style={{ height: 14 }} />
      <button
        className="btn redbtn"
        onClick={() => {
          const p = +protein;
          // 上限与备份校验同源收紧：误多打一个 0 不能写进账本
          if (!Number.isFinite(p) || p <= 0 || p > 500) {
            toast("蛋白质填 0–500 克之间的数字"); return;
          }
          const k = +kcal;
          if (kcal.trim() && !(Number.isFinite(k) && k > 0 && k <= 10000)) {
            toast("热量填 0–10000 之间的数字，或留空"); return;
          }
          addFood(name.trim() || "一餐", Math.round(p), kcal.trim() ? Math.round(k) : undefined);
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

/** 下载失败按 DownloadManager reason 区分提示，不只报「下载失败」。 */
function downloadFailureLabel(status: DownloadStatus): string {
  if (status.status !== "failed") return downloadProgressLabel(status);
  switch (status.reason) {
    case 1007: // ERROR_INSUFFICIENT_SPACE
      return "下载失败：手机存储空间不足，清理后重新下载";
    case 1005: // ERROR_HTTP_DATA_ERROR
    case 1006: // ERROR_TOO_MANY_REDIRECTS
    case 1004: // ERROR_CANNOT_RESUME
      return "下载失败：网络连接中断，换网络后重新下载";
    case 1001: // ERROR_FILE_ERROR
    case 1009: // ERROR_FILE_ALREADY_EXISTS
      return "下载失败：安装包文件写入异常，重新下载试试";
    case 1008: // ERROR_DEVICE_NOT_FOUND
      return "下载失败：找不到存储设备，检查存储后重试";
    default:
      return `下载失败（错误码 ${status.reason}），点重新下载或用浏览器下载`;
  }
}

/** 有新版时的弹层内容（手动检查与启动自动检查共用）。
 * 原生环境应用内后台下载（DownloadManager）+ 进度 + 完成拉安装，不跳浏览器；
 * 关弹层下载继续，通知栏有进度，重开弹层接上。网页预览回退浏览器下载。 */
export function UpdateAvailable({ info }: { info: VersionInfo }) {
  const { closeSheet, toast, backupBeforeUpgrade } = useApp();
  const native = isAndroidNative();
  const [dlId, setDlId] = useState<number | null>(null);
  const [status, setStatus] = useState<DownloadStatus | null>(null);
  const [busy, setBusy] = useState(false);
  const autoInstallTried = useRef(false);

  // 重开弹层时接上未完成的同版本下载
  useEffect(() => {
    if (!native) return;
    const pending = loadPendingDownload();
    if (pending && pending.info.version === info.version) setDlId(pending.id);
  }, [native, info.version]);

  // 轮询下载进度
  useEffect(() => {
    if (dlId === null) return;
    let alive = true;
    const poll = () => {
      getUpdateDownloadStatus(dlId).then((s) => {
        if (alive) setStatus(s);
      }).catch(() => undefined);
    };
    poll();
    const timer = window.setInterval(poll, 600);
    return () => { alive = false; window.clearInterval(timer); };
  }, [dlId]);

  const install = async (id: number) => {
    try {
      const r = await installDownloadedUpdate(id);
      if (r.needsPermission) {
        toast("先在系统设置里允许二十斤安装应用，回来再点安装");
      }
    } catch {
      toast("拉不起安装器，用下面浏览器下载试试");
    }
  };

  // 下载完成自动拉起安装（只试一次，失败留按钮手动点）
  useEffect(() => {
    if (status?.status === "success" && dlId !== null && !autoInstallTried.current) {
      autoInstallTried.current = true;
      void install(dlId);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [status?.status, dlId]);

  const start = async (url: string) => {
    // 升级前自动备份：快照+导出文件，装新版出问题能恢复
    backupBeforeUpgrade(info.version);
    if (!native) {
      window.open(url, "_blank", "noopener,noreferrer");
      closeSheet();
      return;
    }
    setBusy(true);
    autoInstallTried.current = false;
    try {
      if (dlId !== null) await cancelUpdateDownload(dlId);
      const id = await startUpdateDownload(info, url);
      setStatus(null);
      setDlId(id);
      toast("后台下载中，关掉弹层也不停");
    } catch {
      toast("下载没启动起来，检查一下网络");
    } finally {
      setBusy(false);
    }
  };

  const cancel = async () => {
    if (dlId !== null) await cancelUpdateDownload(dlId);
    setDlId(null);
    setStatus(null);
  };

  const downloading = dlId !== null && status !== null
    && status.status !== "success" && status.status !== "failed"
    && status.status !== "none";
  const pct = status ? downloadPercent(status.downloaded, status.total) : null;

  return (
    <>
      <h2 className="serif">有新版 v{info.version}</h2>
      <p className="muted">
        当前版本 v{APP_VERSION}。{native
          ? "应用内后台下载，下载完自动拉起安装；点下载会先自动备份账本，覆盖安装数据不丢。"
          : "下载后覆盖安装即可，同签名数据不丢。"}
      </p>
      {info.notes && <p className="muted" style={{ whiteSpace: "pre-wrap" }}>{info.notes}</p>}
      {dlId !== null && status && status.status !== "none" && (
        <div style={{ margin: "10px 0" }}>
          <div
            role="progressbar"
            aria-valuenow={pct ?? undefined}
            aria-valuemin={0}
            aria-valuemax={100}
            style={{
              height: 8, border: "1.5px solid var(--ink)", borderRadius: 3,
              background: "var(--card)", overflow: "hidden",
            }}
          >
            <div style={{
              height: "100%",
              width: `${status.status === "success" ? 100 : pct ?? 8}%`,
              background: "var(--red)",
              transition: "width .4s ease",
            }} />
          </div>
          <p className="muted mono" style={{ marginTop: 6 }}>
            {downloadFailureLabel(status)}
          </p>
        </div>
      )}
      {status?.status === "success" && dlId !== null ? (
        <>
          <button className="btn redbtn" onClick={() => void install(dlId)}>
            立即安装 v{info.version}
          </button>
          <button
            className="btn ghost"
            onClick={() => { clearPendingDownload(); setDlId(null); setStatus(null); }}
          >
            重新下载
          </button>
        </>
      ) : downloading ? (
        <button className="btn ghost" onClick={() => void cancel()}>取消下载</button>
      ) : (
        <>
          <button className="btn redbtn" disabled={busy} onClick={() => void start(info.apkUrl)}>
            {status?.status === "failed" ? "重新下载更新" : "下载更新"}
          </button>
          {info.mirrorUrl && (
            <button className="btn ghost" disabled={busy} onClick={() => void start(info.mirrorUrl!)}>
              镜像下载（直链慢时用）
            </button>
          )}
        </>
      )}
      {native && (
        <button
          className="btn ghost"
          onClick={() => window.open(info.apkUrl, "_blank", "noopener,noreferrer")}
        >
          浏览器下载（兜底）
        </button>
      )}
      <button className="btn ghost" onClick={closeSheet}>
        {downloading ? "后台继续下，关掉" : "稍后"}
      </button>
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
      if (r.status === "latest") toast(r.staleCache ? "更新源缓存滞后，稍后再查" : "已是最新版本");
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
        {result?.status === "latest" && (result.staleCache ? "更新源缓存滞后，可能还没刷到新版，稍后再查。" : `已是最新版本（服务器 v${result.info.version}）。`)}
        {result?.status === "error" && "没连上更新服务器，检查一下网络再试。"}
      </p>
      <button className="btn" onClick={closeSheet}>知道了</button>
    </>
  );
}

/** 加号快捷记录层：高频四项（体重/一餐/训练/语音记动作）+ 底部两横常用入口
 * （数据分析/肌肉量统计，直达且返回固定回首页）。
 * 导入数据在设置 · 数据，杠铃片在附录工具，附录入口在计划页右上角。 */
export function QuickLogSheet() {
  const {
    state, latestWeight, proteinToday, openSheet, closeSheet, go, startWorkout,
  } = useApp();
  const now = new Date();
  const dow = ((now.getDay() + 6) % 7) + 1;
  // 与首页/计划页同口径：轮换制按 A/B/C 接下一个，不按星期硬选
  const next = nextRoutineForState(state, now);
  const isRotation = state.settings.planMode === "rotation";
  const when = !next ? "" : isRotation ? "下一练"
    : next.weekday === dow ? "今天"
    : (next.weekday - dow + 7) % 7 === 1 ? "明天" : WEEK[next.weekday];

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
          <div className="t serif">{state.active ? "继续训练" : !isRotation && next && next.weekday === dow ? "开始今日训练" : "开始下次训练"}</div>
          <div className="s">{state.active ? state.active.name : next ? `${when} · ${next.name}` : "先去选一套计划"}</div>
        </button>
        <button className="tile" onClick={() => openSheet(<SmartAddCard inSheet />)}>
          <svg className="ic-gold" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><rect x="9" y="3" width="6" height="11" rx="3" /><path d="M5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21M8.5 21h7" /></svg>
          <div className="t serif">语音记动作</div>
          <div className="s">说一句，如「卧推三组五次八十公斤」</div>
        </button>
      </div>
      <div className="quicklinks">
        <button className="quicklink" onClick={() => go("stats", "home")}>
          <span className="t serif">数据分析</span>
          <span className="s">容量趋势 · PR</span>
          <span className="arrow" aria-hidden="true">→</span>
        </button>
        <button className="quicklink" onClick={() => go("muscle", "home")}>
          <span className="t serif">肌肉量统计</span>
          <span className="s">肌肉图 · 周组数</span>
          <span className="arrow" aria-hidden="true">→</span>
        </button>
      </div>
    </>
  );
}
