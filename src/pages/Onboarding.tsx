import { useState } from "react";
import { useBackHandler } from "../components/useBackHandler";
import { LOGO_URL } from "../core/logo";
import {
  recommendNovice, type Gender, type PlanTemplate,
} from "../core/templates";
import { loadPrefs, updatePrefs } from "../core/prefs";
import { PROTEIN_PER_KG } from "../core/goal";
import type { Routine } from "../core/types";
import { useApp } from "../store";
import { PlanImportBox, TemplateCard, TemplateLibrary } from "../components/planTools";

/**
 * 首次向导：新手/老手分流。
 * 新手：身高体重目标 → 每周几天 → 目标 → 推荐模板一键采用。
 * 老手：有计划→导入；没有→老手模板库 → 补身体数据（可跳过）。
 * 第一屏底部「导入我的数据」；右上角可跳过。
 */

type Step =
  | "gender" | "who" | "novice-body" | "novice-days" | "novice-goal" | "novice-template"
  | "vet-hasplan" | "vet-import" | "vet-templates" | "vet-body" | "import";

type Goal = "gain" | "lose" | "keep";
const proteinFactor = (g: Goal) =>
  PROTEIN_PER_KG[g === "keep" ? "maintain" : g];

export function Onboarding() {
  const { completeOnboarding, setShowOnboarding, toast } = useApp();
  const [step, setStep] = useState<Step>("gender");
  const [history, setHistory] = useState<Step[]>([]);
  const [height, setHeight] = useState("");
  const [weight, setWeight] = useState("");
  const [target, setTarget] = useState("");
  const [days, setDays] = useState(3);
  const [goal, setGoal] = useState<Goal>("gain");
  const [picked, setPicked] = useState<PlanTemplate | null>(null);
  const [pickedRoutines, setPickedRoutines] = useState<Routine[] | null>(null);
  const [gender, setGender] = useState<Gender>(loadPrefs().gender);
  const chooseGender = (g: Gender) => {
    setGender(g);
    updatePrefs({ gender: g });
    go("who");
  };

  const go = (next: Step) => { setHistory([...history, step]); setStep(next); };
  const back = () => {
    const prev = history[history.length - 1];
    if (prev) { setHistory(history.slice(0, -1)); setStep(prev); }
  };
  const skip = () => {
    updatePrefs({ onboarded: true });
    setShowOnboarding(false);
    toast("已跳过，之后在计划页选计划就行");
  };
  // 系统返回：向导内退一步；第一步给跳过确认，不死吞无反馈
  useBackHandler(true, () => {
    if (history.length === 0) {
      if (window.confirm("暂时跳过新手设置？之后可在设置里重新进入向导或选计划。")) {
        skip();
      }
      return true;
    }
    back();
    return true;
  });
  // 身体数据范围校验：填了但越界返回 null 拦截，不悄悄丢弃也不写坏账本
  const bodyData = (): {
    heightCm?: number; weight?: number; targetWeight?: number;
  } | null => {
    const parse = (s: string, min: number, max: number) => {
      if (!s.trim()) return undefined;
      const n = Number(s);
      return Number.isFinite(n) && n >= min && n <= max
        ? Math.round(n * 100) / 100 : NaN;
    };
    const h = parse(height, 80, 240);
    const w = parse(weight, 20, 300);
    const t = parse(target, 20, 300);
    if ([h, w, t].some((x) => typeof x === "number" && Number.isNaN(x))) {
      return null;
    }
    return {
      ...(h !== undefined ? { heightCm: h } : {}),
      ...(w !== undefined ? { weight: w } : {}),
      ...(t !== undefined ? { targetWeight: t } : {}),
    };
  };
  const bodyOrToast = () => {
    const body = bodyData();
    if (!body) {
      toast("请检查身高体重范围（身高 80–240cm，体重 20–300kg）");
    }
    return body;
  };
  const finishNovice = (t: PlanTemplate, routines: Routine[]) => {
    const body = bodyOrToast();
    if (!body) return;
    completeOnboarding({
      ...body,
      routines,
      // 不把自动系数算出的目标写死成手动值：proteinTarget 保持 0=自动，
      // 之后体重变化按新体重与目标系数自动算（设置里填 0 也可恢复自动）。
      goal: goal === "keep" ? "maintain" : goal,
    });
    toast(`计划定好了：${t.name}`);
  };
  const finishVet = () => {
    const body = bodyOrToast();
    if (!body) return;
    completeOnboarding({
      ...body,
      routines: pickedRoutines ?? undefined,
    });
    toast(picked ? `计划定好了：${picked.name}` : "欢迎回来，开练吧");
  };

  const numField = (
    label: string, value: string, set: (v: string) => void, unit: string,
    min: number, max: number,
  ) => (
    <label className="onboard-field">
      <span>{label}</span>
      <span className="onboard-input">
        <input type="number" inputMode="decimal" value={value}
          min={min} max={max}
          onChange={(e) => set(e.target.value)} placeholder="—" />
        <small>{unit}</small>
      </span>
    </label>
  );

  return (
    <div className="onboard">
      <div className="onboard-top">
        {history.length > 0
          ? <button className="backbtn" onClick={back} aria-label="返回上一步">←</button>
          : <span style={{ width: 42 }} />}
        <span className="mastbrand serif">
          <img className="mastlogo" src={LOGO_URL} alt="" />二十斤
        </span>
        <button className="chip" onClick={skip}>跳过</button>
      </div>

      {step === "gender" && (
        <div className="onboard-body">
          <h1 className="serif onboard-title">先认识一下。</h1>
          <p className="muted">你是男生还是女生？计划会按这个微调。</p>
          <button className="btn onboard-choice" onClick={() => chooseGender("male")}>
            男生<span>强化方向全开，胸肩背手臂都能选</span>
          </button>
          <div style={{ height: 12 }} />
          <button className="btn ghost onboard-choice" onClick={() => chooseGender("female")}>
            女生<span>不推胸强化，胸部动作量适当收一收</span>
          </button>
        </div>
      )}

      {step === "who" && (
        <div className="onboard-body">
          <h1 className="serif onboard-title">你练过吗？</h1>
          <button className="btn onboard-choice" onClick={() => go("novice-body")}>
            我是新手<span>没练过 / 刚开始，帮我定计划</span>
          </button>
          <div style={{ height: 12 }} />
          <button className="btn ghost onboard-choice" onClick={() => go("vet-hasplan")}>
            我是老手<span>练过一阵，有自己的节奏</span>
          </button>
          <div className="onboard-import">
            <button className="chip" onClick={() => go("import")}>导入我的数据</button>
          </div>
        </div>
      )}

      {step === "import" && (
        <div className="onboard-body">
          <h1 className="serif onboard-title">导入我的数据</h1>
          <PlanImportBox onImported={() => completeOnboarding({})} />
        </div>
      )}

      {step === "novice-body" && (
        <div className="onboard-body">
          <h1 className="serif onboard-title">你的身体数据</h1>
          <p className="muted">用来算蛋白质目标和记录体重趋势，之后都能在设置里改。</p>
          {numField("身高", height, setHeight, "cm", 80, 240)}
          {numField("当前体重", weight, setWeight, "kg", 20, 300)}
          {numField("目标体重", target, setTarget, "kg", 20, 300)}
          <button className="btn" onClick={() => {
            if (bodyOrToast()) go("novice-days");
          }}>下一步</button>
        </div>
      )}

      {step === "novice-days" && (
        <div className="onboard-body">
          <h1 className="serif onboard-title">每周能练几天？</h1>
          <p className="muted">新手全身训练，恢复比拼命重要。</p>
          {([
            [1, "有练比没练强，先养习惯"],
            [2, "全身 A/B 交替，轻松起步"],
            [3, "最推荐，节奏刚好"],
            [4, "上下肢轮换，练得更细"],
            [5, "新手不建议，恢复可能跟不上"],
            [6, "新手不建议，进阶分化硬上"],
          ] as [number, string][]).map(([d, sub]) => (
            <button key={d}
              className={`btn onboard-choice${days === d ? "" : " ghost"}`}
              onClick={() => setDays(d)}>
              每周 {d} 天<span>{sub}</span>
            </button>
          ))}
          <button className="btn redbtn" onClick={() => go("novice-goal")}>下一步</button>
        </div>
      )}

      {step === "novice-goal" && (
        <div className="onboard-body">
          <h1 className="serif onboard-title">目标是什么？</h1>
          {([
            ["gain", "增肌变壮", "蛋白质按体重×1.8g"],
            ["lose", "减脂塑形", "蛋白质按体重×2.0g，保肌肉"],
            ["keep", "保持健康", "蛋白质按体重×1.6g"],
          ] as [Goal, string, string][]).map(([g, label, sub]) => (
            <button key={g}
              className={`btn onboard-choice${goal === g ? "" : " ghost"}`}
              onClick={() => setGoal(g)}>
              {label}<span>{sub}</span>
            </button>
          ))}
          <button className="btn redbtn" onClick={() => go("novice-template")}>看推荐计划</button>
        </div>
      )}

      {step === "novice-template" && (
        <div className="onboard-body">
          <h1 className="serif onboard-title">为你推荐这套</h1>
          <p className="muted">
            每周 {days} 天 · {goal === "gain" ? "增肌" : goal === "lose" ? "减脂" : "保持"}
            {Number(weight) > 0
              ? ` · 蛋白质目标 ${Math.round(Number(weight) * proteinFactor(goal))}g/天`
              : ""}
          </p>
          <TemplateCard template={recommendNovice(days)} gender={gender} onUse={finishNovice} />
          <p className="muted" style={{ textAlign: "center" }}>不喜欢？计划页模板库里还有别的。</p>
        </div>
      )}

      {step === "vet-hasplan" && (
        <div className="onboard-body">
          <h1 className="serif onboard-title">有现成计划吗？</h1>
          <button className="btn onboard-choice" onClick={() => go("vet-import")}>
            有，导入我的计划<span>粘贴 / 文件，任意 AI 都能帮你转格式</span>
          </button>
          <div style={{ height: 12 }} />
          <button className="btn ghost onboard-choice" onClick={() => go("vet-templates")}>
            没有，看看模板<span>上下肢 / 推拉腿 / 五分化 / 力量举</span>
          </button>
        </div>
      )}

      {step === "vet-import" && (
        <div className="onboard-body">
          <h1 className="serif onboard-title">导入计划</h1>
          <PlanImportBox onImported={() => go("vet-body")} />
        </div>
      )}

      {step === "vet-templates" && (
        <div className="onboard-body">
          <h1 className="serif onboard-title">老手模板库</h1>
          <TemplateLibrary initial="veteran" gender={gender}
            onUse={(t, routines) => {
              setPicked(t); setPickedRoutines(routines); go("vet-body");
            }} />
        </div>
      )}

      {step === "vet-body" && (
        <div className="onboard-body">
          <h1 className="serif onboard-title">补一下身体数据</h1>
          <p className="muted">可跳过，之后在设置里填。</p>
          {numField("身高", height, setHeight, "cm", 80, 240)}
          {numField("当前体重", weight, setWeight, "kg", 20, 300)}
          {numField("目标体重", target, setTarget, "kg", 20, 300)}
          <button className="btn redbtn" onClick={finishVet}>完成，开练</button>
        </div>
      )}
    </div>
  );
}
