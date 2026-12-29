import { Suspense, lazy, useEffect, useRef, useState, type ReactNode } from "react";
import { loadCoachSeen, shouldShowCoachBadge } from "./core/coachBadge";
import { loadPrefs } from "./core/prefs";
import { applyAppearance } from "./core/appearance";
import { FESTIVAL_THEME_EMOJI, festivalThemeOf } from "./core/festival";
import { currentResolvedTheme, setThemeMode, subscribeTheme } from "./core/theme";
import { APP_VERSION, dailyQuote } from "./core/seed";
import { LOGO_URL } from "./core/logo";
import { GlassTabBar } from "./components/GlassTabBar";
import { RestTimer, SheetHost, Toast } from "./components/bits";
import { HomeTour } from "./components/Tour";
import { FoodSheet, UpdateAvailable, WeightSheet } from "./components/sheets";
import { shortcutRoute } from "./core/shortcut";
import { consumeShortcutTarget, onShortcut } from "./native/shortcut";
import { autoCheckForUpdate } from "./core/update";
import {
  getUpdateDownloadStatus, loadPendingDownload, onUpdateDownloadComplete,
} from "./native/updateDownload";
import { migratePlaintextAiKeys } from "./native/secrets";
import { FoodPage } from "./pages/Food";
import { HomePage } from "./pages/Home";
import { MorePage } from "./pages/More";
import { PlanPage } from "./pages/Plan";
import { TrainPage } from "./pages/Train";
// 非首屏页懒加载：底栏四页与附录（计划页右上角进）随主包，
// 附录子页/教练/设置/向导点开才加载对应 chunk（本地资产，无网络依赖）。
const CoachPage = lazy(() =>
  import("./pages/Coach").then((m) => ({ default: m.CoachPage })));
const LibraryPage = lazy(() =>
  import("./pages/Library").then((m) => ({ default: m.LibraryPage })));
const MusclePage = lazy(() =>
  import("./pages/Muscle").then((m) => ({ default: m.MusclePage })));
const StatsPage = lazy(() =>
  import("./pages/Stats").then((m) => ({ default: m.StatsPage })));
const PhotosPage = lazy(() =>
  import("./pages/Photos").then((m) => ({ default: m.PhotosPage })));
const SupersetPage = lazy(() =>
  import("./pages/Superset").then((m) => ({ default: m.SupersetPage })));
const SettingsPage = lazy(() =>
  import("./pages/Settings").then((m) => ({ default: m.SettingsPage })));
const TutorialPage = lazy(() =>
  import("./pages/Tutorial").then((m) => ({ default: m.TutorialPage })));
const Onboarding = lazy(() =>
  import("./pages/Onboarding").then((m) => ({ default: m.Onboarding })));
const ToolsPage = lazy(() =>
  import("./pages/Tools").then((m) => ({ default: m.ToolsPage })));
const HistoryPage = lazy(() =>
  import("./pages/History").then((m) => ({ default: m.HistoryPage })));
const ProfilePage = lazy(() =>
  import("./pages/Profile").then((m) => ({ default: m.ProfilePage })));
import { AppProvider, useApp, type Page } from "./store";
import { ErrorBoundary } from "./components/ErrorBoundary";
import {
  consumePendingEarbudKey, listenCandidates, onEarbudKey, onMediaKey, onVoiceState,
  speak, speakWait, startEarbudSession, stopEarbudSession, stopListening,
} from "./native/voice";
import { parseSmartAdd, type SmartAdd } from "./core/p2";
import { isFinishConfirmEcho, parseFinishConfirm, parseVoiceCommand, pickVoiceCandidate, resolveFinishConfirm } from "./core/voiceCommand";
import { executeVoiceCommand, finishExerciseNow, writeSmartAdd } from "./components/SmartAdd";
import { shouldUseVoiceAiFallback, voiceAiResultLabel, type VoiceAiResult } from "./core/voiceAi";
import { parseUnknownVoiceWithAi } from "./components/voiceAiFallback";
import type { VoiceCommand } from "./core/voiceCommand";

