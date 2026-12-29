import { Capacitor, registerPlugin } from "@capacitor/core";

/**
 * 语音/耳机能力（原生优先，Web 兜底）：
 * - 原生 EarbudVoicePlugin（Java 注入）：MediaSession 只接耳机
 *   播放/暂停键触发 SpeechRecognizer 离线优先识别，另有
 *   TextToSpeech 中文播报。真机（小米 14 Pro + FreeBuds 5i）待验。
 * - Web 兜底：SpeechRecognition / speechSynthesis / MediaSession，
 *   网页预览与旧包降级，界面明示状态不静默失败。
 */

export interface VoiceStatus {
  native: boolean;
  micPermission: boolean;
  recognizerAvailable: boolean;
  onDeviceAvailable: boolean;
  sessionActive: boolean;
  audioFocusHeld: boolean;
  ttsReady: boolean;
  ttsChinese: boolean;
  /** 耳机键诊断（原生落盘，旧包缺失） */
  fgsStarted?: boolean;
  silentPlayback?: boolean;
  sessionStartedAt?: number;
  lastFocusResult?: number;
  lastFocusChange?: number;
  otherMusicActive?: boolean;
  reclaimCount?: number;
  lastReclaimAt?: number;
  lastKeyAt?: number;
  lastKeyCode?: number;
  lastKeyAction?: string;
  lastKeySource?: string;
  keyEventCount?: number;
  recognizerPackage?: string;
  recognizerService?: string;
  recognizerIntentAvailable?: boolean;
  listening?: boolean;
  bluetoothScoOn?: boolean;
  lastScoState?: string;
  lastRecognizerErrorCode?: number;
  lastRecognizerErrorAt?: number;
  lastRecognizerErrorStage?: string;
}

export type EarbudKeyAction = "playPause";

/** 识别窗口档位：confirm/command 短口令快结束，dictation 动作长句宽松。 */
export type ListenProfile = "command" | "confirm" | "dictation";

export interface ListenResult {
  text: string;
  /** 识别候选（3–5 个，含 text），界面按指令语法选 */
  alternatives: string[];
  offline: boolean;
  /** 实际走的通道：端上离线 / 系统在线 / 系统识别界面 / 网页识别 */
  mode: string;
}

interface EarbudVoicePlugin {
  getStatus(): Promise<VoiceStatus>;
  startSession(): Promise<{ sessionActive: boolean; audioFocusHeld: boolean }>;
  stopSession(): Promise<{ sessionActive: boolean }>;
  consumePendingKey(): Promise<{ action: string }>;
  listen(options?: { profile?: ListenProfile }): Promise<ListenResult>;
  stopListening(): Promise<void>;
  speak(options: { text: string; wait?: boolean }): Promise<{ spoken: boolean; chinese: boolean }>;
  addListener(
    event: "earbudKey",
    handler: (e: { action: EarbudKeyAction }) => void,
  ): Promise<{ remove: () => Promise<void> }>;
  addListener(
    event: "voiceState",
    handler: (e: { state: string; mode?: string; offline?: boolean }) => void,
  ): Promise<{ remove: () => Promise<void> }>;
}

const EarbudVoice = registerPlugin<EarbudVoicePlugin>("EarbudVoice");
const isNative = () => Capacitor.isNativePlatform();

export async function voiceStatus(): Promise<VoiceStatus> {
  if (!isNative()) {
    return {
      native: false,
      micPermission: false,
      recognizerAvailable: speechRecognitionSupported(),
      onDeviceAvailable: false,
      sessionActive: false,
      audioFocusHeld: false,
      ttsReady: "speechSynthesis" in window,
      ttsChinese: "speechSynthesis" in window,
    };
  }
  try {
    return await EarbudVoice.getStatus();
  } catch {
    // 旧包没有原生插件：如实报告不可用，不假装
    return {
      native: false, micPermission: false, recognizerAvailable: false,
      onDeviceAvailable: false, sessionActive: false, audioFocusHeld: false,
      ttsReady: false, ttsChinese: false,
    };
  }
}

/** 训练开始激活耳机语音（只接播放/暂停键）。 */
export async function startEarbudSession(): Promise<boolean> {
  if (!isNative()) return false;
  try {
    const r = await EarbudVoice.startSession();
    return r.sessionActive;
  } catch {
    return false;
  }
}

/** 训练结束释放耳机语音会话。 */
export async function stopEarbudSession(): Promise<void> {
  if (!isNative()) return;
  try { await EarbudVoice.stopSession(); } catch { /* 旧包无插件 */ }
}

/** 消费进程不在时媒体按钮广播落队列的按键（2 分钟内有效）。 */
export async function consumePendingEarbudKey(): Promise<EarbudKeyAction | null> {
  if (!isNative()) return null;
  try {
    const r = await EarbudVoice.consumePendingKey();
    return r.action === "playPause" ? r.action : null;
  } catch {
    return null;
  }
}

