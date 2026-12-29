package com.hajiling.fitness;

import android.Manifest;
import android.app.Activity;
import android.app.PendingIntent;
import android.content.ComponentName;
import android.content.Context;
import android.content.BroadcastReceiver;
import android.content.Intent;
import android.content.IntentFilter;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.content.pm.ResolveInfo;
import android.provider.Settings;
import android.media.AudioAttributes;
import android.media.AudioDeviceInfo;
import android.media.AudioFocusRequest;
import android.media.AudioFormat;
import android.media.AudioManager;
import android.media.AudioPlaybackConfiguration;
import android.media.AudioTrack;
import android.media.MediaMetadata;
import android.media.session.MediaSession;
import android.media.session.PlaybackState;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.os.Process;
import android.os.SystemClock;
import android.speech.RecognitionListener;
import android.speech.RecognizerIntent;
import android.speech.SpeechRecognizer;
import android.speech.tts.TextToSpeech;
import android.view.KeyEvent;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import androidx.activity.result.ActivityResult;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;

import java.util.ArrayList;
import java.util.List;
import java.util.Locale;

/**
 * 原生耳机 + 语音层（FreeBuds 等蓝牙耳机媒体键 / 系统语音识别 / TTS）。
 *
 * 媒体键：训练开始由 JS startSession 激活 MediaSession，训练结束
 * stopSession 释放。真机（小米 HyperOS + FreeBuds 5i）验证裸会话
 * 收不到耳机双击，强化接管四层：①Manifest MediaButtonReceiver
 * + setMediaButtonReceiver 绑定；②mediaPlayback|microphone 前台
 * 服务发普通低重要性通知（无媒体大卡，microphone 防后台录音拦截）；
 * ③微音量非零样本 AudioTrack 真实播放占住媒体路由（纯静音+音量0
 * 可能被 ROM 当未播放）；④STATE_PLAYING 周期刷新保持「最近活跃」；
 * ⑤检测到其他 App 音乐播放或音频焦点被抢时，周期重激活会话抢回
 * 媒体键（不恢复 MediaStyle 锁屏大卡）。
 * 只认播放/暂停复合键的双击（650ms 时间窗）-> earbudKey(playPause)，
 * JS 侧只用它触发语音识别；单击不触发，来电接听键 HEADSETHOOK 与
 * 纯 PLAY/PAUSE 键一律放行不拦截（用户决定：耳机只双击）。
 * 训练常驻不持有音频焦点
 * （常驻 MAY_DUCK 会让音乐整场压低且不恢复，真机已验证）；
 * 路由靠会话/微音量播放/周期抢回，识别与播报才短时独占焦点
 * 暂停音乐，结束立即 abandon，音乐自动恢复原音量。
 *
 * 语音识别：SpeechRecognizer，优先端上离线（API 31+ 且设备支持），
 * 否则系统识别服务 + PREFER_OFFLINE，离线失败再回退在线重试一次。
 * RECORD_AUDIO 运行时权限，拒绝明确 reject，JS 提示并走文字兜底。
 *
 * TTS：TextToSpeech 中文播报（休息结束），中文语言包缺失明确报错。
 */
@CapacitorPlugin(
    name = "EarbudVoice",
    permissions = {
        @Permission(alias = "microphone", strings = { Manifest.permission.RECORD_AUDIO })
    }
)
public class EarbudVoicePlugin extends Plugin {
    private final Handler mainHandler = new Handler(Looper.getMainLooper());
    private MediaSession mediaSession;
    private AudioManager audioManager;
    private SpeechRecognizer recognizer;
    private PluginCall listenCall;
    private boolean listenRetriedPermission = false;
    private int listenGeneration = 0;
    private boolean scoStartedByUs = false;
    private boolean scoWaitRetried = false;
    private boolean scoErrorRetried = false;
    private boolean focusReleasedForListen = false;
    // 识别/播报期间的独占临时焦点：音乐暂停，释放后自动恢复；引用计数防嵌套误放
    private AudioFocusRequest voiceFocusRequest;
    private int voiceFocusRefs = 0;
    private BroadcastReceiver scoReceiver;
    private Runnable scoTimeout;
    private int listenStage = 0; // 0 端上离线，1 系统在线，2 系统识别界面
    private String listenProfile = "dictation"; // command/confirm 短口令，dictation 长句
    private AudioTrack silentTrack;
    private boolean fgsStarted = false;
    // fgsStarted 只由 Service onStartCommand 成功/失败回调确认（带请求序号
    // 防旧服务销毁回调覆盖新请求），发完 Intent 不假报 true。
    private int fgsRequestSeq = 0;
    // 双击门：同一物理按下可能经广播/MediaSession/onPlay 多通道重复送达，
    // 150ms 内只算一次；两次独立按下间隔 <=650ms 才触发语音。
    private static final long DOUBLE_TAP_WINDOW_MS = 650L;
    private static final long TAP_DEDUPE_MS = 150L;
    private static long lastRawTapAt = 0L;
    private static long lastDistinctTapAt = 0L;

    private static synchronized boolean registerTap() {
        long now = SystemClock.elapsedRealtime();
        if (lastRawTapAt > 0 && now - lastRawTapAt <= TAP_DEDUPE_MS) {
            lastRawTapAt = now;
            return false;
        }
        lastRawTapAt = now;
        if (lastDistinctTapAt > 0
                && now - lastDistinctTapAt <= DOUBLE_TAP_WINDOW_MS) {
            lastDistinctTapAt = 0L;
            return true;
        }
        lastDistinctTapAt = now;
        return false;
    }

    private static synchronized void resetTapGate() {
        lastDistinctTapAt = 0L;
        lastRawTapAt = 0L;
    }
    private long sessionStartedAt = 0;
    private int lastFocusResult = -1;
    private int lastFocusChange = 0;
    private int reclaimCount = 0;
    private long lastReclaimAt = 0;
    // 独占焦点释放后延迟轻抢回：音乐恢复播放的瞬间容易把媒体键
    // 路由一并带走，300ms 后重发状态把本会话顶回栈顶（不占焦点）。
    private final Runnable reclaimAfterVoiceFocus = () -> {
        if (mediaSession == null || !mediaSession.isActive()) return;
        if (listenCall != null || focusReleasedForListen) return;
        reclaimRouting("voiceFocusReleased");
    };
    private final Runnable refreshState = new Runnable() {
        @Override public void run() {
            if (mediaSession == null || !mediaSession.isActive()) return;
            // 识别期间不抢路由，避免与识别服务录音/SCO 切换冲突
            if (listenCall == null && !focusReleasedForListen) {
                ensureSilentPlaying();
                if (otherMusicActive()) {
                    // 音乐 App 是最近活跃会话时会截走双击（真机：暂停音乐
                    // 不触发语音）。周期重激活把本会话顶回媒体键栈顶。
                    reclaimRouting("musicActive");
                } else {
                    publishPlaybackState();
                    mediaSession.setActive(true);
                }
            }
            mainHandler.postDelayed(this, 1500);
        }
    };
    private TextToSpeech tts;
    private boolean ttsReady = false;
    private boolean ttsChinese = false;
    private boolean ttsInitializing = false;
    private int ttsUtteranceSeq = 0;
    // TTS 初始化期间的播报排队，不再单槽覆盖（并发 speak 互相丢弃）
    private static class PendingSpeak {
        final PluginCall call; final String text; final boolean wait;
        PendingSpeak(PluginCall call, String text, boolean wait) {
            this.call = call; this.text = text; this.wait = wait;
        }
    }
    private final java.util.ArrayDeque<PendingSpeak> speakQueue = new java.util.ArrayDeque<>();
    // wait=true 的播报：utteranceId -> 待 resolve 的 call，onDone/onError 时才回调，
    // 前端确认提问靠它等 TTS 播完再开麦，防自回声误触发（V1）。
    private final java.util.Map<String, PluginCall> speakingCalls =
        new java.util.HashMap<>();