const PAGE_TITLES: Partial<Record<Page, string>> = {
  plan: "训练计划",
  food: "饮食账本",
  more: "附录 · 更多",
  settings: "设置",
  muscle: "肌肉量统计",
  tutorial: "使用教程",
  library: "动作库",
  superset: "超级组编排",
  stats: "数据分析",
  photos: "进度照片",
  tools: "手账工具",
  history: "历史记录",
  profile: "数字档案",
};

function Splash() {
  const [gone, setGone] = useState(false);
  useEffect(() => {
    const t = window.setTimeout(() => setGone(true), 1250);
    return () => window.clearTimeout(t);
  }, []);
  if (gone) return null;
  return (
    <div className="splash" aria-hidden="true">
      <img className="splash-logo" src={LOGO_URL} alt="" />
      <div className="splash-word serif">健身手账 · 记录每一次进步</div>
      
    </div>
  );
}

function Masthead() {
  const { page, go, goBack, state } = useApp();
  const [resolved, setResolved] = useState(currentResolvedTheme);
  // 设置页改主题 / system 时系统明暗变化都要同步小窗图标，否则要点两次才对齐
  useEffect(() => subscribeTheme((r) => setResolved(r)), []);
  const toggleTheme = () => {
    const next = currentResolvedTheme() === "dark" ? "light" : "dark";
    setResolved(setThemeMode(next));
  };

  if (page === "home") {
    return (
      <header>
        <div className="masthead">
          <div className="topline">
            <span className="mastbrand serif"><img className="mastlogo" src={LOGO_URL} alt="" />二十斤</span>
            <span className="topline-actions">
              {/* 教练入口：首页最顶部，朱砂印章按钮；有新建议时叠流动玻璃徽章 */}
              <span className="coachwrap">
                <button className="coachbtn" data-tour="coach" onClick={() => go("coach")}>教练</button>
                {shouldShowCoachBadge(state, loadCoachSeen()) && (
                  <span className="glassbadge">新建议</span>
                )}
              </span>
              {/* 主题快捷切换：教练章与设置齿轮之间，太阳/月亮玻璃钮 */}
              <button
                className="gearbtn themebtn"
                onClick={toggleTheme}
                aria-label={resolved === "dark" ? "切换到浅色" : "切换到深色"}
              >
                <span className={`miniporthole ${resolved}`} aria-hidden="true">
                  <span className="miniporthole-sky" />
                  <span className="miniporthole-shade" />
                </span>
              </button>
              <button
                className="gearbtn"
                onClick={() => go("settings")}
                aria-label="设置"
              >
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <circle cx="12" cy="12" r="3.2" />
                  <path d="M12 2.8v3M12 18.2v3M2.8 12h3M18.2 12h3M5.5 5.5l2.1 2.1M16.4 16.4l2.1 2.1M18.5 5.5l-2.1 2.1M7.6 16.4l-2.1 2.1" />
                </svg>
              </button>
            </span>
          </div>
          {(() => {
            const prefs = loadPrefs();
            const found = festivalThemeOf(new Date());
            const ft = found && (!prefs.simpleMode || found.themeId === "spring")
              ? found
              : null;
            return ft ? (
              <div className="festivalbadge-row">
                <span className="festivalbadge">
                  {FESTIVAL_THEME_EMOJI[ft.themeId]} {ft.festival.name}
                  {ft.daysUntil === 0 ? "快乐" : `将至 · 还有 ${ft.daysUntil} 天`}
                </span>
              </div>
            ) : null;
          })()}
          {loadPrefs().showQuote && !loadPrefs().simpleMode && (
            <h1 className="serif quote" data-tour="quote">
              {dailyQuote()}
              <span className="period">。</span>
            </h1>
          )}
        </div>
      </header>
    );
  }
  if (page === "train" || page === "coach") return null;
  return (
    <header>
      <div className="pagehead">
        <div className="topline">
          <span className="mono">健身手账 · TRAINING JOURNAL</span>
          <span className="mono">VOL. 01</span>
        </div>
        <div className="titlerow">
          {(page === "more" || page === "settings" || page === "muscle" || page === "tutorial" || page === "library" || page === "superset" || page === "stats" || page === "photos" || page === "tools" || page === "history" || page === "profile") && (
            <button className="backbtn" onClick={goBack} aria-label="返回">←</button>
          )}
          <h1 className="serif">{PAGE_TITLES[page] ?? ""}</h1>
          {page === "plan" && (
            <button
              className="chip"
              style={{ marginLeft: "auto" }}
              onClick={() => go("more")}
              aria-label="附录 · 更多"
            >
              <span style={{ color: "var(--red)" }} className="mono">§ </span>
              附录 · 更多
            </button>
          )}
        </div>
      </div>
    </header>
  );
}

