import { useEffect, useRef, useState, type ReactNode } from "react";
import { APP_VERSION } from "../core/seed";
import {
  loadPrefs, updatePrefs, convertWeight, fromDisplayWeight, unitLabel,
  DEFAULT_MODELS,
  type AiProvider, type Prefs,
} from "../core/prefs";
import {
  currentResolvedTheme, loadThemeMode, setThemeMode, subscribeTheme,
  type ThemeMode,
} from "../core/theme";
import { UpdateSheet } from "../components/sheets";
import { PlanImportBox } from "../components/planTools";
import { effectiveProteinTarget } from "../core/logic";
import { effectiveKcalTarget, kcalDirection, kcalDirectionLabel } from "../core/calories";
import { GOAL_LABEL, goalSourceHint, PROTEIN_PER_KG, resolveGoal } from "../core/goal";
import type { GoalType } from "../core/types";
import { addDaysKey, backupReminder, BACKUP_SNOOZE_DAYS } from "../core/backupReminder";
import { todayStr } from "../core/seed";
import { applyAppearance } from "../core/appearance";
import { customEndpointError, testAiConnection } from "../core/ai";
import { useApp } from "../store";
import {
  clearCorruptBackup, hasCorruptBackup, rawStoredState,
} from "../data/repository";
import { formatRepairReport, getLastRepairReport } from "../core/backup";
import { exportTextFile } from "../native/exportFile";
import { hideIsland, testIslandNotification } from "../native/island";
import { listenOnce, speakNative, voiceStatus } from "../native/voice";
import { voiceStatusHint } from "../components/SmartAdd";
import {
  aiKeySecurityStatus, maskAiKey, resolveAiKey, saveAiKey,
  type AiKeySecurityStatus,
} from "../native/secrets";

/**
 * 设置页：手账目录式。六章（一外观/二训练/三目标/四数据/五关于/六AI配置），
 * 每章大衬线汉字序号 + 朱砂小印章，行内账本点线，左名称右控件。
 */

/** 设置里只分两种：自定义（首页小舷窗手动浅/深）与跟随系统 */
const MODES: { id: "custom" | "system"; label: string }[] = [
  { id: "custom", label: "自定义" },
  { id: "system", label: "跟随系统" },
];

type MealKeyField = "zhipuKeyCipher" | "qwenKeyCipher" | "geminiKeyCipher" | "customKeyCipher";
type MealModelField = "zhipuModel" | "qwenModel" | "geminiModel" | "customModel";
type CoachKeyField = "coachZhipuKeyCipher" | "coachQwenKeyCipher" | "coachGeminiKeyCipher" | "coachCustomKeyCipher";
type CoachModelField = "coachZhipuModel" | "coachQwenModel" | "coachGeminiModel" | "coachCustomModel";

const PROVIDERS: {
  id: AiProvider; label: string;
  keyField: MealKeyField; modelField: MealModelField;
  coachKeyField: CoachKeyField; coachModelField: CoachModelField; apply: string;
}[] = [
  { id: "zhipu", label: "智谱", keyField: "zhipuKeyCipher", modelField: "zhipuModel",
    coachKeyField: "coachZhipuKeyCipher", coachModelField: "coachZhipuModel",
    apply: "免费 Key 在 open.bigmodel.cn 申请" },
  { id: "qwen", label: "通义", keyField: "qwenKeyCipher", modelField: "qwenModel",
    coachKeyField: "coachQwenKeyCipher", coachModelField: "coachQwenModel",
    apply: "免费 Key 在 bailian.console.aliyun.com 申请" },
  { id: "gemini", label: "Gemini", keyField: "geminiKeyCipher", modelField: "geminiModel",
    coachKeyField: "coachGeminiKeyCipher", coachModelField: "coachGeminiModel",
    apply: "免费 Key 在 aistudio.google.com 申请" },
  { id: "custom", label: "自定义", keyField: "customKeyCipher", modelField: "customModel",
    coachKeyField: "coachCustomKeyCipher", coachModelField: "coachCustomModel",
    apply: "填任意 OpenAI 兼容接口的地址、模型名和 Key" },
];

/** 二选一玻璃切换（记一餐方式 / 教练模式共用）。 */
function Seg2({
  label, options, activeIdx, onPick,
}: {
  label: string;
  options: [string, string];
  activeIdx: 0 | 1;
  onPick: (i: 0 | 1) => void;
}) {
  return (
    <div className="glassseg setseg" role="tablist" aria-label={label}>
      <span className="glassseg-lens" style={{ transform: `translateX(${activeIdx * 100}%)` }} />
      {options.map((t, i) => (
        <button
          key={t}
          type="button" role="tab" aria-selected={activeIdx === i}
          className={activeIdx === i ? "on" : ""}
          onClick={() => onPick(i as 0 | 1)}
        >
          {t}
        </button>
      ))}
    </div>
  );
}