    // ---------- 状态 ----------

    @PluginMethod
    public void getStatus(PluginCall call) {
        JSObject result = new JSObject();
        result.put("native", true);
        result.put("micPermission", hasMicPermission());
        result.put("recognizerAvailable",
            SpeechRecognizer.isRecognitionAvailable(getContext()));
        result.put("onDeviceAvailable", onDeviceAvailable());
        result.put("sessionActive", mediaSession != null && mediaSession.isActive());
        result.put("audioFocusHeld", voiceFocusRequest != null);
        result.put("ttsReady", ttsReady);
        result.put("ttsChinese", ttsChinese);
        result.put("fgsStarted", fgsStarted);
        result.put("silentPlayback", silentTrack != null);
        result.put("sessionStartedAt", sessionStartedAt);
        result.put("lastFocusResult", lastFocusResult);
        result.put("lastFocusChange", lastFocusChange);
        result.put("otherMusicActive", otherMusicActive());
        result.put("reclaimCount", reclaimCount);
        result.put("lastReclaimAt", lastReclaimAt);
        SharedPreferences diag = diagPrefs(getContext());
        result.put("lastKeyAt", diag.getLong("lastKeyAt", 0));
        result.put("lastKeyCode", diag.getInt("lastKeyCode", -1));
        result.put("lastKeyAction", diag.getString("lastKeyAction", ""));
        result.put("lastKeySource", diag.getString("lastKeySource", ""));
        result.put("keyEventCount", diag.getInt("keyEventCount", 0));
        String[] service = recognizerServiceInfo();
        result.put("recognizerPackage", service[0]);
        result.put("recognizerService", service[1]);
        result.put("recognizerIntentAvailable", recognizerIntentAvailable());
        result.put("lastRecognizerErrorCode", diag.getInt("lastRecognizerErrorCode", 0));
        result.put("lastRecognizerErrorAt", diag.getLong("lastRecognizerErrorAt", 0));
        result.put("lastRecognizerErrorStage", diag.getString("lastRecognizerErrorStage", ""));
        result.put("listening", listenCall != null);
        AudioManager am = (AudioManager) getContext().getSystemService(Context.AUDIO_SERVICE);
        result.put("bluetoothScoOn", am != null && am.isBluetoothScoOn());
        result.put("lastScoState", diag.getString("lastScoState", ""));
        call.resolve(result);
    }

    private boolean onDeviceAvailable() {
        return Build.VERSION.SDK_INT >= 31
            && SpeechRecognizer.isOnDeviceRecognitionAvailable(getContext());
    }

    /** 当前识别服务包名/组件（小米 HyperOS 常为小爱相关服务，限制时靠它定位）。 */
    private String[] recognizerServiceInfo() {
        String flattened = Settings.Secure.getString(
            getContext().getContentResolver(), "voice_recognition_service");
        if (flattened != null && !flattened.isEmpty()) {
            ComponentName cn = ComponentName.unflattenFromString(flattened);
            if (cn != null) return new String[]{cn.getPackageName(), cn.flattenToShortString()};
        }
        try {
            Intent intent = new Intent("android.speech.RecognitionService");
            List<ResolveInfo> services = getContext().getPackageManager()
                .queryIntentServices(intent, PackageManager.MATCH_ALL);
            if (services != null && !services.isEmpty()
                    && services.get(0).serviceInfo != null) {
                String pkg = services.get(0).serviceInfo.packageName;
                String name = services.get(0).serviceInfo.name;
                return new String[]{pkg, pkg + "/" + name};
            }
        } catch (Exception ignored) { }
        return new String[]{"", ""};
    }