/**
 * 更新弹层去重：自动检查与下载完成监听共用一个打开入口，
 * 弹层已在栈里（未卸载）时不再 push 第二层相同的。
 */
let updateSheetOpen = false;
function UpdateSheet({ info }: { info: Parameters<typeof UpdateAvailable>[0]["info"] }) {
  useEffect(() => () => { updateSheetOpen = false; }, []);
  return <UpdateAvailable info={info} />;
}
function openUpdateSheet(
  openSheet: (node: ReactNode) => void,
  info: Parameters<typeof UpdateAvailable>[0]["info"],
): void {
  if (updateSheetOpen) return;
  updateSheetOpen = true;
  openSheet(<UpdateSheet info={info} />);
}

/** 启动自动检查更新：原生环境延迟几秒、每天最多一次，有新版才弹窗。 */
function AutoUpdateCheck() {
  const { openSheet, showOnboarding } = useApp();
  useEffect(() => {
    if (showOnboarding) return;
    const t = window.setTimeout(() => {
      autoCheckForUpdate().then((info) => {
        if (info) openUpdateSheet(openSheet, info);
      }).catch(() => { /* 没网静默，不挡训练 */ });
    }, 4000);
    return () => window.clearTimeout(t);
  }, [showOnboarding, openSheet]);
  return null;
}

/**
 * 后台下载完成监听：弹层关了下载也继续，完成时弹回更新弹层拉起安装。
 * 弹层还开着时它自己轮询+自动安装，去重入口不会再叠一层相同的。
 */
function UpdateDownloadWatcher() {
  const { openSheet, toast } = useApp();
  useEffect(() => onUpdateDownloadComplete((id) => {
    const pending = loadPendingDownload();
    if (!pending || pending.id !== id) return;
    getUpdateDownloadStatus(id).then((s) => {
      if (s.status === "success") {
        toast(`v${pending.info.version} 下载完成`);
        openUpdateSheet(openSheet, pending.info);
      } else if (s.status === "failed") {
        toast("更新下载失败，检查网络后重试");
      }
    }).catch(() => undefined);
  }), [openSheet, toast]);
  return null;
}

/**
 * 桌面长按快捷方式落点：启动/回前台/热启动事件时消费原生暂存目标
 * （取走即清，只跳一次）。向导期间不消费，目标留在原生侧，
 * 向导完成后再跳，不挡首次设置。
 */
