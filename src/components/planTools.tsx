import { useRef, useState } from "react";
import { WEEK } from "../core/seed";
import { parsePlanImport, PLAN_IMPORT_PROMPT } from "../core/planImport";
import { looksLikeBackup } from "../core/backup";
import { looksLikeOpenGym } from "../core/opengym";
import {
  applyFocus, focusOptions, templatesOf,
  type Focus, type Gender, type PlanTemplate, type TemplateLevel,
} from "../core/templates";
import { loadPrefs } from "../core/prefs";
import type { Routine } from "../core/types";
import { useApp } from "../store";
import { LedgerExercises } from "./bits";

/** 模板卡：名称/适合谁/天数/强化方向/动作账本预览/用这套。 */
export function TemplateCard({ template, gender, onUse }: {
  template: PlanTemplate;
  gender?: Gender;
  onUse: (t: PlanTemplate, routines: Routine[]) => void;
}) {
  const [open, setOpen] = useState(false);
  const [focus, setFocus] = useState<Focus>("none");
  const g = gender ?? loadPrefs().gender;
  const options = focusOptions(g);
  const activeFocus = options.some((o) => o.id === focus) ? focus : "none";
  const routines = applyFocus(template, activeFocus, g);
  return (
    <div className="card templatecard">
      <div className="row between">
        <div>
          <div className="serif" style={{ fontSize: 19, fontWeight: 900 }}>{template.name}</div>
          <p className="muted" style={{ margin: "4px 0 0" }}>
            {template.audience} · {template.daysLabel}
          </p>
        </div>
        <span className="tag">{template.level === "novice" ? "新手" : "老手"}</span>
      </div>
      <div className="chiprow" role="radiogroup" aria-label="强化方向">
        {options.map((o) => (
          <button key={o.id} role="radio" aria-checked={activeFocus === o.id}
            className={`chip${activeFocus === o.id ? " on" : ""}`}
            onClick={() => setFocus(o.id)}>
            {o.label}
          </button>
        ))}
      </div>
      {open && routines.map((r) => (
        <div key={r.id} style={{ marginTop: 10 }}>
          <div className="mono muted" style={{ fontSize: 11 }}>
            {WEEK[r.weekday]} · {r.name}
          </div>
          <LedgerExercises routine={r} />
        </div>
      ))}
      <div className="btnrow">
        <button className="btn ghost" onClick={() => setOpen(!open)}>
          {open ? "收起动作" : "看动作清单"}
        </button>
        <button className="btn redbtn" onClick={() => onUse(template, routines)}>用这套</button>
      </div>
    </div>
  );
}

/** 双模板库：新手/老手切换。onUse 不传则直接采用并 toast。 */
export function TemplateLibrary({ initial = "novice", gender, onUse }: {
  initial?: TemplateLevel;
  gender?: Gender;
  onUse?: (t: PlanTemplate, routines: Routine[]) => void;
}) {
  const { applyRoutines, toast, closeSheet } = useApp();
  const [level, setLevel] = useState<TemplateLevel>(initial);
  const use = (t: PlanTemplate, routines: Routine[]) => {
    if (onUse) { onUse(t, routines); return; }
    if (!window.confirm(`用「${t.name}」替换当前计划？训练记录会保留。`)) return;
    applyRoutines(routines);
    closeSheet();
    toast(`已采用「${t.name}」，去计划页看看`);
  };
  return (
    <div>
      <div className="chiprow" style={{ margin: "0 0 12px" }}>
        <button className={`chip${level === "novice" ? " on" : ""}`}
          onClick={() => setLevel("novice")}>新手模板</button>
        <button className={`chip${level === "veteran" ? " on" : ""}`}
          onClick={() => setLevel("veteran")}>老手模板</button>
      </div>
      {templatesOf(level).map((t) => (
        <TemplateCard key={t.id} template={t} gender={gender} onUse={use} />
      ))}
    </div>
  );
}

