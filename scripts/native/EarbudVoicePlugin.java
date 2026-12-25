package com.hajiling.fitness;

import android.Manifest;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.media.AudioAttributes;
import android.media.AudioFocusRequest;
import android.media.AudioManager;
import android.media.MediaMetadata;
import android.media.session.MediaSession;
import android.media.session.PlaybackState;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.speech.RecognitionListener;
import android.speech.RecognizerIntent;
import android.speech.SpeechRecognizer;
import android.speech.tts.TextToSpeech;
import android.view.KeyEvent;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;

import java.util.ArrayList;
import java.util.Locale;

/**
 * 原生耳机 + 语音层（FreeBuds 等蓝牙耳机媒体键 / 系统语音识别 / TTS）。
 *
 * 媒体键：训练开始由 JS startSession 激活 MediaSession（播放状态置为
 * 播放中，系统才把耳机键路由过来），训练结束 stopSession 释放。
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
    private boolean listenRetriedOnline = false;
    private boolean listenRetriedPermission = false;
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
        call.resolve(result);
    }

    private boolean onDeviceAvailable() {
        return Build.VERSION.SDK_INT >= 31
            && SpeechRecognizer.isOnDeviceRecognitionAvailable(getContext());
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
                if (pauseMusic) requestFocus();
                JSObject result = new JSObject();
                result.put("sessionActive", true);
                result.put("audioFocusHeld", focusHeld);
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
        if (mediaSession != null) {
            mediaSession.setActive(true);
            return;
        }
        mediaSession = new MediaSession(getContext(), "ErshijinWorkout");
        mediaSession.setCallback(new MediaSession.Callback() {
            @Override
            public boolean onMediaButtonEvent(Intent mediaButtonIntent) {
                KeyEvent event = mediaButtonIntent.getParcelableExtra(Intent.EXTRA_KEY_EVENT);
                if (event != null && event.getAction() == KeyEvent.ACTION_DOWN
                        && event.getRepeatCount() == 0) {
                    String action = mapKeyCode(event.getKeyCode());
                    if (action != null) {
                        emitKey(action);
                        return true;
                    }
                }
                return super.onMediaButtonEvent(mediaButtonIntent);
            }

            @Override public void onPlay() { emitKey("playPause"); }
            @Override public void onPause() { emitKey("playPause"); }
            @Override public void onSkipToNext() { emitKey("next"); }
            @Override public void onSkipToPrevious() { emitKey("previous"); }
        }, mainHandler);
        mediaSession.setMetadata(new MediaMetadata.Builder()
            .putString(MediaMetadata.METADATA_KEY_TITLE, "二十斤 · 训练中")
            .putString(MediaMetadata.METADATA_KEY_ARTIST, "耳机键：播放=语音记录/确认，下一曲=下一动作")
            .build());
        // 播放状态置为播放中，系统才把耳机媒体键路由到本会话
        mediaSession.setPlaybackState(new PlaybackState.Builder()
            .setActions(PlaybackState.ACTION_PLAY | PlaybackState.ACTION_PAUSE
                | PlaybackState.ACTION_PLAY_PAUSE
                | PlaybackState.ACTION_SKIP_TO_NEXT
                | PlaybackState.ACTION_SKIP_TO_PREVIOUS)
            .setState(PlaybackState.STATE_PLAYING, 0, 1.0f)
            .build());
        mediaSession.setActive(true);
    }

    private String mapKeyCode(int keyCode) {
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

    private void emitKey(String action) {
        try {
            notifyListeners("earbudKey", new JSObject().put("action", action));
        } catch (Exception ignored) { /* JS 未监听时不崩 */ }
    }

    private void requestFocus() {
        if (focusHeld) return;
        audioManager = (AudioManager) getContext().getSystemService(Context.AUDIO_SERVICE);
        if (audioManager == null) return;
        AudioAttributes attrs = new AudioAttributes.Builder()
            .setUsage(AudioAttributes.USAGE_MEDIA)
            .setContentType(AudioAttributes.CONTENT_TYPE_MUSIC)
            .build();
        focusRequest = new AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN_TRANSIENT)
            .setAudioAttributes(attrs)
            .setOnAudioFocusChangeListener(change -> {
                if (change == AudioManager.AUDIOFOCUS_LOSS) focusHeld = false;
            }, mainHandler)
            .build();
        int result = audioManager.requestAudioFocus(focusRequest);
        focusHeld = result == AudioManager.AUDIOFOCUS_REQUEST_GRANTED;
    }

    private void releaseSession() {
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
            listenRetriedOnline = false;
            listenRetriedPermission = false;
            runRecognizer(true);
        });
    }

    private void runRecognizer(boolean preferOffline) {
        destroyRecognizer();
        boolean onDevice = preferOffline && onDeviceAvailable();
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
                        if (listenCall != null) runRecognizer(preferOffline);
                    }, 350);
                    return;
                }
                // 离线优先失败（语言包缺失/网络类错误）时回退在线重试一次
                boolean offlineFailed = preferOffline && !listenRetriedOnline
                    && (error == SpeechRecognizer.ERROR_LANGUAGE_NOT_SUPPORTED
                        || error == SpeechRecognizer.ERROR_LANGUAGE_UNAVAILABLE
                        || error == SpeechRecognizer.ERROR_NETWORK
                        || error == SpeechRecognizer.ERROR_NETWORK_TIMEOUT
                        || error == SpeechRecognizer.ERROR_SERVER);
                if (offlineFailed) {
                    listenRetriedOnline = true;
                    emitVoiceState("retryOnline");
                    runRecognizer(false);
                    return;
                }
                PluginCall call = takeListenCall();
                destroyRecognizer();
                emitVoiceState("error");
                if (call != null) call.reject(recognizerErrorMessage(error));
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
            PluginCall call = takeListenCall();
            destroyRecognizer();
            if (call != null) call.reject("语音识别启动失败，先用文字版。");
        }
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