export function onEarbudKey(handler: (a: EarbudKeyAction) => void): () => void {
  if (!isNative()) return () => undefined;
  let removed = false;
  let handle: { remove: () => Promise<void> } | null = null;
  void EarbudVoice.addListener("earbudKey", (e) => handler(e.action))
    .then((h) => { handle = h; if (removed) void h.remove(); })
    .catch(() => { /* 旧包无插件，Web 媒体键兜底 */ });
  return () => {
    removed = true;
    if (handle) void handle.remove();
  };
}

export function onVoiceState(
  handler: (state: string, detail?: { mode?: string; offline?: boolean }) => void,
): () => void {
  if (!isNative()) return () => undefined;
  let removed = false;
  let handle: { remove: () => Promise<void> } | null = null;
  void EarbudVoice.addListener("voiceState", (e) => handler(e.state, e))
    .then((h) => { handle = h; if (removed) void h.remove(); })
    .catch(() => { /* 旧包无插件 */ });
  return () => {
    removed = true;
    if (handle) void handle.remove();
  };
}

interface RecognitionResultLike {
  length: number;
  [index: number]: { transcript: string };
}
interface RecognitionEventLike {
  results: { 0: RecognitionResultLike };
}
interface RecognitionLike {
  lang: string;
  interimResults: boolean;
  maxAlternatives: number;
  onresult: ((e: RecognitionEventLike) => void) | null;
  onerror: ((e: { error?: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
  abort: () => void;
}

function recognitionCtor(): (new () => RecognitionLike) | null {
  const w = window as unknown as Record<string, unknown>;
  const ctor = w.SpeechRecognition ?? w.webkitSpeechRecognition;
  return typeof ctor === "function" ? ctor as new () => RecognitionLike : null;
}

export function speechRecognitionSupported(): boolean {
  return recognitionCtor() !== null;
}

let webRecognition: RecognitionLike | null = null;

/** 主动停止在途识别（确认超时/点按钮/训练结束/卸载时调用，防迟到结果）。 */
export async function stopListening(): Promise<void> {
  if (webRecognition) {
    try { webRecognition.abort(); } catch { /* 已结束 */ }
    webRecognition = null;
  }
  if (!isNative()) return;
  try { await EarbudVoice.stopListening(); } catch { /* 旧包无插件 */ }
}

/** 听一句话并返回全部候选；原生优先，失败抛错由界面提示。 */
export async function listenCandidates(
  profile: ListenProfile = "dictation",
): Promise<ListenResult> {
  if (isNative()) {
    const r = await EarbudVoice.listen({ profile });
    const alternatives = (r.alternatives?.length ? r.alternatives : [r.text])
      .map((x) => x.trim()).filter(Boolean);
    return {
      text: r.text,
      alternatives: alternatives.length ? alternatives : [r.text],
      offline: Boolean(r.offline),
      mode: r.mode ?? (r.offline ? "端上离线" : "系统在线"),
    };
  }
  const Ctor = recognitionCtor();
  if (!Ctor) {
    return Promise.reject(new Error(
      "这台设备 WebView 不支持语音识别，先用文字版；麦克风权限也请在系统设置里确认已允许。",
    ));
  }
  return new Promise((resolve, reject) => {
    const rec = new Ctor();
    webRecognition = rec;
    rec.lang = "zh-CN";
    rec.interimResults = false;
    rec.maxAlternatives = 5;
    let settled = false;
    const done = () => { if (webRecognition === rec) webRecognition = null; };
    rec.onresult = (e) => {
      settled = true;
      done();
      const alternatives: string[] = [];
      for (let i = 0; i < e.results[0].length; i++) {
        const t = e.results[0][i]?.transcript?.trim();
        if (t) alternatives.push(t);
      }
      resolve({
        text: alternatives[0] ?? "",
        alternatives,
        offline: false,
        mode: "网页识别",
      });
    };
    rec.onerror = (e) => {
      if (settled) return;
      settled = true;
      done();
      reject(new Error(e.error === "not-allowed"
        ? "麦克风权限被拒，去系统设置允许后再试，或用文字版。"
        : e.error === "aborted"
          ? "已取消语音输入。"
          : "没听清，再说一次或用文字版。"));
    };
    rec.onend = () => {
      done();
      if (!settled) { settled = true; reject(new Error("没听清，再说一次或用文字版。")); }
    };
    try { rec.start(); } catch { done(); reject(new Error("语音识别启动失败，先用文字版。")); }
  });
}

/** 听一句话，返回识别文本（兼容旧调用）。 */
export async function listenOnce(profile: ListenProfile = "dictation"): Promise<string> {
  return (await listenCandidates(profile)).text;
}

export function speak(text: string): boolean {
  if (isNative()) {
    void EarbudVoice.speak({ text }).catch(() => { /* 状态在设置页可查 */ });
    return true;
  }
  if (!("speechSynthesis" in window)) return false;
  try {
    // 不 cancel：多条播报排队念完，不互相打断
    const u = new SpeechSynthesisUtterance(text);
    u.lang = "zh-CN";
    u.rate = 1.05;
    window.speechSynthesis.speak(u);
    return true;
  } catch {
    return false;
  }
}

/**
 * 播报并等播完才 resolve（确认提问专用：TTS 没念完就开麦会把自己的
 * 提问收回去自回声误触发）。原生靠 UtteranceProgressListener.onDone
 * 回调；旧包不认 wait 会立刻 resolve，此时靠提问话术解耦+回声过滤兜底。
 * 超时/失败也 resolve(false) 继续流程，绝不卡死确认链路；超时按字数估，
 * 宁可多等也别在播报中途开麦。
 */
export async function speakWait(text: string): Promise<boolean> {
  const timeoutMs = Math.min(15000, Math.max(4000, text.length * 450 + 2000));
  const timeout = new Promise<boolean>((r) =>
    window.setTimeout(() => r(false), timeoutMs));
  if (isNative()) {
    return Promise.race([
      EarbudVoice.speak({ text, wait: true }).then(() => true).catch(() => false),
      timeout,
    ]);
  }
  if (!("speechSynthesis" in window)) return false;
  const done = new Promise<boolean>((resolve) => {
    try {
      const u = new SpeechSynthesisUtterance(text);
      u.lang = "zh-CN";
      u.rate = 1.05;
      u.onend = () => resolve(true);
      u.onerror = () => resolve(false);
      window.speechSynthesis.speak(u);
    } catch {
      resolve(false);
    }
  });
  return Promise.race([done, timeout]);
}

export type MediaKeyAction = "play" | "pause";

/**
 * 注册耳机/媒体键处理，返回注销函数；不支持时返回空操作。
 * 只认双击（400ms 内两次播放/暂停键）：单击不触发语音，
 * 避免把日常暂停/恢复音乐误当成唤醒指令。
 */
export function onMediaKey(handler: (a: MediaKeyAction) => void): () => void {
  if (!("mediaSession" in navigator)) return () => undefined;
  const actions: MediaKeyAction[] = ["play", "pause"];
  let lastTapAt = 0;
  try {
    for (const a of actions) {
      navigator.mediaSession.setActionHandler(a, () => {
        const now = Date.now();
        if (now - lastTapAt <= 400) {
          lastTapAt = 0;
          handler(a);
        } else {
          lastTapAt = now;
        }
      });
    }
  } catch {
    return () => undefined;
  }
  return () => {
    for (const a of actions) {
      try { navigator.mediaSession.setActionHandler(a, null); } catch { /* 已注销 */ }
    }
  };
}

/** 原生 TTS 播报并等结果（设置页测试用，中文包缺失明确报错）。 */
export async function speakNative(text: string): Promise<void> {
  if (isNative()) {
    await EarbudVoice.speak({ text });
    return;
  }
  if (!speak(text)) throw new Error("这台设备不支持语音播报。");
}

interface ExternalLinkSharePlugin {
  shareBase64File(options: {
    fileName: string; base64: string; mimeType: string;
  }): Promise<{ shared: boolean }>;
}

const ExternalLinkShare = registerPlugin<ExternalLinkSharePlugin>("ExternalLink");

/**
 * 原生环境把 base64（不带 data: 前缀）经 FileProvider 调系统分享/保存
 * 面板。resolve 只表示面板已打开，用户是否真保存无法确认，调用方文案
 * 须如实（不许报「已下载保存」）。非原生或旧包无此方法时抛错。
 */
export async function shareBase64Native(
  fileName: string, base64: string, mimeType: string,
): Promise<void> {
  if (!isNative()) throw new Error("非原生环境无系统分享面板");
  await ExternalLinkShare.shareBase64File({ fileName, base64, mimeType });
}

function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => {
      const b64 = String(r.result).split(",")[1] ?? "";
      if (b64) resolve(b64);
      else reject(new Error("文件数据为空"));
    };
    r.onerror = () => reject(new Error("文件读取失败"));
    r.readAsDataURL(blob);
  });
}

/**
 * 分享 PNG：原生走系统分享/保存面板（WebView 里 blob: 下载静默失败、
 * Web Share files 不可用，旧实现假报 downloaded）；网页优先 Web Share
 * files，不支持才浏览器下载。原生分享失败抛错由上层如实提示。
 */
export async function sharePng(blob: Blob, filename: string): Promise<"shared" | "downloaded"> {
  if (isNative()) {
    await shareBase64Native(filename, await blobToBase64(blob), "image/png");
    return "shared";
  }
  const file = new File([blob], filename, { type: "image/png" });
  const nav = navigator as Navigator & {
    canShare?: (d: { files: File[] }) => boolean;
    share?: (d: { files: File[]; title: string }) => Promise<void>;
  };
  if (nav.canShare?.({ files: [file] }) && nav.share) {
    await nav.share({ files: [file], title: "二十斤 · 本周手账" });
    return "shared";
  }
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 4000);
  return "downloaded";
}