/**
 * 计划导入盒：粘贴（简单格式/备份/openGym 统一识别）+ 文件 + 复制提示词。
 * 简单格式先预览确认再采用；备份/openGym 直接导入。
 * onImported 导入成功回调（向导里用来完成向导）。
 */
export function PlanImportBox({ onImported }: { onImported?: () => void }) {
  const { importAnyText, applyRoutines, toast } = useApp();
  const [text, setText] = useState("");
  const [preview, setPreview] = useState<Routine[] | null>(null);
  const [error, setError] = useState("");
  const fileRef = useRef<HTMLInputElement>(null);

  const tryPreview = async () => {
    setError("");
    // 备份/openGym 不能当简单计划预览（会只导计划丢账本），直接统一导入；
    // 等导入真完成（加密备份要等解密）才回调 onImported，密码错不推进向导
    try {
      const parsed: unknown = JSON.parse(text);
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
        const o = parsed as Record<string, unknown>;
        if (looksLikeBackup(o) || looksLikeOpenGym(o)) {
          if (await importAnyText(text)) onImported?.();
          else setError("导入未完成：原因见弹出的提示（密码错误/备份不完整/格式不匹配），现有数据没动");
          return;
        }
      }
    } catch { /* 不是纯 JSON，继续简单格式预览 */ }
    try {
      setPreview(parsePlanImport(text));
    } catch {
      // 可能是备份/openGym，交给统一导入
      if (await importAnyText(text)) onImported?.();
      else setError("没识别出来：请确认是计划 JSON、openGym 文件或完整备份（具体原因见弹出提示）");
    }
  };
  const confirmUse = () => {
    if (!preview) return;
    if (!applyRoutines(preview, { snapshotBefore: true })) return;
    toast(`导入成功：${preview.length} 个训练日`);
    setPreview(null);
    onImported?.();
  };
  const copyPrompt = async () => {
    try {
      await navigator.clipboard.writeText(PLAN_IMPORT_PROMPT);
      toast("提示词已复制，发给任意 AI + 你的计划");
    } catch {
      toast("复制失败，长按提示词文本手动复制");
    }
  };

  return (
    <div>
      <p className="muted" style={{ marginTop: 0 }}>
        有现成计划？把计划发给任意 AI 转成我们的格式，再粘回来。
        也支持直接导入备份 JSON / openGym 文件。
      </p>
      <button className="btn ghost" onClick={copyPrompt}>复制提示词（发给任意 AI）</button>
      <div style={{ height: 10 }} />
      <textarea
        className="reviewtext planimport-text"
        placeholder="把 AI 输出的 JSON 粘贴到这里…"
        value={text}
        onChange={(e) => { setText(e.target.value); setPreview(null); setError(""); }}
      />
      {error && <p className="muted" style={{ color: "var(--red)" }}>{error}</p>}
      {preview ? (
        <div>
          <h3 className="serif">预览：{preview.length} 个训练日</h3>
          {preview.map((r) => (
            <div key={r.id} style={{ marginTop: 8 }}>
              <div className="mono muted" style={{ fontSize: 11 }}>
                {WEEK[r.weekday]} · {r.name}
              </div>
              <LedgerExercises routine={r} />
            </div>
          ))}
          <div style={{ height: 10 }} />
          <button className="btn redbtn" onClick={confirmUse}>确认采用这个计划</button>
        </div>
      ) : (
        <button className="btn" disabled={!text.trim()} onClick={() => void tryPreview()}>
          识别并预览
        </button>
      )}
      <div style={{ height: 10 }} />
      <button className="btn ghost" onClick={() => fileRef.current?.click()}>
        选择文件导入（备份 / openGym / 计划 JSON）
      </button>
      <input
        ref={fileRef} type="file" accept=".json,application/json,text/plain"
        style={{ display: "none" }}
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) {
            f.text()
              .then(async (t) => { if (await importAnyText(t)) onImported?.(); })
              .catch(() => setError("读取文件失败，现有数据没动"));
          }
          e.target.value = "";
        }}
      />
    </div>
  );
}
