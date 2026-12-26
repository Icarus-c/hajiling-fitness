import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

describe("智能添加入口", () => {
  it("训练页不放卡片，附录手账工具保留", () => {
    expect(read("src/pages/Train.tsx")).not.toContain("SmartAddCard");
    expect(read("src/pages/Tools.tsx")).toContain("<SmartAddCard />");
  });
});

describe("麦克风权限状态", () => {
  const java = read("scripts/native/EarbudVoicePlugin.java");
  const card = read("src/components/SmartAdd.tsx");

  it("原生状态与识别前都实时查 RECORD_AUDIO", () => {
    expect(java).toContain("checkSelfPermission(Manifest.permission.RECORD_AUDIO)");
    expect(java).toContain('result.put("micPermission", hasMicPermission())');
    expect(java).not.toContain('getPermissionState("microphone")');
  });

  it("授权回调给系统状态传播窗口，不立即误报拒绝", () => {
    expect(java).toContain("waitForMicPermission(call, 0)");
    expect(java).toContain("attempt >= 12");
    expect(java).toContain('emitVoiceState("permissionGranted")');
  });

  it("已授权但识别服务报权限错误时重试且文案不误报", () => {
    expect(java).toContain("listenRetriedPermission");
    expect(java).toContain("麦克风已授权，但系统识别服务拒绝录音");
  });

  it("授权事件、回前台与识别结束都会刷新状态行", () => {
    expect(card).toContain("onVoiceState");
    expect(card).toContain('voiceState.startsWith("permission")');
    expect(card).toContain('document.addEventListener("visibilitychange"');
    expect(card).toContain("await refreshStatus()");
  });
});

describe("Toast 避岛与识别兜底", () => {
  it("toast 窄条贴顶部进度条区，不压训练卡片且不挡点击", () => {
    const css = read("src/styles/01-tokens-base.css");
    expect(css).toContain("top:calc(max(env(safe-area-inset-top,0px),34px) + 46px)");
    expect(css).toContain("pointer-events:none");
  });
  it("识别三段兜底且错误码透传", () => {
    const java = read("scripts/native/EarbudVoicePlugin.java");
    expect(java).toContain("runRecognizerIntent()");
    expect(java).toContain("recognizerIntentCallback");
    expect(java).toContain("recordRecognizerError(error, stageName())");
    expect(java).toContain('result.put("recognizerPackage"');
    expect(java).toContain('result.put("lastRecognizerErrorCode"');
    expect(read("src/components/SmartAdd.tsx")).toContain("最近识别错误码");
    expect(read("scripts/apply-android-config.py")).toContain("android.speech.action.RECOGNIZE_SPEECH");
  });
});

describe("离线优先语音路径", () => {
  it("只走 Android 系统识别服务，不引入云端语音上传", () => {
    const java = read("scripts/native/EarbudVoicePlugin.java");
    expect(java).toContain("createOnDeviceSpeechRecognizer");
    expect(java).toContain("EXTRA_PREFER_OFFLINE");
    expect(java).not.toContain("https://");
  });
});