function ShortcutHandler() {
  const { go, openSheet, showOnboarding } = useApp();
  const onboardingRef = useRef(showOnboarding);
  onboardingRef.current = showOnboarding;

  const consume = () => {
    if (onboardingRef.current) return;
    void consumeShortcutTarget().then((target) => {
      if (!target) return;
      const route = shortcutRoute(target);
      go(route.page);
      if (route.sheet === "weight") openSheet(<WeightSheet />);
      else if (route.sheet === "food") openSheet(<FoodSheet />);
    });
  };
  const consumeRef = useRef(consume);
  consumeRef.current = consume;

  useEffect(() => {
    const consume = () => consumeRef.current();
    consume(); // 冷启动：长按快捷方式进来的目标在这里跳
    const off = onShortcut(consume); // 热启动：进程活着时点击即时跳
    const onVisible = () => {
      if (document.visibilityState === "visible") consume();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      off();
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, []);

  // 向导刚完成：补消费向导期间攒下的快捷方式目标
  const wasOnboarding = useRef(showOnboarding);
  useEffect(() => {
    if (wasOnboarding.current && !showOnboarding) consumeRef.current();
    wasOnboarding.current = showOnboarding;
  }, [showOnboarding]);

  return null;
}

/**
 * 耳机语音（原生 MediaSession 优先，Web MediaSession 兜底）：
 * 训练中只接耳机播放/暂停键（双击）触发语音识别；
 * 识别结果在屏幕上点确认，不用耳机确认，也不管其他媒体键。
 * 识别文本先过指令解析（再来一组/加两点五公斤…）直接执行，
 * 动作句走 parseSmartAdd 弹确认卡，点确认才写入。
 */
function VoiceConfirmSheet({ parsed, onDone }: { parsed: SmartAdd; onDone: () => void }) {
  const app = useApp();
  const onDoneRef = useRef(onDone);
  onDoneRef.current = onDone;
  // 点背景/✕关掉也要清 pending，否则耳机键一直被挡
  useEffect(() => () => onDoneRef.current(), []);
  return (
    <div>
      <h3 className="serif">语音识别到</h3>
      <p className="muted">在屏幕上点确认写入。说错了就关掉重说。</p>
      <div className="toolconfirm">
        <b className="serif">{parsed.name}</b>
        <span>{parsed.sets} 组 × {parsed.reps} 次 @ {parsed.weight}kg</span>
        <button className="btn redbtn" onClick={() => {
          if (writeSmartAdd(app, parsed, "active")) app.toast(`「${parsed.name}」已写入`);
          onDone();
          app.closeSheet();
        }}>确认写入当前训练</button>
        <button className="btn ghost" onClick={() => { onDone(); app.closeSheet(); }}>取消</button>
      </div>
    </div>
  );
}

/** AI 兜底解析结果确认：AI 理解成什么先给用户看，点了确认才执行。 */
function AiVoiceConfirmSheet({ heard, result, onConfirm, onCancel, onUnmount }: {
  heard: string;
  result: VoiceAiResult;
  onConfirm: () => void;
  onCancel: () => void;
  onUnmount: () => void;
}) {
  const onUnmountRef = useRef(onUnmount);
  onUnmountRef.current = onUnmount;
  useEffect(() => () => onUnmountRef.current(), []);
  return (
    <div>
      <h3 className="serif">AI 这么理解</h3>
      <p className="muted">你说：「{heard}」本地没听懂，AI 解析如下，确认才执行。</p>
      <div className="toolconfirm">
        <b className="serif">{voiceAiResultLabel(result)}</b>
        <button className="btn redbtn" onClick={onConfirm}>确认执行</button>
        <button className="btn ghost" onClick={onCancel}>不是这个，取消</button>
      </div>
    </div>
  );
}

function FinishConfirmSheet({ remaining, onPick, onUnmount }: {
  remaining: number;
  onPick: (mode: "all" | "skipOnly") => void;
  onUnmount: () => void;
}) {
  const onUnmountRef = useRef(onUnmount);
  onUnmountRef.current = onUnmount;
  // 点背景/✕/返回/切页卸载也要取消待确认：否则 8 秒超时仍会自动
  // 切动作并播报，耳机监听位也被一直占住（与另两个确认弹层一致）
  useEffect(() => () => onUnmountRef.current(), []);
  return (
    <div>
      <h3 className="serif">还剩 {remaining} 组</h3>
      <p className="muted">说「确认」全部记完，或说「只跳过」；也可以点下面按钮。听不清默认只跳过。</p>
      <div className="toolconfirm">
        <button className="btn redbtn" onClick={() => onPick("all")}>剩余组全部打卡</button>
        <button className="btn ghost" onClick={() => onPick("skipOnly")}>只切下一个</button>
      </div>
    </div>
  );
}

function EarbudHandler() {
  const app = useApp();
  const ref = useRef(app);
  ref.current = app;
  const pendingRef = useRef<SmartAdd | null>(null);
  const aiPendingRef = useRef(false);
  const listeningRef = useRef(false);
  // 识别代次：超时/点按钮/训练结束/卸载都作废在途识别，迟到结果不执行
  const listenGenRef = useRef(0);
  const cancelListening = () => {
    listenGenRef.current += 1;
    listeningRef.current = false;
    void stopListening();
  };
  const activeStartedAt = app.state.active?.startedAt ?? null;

  // 训练开始/结束、设置开关变化、回前台时同步原生耳机会话。
  useEffect(() => {
    const syncSession = () => {
      if (activeStartedAt !== null && loadPrefs().earbudVoice) {
        void startEarbudSession();
      } else {
        cancelListening();
        void stopEarbudSession();
      }
    };
    const onVisible = () => {
      if (document.visibilityState !== "visible") return;
      syncSession();
      if (activeStartedAt !== null && loadPrefs().earbudVoice) {
        void consumePendingEarbudKey().then((a) => {
          if (a) window.dispatchEvent(new CustomEvent("earbud-pending-key", { detail: a }));
        });
      }
    };
    syncSession();
    window.addEventListener("app-prefs-changed", syncSession);
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      window.removeEventListener("app-prefs-changed", syncSession);
      document.removeEventListener("visibilitychange", onVisible);
      cancelListening();
      void stopEarbudSession();
    };
  }, [activeStartedAt]);

  useEffect(() => {
    // 离线→在线→系统界面回退明示，不静默切换
    const offVoiceState = onVoiceState((state, detail) => {
      if (!listeningRef.current) return;
      if (state === "retryOnline") ref.current.toast("离线识别失败，切系统在线识别…");
      else if (state === "retryIntent") ref.current.toast("切系统识别界面…");
      else if (state === "listening" && detail?.mode) {
        ref.current.toast(`听着…（${detail.mode}）说动作或指令`);
      }
    });
    // 执行指令（含完成动作剩多组的语音确认）；本地解析与 AI 兜底确认后共用
    const runCommand = (cmd: VoiceCommand) => {
      const latest = ref.current;
      const res = executeVoiceCommand(latest, cmd);
      if (res?.confirmRemaining) {
        let settled = false;
        const cancelPending = () => {
          if (settled) return;
          settled = true;
          cancelListening(); // 释放耳机监听位 + 作废在途识别，超时不再执行
        };
        const pick = (mode: "all" | "skipOnly", defaulted = false) => {
          if (settled) return;
          settled = true;
          cancelListening();
          const cur = ref.current;
          const msg = finishExerciseNow(cur, mode);
          cur.closeSheet();
          cur.toast(msg);
          if (loadPrefs().voiceFeedback) {
            speak(defaulted ? `没听清，只跳过。${msg}` : msg);
          }
        };
        latest.openSheet(
          <FinishConfirmSheet
            remaining={res.confirmRemaining} onPick={pick} onUnmount={cancelPending}
          />,
        );
        // V1 自回声：等提问 TTS 真正播完再开麦（旧写法固定 2600ms，
        // 提问没念完就开麦会把自己的播报收回去误触发）；播报关着则
        // 没有回声源，直接开麦。候选再过一道回声过滤兜底。
        void (async () => {
          // 等播报期间先占住监听位，耳机键并发触发不另开一路识别
          listeningRef.current = true;
          if (loadPrefs().voiceFeedback) await speakWait(res.msg);
          if (settled) { listeningRef.current = false; return; }
          const confirmGen = ++listenGenRef.current;
          const timeout = new Promise<null>((r) =>
            window.setTimeout(() => r(null), 8000));
          try {
            const result = await Promise.race([
              listenCandidates("confirm").catch(() => null), timeout,
            ]);
            if (settled) return;
            if (result === null) {
              cancelListening();
              pick("skipOnly", true);
              return;
            }
            if (confirmGen !== listenGenRef.current) return;
            const answer = result.alternatives
              .filter((a) => !isFinishConfirmEcho(a, res.msg))
              .map((a) => parseFinishConfirm(a)).find(Boolean) ?? null;
            const resolved = resolveFinishConfirm(answer);
            pick(resolved.action, resolved.defaulted);
          } finally {
            listeningRef.current = false;
          }
        })();
      } else if (res) {
        latest.toast(res.msg);
        if (loadPrefs().voiceFeedback) speak(res.msg);
      }
    };
    const handleKey = () => {
      const cur = ref.current;
      if (!loadPrefs().earbudVoice || !cur.state.active) return;
      if (pendingRef.current || aiPendingRef.current) {
        cur.toast("识别结果在屏幕上点确认");
        return;
      }
      if (listeningRef.current) return;
      listeningRef.current = true;
      const gen = ++listenGenRef.current;
      const startedAt = cur.state.active.startedAt;
      cur.toast("听着…说动作或指令");
      // 耳机指令走 command 短口令档：说完快速结束，不强制录满长句窗口
      void listenCandidates("command")
        .then(async (result) => {
          if (gen !== listenGenRef.current) return; // 已取消/超时，迟到结果丢弃
          if (ref.current.state.active?.startedAt !== startedAt) return;
          const picked = pickVoiceCandidate(result.alternatives, parseSmartAdd);
          if (picked.ambiguous) {
            ref.current.toast("听到了两种指令，没敢执行，再说一次");
            return;
          }
          const heard = picked.text;
          const latest = ref.current;
          const cmd = parseVoiceCommand(heard);
          if (cmd) {
            runCommand(cmd);
            return;
          }
          const parsed = parseSmartAdd(heard);
          if (parsed) {
            pendingRef.current = parsed;
            latest.openSheet(
              <VoiceConfirmSheet parsed={parsed} onDone={() => { pendingRef.current = null; }} />,
            );
            if (loadPrefs().voiceFeedback) {
              speak(`识别到${parsed.name}${parsed.sets}组${parsed.reps}次${parsed.weight}公斤，请在屏幕上确认`);
            }
          } else if (loadPrefs().voiceAiFallback && shouldUseVoiceAiFallback(heard)) {
            // 本地没听懂：送已配 AI 解析成现有指令，确认后才执行
            latest.toast(`本地没听懂，问 AI 解析「${heard}」…`);
            try {
              const active = ref.current.state.active;
              const aiResult = await parseUnknownVoiceWithAi(heard, {
                currentExercise: active?.entries[ref.current.trainIndex]?.name,
                exercises: active?.entries.map((e) => e.name),
              });
              if (gen !== listenGenRef.current) return;
              if (ref.current.state.active?.startedAt !== startedAt) return;
              if (!aiResult) {
                ref.current.toast(`AI 也没解析出来「${heard}」，换个说法或说「再来一组」`);
                if (loadPrefs().voiceFeedback) speak("没听懂，换个说法");
                return;
              }
              aiPendingRef.current = true;
              const done = () => { aiPendingRef.current = false; };
              ref.current.openSheet(
                <AiVoiceConfirmSheet
                  heard={heard}
                  result={aiResult}
                  onCancel={() => { done(); ref.current.closeSheet(); }}
                  onUnmount={done}
                  onConfirm={() => {
                    done();
                    ref.current.closeSheet();
                    if (aiResult.type === "smartAdd") {
                      if (writeSmartAdd(ref.current, aiResult.smart, "active")) {
                        ref.current.toast(`「${aiResult.smart.name}」已写入`);
                      }
                    } else {
                      runCommand(aiResult.cmd);
                    }
                  }}
                />,
              );
              if (loadPrefs().voiceFeedback) {
                speak(`AI 理解为${voiceAiResultLabel(aiResult)}，请在屏幕上确认`);
              }
            } catch (e) {
              if (gen !== listenGenRef.current) return;
              ref.current.toast(e instanceof Error ? e.message : "AI 解析失败，换个说法");
            }
          } else {
            latest.toast(`没听懂「${heard}」，试试「卧推三组五次八十公斤」或「再来一组」`);
          }
        })
        .catch((e: unknown) => {
          if (gen !== listenGenRef.current) return;
          ref.current.toast(e instanceof Error ? e.message : "语音识别失败，先用文字版");
        })
        .finally(() => { listeningRef.current = false; });
    };
    const offNative = onEarbudKey(handleKey);
    const onPending = (e: Event) => {
      if ((e as CustomEvent<string>).detail === "playPause") handleKey();
    };
    window.addEventListener("earbud-pending-key", onPending);
    const offWeb = onMediaKey(handleKey);
    return () => {
      offNative(); offWeb(); offVoiceState();
      window.removeEventListener("earbud-pending-key", onPending);
      cancelListening();
    };
  }, []);
  return null;
}

function PageFallback() {
  return (
    <div className="card" role="status">
      <p className="muted" style={{ margin: 0 }}>翻页中…</p>
    </div>
  );
}

function OnboardingGate() {
  const { showOnboarding } = useApp();
  return showOnboarding ? (
    <Suspense fallback={null}><Onboarding /></Suspense>
  ) : null;
}

function Pages() {
  const { page } = useApp();
  return (
    <main id="pages" key={page}>
      <Suspense fallback={<PageFallback />}>
      {page === "home" && <HomePage />}
      {page === "plan" && <PlanPage />}
      {page === "train" && <TrainPage />}
      {page === "food" && <FoodPage />}
      {page === "more" && <MorePage />}
      {page === "coach" && <CoachPage />}
      {page === "settings" && <SettingsPage />}
      {page === "muscle" && <MusclePage />}
      {page === "tutorial" && <TutorialPage />}
      {page === "library" && <LibraryPage />}
      {page === "superset" && <SupersetPage />}
      {page === "stats" && <StatsPage />}
      {page === "photos" && <PhotosPage />}
      {page === "tools" && <ToolsPage />}
      {page === "history" && <HistoryPage />}
      {page === "profile" && <ProfilePage />}
      </Suspense>
    </main>
  );
}

export default function App() {
  // 旧版明文 AI Key 启动即迁移为 Keystore 密文；失败保留明文下次重试，不打扰
  useEffect(() => {
    void migratePlaintextAiKeys().catch(() => undefined);
  }, []);
  // 跨午夜刷新：节日主题属性 + 触发整树重渲染（首页「今天」/蛋白质/
  // 刊头按新日期现算，不停在昨天）。每分钟查 + 回前台补查（后台整夜
  // 定时器被冻结，靠 visibilitychange/focus 兜底）。
  const [, setDayTick] = useState(0);
  useEffect(() => {
    let day = new Date().toDateString();
    const check = () => {
      const now = new Date().toDateString();
      if (now !== day) {
        day = now;
        applyAppearance();
        setDayTick((n) => n + 1);
      }
    };
    const t = window.setInterval(check, 60_000);
    const onVisible = () => {
      if (document.visibilityState === "visible") check();
    };
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("focus", check);
    return () => {
      window.clearInterval(t);
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("focus", check);
    };
  }, []);
  return (
    <ErrorBoundary>
    <AppProvider>
      <div id="app">
      <Splash />
        <Masthead />
        <Pages />
        <footer className="note">
          二十斤 v{APP_VERSION} · 数据只存在这台设备里
        </footer>
      </div>
      <OnboardingGate />
      <ShortcutHandler />
      <EarbudHandler />
      <AutoUpdateCheck />
      <UpdateDownloadWatcher />
      <HomeTour />
      <GlassTabBar />
      <RestTimer />
      <SheetHost />
      <Toast />
    </AppProvider>
    </ErrorBoundary>
  );
}
