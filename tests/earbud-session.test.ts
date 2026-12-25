import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

describe("耳机键强化接管（真机双击/三击无反应修复）", () => {
  const plugin = read("scripts/native/EarbudVoicePlugin.java");
  const receiver = read("scripts/native/MediaButtonReceiver.java");
  const service = read("scripts/native/EarbudMediaService.java");
  const apply = read("scripts/apply-android-config.py");

  it("Manifest 媒体按钮接收器 + setMediaButtonReceiver 绑定", () => {
    expect(receiver).toContain("handleExternalMediaKey");
    expect(plugin).toContain("setMediaButtonReceiver");
    expect(apply).toContain("android.intent.action.MEDIA_BUTTON");
    expect(apply).toContain(".MediaButtonReceiver");
  });

  it("媒体播放前台服务 + MediaStyle 通知绑定会话 token", () => {
    expect(service).toContain("FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK");
    expect(service).toContain("setMediaSession(token)");
    expect(plugin).toContain("startForegroundService");
    expect(apply).toContain('android:foregroundServiceType="mediaPlayback"');
    expect(apply).toContain("FOREGROUND_SERVICE_MEDIA_PLAYBACK");
  });

  it("静音真实播放 + STATE_PLAYING 周期刷新 + 每次启动重激活", () => {
    expect(plugin).toContain("startSilentPlayback");
    expect(plugin).toContain("STATE_PLAYING");
    expect(plugin).toContain("postDelayed(this, 15000)");
    expect(plugin).toContain("mediaSession.setActive(true)");
  });

  it("音频焦点不暂停音乐时也请求 MAY_DUCK 占路由", () => {
    expect(plugin).toContain("AUDIOFOCUS_GAIN_TRANSIENT_MAY_DUCK");
    expect(plugin).toContain("requestFocus(pauseMusic)");
  });

  it("按键诊断落盘并在状态入口显示最近键码/时间/来源", () => {
    expect(plugin).toContain("recordKey");
    expect(plugin).toContain('"lastKeyAt"');
    expect(plugin).toContain('"lastKeyCode"');
    expect(plugin).toContain('"keyEventCount"');
    const card = read("src/components/SmartAdd.tsx");
    expect(card).toContain("最近耳机键");
    expect(card).toContain("还没收到过耳机键");
  });

  it("进程不在时广播按键落队列，JS 回前台消费且过期不补执行", () => {
    expect(plugin).toContain("pendingKeyAction");
    expect(plugin).toContain("consumePendingKey");
    expect(plugin).toContain("120000");
    expect(read("src/App.tsx")).toContain("consumePendingEarbudKey");
  });

  it("R8 keep 覆盖新原生类", () => {
    expect(apply).toContain("-keep class com.hajiling.fitness.MediaButtonReceiver");
    expect(apply).toContain("-keep class com.hajiling.fitness.EarbudMediaService");
  });
});
