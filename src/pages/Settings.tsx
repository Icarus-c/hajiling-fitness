import { useRef, useState, type ReactNode } from "react";
import { APP_VERSION } from "../core/seed";
import {
  loadPrefs, updatePrefs, convertWeight, fromDisplayWeight, unitLabel,
  providerKey, providerModel, DEFAULT_MODELS,
  type AiProvider, type Prefs,
} from "../core/prefs";
import {
  loadThemeMode, resolveTheme, setThemeMode, systemPrefersDark,
  type ResolvedTheme, type ThemeMode,
} from "../core/theme";
import { UpdateSheet } from "../components/sheets";
import { testAiConnection } from "../core/ai";
import { useApp } from "../store";

/**
 * 设置页：手账目录式。六章（一外观/二训练/三目标/四数据/五关于/六AI配置），
 * 每章大衬线汉字序号 + 朱砂小印章，行内账本点线，左名称右控件。
 */

/** 设置里只分两种：自定义（首页小舷窗手动浅/深）与跟随系统 */
const MODES: { id: "custom" | "system"; label: string }[] = [
  { id: "custom", label: "自定义" },
  { id: "system", label: "跟随系统" },
];

const PROVIDERS: {
  id: AiProvider; label: string;
  keyField: "zhipuKey" | "qwenKey" | "geminiKey" | "customKey";
  modelField: "zhipuModel" | "qwenModel" | "geminiModel" | "customModel"; apply: string;
}[] = [
  { id: "zhipu", label: "智谱", keyField: "zhipuKey", modelField: "zhipuModel",
    apply: "免费 Key 在 open.bigmodel.cn 申请" },
  { id: "qwen", label: "通义", keyField: "qwenKey", modelField: "qwenModel",
    apply: "免费 Key 在 bailian.console.aliyun.com 申请" },
  { id: "gemini", label: "Gemini", keyField: "geminiKey", modelField: "geminiModel",
    apply: "免费 Key 在 aistudio.google.com 申请" },
  { id: "custom", label: "自定义", keyField: "customKey", modelField: "customModel",
    apply: "填任意 OpenAI 兼容接口的地址、模型名和 Key" },
];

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
  const [resolved, setResolved] = useState<ResolvedTheme>(() =>
    resolveTheme(loadThemeMode(), systemPrefersDark()),
  );

  const choose = (m: ThemeMode) => {
    setMode(m);
    setResolved(setThemeMode(m));
  };
  const activeIdx = mode === "system" ? 1 : 0;
  const chooseSeg = (id: "custom" | "system") => {
    // 切到自定义时保持当前明暗为显式选择；跟随系统则交给系统
    choose(id === "system" ? "system" : resolved);
  };

  return (
    <Row label="主题" sub="自定义时用首页小舷窗切浅深">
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
    </Row>
  );
}

