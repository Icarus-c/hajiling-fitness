package com.hajiling.fitness;

import android.Manifest;
import android.app.Activity;
import android.app.PendingIntent;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.content.pm.ResolveInfo;
import android.provider.Settings;
import android.media.AudioAttributes;
import android.media.AudioFocusRequest;
import android.media.AudioFormat;
import android.media.AudioManager;
import android.media.AudioTrack;
import android.media.MediaMetadata;
import android.media.session.MediaSession;
import android.media.session.PlaybackState;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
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
 * 收不到耳机双击/三击，强化接管四层：①Manifest MediaButtonReceiver
 * + setMediaButtonReceiver 绑定；②媒体播放前台服务发 MediaStyle
 * 通知绑定会话 token；③静音 AudioTrack 真实播放占住媒体路由；
 * ④播放状态 STATE_PLAYING + 周期刷新保持会话「最近活跃」。
 * 播放/暂停/耳机钩键 -> earbudKey(playPause)，下一曲 -> next，
 * 上一曲 -> previous。JS 侧决定语义（语音记录/确认、下一动作）。
 * 音乐暂停：可选请求 AUDIOFOCUS_GAIN_TRANSIENT 临时音频焦点，
 * 正在播的音乐会被系统暂停，stopSession 放弃焦点后音乐 App
 * 一般自动恢复（恢复与否取决于音乐 App 自身，界面已明示）。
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
    private AudioFocusRequest focusRequest;
    private boolean focusHeld = false;
    private SpeechRecognizer recognizer;
    private PluginCall listenCall;
    private boolean listenRetriedPermission = false;
    private int listenStage = 0; // 0 端上离线，1 系统在线，2 系统识别界面
    private AudioTrack silentTrack;
    private boolean fgsStarted = false;
    private long sessionStartedAt = 0;
    private int lastFocusResult = -1;
    private final Runnable refreshState = new Runnable() {
        @Override public void run() {
            if (mediaSession == null || !mediaSession.isActive()) return;
            publishPlaybackState();
            mainHandler.postDelayed(this, 15000);
        }
    };
    private TextToSpeech tts;
    private boolean ttsReady = false;
    private boolean ttsChinese = false;
    private PluginCall speakCall;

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
        result.put("audioFocusHeld", focusHeld);
        result.put("ttsReady", ttsReady);
        result.put("ttsChinese", ttsChinese);
        result.put("fgsStarted", fgsStarted);
        result.put("silentPlayback", silentTrack != null);
        result.put("sessionStartedAt", sessionStartedAt);
        result.put("lastFocusResult", lastFocusResult);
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
        boolean pauseMusic = Boolean.TRUE.equals(call.getBoolean("pauseMusic", true));
        mainHandler.post(() -> {
            try {
                ensureSession();
                requestFocus(pauseMusic);
                JSObject result = new JSObject();
                result.put("sessionActive", mediaSession != null && mediaSession.isActive());
                result.put("audioFocusHeld", focusHeld);
                result.put("fgsStarted", fgsStarted);
                call.resolve(result);
            } catch (Exception e) {
                call.reject("耳机接管启动失败：" + e.getMessage());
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
                            emitKey(action);
                            return true;
                        }
                    }
                    return super.onMediaButtonEvent(mediaButtonIntent);
                }

                @Override public void onPlay() { recordKey(getContext(), "playPause", KeyEvent.KEYCODE_MEDIA_PLAY, "callback"); emitKey("playPause"); }
                @Override public void onPause() { recordKey(getContext(), "playPause", KeyEvent.KEYCODE_MEDIA_PAUSE, "callback"); emitKey("playPause"); }
                @Override public void onSkipToNext() { recordKey(getContext(), "next", KeyEvent.KEYCODE_MEDIA_NEXT, "callback"); emitKey("next"); }
                @Override public void onSkipToPrevious() { recordKey(getContext(), "previous", KeyEvent.KEYCODE_MEDIA_PREVIOUS, "callback"); emitKey("previous"); }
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
            .putString(MediaMetadata.METADATA_KEY_ARTIST, "耳机键：播放=语音记录/确认，下一曲=下一动作")
            .putLong(MediaMetadata.METADATA_KEY_DURATION, -1)
            .build());
        publishPlaybackState();
        mediaSession.setActive(true);
        sessionStartedAt = System.currentTimeMillis();
        startSilentPlayback();
        startMediaService();
        mainHandler.removeCallbacks(refreshState);
        mainHandler.postDelayed(refreshState, 15000);
    }

    private void publishPlaybackState() {
        if (mediaSession == null) return;
        long position = sessionStartedAt > 0
            ? Math.max(0, System.currentTimeMillis() - sessionStartedAt) : 0;
        mediaSession.setPlaybackState(new PlaybackState.Builder()
            .setActions(PlaybackState.ACTION_PLAY | PlaybackState.ACTION_PAUSE
                | PlaybackState.ACTION_PLAY_PAUSE
                | PlaybackState.ACTION_SKIP_TO_NEXT
                | PlaybackState.ACTION_SKIP_TO_PREVIOUS
                | PlaybackState.ACTION_STOP)
            .setState(PlaybackState.STATE_PLAYING, position, 1.0f,
                SystemClock.elapsedRealtime())
            .build());
    }

    /** 静音真实播放：让系统把本 App 当正在播的媒体，耳机键才路由过来。 */
    private void startSilentPlayback() {
        if (silentTrack != null) return;
        try {
            int sampleRate = 8000;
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
            track.write(new short[frames], 0, frames);
            track.setLoopPoints(0, frames, -1);
            track.setVolume(0f);
            track.play();
            silentTrack = track;
        } catch (Exception ignored) {
            silentTrack = null;
        }
    }

    private void stopSilentPlayback() {
        if (silentTrack != null) {
            try { silentTrack.stop(); } catch (Exception ignored) { }
            try { silentTrack.release(); } catch (Exception ignored) { }
            silentTrack = null;
        }
    }

    /** 媒体播放前台服务 + MediaStyle 通知绑定会话，抢媒体键路由。 */
    private void startMediaService() {
        try {
            Intent intent = new Intent(getContext(), EarbudMediaService.class);
            if (mediaSession != null) {
                intent.putExtra(EarbudMediaService.EXTRA_TOKEN,
                    mediaSession.getSessionToken());
            }
            if (Build.VERSION.SDK_INT >= 26) {
                getContext().startForegroundService(intent);
            } else {
                getContext().startService(intent);
            }
            fgsStarted = true;
        } catch (Exception e) {
            fgsStarted = false;
        }
    }

    private static String mapKeyCode(int keyCode) {
        switch (keyCode) {
            case KeyEvent.KEYCODE_MEDIA_PLAY:
            case KeyEvent.KEYCODE_MEDIA_PAUSE:
            case KeyEvent.KEYCODE_MEDIA_PLAY_PAUSE:
            case KeyEvent.KEYCODE_HEADSETHOOK:
                return "playPause";
            case KeyEvent.KEYCODE_MEDIA_NEXT:
                return "next";
            case KeyEvent.KEYCODE_MEDIA_PREVIOUS:
                return "previous";
            default:
                return null;
        }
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
     * 插件活着直接派发 JS；进程刚被广播拉起、JS 未就绪时落队列，
     * JS 回前台 consumePendingKey 消费，不丢键。
     */
    public static boolean handleExternalMediaKey(Context context, KeyEvent event) {
        String action = mapKeyCode(event.getKeyCode());
        recordKey(context, action, event.getKeyCode(), "receiver");
        if (action == null) return false;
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

    private void requestFocus(boolean pauseMusic) {
        if (focusHeld) return;
        audioManager = (AudioManager) getContext().getSystemService(Context.AUDIO_SERVICE);
        if (audioManager == null) return;
        AudioAttributes attrs = new AudioAttributes.Builder()
            .setUsage(AudioAttributes.USAGE_MEDIA)
            .setContentType(AudioAttributes.CONTENT_TYPE_MUSIC)
            .build();
        // 暂停音乐用 TRANSIENT；不暂停也请求 MAY_DUCK 占住媒体路由，
        // 否则耳机键容易被正在播的音乐 App 截走。
        int gain = pauseMusic
            ? AudioManager.AUDIOFOCUS_GAIN_TRANSIENT
            : AudioManager.AUDIOFOCUS_GAIN_TRANSIENT_MAY_DUCK;
        focusRequest = new AudioFocusRequest.Builder(gain)
            .setAudioAttributes(attrs)
            .setOnAudioFocusChangeListener(change -> {
                if (change == AudioManager.AUDIOFOCUS_LOSS) focusHeld = false;
            }, mainHandler)
            .build();
        int result = audioManager.requestAudioFocus(focusRequest);
        lastFocusResult = result;
        focusHeld = result == AudioManager.AUDIOFOCUS_REQUEST_GRANTED;
    }

    private void releaseSession() {
        mainHandler.removeCallbacks(refreshState);
        stopSilentPlayback();
        try {
            getContext().stopService(new Intent(getContext(), EarbudMediaService.class));
        } catch (Exception ignored) { }
        fgsStarted = false;
        sessionStartedAt = 0;
        if (mediaSession != null) {
            mediaSession.setActive(false);
            mediaSession.release();
            mediaSession = null;
        }
        if (audioManager != null && focusRequest != null) {
            audioManager.abandonAudioFocusRequest(focusRequest);
        }
        focusHeld = false;
        focusRequest = null;
    }

    // ---------- 语音识别 ----------

    @PluginMethod
    public void listen(PluginCall call) {
        // 识别前实时查系统权限，不信 JS 状态行或旧缓存
        if (!hasMicPermission()) {
            requestPermissionForAlias("microphone", call, "micPermissionCallback");
            return;
        }
        emitVoiceState("permissionGranted");
        startListening(call);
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
            startListening(call);
            return;
        }
        if (attempt >= 12) {
            emitVoiceState("permissionDenied");
            call.reject("麦克风权限被拒，去系统设置允许后再试，或用文字版。");
            return;
        }
        mainHandler.postDelayed(() -> waitForMicPermission(call, attempt + 1), 100);
    }

    private void startListening(PluginCall call) {
        mainHandler.post(() -> {
            if (!hasMicPermission()) {
                emitVoiceState("permissionDenied");
                call.reject("麦克风权限被拒，去系统设置允许后再试，或用文字版。");
                return;
            }
            if (!SpeechRecognizer.isRecognitionAvailable(getContext())) {
                call.reject("这台设备没有可用的语音识别服务，先用文字版。");
                return;
            }
            if (listenCall != null) {
                call.reject("正在听上一句，稍等一下。");
                return;
            }
            listenCall = call;
            listenRetriedPermission = false;
            listenStage = onDeviceAvailable() ? 0 : 1;
            runRecognizer();
        });
    }

    private String stageName() {
        return listenStage == 0 ? "端上离线" : listenStage == 1 ? "系统在线" : "系统识别界面";
    }

    private void runRecognizer() {
        destroyRecognizer();
        boolean onDevice = listenStage == 0;
        boolean preferOffline = onDevice;
        recognizer = onDevice
            ? SpeechRecognizer.createOnDeviceSpeechRecognizer(getContext())
            : SpeechRecognizer.createSpeechRecognizer(getContext());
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
                ArrayList<String> texts = results.getStringArrayList(
                    SpeechRecognizer.RESULTS_RECOGNITION);
                PluginCall call = takeListenCall();
                destroyRecognizer();
                if (call == null) return;
                if (texts == null || texts.isEmpty() || texts.get(0).trim().isEmpty()) {
                    call.reject("没听清，再说一次或用文字版。");
                    return;
                }
                JSObject result = new JSObject();
                result.put("text", texts.get(0).trim());
                result.put("offline", onDevice || preferOffline);
                call.resolve(result);
            }

            @Override
            public void onError(int error) {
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
        intent.putExtra(RecognizerIntent.EXTRA_MAX_RESULTS, 1);
        intent.putExtra(RecognizerIntent.EXTRA_PARTIAL_RESULTS, false);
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
        intent.putExtra(RecognizerIntent.EXTRA_MAX_RESULTS, 1);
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
            call.reject("系统识别已取消或没听清（结果码 " + result.getResultCode()
                + "），再试一次或用文字版。");
            return;
        }
        ArrayList<String> texts = result.getData().getStringArrayListExtra(
            RecognizerIntent.EXTRA_RESULTS);
        if (texts == null || texts.isEmpty() || texts.get(0).trim().isEmpty()) {
            call.reject("没听清，再说一次或用文字版。");
            return;
        }
        JSObject out = new JSObject();
        out.put("text", texts.get(0).trim());
        out.put("offline", false);
        call.resolve(out);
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
            PluginCall pending = takeListenCall();
            destroyRecognizer();
            if (pending != null) pending.reject("已取消语音输入。");
            call.resolve();
        });
    }

    private PluginCall takeListenCall() {
        PluginCall call = listenCall;
        listenCall = null;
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
            notifyListeners("voiceState", new JSObject().put("state", state));
        } catch (Exception ignored) { }
    }

    // ---------- TTS 播报 ----------

    @PluginMethod
    public void speak(PluginCall call) {
        String text = call.getString("text", "");
        if (text == null || text.trim().isEmpty()) {
            call.reject("没有要播报的内容。");
            return;
        }
        mainHandler.post(() -> {
            if (ttsReady) {
                doSpeak(call, text);
                return;
            }
            speakCall = call;
            tts = new TextToSpeech(getContext(), status -> {
                if (status != TextToSpeech.SUCCESS) {
                    PluginCall pending = speakCall;
                    speakCall = null;
                    if (pending != null) pending.reject("语音播报引擎启动失败。");
                    return;
                }
                int lang = tts.setLanguage(Locale.CHINA);
                ttsChinese = lang != TextToSpeech.LANG_MISSING_DATA
                    && lang != TextToSpeech.LANG_NOT_SUPPORTED;
                ttsReady = true;
                tts.setAudioAttributes(new AudioAttributes.Builder()
                    .setUsage(AudioAttributes.USAGE_ASSISTANCE_NAVIGATION_GUIDANCE)
                    .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH)
                    .build());
                PluginCall pending = speakCall;
                speakCall = null;
                if (pending != null) doSpeak(pending, text);
            });
        });
    }

    private void doSpeak(PluginCall call, String text) {
        if (!ttsChinese) {
            call.reject("中文语音包缺失，去系统设置下载中文 TTS 语言包后再试。");
            return;
        }
        int result = tts.speak(text, TextToSpeech.QUEUE_FLUSH, null, "ershijin-tts");
        if (result == TextToSpeech.ERROR) {
            call.reject("语音播报失败。");
            return;
        }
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
