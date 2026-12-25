import { Suspense, lazy, useEffect, useRef, useState } from "react";
import { loadCoachSeen, shouldShowCoachBadge } from "./core/coachBadge";
import { loadPrefs } from "./core/prefs";
import { applyAppearance } from "./core/appearance";
import { FESTIVAL_THEME_EMOJI, festivalThemeOf } from "./core/festival";
import { loadThemeMode, resolveTheme, setThemeMode, systemPrefersDark } from "./core/theme";
import { dailyQuote } from "./core/seed";
import { LOGO_URL } from "./core/logo";
import { GlassTabBar } from "./components/GlassTabBar";
import { RestTimer, SheetHost, Toast } from "./components/bits";
import { HomeTour } from "./components/Tour";
import { FoodSheet, UpdateAvailable, WeightSheet } from "./components/sheets";
import { shortcutRoute } from "./core/shortcut";
import { consumeShortcutTarget, onShortcut } from "./native/shortcut";
import { autoCheckForUpdate } from "./core/update";
import { FoodPage } from "./pages/Food";
import { HomePage } from "./pages/Home";
import { MorePage } from "./pages/More";
import { PlanPage } from "./pages/Plan";
import { TrainPage } from "./pages/Train";
// 非首屏页懒加载：底栏五页（首页/计划/训练/饮食/附录）随主包，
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
import { AppProvider, useApp, type Page } from "./store";
import { ErrorBoundary } from "./components/ErrorBoundary";
import { onMediaKey } from "./native/voice";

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
  const { page, go, state } = useApp();
  const [resolved, setResolved] = useState(() =>
    resolveTheme(loadThemeMode(), systemPrefersDark()),
  );
  const toggleTheme = () => {
    const next = resolved === "dark" ? "light" : "dark";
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
          {(page === "settings" || page === "muscle" || page === "tutorial" || page === "library" || page === "superset" || page === "stats" || page === "photos" || page === "tools") && (
            <button className="backbtn" onClick={() => go(page === "settings" ? "home" : "more")} aria-label="返回">←</button>
          )}
          <h1 className="serif">{PAGE_TITLES[page] ?? ""}</h1>
        </div>
      </div>
    </header>
  );
}

/** 启动自动检查更新：原生环境延迟几秒、每天最多一次，有新版才弹窗。 */
function AutoUpdateCheck() {
  const { openSheet, showOnboarding } = useApp();
  useEffect(() => {
    if (showOnboarding) return;
    const t = window.setTimeout(() => {
      autoCheckForUpdate().then((info) => {
        if (info) openSheet(<UpdateAvailable info={info} />);
      }).catch(() => { /* 没网静默，不挡训练 */ });
    }, 4000);
    return () => window.clearTimeout(t);
  }, [showOnboarding, openSheet]);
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
 * 耳机媒体键：训练中播放/暂停键打卡当前组第一组未打卡正式组，
 * 下一曲跳到下一个动作。经 MediaSession 转发（FreeBuds 5i 真机待验）。
 */
function EarbudHandler() {
  const { state, trainIndex, toggleSet, advanceAfterFly, toast } = useApp();
  const ref = useRef({ state, trainIndex, toggleSet, advanceAfterFly, toast });
  ref.current = { state, trainIndex, toggleSet, advanceAfterFly, toast };
  useEffect(() => onMediaKey((action) => {
    const cur = ref.current;
    const active = cur.state.active;
    if (!active) return;
    if (action === "nexttrack") { cur.advanceAfterFly(false); return; }
    if (action === "play" || action === "pause") {
      const entry = active.entries[cur.trainIndex];
      const si = entry?.sets.findIndex((x) => !x.warmup && !x.done) ?? -1;
      if (si >= 0) cur.toggleSet(cur.trainIndex, si);
      else cur.toast("这个动作组都打完了");
    }
  }), []);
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
      </Suspense>
    </main>
  );
}

export default function App() {
  // 跨天后节日主题/简洁模式属性自动刷新（每分钟查一次日期变化）
  useEffect(() => {
    let day = new Date().getDate();
    const t = window.setInterval(() => {
      const now = new Date();
      if (now.getDate() !== day) {
        day = now.getDate();
        applyAppearance();
      }
    }, 60_000);
    return () => window.clearInterval(t);
  }, []);
  return (
    <ErrorBoundary>
    <AppProvider>
      <div id="app">
      <Splash />
        <Masthead />
        <Pages />
        <footer className="note">
          二十斤 v0.5 · 数据只存在这台设备里
          <br />
          本地优先，Supabase 同步开练前一周接入
        </footer>
      </div>
      <OnboardingGate />
      <ShortcutHandler />
      <EarbudHandler />
      <AutoUpdateCheck />
      <HomeTour />
      <GlassTabBar />
      <RestTimer />
      <SheetHost />
      <Toast />
    </AppProvider>
    </ErrorBoundary>
  );
}