function SettingField({
  label, sub, unit, value, step, min, max, onSave,
}: {
  label: string;
  sub?: string;
  unit: string;
  value: number;
  step: number;
  min: number;
  max: number;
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
          min={min}
          max={max}
          value={shown}
          onFocus={() => { setText(String(value)); setFocused(true); }}
          onBlur={() => setFocused(false)}
          onChange={(e) => {
            setText(e.target.value);
            const v = Number(e.target.value);
            if (Number.isFinite(v) && v >= min && v <= max) onSave(v);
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
  const { state, updateSettings, exportBackup, importOpenGym, openSheet, toast } = useApp();
  const fileRef = useRef<HTMLInputElement>(null);
  const [prefs, setPrefs] = useState<Prefs>(() => loadPrefs());
  const [showKey, setShowKey] = useState(false);
  const [testing, setTesting] = useState(false);
  const s = state.settings;

  const patch = (p: Partial<Prefs>) => setPrefs(updatePrefs(p));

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
      </Section>

      <Section no="二" name="训练" seal="练">
        <SettingField label="组间休息" sub="每组打卡后自动计时" unit="秒"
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
        <Row label="训练日提醒" sub="周一 / 周三 / 周五提醒，开练后接入通知">
          <Toggle
            label="训练日提醒"
            on={prefs.workoutReminder}
            onChange={(v) => patch({ workoutReminder: v })}
          />
        </Row>
      </Section>

      <Section no="三" name="目标" seal="标">
        <SettingField label="目标体重"
          sub={prefs.unit === "jin" ? "110.4 → 130.4 斤，正好二十斤" : "55.2 → 65.2，正好二十斤"}
          unit={unitLabel(prefs.unit)}
          value={convertWeight(s.targetWeight, prefs.unit)}
          step={prefs.unit === "jin" ? 0.2 : 0.1}
          min={prefs.unit === "jin" ? 80 : 40}
          max={prefs.unit === "jin" ? 300 : 150}
          onSave={(v) => updateSettings({ targetWeight: fromDisplayWeight(v, prefs.unit) })} />
        <SettingField label="蛋白质目标" sub="增肌先吃够" unit="g/天"
          value={s.proteinTarget} step={5} min={40} max={300}
          onSave={(v) => updateSettings({ proteinTarget: Math.round(v) })} />
        <SettingField label="身高" unit="cm"
          value={s.heightCm} step={1} min={120} max={220}
          onSave={(v) => updateSettings({ heightCm: Math.round(v) })} />
        <Row label="体重单位" sub="显示与输入都跟着换，数据仍按 kg 存">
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
        </Row>
      </Section>

      <Section no="四" name="数据" seal="账">
        <LinkRow label="导出备份" sub="完整 JSON，换手机或防丢时用" onClick={exportBackup} />
        <LinkRow label="导入 openGym" sub="计划 / 备份 JSON，覆盖当前计划"
          onClick={() => fileRef.current?.click()} />
        <Row label="同步" sub="本地存储 · Supabase 开练前接入">
          <span className="setval">本机</span>
        </Row>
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
        <Row label="二十斤" sub="55.2 → 65.2kg，正好二十斤">
          <span className="setval">v{APP_VERSION}</span>
        </Row>
        <LinkRow label="检查更新" sub="正式版打开自动检查"
          onClick={() => openSheet(<UpdateSheet />)} />
      </Section>

      <Section no="六" name="AI 配置" seal="智">
        <Row label="服务商" sub="智谱 GLM-4V-Flash 免费，国内直连">
          <div className="glassseg setseg four" role="tablist" aria-label="AI 服务商">
            <span
              className="glassseg-lens"
              style={{
                transform: `translateX(${PROVIDERS.findIndex((x) => x.id === prefs.provider) * 100}%)`,
              }}
            />
            {PROVIDERS.map((x) => (
              <button
                key={x.id}
                type="button" role="tab" aria-selected={prefs.provider === x.id}
                className={prefs.provider === x.id ? "on" : ""}
                onClick={() => patch({ provider: x.id })}
              >
                {x.label}
              </button>
            ))}
          </div>
        </Row>
        <Row label="记一餐方式" sub="拍照识别走所选服务商免费额度，结果可改再保存">
          <div className="glassseg setseg" role="tablist" aria-label="记一餐方式">
            <span
              className="glassseg-lens"
              style={{ transform: `translateX(${prefs.mealMode === "photo" ? 100 : 0}%)` }}
            />
            <button
              type="button" role="tab" aria-selected={prefs.mealMode === "manual"}
              className={prefs.mealMode === "manual" ? "on" : ""}
              onClick={() => patch({ mealMode: "manual" })}
            >
              手填
            </button>
            <button
              type="button" role="tab" aria-selected={prefs.mealMode === "photo"}
              className={prefs.mealMode === "photo" ? "on" : ""}
              onClick={() => patch({ mealMode: "photo" })}
            >
              拍照识别
            </button>
          </div>
        </Row>
        <Row label="教练模式" sub="AI 教练用上面选的服务商和 Key，按你的训练饮食数据生成建议；会把训练饮食摘要发给所选服务商">
          <div className="glassseg setseg" role="tablist" aria-label="教练模式">
            <span
              className="glassseg-lens"
              style={{ transform: `translateX(${prefs.coachMode === "ai" ? 100 : 0}%)` }}
            />
            <button
              type="button" role="tab" aria-selected={prefs.coachMode === "offline"}
              className={prefs.coachMode === "offline" ? "on" : ""}
              onClick={() => patch({ coachMode: "offline" })}
            >
              离线规则
            </button>
            <button
              type="button" role="tab" aria-selected={prefs.coachMode === "ai"}
              className={prefs.coachMode === "ai" ? "on" : ""}
              onClick={() => patch({ coachMode: "ai" })}
            >
              AI 教练
            </button>
          </div>
        </Row>
        {(() => {
          const meta = PROVIDERS.find((x) => x.id === prefs.provider)!;
          return (
            <>
              {prefs.provider === "custom" && (
                <Row label="接口地址" sub="填任意 OpenAI 兼容接口的地址、模型名和 Key">
                  <span className="aiinput">
                    <input
                      type="url"
                      value={prefs.customBaseUrl}
                      placeholder="https://api.example.com/v1"
                      autoComplete="off"
                      onChange={(e) => patch({ customBaseUrl: e.target.value })}
                      onBlur={(e) => patch({ customBaseUrl: e.target.value.trim() })}
                      aria-label="自定义接口地址"
                    />
                  </span>
                </Row>
              )}
              <Row label="API Key" sub={`${meta.apply} · 只存这台手机，不上传、不进备份`}>
                <span className="aiinput">
                  <input
                    type={showKey ? "text" : "password"}
                    value={prefs[meta.keyField]}
                    placeholder="粘贴你的 Key"
                    autoComplete="off"
                    onChange={(e) => patch({ [meta.keyField]: e.target.value.trim() })}
                    aria-label={`${meta.label} API Key`}
                  />
                  <button type="button" className="aieye" onClick={() => setShowKey(!showKey)}>
                    {showKey ? "隐藏" : "显示"}
                  </button>
                </span>
              </Row>
              <Row
                label="模型"
                sub={prefs.provider === "custom" ? "服务商给的模型名" : `默认 ${DEFAULT_MODELS[prefs.provider]}`}
              >
                <span className="aiinput">
                  <input
                    type="text"
                    value={prefs[meta.modelField]}
                    placeholder={prefs.provider === "custom" ? "模型名" : undefined}
                    autoComplete="off"
                    onChange={(e) => patch({ [meta.modelField]: e.target.value })}
                    onBlur={(e) =>
                      patch({
                        [meta.modelField]:
                          e.target.value.trim() || DEFAULT_MODELS[prefs.provider],
                      })
                    }
                    aria-label={`${meta.label} 模型名`}
                  />
                </span>
              </Row>
            </>
          );
        })()}
        <LinkRow
          label={testing ? "测试中…" : "测试连接"}
          sub="发一个最小请求验证 Key 和模型"
          onClick={async () => {
            if (testing) return;
            if (!providerKey(prefs)) { toast("先填 API Key"); return; }
            if (prefs.provider === "custom" && !prefs.customBaseUrl.trim()) {
              toast("先填接口地址"); return;
            }
            if (prefs.provider === "custom" && !providerModel(prefs).trim()) {
              toast("先填模型名"); return;
            }
            setTesting(true);
            try {
              await testAiConnection(prefs.provider, providerKey(prefs), providerModel(prefs), prefs.customBaseUrl);
              toast("连上了，拍照识别可用");
            } catch (e) {
              toast(e instanceof Error ? e.message : "连接失败");
            } finally {
              setTesting(false);
            }
          }}
        />
      </Section>
    </>
  );
}
