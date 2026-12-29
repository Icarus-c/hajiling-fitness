import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

describe("耳机语音（只接双击播放/暂停键）", () => {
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

  it("mediaPlayback|microphone 前台服务 + 普通低重要性通知无媒体大卡", () => {
    expect(service).toContain("FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK");
    expect(service).toContain("FOREGROUND_SERVICE_TYPE_MICROPHONE");
    expect(service).toContain("Manifest.permission.RECORD_AUDIO");
    expect(service).toContain(
      "mediaType | ServiceInfo.FOREGROUND_SERVICE_TYPE_MICROPHONE");
    // microphone 被拒降级 mediaPlayback 不 stopSelf；fgsStarted 回调确认
    expect(service).toContain("降级重试");
    expect(service).toContain("notifyPluginFgs(true, seq)");
    expect(plugin).toContain("onServiceFgsStarted");
    expect(plugin).not.toContain("fgsStarted = true;");
    // 去掉 MediaStyle：HyperOS 忽略 VISIBILITY_SECRET 仍出锁屏大卡
    expect(service).not.toContain("Notification.MediaStyle");
    expect(service).not.toContain("setMediaSession");
    expect(service).toContain("IMPORTANCE_LOW");
    expect(service).toContain("Notification.PRIORITY_LOW");
    expect(service).toContain("Notification.VISIBILITY_SECRET");
    expect(read("src/components/SmartAdd.tsx")).toContain("无媒体大卡模式");
    expect(service).not.toContain("VISIBILITY_PUBLIC");
    expect(plugin).toContain("startForegroundService");
    expect(plugin).toContain("补上\n            // microphone 类型");
    expect(apply).toContain('_FGS_TYPE = "mediaPlayback|microphone"');
    expect(apply).toContain("FOREGROUND_SERVICE_MEDIA_PLAYBACK");
    expect(apply).toContain("FOREGROUND_SERVICE_MICROPHONE");
    // 旧 Manifest 只有 mediaPlayback 时原地升级，不重复添加 service
    expect(apply).toContain("_service_match = re.search(");
    expect(apply).toContain("android:foregroundServiceType=");
  });

  it("静音真实播放 + STATE_PLAYING 周期刷新 + 每次启动重激活", () => {
    expect(plugin).toContain("startSilentPlayback");
    expect(plugin).toContain("STATE_PLAYING");
    expect(plugin).toContain("postDelayed(this, 1500)");
    expect(plugin).toContain("mediaSession.setActive(true)");
  });

  it("常驻不占焦点防音乐压低不恢复；识别/播报独占、结束 abandon 恢复", () => {
    // 真机：常驻 MAY_DUCK 整场持有，音乐压低后不恢复
    expect(plugin).not.toContain("AUDIOFOCUS_GAIN_TRANSIENT_MAY_DUCK");
    expect(plugin).not.toContain("requestFocus(");
    expect(plugin).toContain("reclaimAfterVoiceFocus");
    expect(plugin).toContain("AUDIOFOCUS_GAIN_TRANSIENT_EXCLUSIVE");
    expect(plugin).toContain("acquireVoiceFocus()");
    expect(plugin).toContain("releaseVoiceFocus()");
    expect(plugin).toContain("voiceFocusRefs");
  });

  it("只接播放/暂停键：无下一曲/上一曲映射、回调与通知按钮", () => {
    for (const src of [plugin, service]) {
      expect(src).not.toContain("KEYCODE_MEDIA_NEXT");
      expect(src).not.toContain("KEYCODE_MEDIA_PREVIOUS");
    }
    expect(plugin).not.toContain("onSkipToNext");
    expect(plugin).not.toContain("onSkipToPrevious");
    expect(plugin).not.toContain("ACTION_SKIP_TO");
    expect(service).toContain('"语音识别"');
    expect(read("src/native/voice.ts")).not.toContain("nexttrack");
    expect(read("src/native/voice.ts")).not.toContain("previoustrack");
  });

  it("设置只留一个耳机语音开关，确认走屏幕", () => {
    const settings = read("src/pages/Settings.tsx");
    expect(settings).toContain('label="耳机语音"');
    expect(settings).not.toContain("音乐暂停恢复");
    expect(settings).not.toContain('label="耳机接管"');
    expect(settings).not.toContain('label="语音记录"');
    const app = read("src/App.tsx");
    expect(app).toContain("在屏幕上点确认写入");
    expect(app).not.toContain("再按一次耳机播放键确认");
    expect(app).not.toContain('handleKey("next")');
    expect(app).not.toContain('handleKey("previous")');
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

  it("单会话守卫 + SCO 等待重试 + 识别前释放焦点", () => {
    expect(plugin).toContain("单会话并发守卫");
    expect(plugin).toContain("listenGeneration");
    expect(plugin).toContain("waitForBluetoothSco");
    expect(plugin).toContain("ACTION_SCO_AUDIO_STATE_UPDATED");
    expect(plugin).toContain("startBluetoothSco");
    expect(plugin).toContain("releaseFocusForListen");
    expect(plugin).toContain("abandonAudioFocusRequest(voiceFocusRequest)");
    expect(plugin).toContain("restoreAudioAfterListen");
    expect(apply).toContain("MODIFY_AUDIO_SETTINGS");
  });

  it("只认双击：时间窗门 + HEADSETHOOK/纯 PLAY/PAUSE 不拦截", () => {
    expect(plugin).toContain("DOUBLE_TAP_WINDOW_MS = 650L");
    expect(plugin).toContain("registerTap()");
    expect(plugin).toContain(
      "keyCode == KeyEvent.KEYCODE_MEDIA_PLAY_PAUSE ? \"playPause\" : null");
    expect(receiver).toContain(
      "event.getKeyCode() != KeyEvent.KEYCODE_MEDIA_PLAY_PAUSE");
    expect(receiver).toContain("EXTRA_FORCE_TRIGGER");
    // TTS destroy 逐个 reject，不悬挂 wait=true 的 call
    expect(plugin).toContain("pending.reject(\"语音播报已取消（页面关闭）。\")");
  });

  it("识别窗口 extras 两条路径都带且不强制录满5秒，结果码2提示授权小米语音引擎", () => {
    expect(plugin).toContain("EXTRA_SPEECH_INPUT_COMPLETE_SILENCE_LENGTH_MILLIS, 1500L");
    expect(plugin).toContain("EXTRA_SPEECH_INPUT_POSSIBLY_COMPLETE_SILENCE_LENGTH_MILLIS, 1200L");
    expect(plugin).toContain("EXTRA_SPEECH_INPUT_MINIMUM_LENGTH_MILLIS, 800L");
    expect(plugin).not.toContain("EXTRA_SPEECH_INPUT_MINIMUM_LENGTH_MILLIS, 5000L");
    expect(plugin.match(/applySpeechWindowExtras\(intent\)/g)).toHaveLength(2);
    expect(plugin).toContain("RESULT_CLIENT_ERROR");
    expect(plugin).toContain("系统识别服务自身的授权状态");
  });

  it("音乐播放时抢回媒体键：检测其他音乐+周期重激活+焦点丢失抢回，无大卡", () => {
    expect(plugin).toContain("getActivePlaybackConfigurations");
    expect(plugin).toContain("otherMusicActive()");
    // getClientUid 是隐藏 API，直接调用 CI 编译失败；只能反射+计数兜底
    expect(plugin).not.toContain(".getClientUid()");
    expect(plugin).toContain('getMethod("getClientUid")');
    expect(plugin).toContain("mediaCount > ownMediaTracks");
    expect(plugin).toContain('reclaimRouting("musicActive")');
    expect(plugin).toContain('reclaimRouting("voiceFocusReleased")');
    // 抢回不先停用会话，停用窗口双击会被音乐截走（概率失败）
    expect(plugin).not.toContain("mediaSession.setActive(false);\n            publishPlaybackState()");
    expect(plugin).toContain("setVolume(0.01f)");
    expect(plugin).not.toContain("setVolume(0f)");
    expect(service).toContain("Notification.CATEGORY_TRANSPORT");
    expect(service).not.toContain("Notification.MediaStyle");
    expect(apply).toContain('android:priority="1000"');
    expect(read("src/components/SmartAdd.tsx")).toContain("媒体键抢占中");
  });

  it("R8 keep 覆盖新原生类", () => {
    expect(apply).toContain("-keep class com.hajiling.fitness.MediaButtonReceiver");
    expect(apply).toContain("-keep class com.hajiling.fitness.EarbudMediaService");
  });
});

describe("GPT v0.5.5 合并回归", () => {
  const plugin = read("scripts/native/EarbudVoicePlugin.java");
  it("蓝牙 A2DP 已连接但 SCO 输入尚未建立时也会尝试切换", () => {
    expect(plugin).toContain("AudioManager.GET_DEVICES_OUTPUTS");
    expect(plugin).toContain("AudioDeviceInfo.TYPE_BLUETOOTH_A2DP");
  });
  it("识别器工厂初始化异常时进入下一段兜底，不让 JS Promise 悬挂", () => {
    expect(plugin).toContain("语音识别服务启动失败");
    expect(plugin).toContain("recordRecognizerError(-3, stageName())");
  });
  it("设置开关变化派发事件，训练层监听并释放/激活原生会话", () => {
    expect(read("src/pages/Settings.tsx")).toContain('new Event("app-prefs-changed")');
    expect(read("src/App.tsx")).toContain('addEventListener("app-prefs-changed", syncSession)');
  });
});
