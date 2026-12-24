import { dailyQuote, WEEK } from "./core/seed";
import { GlassTabBar } from "./components/GlassTabBar";
import { RestTimer, SheetHost, Toast } from "./components/bits";
import { CoachPage } from "./pages/Coach";
import { FoodPage } from "./pages/Food";
import { HomePage } from "./pages/Home";
import { MorePage } from "./pages/More";
import { PlanPage } from "./pages/Plan";
import { TrainPage } from "./pages/Train";
import { AppProvider, useApp, type Page } from "./store";

const PAGE_TITLES: Partial<Record<Page, string>> = {
  plan: "训练计划",
  food: "饮食账本",
  more: "附录 · 更多",
};

function Masthead() {
  const { page, go, state } = useApp();
  const d = new Date();
  const dow = ((d.getDay() + 6) % 7) + 1;
  const dateLine = `${d.getMonth() + 1} 月 ${d.getDate()} 日 · ${WEEK[dow]}`;

  if (page === "home") {
    return (
      <header>
        <div className="masthead">
          <div className="topline">
            <span>
              <span className="pulsedot" />
              &nbsp; {dateLine} · {state.settings.heightCm}cm
            </span>
            {/* 教练入口：首页最顶部，朱砂印章按钮；底栏五格不变 */}
            <button className="coachbtn" onClick={() => go("coach")}>教练</button>
          </div>
          <h1 className="serif quote">
            {dailyQuote()}
            <span className="period">。</span>
          </h1>
          <div className="quotetag">增肌变壮</div>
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
        <h1 className="serif">{PAGE_TITLES[page] ?? ""}</h1>
      </div>
    </header>
  );
}

function Pages() {
  const { page } = useApp();
  return (
    <main id="pages" key={page}>
      {page === "home" && <HomePage />}
      {page === "plan" && <PlanPage />}
      {page === "train" && <TrainPage />}
      {page === "food" && <FoodPage />}
      {page === "more" && <MorePage />}
      {page === "coach" && <CoachPage />}
    </main>
  );
}

export default function App() {
  return (
    <AppProvider>
      <div id="app">
        <Masthead />
        <Pages />
        <footer className="note">
          增肌变壮 v0.3 · 数据只存在这台设备里
          <br />
          本地优先，Supabase 同步开练前一周接入
        </footer>
      </div>
      <GlassTabBar />
      <RestTimer />
      <SheetHost />
      <Toast />
    </AppProvider>
  );
}