/**
 * 一套 AI 服务商配置（服务商/接口地址/Key/模型/测试连接）。
 * 拍照识别与教练各用一份，字段互不影响；scope 决定读写哪侧 prefs。
 *
 * Key 安全：已保存的 Key 只显示尾号掩码，永不回显完整内容、没有查看入口；
 * 输入框永远空白，改 Key 必须重新填写整串。Android 上保存即 Keystore
 * 加密落盘（失败报错不回退明文），网页预览降级明文并明示。
 */
function ProviderConfig({
  scope, prefs, patch, refreshPrefs, toast,
}: {
  scope: "meal" | "coach";
  prefs: Prefs;
  patch: (p: Partial<Prefs>) => void;
  refreshPrefs: () => void;
  toast: (msg: string) => void;
}) {
  const [testing, setTesting] = useState(false);
  const [newKey, setNewKey] = useState("");
  const [tail, setTail] = useState<string | null>(null);
  const [maskState, setMaskState] = useState<"loading" | "ready" | "error">("loading");
  const [saveState, setSaveState] = useState<"idle" | "saving" | "saved" | "error">("idle");
  const [security, setSecurity] = useState<AiKeySecurityStatus | null>(null);
  const provider = scope === "meal" ? prefs.provider : prefs.coachProvider;
  const meta = PROVIDERS.find((x) => x.id === provider)!;
  const keyField = scope === "meal" ? meta.keyField : meta.coachKeyField;
  const modelField = scope === "meal" ? meta.modelField : meta.coachModelField;
  const baseUrl = scope === "meal" ? prefs.customBaseUrl : prefs.coachCustomBaseUrl;
  const stored = prefs[keyField];
  const model = prefs[modelField];
  const dirtyRef = useRef(false);
  const newKeyRef = useRef("");
  const fieldRef = useRef(keyField);
  fieldRef.current = keyField;
  const saveTimer = useRef<number | null>(null);

  useEffect(() => {
    let alive = true;
    void aiKeySecurityStatus().then((s) => { if (alive) setSecurity(s); });
    return () => { alive = false; };
  }, []);

  // 切服务商/字段：清掉未保存输入，重新取尾号掩码（不取完整 Key）
  useEffect(() => {
    let alive = true;
    dirtyRef.current = false;
    newKeyRef.current = "";
    setNewKey("");
    setSaveState("idle");
    setMaskState("loading");
    void maskAiKey(keyField)
      .then((t) => {
        if (!alive) return;
        setTail(t);
        setMaskState("ready");
        refreshPrefs();
      })
      .catch(() => { if (alive) setMaskState("error"); });
    return () => { alive = false; };
    // refreshPrefs 是父级稳定回调语义（setPrefs(loadPrefs())），不进依赖防循环
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [keyField]);

  // 离开设置页时把已输入未保存的新 Key 落盘，别丢
  useEffect(() => () => {
    if (saveTimer.current !== null) window.clearTimeout(saveTimer.current);
    if (dirtyRef.current && newKeyRef.current) {
      void saveAiKey(fieldRef.current, newKeyRef.current).catch(() => undefined);
    }
  }, []);

  const flushKeySave = async (): Promise<boolean> => {
    if (saveTimer.current !== null) {
      window.clearTimeout(saveTimer.current);
      saveTimer.current = null;
    }
    if (!dirtyRef.current) return true;
    const field = fieldRef.current;
    const value = newKeyRef.current;
    setSaveState("saving");
    try {
      await saveAiKey(field, value);
      if (fieldRef.current === field && newKeyRef.current === value) {
        dirtyRef.current = false;
        newKeyRef.current = "";
        setNewKey("");
        setSaveState("saved");
        setTail(await maskAiKey(field).catch(() => null));
        setMaskState("ready");
      }
      refreshPrefs();
      return true;
    } catch (e) {
      setSaveState("error");
      toast(e instanceof Error ? e.message : "API Key 保存失败");
      return false;
    }
  };

  const onNewKeyChange = (raw: string) => {
    const value = raw.trim();
    setNewKey(value);
    newKeyRef.current = value;
    dirtyRef.current = value !== "";
    setSaveState("idle");
    if (saveTimer.current !== null) window.clearTimeout(saveTimer.current);
    if (value) {
      // 粘贴后稍等自动加密保存；继续改则重置计时
      saveTimer.current = window.setTimeout(() => { void flushKeySave(); }, 600);
    }
  };

  const setProvider = (id: AiProvider) => {
    void flushKeySave();
    patch(scope === "meal" ? { provider: id } : { coachProvider: id });
  };
  const setBaseUrl = (v: string) =>
    patch(scope === "meal" ? { customBaseUrl: v } : { coachCustomBaseUrl: v });

  const keyStatusText = maskState === "loading"
    ? "读取中…"
    : maskState === "error"
      ? "已保存的 Key 解密失败，重新填写整串可覆盖"
      : tail === null
        ? "未填"
        : tail
          ? `已保存 · 尾号 ••••${tail}（完整 Key 不可查看，修改请重新填写）`
          : "已保存（完整 Key 不可查看，修改请重新填写）";
  const saveStatusText = saveState === "saving"
    ? "加密保存中…"
    : saveState === "saved"
      ? (security?.mode === "keystore" ? "已加密保存" : "已保存")
      : saveState === "error"
        ? "保存失败，检查后失焦重试"
        : "";

  return (
    <>
      <StackRow label="服务商" sub={{
        zhipu: "智谱 GLM 免费额度，国内直连",
        qwen: "通义千问视觉模型，阿里云百炼申请",
        gemini: "Google Gemini，需可访问 Google 的网络",
        custom: "任意 OpenAI 兼容接口（自建/第三方中转）",
      }[provider]}>
        <div className="glassseg setseg four" role="tablist" aria-label="AI 服务商">
          <span
            className="glassseg-lens"
            style={{ transform: `translateX(${PROVIDERS.findIndex((x) => x.id === provider) * 100}%)` }}
          />
          {PROVIDERS.map((x) => (
            <button
              key={x.id}
              type="button" role="tab" aria-selected={provider === x.id}
              className={provider === x.id ? "on" : ""}
              onClick={() => setProvider(x.id)}
            >
              {x.label}
            </button>
          ))}
        </div>
      </StackRow>
      {provider === "custom" && (
        <StackRow label="接口地址" sub="任意 OpenAI 兼容接口，必须 https（本机 localhost 调试除外），Key 不走明文">
          <span className="aiinput">
            <input
              type="url"
              value={baseUrl}
              placeholder="https://api.example.com/v1"
              autoComplete="off"
              onChange={(e) => setBaseUrl(e.target.value)}
              onBlur={(e) => setBaseUrl(e.target.value.trim())}
              aria-label="自定义接口地址"
            />
            {baseUrl.trim() && customEndpointError(baseUrl) && (
              <span className="muted" style={{ color: "var(--red)", fontSize: 12.5 }}>
                {customEndpointError(baseUrl)}
              </span>
            )}
          </span>
        </StackRow>
      )}
      <StackRow
        label="API Key"
        sub={`${meta.apply} · ${security?.hint ?? "只存这台设备，不上传、不进备份"}`}
      >
        <span className="aiinput">
          <input
            type="password"
            value={newKey}
            placeholder={stored ? "重新填写整串以修改" : "粘贴你的 Key"}
            autoComplete="off"
            onChange={(e) => onNewKeyChange(e.target.value)}
            onBlur={() => { void flushKeySave(); }}
            aria-label={`${meta.label} API Key（重新填写以修改）`}
          />
          {stored && !newKey && (
            <button
              type="button"
              className="aieye"
              onClick={() => {
                if (!window.confirm(`清除已保存的${meta.label} Key？清除后需重新填写。`)) return;
                void saveAiKey(keyField, "")
                  .then(() => {
                    setTail(null);
                    setMaskState("ready");
                    setSaveState("idle");
                    refreshPrefs();
                    toast("已清除");
                  })
                  .catch((e: unknown) => toast(e instanceof Error ? e.message : "清除失败"));
              }}
            >
              清除
            </button>
          )}
        </span>
        <small className="keystatus">
          {keyStatusText}{saveStatusText ? ` · ${saveStatusText}` : ""}
        </small>
      </StackRow>
      <StackRow
        label="模型"
        sub={provider === "custom" ? "服务商给的模型名" : `默认 ${DEFAULT_MODELS[provider]}`}
      >
        <span className="aiinput">
          <input
            type="text"
            value={model}
            placeholder={provider === "custom" ? "模型名" : undefined}
            autoComplete="off"
            onChange={(e) => patch({ [modelField]: e.target.value })}
            onBlur={(e) =>
              patch({ [modelField]: e.target.value.trim() || DEFAULT_MODELS[provider] })
            }
            aria-label={`${meta.label} 模型名`}
          />
        </span>
      </StackRow>
      <LinkRow
        label={testing ? "测试中…" : "测试连接"}
        sub="发一个最小请求（只含「回复：好」和 Key 鉴权头，不带你的训练饮食数据）验证 Key 和模型"
        onClick={async () => {
          if (testing) return;
          if (provider === "custom" && !baseUrl.trim()) { toast("先填接口地址"); return; }
          if (provider === "custom" && !model.trim()) { toast("先填模型名"); return; }
          setTesting(true);
          try {
            // 新填的先加密落盘再测；没新填就解密已保存的测（不回显）
            let key = newKeyRef.current;
            if (key) {
              if (!(await flushKeySave())) return;
            } else if (stored) {
              key = await resolveAiKey(keyField);
            }
            if (!key) { toast("先填 API Key"); return; }
            await testAiConnection(provider, key, model, baseUrl);
            toast(scope === "meal" ? "连上了，拍照识别可用" : "连上了，AI 教练可用");
          } catch (e) {
            toast(e instanceof Error ? e.message : "连接失败");
          } finally {
            setTesting(false);
          }
        }}
      />
    </>
  );
}

function Section({
  no, name, seal, children,
}: {
  no: string;
  name: string;
  seal: string;
  children: ReactNode;
}) {
  return (
    <section className="card setsec">
      <div className="setsec-head">
        <span className="setsec-no serif">{no}</span>
        <h3 className="serif">{name}</h3>
        <span className="seal setsec-seal serif">{seal}</span>
      </div>
      {children}
    </section>
  );
}

function Row({
  label, sub, children,
}: {
  label: string;
  sub?: string;
  children: ReactNode;
}) {
  return (
    <div className="setrow">
      <span className="setlab">
        {label}
        {sub && <small>{sub}</small>}
      </span>
      <span className="dots" />
      {children}
    </div>
  );
}

/** 上下排设置行：标题+说明整行，控件下一行占满宽度（AI 配置章用，防说明被挤成竖列）。 */
function StackRow({
  label, sub, children,
}: {
  label: string;
  sub?: string;
  children: ReactNode;
}) {
  return (
    <div className="setrow stackrow">
      <span className="setlab">
        {label}
        {sub && <small>{sub}</small>}
      </span>
      {children}
    </div>
  );
}

/** 手账风开关：纸面轨道 + 朱砂滑动小印章（开启时印章滑右并填朱砂）。 */
function Toggle({
  on, onChange, label,
}: {
  on: boolean;
  onChange: (v: boolean) => void;
  label: string;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      aria-label={label}
      className={`sealtoggle${on ? " on" : ""}`}
      onClick={() => onChange(!on)}
    >
      <span className="sealtoggle-stamp serif">{on ? "开" : "关"}</span>
    </button>
  );
}

function ThemeRow() {
  const [mode, setMode] = useState<ThemeMode>(() => loadThemeMode());
  // 与首页小窗共用同一广播：任何一处改主题，另一处立即同步
  useEffect(() => subscribeTheme((_r, m) => setMode(m)), []);

  const choose = (m: ThemeMode) => {
    setMode(m);
    setThemeMode(m);
  };
  const activeIdx = mode === "system" ? 1 : 0;
  const chooseSeg = (id: "custom" | "system") => {
    // 切到自定义时保持当前明暗为显式选择；跟随系统则交给系统
    choose(id === "system" ? "system" : currentResolvedTheme());
  };

  return (
    <StackRow label="主题" sub="自定义时用首页小舷窗切浅深">
      <div className="glassseg setseg" role="tablist" aria-label="主题模式">
        <span
          className="glassseg-lens"
          style={{ transform: `translateX(${activeIdx * 100}%)` }}
        />
        {MODES.map((m, i) => (
          <button
            key={m.id}
            type="button"
            role="tab"
            aria-selected={activeIdx === i}
            className={activeIdx === i ? "on" : ""}
            onClick={() => chooseSeg(m.id)}
          >
            {m.label}
          </button>
        ))}
      </div>
    </StackRow>
  );
}

function SettingField({
  label, sub, unit, value, step, min, max, allowZero, onSave,
}: {
  label: string;
  sub?: string;
  unit: string;
  value: number;
  step: number;
  min: number;
  max: number;
  /** 填 0 表示清除/恢复自动；0 与 min 之间的小数字是输入中间态，不落盘 */
  allowZero?: boolean;
  onSave: (v: number) => void;
}) {
  const [text, setText] = useState(String(value));
  const [focused, setFocused] = useState(false);
  const shown = focused ? text : String(value);
  return (
    <Row label={label} sub={sub}>
      <span className="settinginput">
        <input
          type="number"
          inputMode="decimal"
          step={step}
          min={allowZero ? 0 : min}
          max={max}
          value={shown}
          onFocus={() => { setText(String(value)); setFocused(true); }}
          onBlur={() => setFocused(false)}
          onChange={(e) => {
            setText(e.target.value);
            if (!e.target.value.trim()) return;
            const v = Number(e.target.value);
            if (Number.isFinite(v)
              && ((allowZero && v === 0) || (v >= min && v <= max))) onSave(v);
          }}
          aria-label={label}
        />
        <span className="settingunit">{unit}</span>
      </span>
    </Row>
  );
}

function LinkRow({
  label, sub, onClick,
}: {
  label: string;
  sub?: string;
  onClick: () => void;
}) {
  return (
    <button type="button" className="setrow setlink" onClick={onClick}>
      <span className="setlab">
        {label}
        {sub && <small>{sub}</small>}
      </span>
      <span className="dots" />
      <span className="setarrow">→</span>
    </button>
  );
}

export function SettingsPage() {
  const {
    state, updateSettings, exportBackup, exportOpenGym, importOpenGym, openSheet, toast,
    setShowOnboarding, go, resetLedger, importSnapshotInfo,
    restoreImportSnapshot, syncReminders,
  } = useApp();
  const fileRef = useRef<HTMLInputElement>(null);
  const [prefs, setPrefs] = useState<Prefs>(() => loadPrefs());
  const [snapshotAt, setSnapshotAt] = useState<number | null>(
    () => importSnapshotInfo()?.savedAt ?? null,
  );
  const [corrupt, setCorrupt] = useState<boolean>(() => hasCorruptBackup());
  const [repairReport] = useState<string[]>(() => formatRepairReport(getLastRepairReport()));
  const s = state.settings;
  const latestSession = state.sessions
    .slice()
    .sort((a, b) => b.date.localeCompare(a.date) || b.id - a.id)[0];
  const latestExerciseNames = latestSession
    ? [...new Set(latestSession.entries.map((entry) => entry.name).filter(Boolean))]
    : [];
  const latestExerciseSummary = latestExerciseNames.length
    ? `${latestExerciseNames.slice(0, 3).join("/")}${latestExerciseNames.length > 3 ? ` 等${latestExerciseNames.length}个动作` : ""}`
    : "暂无动作";
  const latestHistorySub = latestSession
    ? `${latestSession.date} · ${latestSession.name} · ${latestExerciseSummary}`
    : "暂无";

  const refreshPrefs = () => setPrefs(loadPrefs());
  const patch = (p: Partial<Prefs>) => {
    const next = updatePrefs(p);
    setPrefs(next);
    applyAppearance(next);
    // 让训练中的原生耳机 MediaSession 即时响应开关变化
    window.dispatchEvent(new Event("app-prefs-changed"));
  };

  return (
    <>
      <Section no="一" name="外观" seal="装">
        <ThemeRow />
        <Row label="首页励志语" sub="关掉后首页只留刊头与「二十斤」">
          <Toggle
            label="首页励志语"
            on={prefs.showQuote}
            onChange={(v) => patch({ showQuote: v })}
          />
        </Row>
        <Row label="简洁模式" sub="视觉变素：藏励志语与徽章、减纹理动画">
          <Toggle
            label="简洁模式"
            on={prefs.simpleMode}
            onChange={(v) => patch({ simpleMode: v })}
          />
        </Row>
        <Row label="附录按使用频率排序" sub="常用的入口自动靠前，关则固定顺序">
          <Toggle
            label="附录按使用频率排序"
            on={prefs.moreSortByUse}
            onChange={(v) => patch({ moreSortByUse: v })}
          />
        </Row>
      </Section>

      <Section no="二" name="训练" seal="练">
        <Row label="休息时长按动作自动" sub="复合动作歇 150–180 秒，孤立动作 90 秒">
          <Toggle
            label="休息时长按动作自动"
            on={prefs.autoRest}
            onChange={(v) => patch({ autoRest: v })}
          />
        </Row>
        <SettingField label="组间休息" sub={prefs.autoRest ? "判定不了的动作按这个秒数歇" : "每组打卡后按这个秒数计时"} unit="秒"
          value={s.restSec} step={15} min={30} max={600}
          onSave={(v) => updateSettings({ restSec: Math.round(v) })} />
        <Row label="计时振动" sub="打卡轻震，休息结束连震提醒">
          <Toggle
            label="计时振动"
            on={prefs.vibration}
            onChange={(v) => patch({ vibration: v })}
          />
        </Row>
        <Row label="训练时屏幕常亮" sub="开练后不息屏，练完自动释放">
          <Toggle
            label="训练时屏幕常亮"
            on={prefs.keepAwake}
            onChange={(v) => patch({ keepAwake: v })}
          />
        </Row>
        <Row label="训练上岛通知" sub="开始训练后在灵动岛/通知栏显示进度，休息倒计时">
          <Toggle
            label="训练上岛通知"
            on={prefs.islandNotification}
            onChange={(v) => { patch({ islandNotification: v }); if (!v) void hideIsland(); }}
          />
        </Row>
        <LinkRow label="测试上岛通知" sub="发一条测试通知，看通知栏/灵动岛"
          onClick={() => {
            void testIslandNotification().then((r) => {
              if (r.ok && r.notificationsEnabled === false) {
                toast("已发送但系统通知被关，去系统设置开通知");
              } else if (r.ok) {
                toast("已发送，看通知栏/岛上");
              } else {
                toast(`发送失败：${r.error ?? "未知错误"}`);
              }
            });
          }} />
        <Row label="耳机语音" sub="训练中双击耳机开始语音识别，识别后在屏幕上确认">
          <Toggle
            label="耳机语音"
            on={prefs.earbudVoice}
            onChange={(v) => patch({ earbudVoice: v })}
          />
        </Row>
        <Row label="语音 AI 兜底" sub="本地没听懂时，把这句话的识别文本和本场动作名发给已配 AI（餐食/教练任一）解析，不发录音和训练记录；确认后才执行">
          <Toggle
            label="语音 AI 兜底"
            on={prefs.voiceAiFallback}
            onChange={(v) => patch({ voiceAiFallback: v })}
          />
        </Row>
        <Row label="简洁播报" sub="只管休息：剩10秒预告下一组、休息结束报开始；播报时音乐暂停、播完恢复">
          <Toggle
            label="简洁播报"
            on={prefs.restSpeech}
            onChange={(v) => patch({ restSpeech: v })}
          />
        </Row>
        <Row label="语音指令反馈播报" sub="语音指令执行结果、完成动作的确认提问、AI 理解结果的播报；与休息播报分开开关">
          <Toggle
            label="语音指令反馈播报"
            on={prefs.voiceFeedback}
            onChange={(v) => patch({ voiceFeedback: v })}
          />
        </Row>
        <LinkRow label="测试语音识别" sub="说一句话看识别结果，首次会申请麦克风权限"
          onClick={() => {
            toast("听着…说一句话");
            void listenOnce()
              .then((heard) => toast(`识别到：${heard}`))
              .catch((e: unknown) => toast(e instanceof Error ? e.message : "语音识别失败"));
          }} />
        <LinkRow label="测试语音播报" sub="播一句休息提醒，中文包缺失会明确提示"
          onClick={() => {
            void speakNative("休息结束，开始下一组")
              .then(() => toast("已播报，耳机里听听"))
              .catch((e: unknown) => toast(e instanceof Error ? e.message : "播报失败"));
          }} />
        <LinkRow label="语音与耳机状态" sub="识别服务、麦克风权限、耳机语音状态"
          onClick={() => {
            void voiceStatus().then((s) => toast(voiceStatusHint(s)));
          }} />
        <Row label="训练日提醒" sub={`按计划训练日 ${prefs.workoutReminderTime} 发通知，今天已练自动跳过`}>
          <Toggle
            label="训练日提醒"
            on={prefs.workoutReminder}
            onChange={(v) => {
              patch({ workoutReminder: v });
              void syncReminders().then((r) => {
                toast(r.message);
                if (!r.ok && v) patch({ workoutReminder: false });
              });
            }}
          />
        </Row>
        {prefs.workoutReminder && (
          <Row label="提醒时刻" sub="训练日当天这个时间提醒">
            <span className="settinginput">
              <input
                type="time"
                value={prefs.workoutReminderTime}
                aria-label="训练日提醒时刻"
                onChange={(e) => {
                  if (!e.target.value) return;
                  patch({ workoutReminderTime: e.target.value });
                  void syncReminders().then((r) => toast(r.message));
                }}
              />
            </span>
          </Row>
        )}
      </Section>

      <Section no="三" name="目标" seal="标">
        <StackRow label="长期目标" sub={goalSourceHint(state)}>
          <div className="chiprow" role="tablist" aria-label="长期目标">
            {(["gain", "lose", "maintain"] as GoalType[]).map((g) => (
              <button key={g} type="button" role="tab"
                aria-selected={resolveGoal(state) === g}
                className={`chip${s.goal === g ? " on" : ""}`}
                onClick={() => updateSettings({ goal: g })}>
                {GOAL_LABEL[g]}
              </button>
            ))}
            <button type="button" className={`chip${!s.goal ? " on" : ""}`}
              onClick={() => updateSettings({ goal: undefined })}>
              自动推断
            </button>
          </div>
        </StackRow>
        <SettingField label="目标体重"
          sub={s.targetWeight > 0 ? "朝着这个数字吃和练，填 0 清除目标" : "还没设，填一个目标"}
          unit={unitLabel(prefs.unit)}
          value={convertWeight(s.targetWeight, prefs.unit)}
          step={prefs.unit === "jin" ? 0.2 : 0.1}
          min={prefs.unit === "jin" ? 80 : 40} allowZero
          max={prefs.unit === "jin" ? 300 : 150}
          onSave={(v) => updateSettings({
            targetWeight: v === 0 ? 0 : fromDisplayWeight(v, prefs.unit),
          })} />
        <SettingField label="蛋白质目标"
          sub={s.proteinTarget > 0 ? "手动设定，填 0 恢复自动"
            : effectiveProteinTarget(state) > 0
              ? `按体重×${PROTEIN_PER_KG[resolveGoal(state) ?? "gain"]}自动算：${effectiveProteinTarget(state)}g/天，改这里就固定`
              : `记体重后按体重×${PROTEIN_PER_KG[resolveGoal(state) ?? "gain"]}自动算`}
          unit="g/天"
          value={effectiveProteinTarget(state)} step={5} min={40} max={500} allowZero
          onSave={(v) => updateSettings({ proteinTarget: Math.round(v) })} />
        <SettingField label="目标热量"
          sub={(s.kcalTarget ?? 0) > 0 ? "手动设定，填 0 恢复自动估算"
            : effectiveKcalTarget(state) > 0
              ? `${kcalDirection(state) ? kcalDirectionLabel(kcalDirection(state)!) : ""}自动估算，改这里就固定`
              : "记体重后按增肌/减脂方向自动算"}
          unit="千卡/天"
          value={effectiveKcalTarget(state)} step={50} min={500} max={6000} allowZero
          onSave={(v) => updateSettings({ kcalTarget: Math.round(v) })} />
        <SettingField label="身高" unit="cm"
          value={s.heightCm} step={1} min={120} max={220}
          onSave={(v) => updateSettings({ heightCm: Math.round(v) })} />
        <StackRow label="性别" sub="影响模板强化选项，女生不显示胸强化">
          <div className="glassseg setseg unitseg" role="tablist" aria-label="性别">
            <span
              className="glassseg-lens"
              style={{ transform: `translateX(${prefs.gender === "female" ? 100 : 0}%)` }}
            />
            <button
              type="button" role="tab" aria-selected={prefs.gender === "male"}
              className={prefs.gender === "male" ? "on" : ""}
              onClick={() => patch({ gender: "male" })}
            >
              男
            </button>
            <button
              type="button" role="tab" aria-selected={prefs.gender === "female"}
              className={prefs.gender === "female" ? "on" : ""}
              onClick={() => patch({ gender: "female" })}
            >
              女
            </button>
          </div>
        </StackRow>
        <StackRow label="体重单位" sub="显示与输入都跟着换，数据仍按 kg 存">
          <div className="glassseg setseg unitseg" role="tablist" aria-label="体重单位">
            <span
              className="glassseg-lens"
              style={{ transform: `translateX(${prefs.unit === "jin" ? 100 : 0}%)` }}
            />
            <button
              type="button" role="tab" aria-selected={prefs.unit === "kg"}
              className={prefs.unit === "kg" ? "on" : ""}
              onClick={() => patch({ unit: "kg" })}
            >
              kg
            </button>
            <button
              type="button" role="tab" aria-selected={prefs.unit === "jin"}
              className={prefs.unit === "jin" ? "on" : ""}
              onClick={() => patch({ unit: "jin" })}
            >
              斤
            </button>
          </div>
        </StackRow>
      </Section>

      <Section no="四" name="数据" seal="账">
        <LinkRow
          label="导出备份"
          sub={`账本 JSON，换手机或防丢时用（进度照片 ${(state.progressPhotos?.length ?? 0)} 张文件不随 JSON，换机不恢复）· ${prefs.lastBackupExportAt ? `上次确认导出 ${prefs.lastBackupExportAt}` : "还没确认导出过"}`}
          onClick={() => {
            // 导出是异步落盘，完成后才刷新 prefs，否则读到旧的导出日期
            void Promise.resolve(exportBackup() as unknown)
              .then(() => setPrefs(loadPrefs()));
          }}
        />
        <LinkRow
          label="加密导出备份"
          sub="设个密码再导出（AES 加密），导入时要输密码；密码不保存，忘了无法恢复"
          onClick={() => {
            const pw = window.prompt("设置备份密码（至少 6 位，忘了无法恢复）");
            if (!pw) return;
            if (pw.length < 6) { toast("备份密码至少 6 位"); return; }
            const again = window.prompt("再输一次确认密码");
            if (again !== pw) { toast("两次密码不一样，已取消加密导出"); return; }
            void Promise.resolve(exportBackup(pw) as unknown)
              .then(() => setPrefs(loadPrefs()));
          }}
        />
        {corrupt && (
          <>
            <LinkRow
              label="导出损坏账本原文"
              sub="检测到一份读不出来的旧账本已隔离保存，先导出留底再处理"
              onClick={() => {
                const raw = rawStoredState();
                if (!raw) { setCorrupt(false); return; }
                void exportTextFile(`fitness-corrupt-backup-${todayStr()}.json`, raw)
                  .then((r) => toast(r.confirmed
                    ? "损坏账本原文已导出到 Documents"
                    : `未确认落盘：${r.path}，请确认原文文件已保存`));
              }}
            />
            <LinkRow
              label="清除损坏账本隔离"
              sub="确认原文已留底、当前账本可用后再清，清掉不可恢复"
              onClick={() => {
                if (!window.confirm("清除隔离的损坏账本原文？请先确认已导出留底。")) return;
                clearCorruptBackup();
                setCorrupt(false);
                toast("已清除损坏账本隔离");
              }}
            />
          </>
        )}
        {repairReport.length > 0 && (
          <LinkRow
            label="自动修复报告"
            sub={`最近一次打开/导入时自动修复 ${repairReport.length} 处，点开看逐条明细`}
            onClick={() => window.alert(repairReport.join("\n"))}
          />
        )}
        {backupReminder(state, prefs, todayStr()).show && (
          <LinkRow
            label="备份提醒延后 7 天"
            sub="距上次导出已超 30 天；延后期间首页不再提醒"
            onClick={() => patch({ backupSnoozeUntil: addDaysKey(todayStr(), BACKUP_SNOOZE_DAYS) })}
          />
        )}
        <LinkRow label="导入我的数据" sub="备份（含加密备份）/ openGym / 计划 JSON，自动识别"
          onClick={() => fileRef.current?.click()} />
        <LinkRow label="导入计划（粘贴）" sub="任意 AI 转格式后粘贴，或复制提示词"
          onClick={() => openSheet(<><h2 className="serif">导入计划</h2><PlanImportBox /></>)} />
        {snapshotAt !== null && (
          <LinkRow
            label="恢复导入前数据"
            sub={`导入/重置前自动留的快照 · ${new Date(snapshotAt).toLocaleString("zh-CN", { month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit" })}`}
            onClick={() => {
              if (!window.confirm("恢复到导入前的数据？当前账本会先留一份快照，可再切回来。")) return;
              if (restoreImportSnapshot()) {
                setSnapshotAt(importSnapshotInfo()?.savedAt ?? null);
              }
            }}
          />
        )}
        <LinkRow label="重新走新手向导" sub="不删数据，重新选计划和目标"
          onClick={() => setShowOnboarding(true)} />
        <LinkRow label="重置为空白账本" sub="清空计划与全部记录，重置前自动留快照"
          onClick={() => {
            if (!window.confirm("重置为空白账本？计划、训练、饮食、体重记录都会清空。")) return;
            if (!window.confirm("再确认一次：真的清空，重新开始？")) return;
            resetLedger();
            setSnapshotAt(importSnapshotInfo()?.savedAt ?? null);
          }} />
        <Row label="同步" sub="本地存储 · 云同步后续接入">
          <span className="setval">本机</span>
        </Row>
        <StackRow label="数据与同步" sub="当前：本地存储。正式版：本地优先 + Supabase 同步接口已预留，1 月开练前一周注册再接入，避免免费项目 7 天无活动被暂停。数据格式兼容 openGym JSON。进度照片文件不随备份 JSON 导出，只存本机。">
          <button type="button" className="btn ghost" onClick={exportOpenGym}>
            导出 openGym 计划
          </button>
        </StackRow>
        <LinkRow
          label="历史记录"
          sub={latestHistorySub}
          onClick={() => go("history")}
        />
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
      </Section>

      <Section no="五" name="关于" seal="斤">
        <Row label="二十斤" sub="健身手账 · 记录每一次进步">
          <span className="setval">v{APP_VERSION}</span>
        </Row>
        <LinkRow label="使用教程" sub="七章小抄，第一次用先看这里"
          onClick={() => go("tutorial")} />
        <LinkRow label="检查更新" sub="每天自动检查一次，也可手动查"
          onClick={() => openSheet(<UpdateSheet />)} />
        <Row label="致谢"
          sub="Muscle map: Humanome (humanome.co), from Z-Anatomy and BodyParts3D, CC BY-SA 4.0">
          <span />
        </Row>
        <Row label="3D 动作演示"
          sub="TalktoFit 3D Exercises © 2026 Mustafa Cihat Aykaş, MIT License；器械模型 gym3d © 2026 devteamdrew, MIT License">
          <span />
        </Row>
        <Row label="分享图字体"
          sub="马善政体 Ma Shan Zheng © 2018 The Ma Shan Zheng Project Authors, SIL OFL 1.1">
          <span />
        </Row>
      </Section>

      <Section no="六" name="AI 配置" seal="智">
        <div className="aiblock-head">记一餐 · 拍照识别</div>
        <StackRow label="记一餐方式" sub="拍照识别走下面这套配置：点记一餐时选的那张照片（压缩后）会发给所选服务商估算蛋白质/热量，Key 只作鉴权头；不发训练记录和历史饮食，结果可改再保存">
          <Seg2
            label="记一餐方式"
            options={["手填", "拍照识别"]}
            activeIdx={prefs.mealMode === "photo" ? 1 : 0}
            onPick={(i) => patch({ mealMode: i === 1 ? "photo" : "manual" })}
          />
        </StackRow>
        {prefs.mealMode === "photo" && (
          <ProviderConfig scope="meal" prefs={prefs} patch={patch} refreshPrefs={refreshPrefs} toast={toast} />
        )}

        <div className="aiblock-head">教练</div>
        <StackRow label="教练模式" sub="离线规则本地算，不联网；AI 教练用下面这套配置，点生成时把摘要发给所选服务商：身高、当前/目标体重、热量与蛋白质目标、近4周/本周围训练次数、各动作最近表现与下次上限、疼痛/卡住动作、近7天蛋白质日均、体重周均和离线建议；不发逐组原始记录、餐名明细和照片，Key 只作鉴权头">
          <Seg2
            label="教练模式"
            options={["离线规则", "AI 教练"]}
            activeIdx={prefs.coachMode === "ai" ? 1 : 0}
            onPick={(i) => patch({ coachMode: i === 1 ? "ai" : "offline" })}
          />
        </StackRow>
        {prefs.coachMode === "ai" && (
          <ProviderConfig scope="coach" prefs={prefs} patch={patch} refreshPrefs={refreshPrefs} toast={toast} />
        )}
      </Section>
    </>
  );
}
