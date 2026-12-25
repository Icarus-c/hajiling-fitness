import { Capacitor, registerPlugin } from "@capacitor/core";

/**
 * 语音/耳机能力（原生优先，Web 兜底）：
 * - 原生 EarbudVoicePlugin（Java 注入）：MediaSession 耳机媒体键、
 *   SpeechRecognizer 离线优先识别、TextToSpeech 中文播报、音频焦点
 *   暂停/恢复音乐。真机（小米 14 Pro + FreeBuds 5i）待验。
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
  lastKeyAt?: number;
  lastKeyCode?: number;
  lastKeyAction?: string;
  lastKeySource?: string;
  keyEventCount?: number;
  recognizerPackage?: string;
  recognizerService?: string;
  recognizerIntentAvailable?: boolean;
  lastRecognizerErrorCode?: number;
  lastRecognizerErrorAt?: number;
  lastRecognizerErrorStage?: string;
}

export type EarbudKeyAction = "playPause" | "next" | "previous";

interface EarbudVoicePlugin {
  getStatus(): Promise<VoiceStatus>;
  startSession(options: { pauseMusic: boolean }): Promise<{ sessionActive: boolean; audioFocusHeld: boolean }>;
  stopSession(): Promise<{ sessionActive: boolean }>;
  consumePendingKey(): Promise<{ action: string }>;
  listen(): Promise<{ text: string; offline: boolean }>;
  stopListening(): Promise<void>;
  speak(options: { text: string }): Promise<{ spoken: boolean; chinese: boolean }>;
  addListener(
    event: "earbudKey",
    handler: (e: { action: EarbudKeyAction }) => void,
  ): Promise<{ remove: () => Promise<void> }>;
  addListener(
    event: "voiceState",
    handler: (e: { state: string }) => void,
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

/** 训练开始激活耳机接管（媒体键路由 + 可选暂停音乐）。 */
export async function startEarbudSession(pauseMusic: boolean): Promise<boolean> {
  if (!isNative()) return false;
  try {
    const r = await EarbudVoice.startSession({ pauseMusic });
    return r.sessionActive;
  } catch {
    return false;
  }
}

/** 训练结束释放耳机接管（放弃音频焦点，音乐一般自动恢复）。 */
export async function stopEarbudSession(): Promise<void> {
  if (!isNative()) return;
  try { await EarbudVoice.stopSession(); } catch { /* 旧包无插件 */ }
}

/** 消费进程不在时媒体按钮广播落队列的按键（2 分钟内有效）。 */
export async function consumePendingEarbudKey(): Promise<EarbudKeyAction | null> {
  if (!isNative()) return null;
  try {
    const r = await EarbudVoice.consumePendingKey();
    return r.action === "playPause" || r.action === "next" || r.action === "previous"
      ? r.action : null;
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

export function onVoiceState(handler: (state: string) => void): () => void {
  if (!isNative()) return () => undefined;
  let removed = false;
  let handle: { remove: () => Promise<void> } | null = null;
  void EarbudVoice.addListener("voiceState", (e) => handler(e.state))
    .then((h) => { handle = h; if (removed) void h.remove(); })
    .catch(() => { /* 旧包无插件 */ });
  return () => {
    removed = true;
    if (handle) void handle.remove();
  };
}

interface RecognitionResultLike {
  0: { transcript: string };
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
}

function recognitionCtor(): (new () => RecognitionLike) | null {
  const w = window as unknown as Record<string, unknown>;
  const ctor = w.SpeechRecognition ?? w.webkitSpeechRecognition;
  return typeof ctor === "function" ? ctor as new () => RecognitionLike : null;
}

export function speechRecognitionSupported(): boolean {
  return recognitionCtor() !== null;
}

/** 听一句话，返回识别文本；原生优先，不支持/被拒/没听清抛错由界面提示。 */
export async function listenOnce(): Promise<string> {
  if (isNative()) {
    const r = await EarbudVoice.listen();
    return r.text;
  }
  const Ctor = recognitionCtor();
  if (!Ctor) {
    return Promise.reject(new Error(
      "这台设备 WebView 不支持语音识别，先用文字版；麦克风权限也请在系统设置里确认已允许。",
    ));
  }
  return new Promise((resolve, reject) => {
    const rec = new Ctor();
    rec.lang = "zh-CN";
    rec.interimResults = false;
    rec.maxAlternatives = 1;
    let settled = false;
    rec.onresult = (e) => {
      settled = true;
      resolve(e.results[0][0].transcript);
    };
    rec.onerror = (e) => {
      if (settled) return;
      settled = true;
      reject(new Error(e.error === "not-allowed"
        ? "麦克风权限被拒，去系统设置允许后再试，或用文字版。"
        : "没听清，再说一次或用文字版。"));
    };
    rec.onend = () => {
      if (!settled) { settled = true; reject(new Error("没听清，再说一次或用文字版。")); }
    };
    try { rec.start(); } catch { reject(new Error("语音识别启动失败，先用文字版。")); }
  });
}

export function speak(text: string): boolean {
  if (isNative()) {
    void EarbudVoice.speak({ text }).catch(() => { /* 状态在设置页可查 */ });
    return true;
  }
  if (!("speechSynthesis" in window)) return false;
  try {
    window.speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(text);
    u.lang = "zh-CN";
    u.rate = 1.05;
    window.speechSynthesis.speak(u);
    return true;
  } catch {
    return false;
  }
}

export type MediaKeyAction = "play" | "pause" | "nexttrack" | "previoustrack";

/** 注册耳机/媒体键处理，返回注销函数；不支持时返回空操作。 */
export function onMediaKey(handler: (a: MediaKeyAction) => void): () => void {
  if (!("mediaSession" in navigator)) return () => undefined;
  const actions: MediaKeyAction[] = ["play", "pause", "nexttrack", "previoustrack"];
  try {
    for (const a of actions) {
      navigator.mediaSession.setActionHandler(a, () => handler(a));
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

/** 分享 PNG：优先系统分享（Web Share files），不支持则下载保存。 */
export async function sharePng(blob: Blob, filename: string): Promise<"shared" | "downloaded"> {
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