    private boolean recognizerIntentAvailable() {
        try {
            Intent intent = new Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH);
            return getContext().getPackageManager()
                .resolveActivity(intent, PackageManager.MATCH_ALL) != null;
        } catch (Exception e) {
            return false;
        }
    }

    private void recordRecognizerError(int error, String stage) {
        diagPrefs(getContext()).edit()
            .putInt("lastRecognizerErrorCode", error)
            .putLong("lastRecognizerErrorAt", System.currentTimeMillis())
            .putString("lastRecognizerErrorStage", stage)
            .apply();
    }

    /**
     * 麦克风权限以 Android 实时状态为准，不用 Capacitor 的权限状态
     * （含拒绝缓存）判断。授权回调在部分机型上会早于 PackageManager
     * 状态刷新，回调里还会短暂复查，见 micPermissionCallback。
     */
    private boolean hasMicPermission() {
        return getContext().checkSelfPermission(Manifest.permission.RECORD_AUDIO)
            == PackageManager.PERMISSION_GRANTED;
    }

    // ---------- 耳机媒体键会话 ----------

    @PluginMethod
    public void startSession(PluginCall call) {
        mainHandler.post(() -> {
            try {
                ensureSession();
                // 常驻不请求音频焦点：MAY_DUCK 整场持有会压低音乐不恢复
                JSObject result = new JSObject();
                result.put("sessionActive", mediaSession != null && mediaSession.isActive());
                result.put("audioFocusHeld", voiceFocusRequest != null);
                result.put("fgsStarted", fgsStarted);
                call.resolve(result);
            } catch (Exception e) {
                call.reject("耳机语音启动失败：" + e.getMessage());
            }
        });
    }

    @PluginMethod
    public void stopSession(PluginCall call) {
        mainHandler.post(() -> {
            releaseSession();
            JSObject result = new JSObject();
            result.put("sessionActive", false);
            call.resolve(result);
        });
    }

    private void ensureSession() {
        if (mediaSession == null) {
            mediaSession = new MediaSession(getContext(), "ErshijinWorkout");
            mediaSession.setCallback(new MediaSession.Callback() {
                @Override
                public boolean onMediaButtonEvent(Intent mediaButtonIntent) {
                    KeyEvent event = mediaButtonIntent.getParcelableExtra(Intent.EXTRA_KEY_EVENT);
                    if (event != null && event.getAction() == KeyEvent.ACTION_DOWN
                            && event.getRepeatCount() == 0) {
                        String action = mapKeyCode(event.getKeyCode());
                        recordKey(getContext(), action, event.getKeyCode(), "session");
                        if (action != null) {
                            // 单击只登记不触发；双击才派发语音
                            if (registerTap()) emitKey(action);
                            return true;
                        }
                    }
                    return super.onMediaButtonEvent(mediaButtonIntent);
                }

                // 系统把复合键翻译成 onPlay/onPause 时同样过双击门，
                // 与广播/session 通道的重复送达靠 150ms 去重合并为一次按下。
                @Override public void onPlay() { recordKey(getContext(), "playPause", KeyEvent.KEYCODE_MEDIA_PLAY, "callback"); if (registerTap()) emitKey("playPause"); }
                @Override public void onPause() { recordKey(getContext(), "playPause", KeyEvent.KEYCODE_MEDIA_PAUSE, "callback"); if (registerTap()) emitKey("playPause"); }
            }, mainHandler);
            // 绑定 Manifest 媒体按钮接收器：系统路由耳机键时认这个
            Intent buttonIntent = new Intent(Intent.ACTION_MEDIA_BUTTON);
            buttonIntent.setComponent(new ComponentName(
                getContext(), MediaButtonReceiver.class));
            PendingIntent buttonPending = PendingIntent.getBroadcast(
                getContext(), 0, buttonIntent,
                PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
            mediaSession.setMediaButtonReceiver(buttonPending);
            Intent open = new Intent(getContext(), MainActivity.class);
            open.setFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
            mediaSession.setSessionActivity(PendingIntent.getActivity(
                getContext(), 0, open,
                PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE));
        }
        // 每次 startSession 都重发元数据/播放状态并重新激活，
        // 会话被系统停用或路由被音乐 App 抢走时靠这一步抢回来。
        mediaSession.setMetadata(new MediaMetadata.Builder()
            .putString(MediaMetadata.METADATA_KEY_TITLE, "二十斤 · 训练中")
            .putString(MediaMetadata.METADATA_KEY_ARTIST, "双击耳机开始语音识别")
            .putString(MediaMetadata.METADATA_KEY_ALBUM, "耳机语音")
            // 有限时长：部分 ROM 对直播/未知时长会话不给媒体键优先权
            .putLong(MediaMetadata.METADATA_KEY_DURATION, 3 * 60 * 60 * 1000L)
            .build());
        publishPlaybackState();
        mediaSession.setActive(true);
        sessionStartedAt = System.currentTimeMillis();
        startSilentPlayback();
        // 已授权时预带 microphone 类型（前台启动才合规），供锁屏双击后台识别；
        // 未授权只跑 mediaPlayback 保媒体键路由，授权后再升级。
        startMediaService(hasMicPermission());
        mainHandler.removeCallbacks(refreshState);
        mainHandler.postDelayed(refreshState, 1500);
    }

    private void publishPlaybackState() {
        if (mediaSession == null) return;
        long position = sessionStartedAt > 0
            ? Math.max(0, System.currentTimeMillis() - sessionStartedAt) : 0;
        mediaSession.setPlaybackState(new PlaybackState.Builder()
            .setActions(PlaybackState.ACTION_PLAY | PlaybackState.ACTION_PAUSE
                | PlaybackState.ACTION_PLAY_PAUSE)
            .setState(PlaybackState.STATE_PLAYING, position, 1.0f,
                SystemClock.elapsedRealtime())
            .build());
    }

    /**
     * 微音量真实播放：让系统把本 App 当正在播的媒体，耳机键才路由过来。
     * 样本非零 + 音量 0.01（听不见），纯静音零样本+音量0 可能被
     * HyperOS 当未播放，音乐一响就被抢走媒体键。
     */
    private void startSilentPlayback() {
        if (silentTrack != null) { ensureSilentPlaying(); return; }
        try {
            int sampleRate = 22050;
            int frames = sampleRate; // 1 秒静音循环
            AudioTrack track = new AudioTrack.Builder()
                .setAudioAttributes(new AudioAttributes.Builder()
                    .setUsage(AudioAttributes.USAGE_MEDIA)
                    .setContentType(AudioAttributes.CONTENT_TYPE_MUSIC)
                    .build())
                .setAudioFormat(new AudioFormat.Builder()
                    .setEncoding(AudioFormat.ENCODING_PCM_16BIT)
                    .setSampleRate(sampleRate)
                    .setChannelMask(AudioFormat.CHANNEL_OUT_MONO)
                    .build())
                .setBufferSizeInBytes(frames * 2)
                .setTransferMode(AudioTrack.MODE_STATIC)
                .build();
            short[] samples = new short[frames];
            for (int i = 0; i < frames; i++) samples[i] = (short) ((i % 2 == 0) ? 2 : -2);
            track.write(samples, 0, frames);
            track.setLoopPoints(0, frames, -1);
            track.setVolume(0.01f);
            track.play();
            silentTrack = track;
        } catch (Exception ignored) {
            silentTrack = null;
        }
    }

    private void ensureSilentPlaying() {
        if (silentTrack == null) { startSilentPlayback(); return; }
        try {
            if (silentTrack.getPlayState() != AudioTrack.PLAYSTATE_PLAYING) {
                silentTrack.play();
            }
        } catch (Exception ignored) { }
    }

    /**
     * 其他 App 是否正在播媒体（排除本 App 微音量轨道与 TTS）。
     * AudioPlaybackConfiguration.getClientUid 是隐藏 API，直接调用
     * CI 编译不过（找不到符号）；改反射调用，拿不到 UID（隐藏 API
     * 被系统拦截）时按 USAGE_MEDIA 播放计数兜底：本 App 只有一条
     * 微音量轨道，计数超过它即有其他 App 在播。TTS 走导航引导
     * usage，不计入。
     */
    private boolean otherMusicActive() {
        try {
            AudioManager am = audioManager != null ? audioManager
                : (AudioManager) getContext().getSystemService(Context.AUDIO_SERVICE);
            if (am == null) return false;
            int mediaCount = 0;
            boolean uidKnown = false;
            for (AudioPlaybackConfiguration config : am.getActivePlaybackConfigurations()) {
                AudioAttributes attrs = config.getAudioAttributes();
                if (attrs == null || attrs.getUsage() != AudioAttributes.USAGE_MEDIA) {
                    continue;
                }
                mediaCount++;
                Integer uid = clientUidByReflection(config);
                if (uid != null) {
                    uidKnown = true;
                    if (uid != Process.myUid()) return true;
                }
            }
            if (uidKnown) return false;
            int ownMediaTracks = silentTrack != null
                && silentTrack.getPlayState() == AudioTrack.PLAYSTATE_PLAYING ? 1 : 0;
            return mediaCount > ownMediaTracks;
        } catch (Exception ignored) { }
        return false;
    }

    /** 反射读隐藏 API getClientUid；被拦截/不存在返回 null 走计数兜底。 */
    private Integer clientUidByReflection(AudioPlaybackConfiguration config) {
        try {
            Object uid = config.getClass().getMethod("getClientUid").invoke(config);
            return uid instanceof Integer ? (Integer) uid : null;
        } catch (Exception ignored) {
            return null;
        }
    }

    /**
     * 抢回媒体键路由：重发元数据/STATE_PLAYING 并保持激活，回到
     * 媒体会话栈顶成为「最近活跃」，确保微音量轨道在播。
     * 全程不持有音频焦点，避免音乐被压低不恢复。
     */
    private void reclaimRouting(String reason) {
        if (mediaSession == null) return;
        try {
            // 不先 setActive(false)：停用窗口里双击会被音乐 App 截走，
            // 是概率失败来源之一。只重发元数据/播放状态并保持激活。
            mediaSession.setMetadata(new MediaMetadata.Builder()
                .putString(MediaMetadata.METADATA_KEY_TITLE, "二十斤 · 训练中")
                .putString(MediaMetadata.METADATA_KEY_ARTIST, "双击耳机开始语音识别")
                .putString(MediaMetadata.METADATA_KEY_ALBUM, "耳机语音")
                .putLong(MediaMetadata.METADATA_KEY_DURATION, 3 * 60 * 60 * 1000L)
                .build());
            publishPlaybackState();
            mediaSession.setActive(true);
            ensureSilentPlaying();
            reclaimCount++;
            lastReclaimAt = System.currentTimeMillis();
        } catch (Exception ignored) { }
    }

    private void stopSilentPlayback() {
        if (silentTrack != null) {
            try { silentTrack.stop(); } catch (Exception ignored) { }
            try { silentTrack.release(); } catch (Exception ignored) { }
            silentTrack = null;
        }
    }

    /**
     * mediaPlayback（+可选 microphone）前台服务 + 普通通知（无 MediaStyle 大卡）。
     * fgsStarted 不在此假报：等 Service onStartCommand 回调 onServiceFgsStarted
     * 确认后才置 true，诊断状态与真实服务状态一致。
     */
    private void startMediaService(boolean withMic) {
        int seq = ++fgsRequestSeq;
        fgsStarted = false;
        try {
            Intent intent = new Intent(getContext(), EarbudMediaService.class);
            intent.putExtra(EarbudMediaService.EXTRA_WITH_MIC, withMic);
            intent.putExtra(EarbudMediaService.EXTRA_FGS_SEQ, seq);
            if (mediaSession != null) {
                intent.putExtra(EarbudMediaService.EXTRA_TOKEN,
                    mediaSession.getSessionToken());
            }
            if (Build.VERSION.SDK_INT >= 26) {
                getContext().startForegroundService(intent);
            } else {
                getContext().startService(intent);
            }
        } catch (Exception e) {
            if (seq == fgsRequestSeq) fgsStarted = false;
        }
    }

    static EarbudVoicePlugin getInstance() {
        return instance;
    }

    /** Service 真实启动结果回调；序号过期（旧服务销毁/旧请求）不覆盖新状态。 */
    void onServiceFgsStarted(boolean started, int seq) {
        if (seq == fgsRequestSeq) fgsStarted = started;
    }

    private static String mapKeyCode(int keyCode) {
        // 只接管播放/暂停复合键；来电接听键 HEADSETHOOK 与纯 PLAY/PAUSE
        // 一律放行，保证电话接听与音乐单击控制不被抢走。
        return keyCode == KeyEvent.KEYCODE_MEDIA_PLAY_PAUSE ? "playPause" : null;
    }

    // ---------- 按键诊断（落盘，设置状态入口可查） ----------

    private static SharedPreferences diagPrefs(Context context) {
        return context.getSharedPreferences("earbud_diag", Context.MODE_PRIVATE);
    }

    private static void recordKey(Context context, String action, int keyCode, String source) {
        SharedPreferences diag = diagPrefs(context);
        diag.edit()
            .putLong("lastKeyAt", System.currentTimeMillis())
            .putInt("lastKeyCode", keyCode)
            .putString("lastKeyAction", action == null ? "" : action)
            .putString("lastKeySource", source)
            .putInt("keyEventCount", diag.getInt("keyEventCount", 0) + 1)
            .apply();
    }

    private static EarbudVoicePlugin instance;

    @Override
    public void load() {
        instance = this;
    }

    /**
     * MediaButtonReceiver 入口（通知按钮/系统媒体键广播）。
     * 双击时间窗内第二次按下才触发并返回 true（接收器据此 abortBroadcast）；
     * 单击返回 false 不拦截，透传给音乐 App。通知栏「语音识别」按钮是
     * 显式点击，force=true 直达不走双击门。插件活着直接派发 JS；进程刚被
     * 广播拉起、JS 未就绪时落队列，JS 回前台 consumePendingKey 消费。
     */
    public static boolean handleExternalMediaKey(Context context, KeyEvent event) {
        return handleExternalMediaKey(context, event, false);
    }

    public static boolean handleExternalMediaKey(
            Context context, KeyEvent event, boolean force) {
        String action = mapKeyCode(event.getKeyCode());
        recordKey(context, action, event.getKeyCode(),
            force ? "notification" : "receiver");
        if (action == null) return false;
        if (force) {
            resetTapGate();
        } else if (!registerTap()) {
            return false;
        }
        EarbudVoicePlugin plugin = instance;
        if (plugin != null && plugin.mediaSession != null && plugin.mediaSession.isActive()) {
            plugin.emitKey(action);
        } else {
            diagPrefs(context).edit()
                .putString("pendingKeyAction", action)
                .putLong("pendingKeyAt", System.currentTimeMillis())
                .apply();
        }
        return true;
    }

    @PluginMethod
    public void consumePendingKey(PluginCall call) {
        SharedPreferences diag = diagPrefs(getContext());
        String action = diag.getString("pendingKeyAction", "");
        long at = diag.getLong("pendingKeyAt", 0);
        diag.edit().remove("pendingKeyAction").remove("pendingKeyAt").apply();
        JSObject result = new JSObject();
        // 超过 2 分钟的旧键不补执行（训练语境已变）
        boolean fresh = action != null && !action.isEmpty()
            && System.currentTimeMillis() - at < 120000;
        result.put("action", fresh ? action : "");
        call.resolve(result);
    }

    private void emitKey(String action) {
        try {
            notifyListeners("earbudKey", new JSObject().put("action", action));
        } catch (Exception ignored) { /* JS 未监听时不崩 */ }
    }

    private void releaseSession() {
        listenGeneration++;
        PluginCall pendingListen = takeListenCall();
        if (pendingListen != null) pendingListen.reject("训练已结束，语音输入已取消。");
        destroyRecognizer();
        mainHandler.removeCallbacks(refreshState);
        mainHandler.removeCallbacks(reclaimAfterVoiceFocus);
        stopSilentPlayback();
        try {
            getContext().stopService(new Intent(getContext(), EarbudMediaService.class));
        } catch (Exception ignored) { }
        fgsStarted = false;
        fgsRequestSeq++; // 作废在途的服务启动确认回调
        resetTapGate();
        sessionStartedAt = 0;
        if (mediaSession != null) {
            mediaSession.setActive(false);
            mediaSession.release();
            mediaSession = null;
        }
        voiceFocusRefs = 0;
        releaseVoiceFocus();
    }

    // ---------- 语音识别 ----------

    @PluginMethod
    public void listen(PluginCall call) {
        mainHandler.post(() -> {
            // 单会话并发守卫：权限等待/SCO 等待/识别中都算占用，
            // 重复触发（耳机连按、按钮连点）直接忽略新请求，
            // 避免 SpeechRecognizer 并发报 RECOGNIZER_BUSY/权限错。
            if (listenCall != null) {
                call.reject("正在听上一句，稍等一下。");
                return;
            }
            listenCall = call;
            String profile = call.getString("profile", "dictation");
            listenProfile = "command".equals(profile) || "confirm".equals(profile)
                ? profile : "dictation";
            listenGeneration++;
            // 识别前实时查系统权限，不信 JS 状态行或旧缓存
            if (!hasMicPermission()) {
                requestPermissionForAlias("microphone", call, "micPermissionCallback");
                return;
            }
            emitVoiceState("permissionGranted");
            startListening(call);
        });
    }

    @PermissionCallback
    private void micPermissionCallback(PluginCall call) {
        waitForMicPermission(call, 0);
    }

    /**
     * 授权结果回调可能先于 checkSelfPermission 状态更新到达
     * （小米真机出现过刚授权却报被拒、状态行随后显示已授权）。
     * 给系统约 1.2 秒传播窗口，期间一旦实时状态变已授权就直接识别；
     * 窗口内始终未授权才按拒绝处理。
     */
    private void waitForMicPermission(PluginCall call, int attempt) {
        if (hasMicPermission()) {
            emitVoiceState("permissionGranted");
            // 训练会话可能在未授权时只以 mediaPlayback 类型启动了
            // 前台服务；授权后趁 App 可见再 start 一次，补上
            // microphone 类型，后续耳机触发的后台录音才不被拦截。
            if (mediaSession != null && mediaSession.isActive()) {
                startMediaService(true);
            }
            startListening(call);
            return;
        }
        if (attempt >= 12) {
            emitVoiceState("permissionDenied");
            takeListenCall();
            call.reject("麦克风权限被拒，去系统设置允许后再试，或用文字版。");
            return;
        }
        mainHandler.postDelayed(() -> waitForMicPermission(call, attempt + 1), 100);
    }

    private void startListening(PluginCall call) {
        mainHandler.post(() -> {
            if (listenCall != call) return; // 已取消/被新会话取代
            if (!hasMicPermission()) {
                emitVoiceState("permissionDenied");
                takeListenCall();
                call.reject("麦克风权限被拒，去系统设置允许后再试，或用文字版。");
                return;
            }
            if (!SpeechRecognizer.isRecognitionAvailable(getContext())) {
                takeListenCall();
                call.reject("这台设备没有可用的语音识别服务，先用文字版。");
                return;
            }
            listenRetriedPermission = false;
            scoWaitRetried = false;
            scoErrorRetried = false;
            listenStage = onDeviceAvailable() ? 0 : 1;
            int generation = listenGeneration;
            // 真正开麦前再升级一次 microphone 类型（会话期已预带则幂等重发）；
            // 后台被拒时服务侧降级 mediaPlayback 不自杀，识别仍尽力走系统通道。
            if (mediaSession != null && mediaSession.isActive()) {
                startMediaService(true);
            }
            // 识别前释放媒体音频焦点 + 暂停静音占路由播放，
            // 避免与识别服务的录音/焦点请求冲突；识别结束恢复。
            releaseFocusForListen();
            // 蓝牙耳机在场时等 SCO（通话麦克风通道）切换完成再识别，
            // 切换失败重试一次，仍失败也继续（走手机麦/系统界面兜底）。
            waitForBluetoothSco(generation, () -> {
                if (listenCall == call && generation == listenGeneration) runRecognizer();
            });
        });
    }

    private void acquireVoiceFocus() {
        voiceFocusRefs++;
        if (voiceFocusRequest != null) return;
        if (audioManager == null) {
            audioManager = (AudioManager) getContext().getSystemService(Context.AUDIO_SERVICE);
        }
        if (audioManager == null) return;
        AudioAttributes attrs = new AudioAttributes.Builder()
            .setUsage(AudioAttributes.USAGE_VOICE_COMMUNICATION)
            .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH)
            .build();
        voiceFocusRequest = new AudioFocusRequest.Builder(
                AudioManager.AUDIOFOCUS_GAIN_TRANSIENT_EXCLUSIVE)
            .setAudioAttributes(attrs)
            .build();
        audioManager.requestAudioFocus(voiceFocusRequest);
    }

    private void releaseVoiceFocus() {
        if (voiceFocusRefs > 0) voiceFocusRefs--;
        if (voiceFocusRefs > 0 || voiceFocusRequest == null) return;
        if (audioManager != null) {
            try { audioManager.abandonAudioFocusRequest(voiceFocusRequest); } catch (Exception ignored) { }
        }
        voiceFocusRequest = null;
        // abandon 后系统通知音乐恢复；延迟轻抢回防路由被音乐带走
        mainHandler.removeCallbacks(reclaimAfterVoiceFocus);
        mainHandler.postDelayed(reclaimAfterVoiceFocus, 300);
    }

    private void releaseFocusForListen() {
        if (audioManager == null) {
            audioManager = (AudioManager) getContext().getSystemService(Context.AUDIO_SERVICE);
        }
        // 常驻无焦点可释放；只暂停微音量轨道后申请独占焦点
        focusReleasedForListen = true;
        if (silentTrack != null) {
            try { silentTrack.pause(); } catch (Exception ignored) { }
        }
        // 识别期间独占焦点让音乐暂停（借鉴耳机语音 App 交互），
        // 结束/取消/超时走 restoreAudioAfterListen 释放，音乐自动恢复。
        acquireVoiceFocus();
    }

    private boolean bluetoothHeadsetPresent() {
        if (audioManager == null) return false;
        try {
            // SCO 输入设备通常要等 startBluetoothSco() 后才会出现；
            // 先检查输入设备会漏掉“已连接 A2DP、但尚未建立 SCO”的耳机。
            for (AudioDeviceInfo device : audioManager.getDevices(AudioManager.GET_DEVICES_INPUTS)) {
                int type = device.getType();
                if (type == AudioDeviceInfo.TYPE_BLUETOOTH_SCO
                        || (Build.VERSION.SDK_INT >= 31 && type == AudioDeviceInfo.TYPE_BLE_HEADSET)) {
                    return true;
                }
            }
            // FreeBuds 等耳机通常先以 A2DP 输出连接。检测到它后再尝试 SCO，
            // 若设备不支持通话麦克风，超时逻辑仍会回退手机麦克风。
            for (AudioDeviceInfo device : audioManager.getDevices(AudioManager.GET_DEVICES_OUTPUTS)) {
                int type = device.getType();
                if (type == AudioDeviceInfo.TYPE_BLUETOOTH_A2DP
                        || type == AudioDeviceInfo.TYPE_BLUETOOTH_SCO
                        || (Build.VERSION.SDK_INT >= 31 && type == AudioDeviceInfo.TYPE_BLE_HEADSET)) {
                    return true;
                }
            }
        } catch (Exception ignored) { }
        return false;
    }

    private void recordScoState(String state) {
        diagPrefs(getContext()).edit().putString("lastScoState", state).apply();
    }

    private void waitForBluetoothSco(int generation, Runnable proceed) {
        if (audioManager == null || !bluetoothHeadsetPresent()
                || !audioManager.isBluetoothScoAvailableOffCall()) {
            proceed.run();
            return;
        }
        if (audioManager.isBluetoothScoOn()) {
            recordScoState("connected");
            proceed.run();
            return;
        }
        emitVoiceState("bluetoothSwitching");
        unregisterScoReceiver();
        scoReceiver = new BroadcastReceiver() {
            @Override public void onReceive(Context context, Intent intent) {
                int state = intent.getIntExtra(AudioManager.EXTRA_SCO_AUDIO_STATE,
                    AudioManager.SCO_AUDIO_STATE_ERROR);
                if (state == AudioManager.SCO_AUDIO_STATE_CONNECTED) {
                    recordScoState("connected");
                    unregisterScoReceiver();
                    if (generation == listenGeneration && listenCall != null) proceed.run();
                } else if (state == AudioManager.SCO_AUDIO_STATE_ERROR) {
                    recordScoState("error");
                    retryOrProceedSco(generation, proceed);
                }
            }
        };
        try {
            getContext().registerReceiver(scoReceiver,
                new IntentFilter(AudioManager.ACTION_SCO_AUDIO_STATE_UPDATED));
        } catch (Exception e) {
            scoReceiver = null;
            proceed.run();
            return;
        }
        startSco();
        armScoTimeout(generation, proceed);
    }

    private void startSco() {
        try {
            audioManager.startBluetoothSco();
            audioManager.setBluetoothScoOn(true);
            scoStartedByUs = true;
        } catch (Exception e) {
            recordScoState("startFailed");
        }
    }

    private void armScoTimeout(int generation, Runnable proceed) {
        if (scoTimeout != null) mainHandler.removeCallbacks(scoTimeout);
        scoTimeout = () -> retryOrProceedSco(generation, proceed);
        mainHandler.postDelayed(scoTimeout, 1500);
    }

    private void retryOrProceedSco(int generation, Runnable proceed) {
        if (generation != listenGeneration || listenCall == null) return;
        if (!scoWaitRetried) {
            scoWaitRetried = true;
            recordScoState("retrying");
            stopSco();
            mainHandler.postDelayed(() -> {
                if (generation != listenGeneration || listenCall == null) return;
                startSco();
                armScoTimeout(generation, proceed);
            }, 300);
            return;
        }
        // 两次切换都失败：不再卡住，走手机麦/后续系统界面兜底
        recordScoState("timeoutProceed");
        unregisterScoReceiver();
        proceed.run();
    }

    private void unregisterScoReceiver() {
        if (scoTimeout != null) {
            mainHandler.removeCallbacks(scoTimeout);
            scoTimeout = null;
        }
        if (scoReceiver != null) {
            try { getContext().unregisterReceiver(scoReceiver); } catch (Exception ignored) { }
            scoReceiver = null;
        }
    }

    private void stopSco() {
        if (audioManager != null && scoStartedByUs) {
            try { audioManager.setBluetoothScoOn(false); } catch (Exception ignored) { }
            try { audioManager.stopBluetoothSco(); } catch (Exception ignored) { }
        }
        scoStartedByUs = false;
    }

    /** 识别结束统一收尾：关 SCO、恢复静音占路由与媒体焦点（训练会话还在时）。 */
    private void restoreAudioAfterListen() {
        unregisterScoReceiver();
        stopSco();
        releaseVoiceFocus();
        if (focusReleasedForListen) {
            focusReleasedForListen = false;
            if (mediaSession != null && mediaSession.isActive()) {
                if (silentTrack != null) {
                    try { silentTrack.play(); } catch (Exception ignored) { }
                } else {
                    startSilentPlayback();
                }
                // 不再重申请 MAY_DUCK：独占焦点已 abandon，音乐恢复原音量；
                // 路由靠 releaseVoiceFocus 后的延迟轻抢回 + 周期刷新。
            }
        }
    }

    private String stageName() {
        return listenStage == 0 ? "端上离线" : listenStage == 1 ? "系统在线" : "系统识别界面";
    }

    /**
     * 识别窗口按档位：短口令（确认回答/指令）静音判定短、快结束降延迟；
     * 动作长句延长窗口防没说完被截断。部分引擎会忽略 extras，尽力而为。
     */
    private void applySpeechWindowExtras(Intent intent) {
        if ("command".equals(listenProfile) || "confirm".equals(listenProfile)) {
            intent.putExtra(RecognizerIntent.EXTRA_SPEECH_INPUT_COMPLETE_SILENCE_LENGTH_MILLIS, 1200L);
            intent.putExtra(RecognizerIntent.EXTRA_SPEECH_INPUT_POSSIBLY_COMPLETE_SILENCE_LENGTH_MILLIS, 800L);
            intent.putExtra(RecognizerIntent.EXTRA_SPEECH_INPUT_MINIMUM_LENGTH_MILLIS, 1000L);
            return;
        }
        // dictation 长句档也不强制录满 5 秒：说完停顿约 1.5 秒即结束，
        // 短指令误走本档时不干等（耳机指令 JS 侧应走 command 档）。
        intent.putExtra(RecognizerIntent.EXTRA_SPEECH_INPUT_COMPLETE_SILENCE_LENGTH_MILLIS, 1500L);
        intent.putExtra(RecognizerIntent.EXTRA_SPEECH_INPUT_POSSIBLY_COMPLETE_SILENCE_LENGTH_MILLIS, 1200L);
        intent.putExtra(RecognizerIntent.EXTRA_SPEECH_INPUT_MINIMUM_LENGTH_MILLIS, 800L);
    }

    /** 多候选结果打包：text 取首选，alternatives 全量回 JS 按语法选。 */
    private JSObject listenResult(ArrayList<String> texts, boolean offline) {
        JSObject result = new JSObject();
        com.getcapacitor.JSArray alternatives = new com.getcapacitor.JSArray();
        for (String t : texts) {
            if (t != null && !t.trim().isEmpty()) alternatives.put(t.trim());
        }
        result.put("text", texts.get(0).trim());
        result.put("alternatives", alternatives);
        result.put("offline", offline);
        result.put("mode", stageName());
        return result;
    }

    private void runRecognizer() {
        final int generation = listenGeneration;
        destroyRecognizer();
        boolean onDevice = listenStage == 0;
        boolean preferOffline = onDevice;
        try {
            recognizer = onDevice
                ? SpeechRecognizer.createOnDeviceSpeechRecognizer(getContext())
                : SpeechRecognizer.createSpeechRecognizer(getContext());
        } catch (Exception e) {
            recordRecognizerError(-3, stageName());
            if (listenStage < 2) {
                listenStage++;
                mainHandler.postDelayed(() -> {
                    if (generation != listenGeneration || listenCall == null) return;
                    if (listenStage == 2) runRecognizerIntent();
                    else runRecognizer();
                }, 300);
            } else {
                PluginCall call = takeListenCall();
                if (call != null) call.reject("语音识别服务启动失败（" + stageName() + "），先用文字版。");
            }
            return;
        }
        recognizer.setRecognitionListener(new RecognitionListener() {
            @Override public void onReadyForSpeech(Bundle params) { emitVoiceState("listening"); }
            @Override public void onBeginningOfSpeech() { }
            @Override public void onRmsChanged(float rmsdB) { }
            @Override public void onBufferReceived(byte[] buffer) { }
            @Override public void onEndOfSpeech() { emitVoiceState("processing"); }
            @Override public void onPartialResults(Bundle partialResults) { }
            @Override public void onEvent(int eventType, Bundle params) { }

            @Override
            public void onResults(Bundle results) {
                if (generation != listenGeneration) return;
                ArrayList<String> texts = results.getStringArrayList(
                    SpeechRecognizer.RESULTS_RECOGNITION);
                PluginCall call = takeListenCall();
                destroyRecognizer();
                if (call == null) return;
                if (texts == null || texts.isEmpty() || texts.get(0).trim().isEmpty()) {
                    call.reject("没听清，再说一次或用文字版。");
                    return;
                }
                call.resolve(listenResult(texts, onDevice || preferOffline));
            }

            @Override
            public void onError(int error) {
                if (generation != listenGeneration) return;
                // 蓝牙 SCO 未切稳常报 ERROR_AUDIO：重切一次 SCO 后同阶段重试
                if (error == SpeechRecognizer.ERROR_AUDIO && !scoErrorRetried
                        && bluetoothHeadsetPresent()) {
                    scoErrorRetried = true;
                    scoWaitRetried = false;
                    recordRecognizerError(error, stageName());
                    destroyRecognizer();
                    stopSco();
                    mainHandler.postDelayed(() -> {
                        if (generation != listenGeneration || listenCall == null) return;
                        waitForBluetoothSco(generation, () -> {
                            if (generation == listenGeneration && listenCall != null) runRecognizer();
                        });
                    }, 300);
                    return;
                }
                // 刚授权时识别服务可能仍拿到旧权限快照并报
                // ERROR_INSUFFICIENT_PERMISSIONS；实时权限已授予则
                // 重建识别器重试一次，不能误报成用户拒绝授权。
                if (error == SpeechRecognizer.ERROR_INSUFFICIENT_PERMISSIONS
                        && hasMicPermission() && !listenRetriedPermission) {
                    listenRetriedPermission = true;
                    emitVoiceState("permissionGranted");
                    destroyRecognizer();
                    mainHandler.postDelayed(() -> {
                        if (listenCall != null) runRecognizer();
                    }, 350);
                    return;
                }
                recordRecognizerError(error, stageName());
                // 服务类错误逐段兜底：端上离线 -> 系统在线 -> 系统识别界面。
                // 小米 HyperOS 识别服务对第三方 App 录音有限制时，
                // 前两段常报权限/客户端错误，系统界面由系统自己录音可绕开。
                boolean serviceFailed = error != SpeechRecognizer.ERROR_NO_MATCH
                    && error != SpeechRecognizer.ERROR_SPEECH_TIMEOUT;
                if (serviceFailed && listenStage < 2) {
                    listenStage++;
                    emitVoiceState(listenStage == 1 ? "retryOnline" : "retryIntent");
                    destroyRecognizer();
                    mainHandler.postDelayed(() -> {
                        if (listenCall == null) return;
                        if (listenStage == 2) runRecognizerIntent();
                        else runRecognizer();
                    }, 300);
                    return;
                }
                PluginCall call = takeListenCall();
                destroyRecognizer();
                emitVoiceState("error");
                if (call != null) call.reject(recognizerErrorMessage(error)
                    + "（错误码 " + error + "，" + stageName() + "）");
            }
        });
        Intent intent = new Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH);
        intent.putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL,
            RecognizerIntent.LANGUAGE_MODEL_FREE_FORM);
        intent.putExtra(RecognizerIntent.EXTRA_LANGUAGE, "zh-CN");
        intent.putExtra(RecognizerIntent.EXTRA_LANGUAGE_PREFERENCE, "zh-CN");
        intent.putExtra(RecognizerIntent.EXTRA_PREFER_OFFLINE, preferOffline);
        intent.putExtra(RecognizerIntent.EXTRA_MAX_RESULTS, 5);
        intent.putExtra(RecognizerIntent.EXTRA_PARTIAL_RESULTS, false);
        applySpeechWindowExtras(intent);
        try {
            recognizer.startListening(intent);
        } catch (Exception e) {
            recordRecognizerError(-1, stageName());
            if (listenStage < 2 && listenCall != null) {
                listenStage++;
                destroyRecognizer();
                if (listenStage == 2) runRecognizerIntent();
                else runRecognizer();
                return;
            }
            PluginCall call = takeListenCall();
            destroyRecognizer();
            if (call != null) call.reject("语音识别启动失败（" + stageName() + "），先用文字版。");
        }
    }

    /** 系统识别界面兜底：系统 App 自己录音识别，结果回传本 App。 */
    private void runRecognizerIntent() {
        PluginCall call = listenCall;
        if (call == null) return;
        if (!recognizerIntentAvailable()) {
            takeListenCall();
            call.reject("系统识别界面也不可用（小米识别服务限制），先用文字版；"
                + "或去系统设置把默认语音识别服务换成其他服务再试。");
            return;
        }
        emitVoiceState("listening");
        Intent intent = new Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH);
        intent.putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL,
            RecognizerIntent.LANGUAGE_MODEL_FREE_FORM);
        intent.putExtra(RecognizerIntent.EXTRA_LANGUAGE, "zh-CN");
        intent.putExtra(RecognizerIntent.EXTRA_LANGUAGE_PREFERENCE, "zh-CN");
        intent.putExtra(RecognizerIntent.EXTRA_MAX_RESULTS, 5);
        applySpeechWindowExtras(intent);
        intent.putExtra(RecognizerIntent.EXTRA_PROMPT, "说一句话，如：卧推三组五次八十公斤");
        try {
            startActivityForResult(call, intent, "recognizerIntentCallback");
        } catch (Exception e) {
            recordRecognizerError(-2, stageName());
            takeListenCall();
            call.reject("系统识别界面拉起失败，先用文字版。");
        }
    }

    @ActivityCallback
    private void recognizerIntentCallback(PluginCall call, ActivityResult result) {
        takeListenCall();
        if (result.getResultCode() != Activity.RESULT_OK || result.getData() == null) {
            recordRecognizerError(result.getResultCode(), stageName());
            // 结果码 2 = RESULT_CLIENT_ERROR：小米语音引擎未授权时典型表现
            // （系统弹窗「似乎出错了呢 (2)」+「系统语音引擎需要您的授权」）
            if (result.getResultCode() == RecognizerIntent.RESULT_CLIENT_ERROR) {
                call.reject("系统语音引擎提示需要授权（结果码 2）。这是系统识别服务自身的授权状态，不等于 App 麦克风权限；可检查小爱语音隐私授权，或切换系统默认识别服务。也可先用文字版。");
            } else {
                call.reject("系统识别已取消或没听清（结果码 " + result.getResultCode()
                    + "），再试一次或用文字版。");
            }
            return;
        }
        ArrayList<String> texts = result.getData().getStringArrayListExtra(
            RecognizerIntent.EXTRA_RESULTS);
        if (texts == null || texts.isEmpty() || texts.get(0).trim().isEmpty()) {
            call.reject("没听清，再说一次或用文字版。");
            return;
        }
        call.resolve(listenResult(texts, false));
    }

    private String recognizerErrorMessage(int error) {
        switch (error) {
            case SpeechRecognizer.ERROR_INSUFFICIENT_PERMISSIONS:
                return hasMicPermission()
                    ? "麦克风已授权，但系统识别服务拒绝录音，稍等一下再试，或用文字版。"
                    : "麦克风权限被拒，去系统设置允许后再试，或用文字版。";
            case SpeechRecognizer.ERROR_NO_MATCH:
            case SpeechRecognizer.ERROR_SPEECH_TIMEOUT:
                return "没听清，再说一次或用文字版。";
            case SpeechRecognizer.ERROR_AUDIO:
                return "录音出错，检查麦克风是否被其他 App 占用，或用文字版。";
            case SpeechRecognizer.ERROR_RECOGNIZER_BUSY:
                return "识别服务忙，稍等一下再试。";
            case SpeechRecognizer.ERROR_NETWORK:
            case SpeechRecognizer.ERROR_NETWORK_TIMEOUT:
            case SpeechRecognizer.ERROR_SERVER:
                return "识别服务连不上（离线语言包可能没装），先用文字版。";
            case SpeechRecognizer.ERROR_LANGUAGE_NOT_SUPPORTED:
            case SpeechRecognizer.ERROR_LANGUAGE_UNAVAILABLE:
                return "中文离线识别语言包没装，先用文字版，或去系统语音设置下载。";
            default:
                return "语音识别失败（错误码 " + error + "），先用文字版。";
        }
    }

    @PluginMethod
    public void stopListening(PluginCall call) {
        mainHandler.post(() -> {
            listenGeneration++; // 作废在途回调/延迟重试
            PluginCall pending = takeListenCall();
            if (recognizer != null) {
                try { recognizer.cancel(); } catch (Exception ignored) { }
            }
            destroyRecognizer();
            if (pending != null) pending.reject("已取消语音输入。");
            call.resolve();
        });
    }

    private PluginCall takeListenCall() {
        PluginCall call = listenCall;
        listenCall = null;
        if (call != null) restoreAudioAfterListen();
        return call;
    }

    private void destroyRecognizer() {
        if (recognizer != null) {
            try { recognizer.destroy(); } catch (Exception ignored) { }
            recognizer = null;
        }
    }

    private void emitVoiceState(String state) {
        try {
            // 带上当前通道，界面明示离线/在线/系统界面回退状态，不静默切换
            JSObject event = new JSObject();
            event.put("state", state);
            event.put("mode", stageName());
            event.put("offline", listenStage == 0);
            notifyListeners("voiceState", event);
        } catch (Exception ignored) { }
    }

    // ---------- TTS 播报 ----------

    @PluginMethod
    public void speak(PluginCall call) {
        String text = call.getString("text", "");
        boolean wait = Boolean.TRUE.equals(call.getBoolean("wait", false));
        if (text == null || text.trim().isEmpty()) {
            call.reject("没有要播报的内容。");
            return;
        }
        mainHandler.post(() -> {
            if (ttsReady) {
                doSpeak(call, text, wait);
                return;
            }
            // 初始化未完成：排队等引擎就绪后依次播，不覆盖上一条
            speakQueue.add(new PendingSpeak(call, text, wait));
            if (ttsInitializing) return;
            ttsInitializing = true;
            tts = new TextToSpeech(getContext(), status -> {
                ttsInitializing = false;
                if (status != TextToSpeech.SUCCESS) {
                    PendingSpeak pending;
                    while ((pending = speakQueue.poll()) != null) {
                        pending.call.reject("语音播报引擎启动失败。");
                    }
                    return;
                }
                int lang = tts.setLanguage(Locale.CHINA);
                ttsChinese = lang != TextToSpeech.LANG_MISSING_DATA
                    && lang != TextToSpeech.LANG_NOT_SUPPORTED;
                ttsReady = true;
                tts.setOnUtteranceProgressListener(new android.speech.tts.UtteranceProgressListener() {
                    @Override public void onStart(String id) { }
                    @Override public void onDone(String id) {
                        mainHandler.post(() -> {
                            PluginCall waiting = speakingCalls.remove(id);
                            if (waiting != null) {
                                JSObject done = new JSObject();
                                done.put("spoken", true);
                                done.put("chinese", true);
                                waiting.resolve(done);
                            }
                            releaseVoiceFocus();
                        });
                    }
                    @Override public void onError(String id) {
                        mainHandler.post(() -> {
                            PluginCall waiting = speakingCalls.remove(id);
                            if (waiting != null) waiting.reject("语音播报失败。");
                            releaseVoiceFocus();
                        });
                    }
                });
                tts.setAudioAttributes(new AudioAttributes.Builder()
                    .setUsage(AudioAttributes.USAGE_ASSISTANT)
                    .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH)
                    .build());
                PendingSpeak pending;
                while ((pending = speakQueue.poll()) != null) {
                    doSpeak(pending.call, pending.text, pending.wait);
                }
            });
        });
    }

    private void doSpeak(PluginCall call, String text, boolean wait) {
        if (!ttsChinese) {
            call.reject("中文语音包缺失，去系统设置下载中文 TTS 语言包后再试。");
            return;
        }
        // 播报期间同样独占焦点暂停音乐，播完 onDone 释放恢复
        acquireVoiceFocus();
        String utteranceId = "ershijin-tts-" + (++ttsUtteranceSeq);
        // wait 先登记再入队：onDone 可能紧跟 speak 返回，先登记防回调找不到 call
        if (wait) speakingCalls.put(utteranceId, call);
        // QUEUE_ADD 排队播完，不 flush 打断上一条（休息预告/开始/切换连报）
        int result = tts.speak(text, TextToSpeech.QUEUE_ADD, null, utteranceId);
        if (result == TextToSpeech.ERROR) {
            speakingCalls.remove(utteranceId);
            releaseVoiceFocus();
            call.reject("语音播报失败。");
            return;
        }
        if (wait) return; // 等 onDone/onError 再 resolve，前端据此播完才开麦
        JSObject resultObj = new JSObject();
        resultObj.put("spoken", true);
        resultObj.put("chinese", true);
        call.resolve(resultObj);
    }

    @Override
    protected void handleOnDestroy() {
        mainHandler.post(() -> {
            releaseSession();
            destroyRecognizer();
            // 未回调的播报 call 逐个 reject，JS speakWait 立即结束不悬挂等超时
            PendingSpeak queued;
            while ((queued = speakQueue.poll()) != null) {
                try { queued.call.reject("语音播报已取消（页面关闭）。"); }
                catch (Exception ignored) { }
            }
            for (PluginCall pending : speakingCalls.values()) {
                try { pending.reject("语音播报已取消（页面关闭）。"); }
                catch (Exception ignored) { }
            }
            speakingCalls.clear();
            if (tts != null) {
                tts.stop();
                tts.shutdown();
                tts = null;
                ttsReady = false;
            }
        });
        super.handleOnDestroy();
    }
}
