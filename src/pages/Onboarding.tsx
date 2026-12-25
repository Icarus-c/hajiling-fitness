import { useState } from "react";
import { useBackHandler } from "../components/useBackHandler";
import { LOGO_URL } from "../core/logo";
import {
  recommendNovice, type Gender, type PlanTemplate,
} from "../core/templates";
import { loadPrefs, updatePrefs } from "../core/prefs";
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
const PROTEIN_PER_KG: Record<Goal, number> = { gain: 1.8, lose: 2.0, keep: 1.6 };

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
  // 系统返回：向导内退一步；第一步也消费（不退桌面，跳过按钮在右上角）
  useBackHandler(true, () => { back(); return true; });
  const skip = () => {
    updatePrefs({ onboarded: true });
    setShowOnboarding(false);
    toast("已跳过，之后在计划页选计划就行");
  };
  const bodyData = () => ({
    heightCm: Number(height) || undefined,
    weight: Number(weight) || undefined,
    targetWeight: Number(target) || undefined,
  });
  const finishNovice = (t: PlanTemplate, routines: Routine[]) => {
    const w = Number(weight) || 0;
    completeOnboarding({
      ...bodyData(),
      routines,
      proteinTarget: w > 0 ? Math.round(w * PROTEIN_PER_KG[goal]) : undefined,
      goal: goal === "keep" ? "maintain" : goal,
    });
    toast(`计划定好了：${t.name}`);
  };
  const finishVet = () => {
    completeOnboarding({
      ...bodyData(),
      routines: pickedRoutines ?? undefined,
    });
    toast(picked ? `计划定好了：${picked.name}` : "欢迎回来，开练吧");
  };

  const numField = (
    label: string, value: string, set: (v: string) => void, unit: string,
  ) => (
    <label className="onboard-field">
      <span>{label}</span>
      <span className="onboard-input">
        <input type="number" inputMode="decimal" value={value}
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
          <p className="muted">用来算蛋白质目标和起始重量，之后都能改。</p>
          {numField("身高", height, setHeight, "cm")}
          {numField("当前体重", weight, setWeight, "kg")}
          {numField("目标体重", target, setTarget, "kg")}
          <button className="btn" onClick={() => go("novice-days")}>下一步</button>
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
              ? ` · 蛋白质目标 ${Math.round(Number(weight) * PROTEIN_PER_KG[goal])}g/天`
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
          {numField("身高", height, setHeight, "cm")}
          {numField("当前体重", weight, setWeight, "kg")}
          {numField("目标体重", target, setTarget, "kg")}
          <button className="btn redbtn" onClick={finishVet}>完成，开练</button>
        </div>
      )}
    </div>
  );
}
