package com.hajiling.fitness;

import android.Manifest;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.content.pm.ServiceInfo;
import android.os.Build;
import android.os.IBinder;
import android.view.KeyEvent;

/**
 * 媒体播放 + 麦克风前台服务（训练中耳机语音开启期间运行）。
 *
 * 为什么需要：蓝牙耳机媒体键的系统路由优先给「有媒体通知的前台服务
 * 会话」。只有裸 MediaSession（无通知、无真实播放）时，小米 HyperOS
 * 真机上双击完全无反应——键被派给了上一个音乐 App 或直接丢弃。
 * 原先发 MediaStyle 通知绑定会话 token，但 HyperOS 忽略
 * VISIBILITY_SECRET，锁屏仍出媒体大卡。现改为普通低重要性
 * 通知（无 MediaStyle、不绑 token）：前台服务通知义务满足，
 * 耳机键路由靠 MediaSession 本身 + 静音真实播放 + 音频焦点 +
 * MediaButtonReceiver 接收器四层。风险：少了媒体通知这一层，
 * 个别 ROM 可能把双击派回音乐 App；状态页有提示，真机双击
 * 无反应时先查状态页最近耳机键记录。通知按钮仍走接收器通道。
 *
 * microphone 类型用于耳机触发时 App 可能不在前台的语音识别，避免
 * Android 后台录音限制拦截。Android 14 起启动 microphone 类型前台
 * 服务要求 RECORD_AUDIO 已授权且启动时 App 处于前台；调用方用
 * EXTRA_WITH_MIC 显式要求时才尝试带 microphone，失败降级为纯
 * mediaPlayback 重试，绝不因 microphone 被拒就 stopSelf 连累媒体键
 * 接管。只有连 mediaPlayback 都起不来才 stopSelf（防系统 ANR）。
 * 真实启动结果经 onServiceFgsStarted 回调插件确认 fgsStarted。
 */
public class EarbudMediaService extends Service {
    public static final String EXTRA_TOKEN = "media_session_token";
    public static final String EXTRA_WITH_MIC = "with_mic";
    public static final String EXTRA_FGS_SEQ = "fgs_seq";
    private static final String CHANNEL_ID = "earbud_media";
    private static final int NOTIFICATION_ID = 7311;
    private int lastSeq = 0;

    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        Notification notification = buildNotification();
        int seq = intent != null ? intent.getIntExtra(EXTRA_FGS_SEQ, 0) : 0;
        lastSeq = seq;
        // microphone 前台服务类型 API 30 起可用；未授权时带上它会在
        // 新系统上被拒绝。调用方显式要求 + 已授权才尝试。
        boolean wantMic = Build.VERSION.SDK_INT >= 30
            && intent != null && intent.getBooleanExtra(EXTRA_WITH_MIC, false)
            && checkSelfPermission(Manifest.permission.RECORD_AUDIO)
                == PackageManager.PERMISSION_GRANTED;
        if (Build.VERSION.SDK_INT >= 29) {
            int mediaType = ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK;
            if (wantMic) {
                try {
                    startForeground(NOTIFICATION_ID, notification,
                        mediaType | ServiceInfo.FOREGROUND_SERVICE_TYPE_MICROPHONE);
                    notifyPluginFgs(true, seq);
                    return START_NOT_STICKY;
                } catch (Exception e) {
                    // 带 microphone 被拒（锁屏/后台启动限制常见）：降级重试，
                    // 不 stopSelf，媒体键接管不能被连累。
                    try { stopForeground(true); } catch (Exception ignored) { }
                }
            }
            try {
                startForeground(NOTIFICATION_ID, notification, mediaType);
                notifyPluginFgs(true, seq);
            } catch (Exception e) {
                // 连 mediaPlayback 都被拒（真正的后台 FGS 限制）才停，
                // 否则系统会因未及时 startForeground 杀进程报 ANR。
                notifyPluginFgs(false, seq);
                stopSelf();
            }
            return START_NOT_STICKY;
        }
        try {
            startForeground(NOTIFICATION_ID, notification);
            notifyPluginFgs(true, seq);
        } catch (Exception e) {
            notifyPluginFgs(false, seq);
            stopSelf();
        }
        return START_NOT_STICKY;
    }

    @Override
    public void onDestroy() {
        notifyPluginFgs(false, lastSeq);
        super.onDestroy();
    }

    private void notifyPluginFgs(boolean started, int seq) {
        EarbudVoicePlugin plugin = EarbudVoicePlugin.getInstance();
        if (plugin != null) plugin.onServiceFgsStarted(started, seq);
    }

    private Notification buildNotification() {
        NotificationManager manager =
            (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
        if (manager != null && Build.VERSION.SDK_INT >= 26) {
            NotificationChannel channel = new NotificationChannel(
                CHANNEL_ID, "耳机语音", NotificationManager.IMPORTANCE_LOW);
            channel.setDescription("训练中双击耳机开始语音识别");
            channel.setShowBadge(false);
            manager.createNotificationChannel(channel);
        }
        Intent open = new Intent(this, MainActivity.class);
        open.setFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        PendingIntent contentIntent = PendingIntent.getActivity(
            this, 0, open,
            PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);

        Notification.Builder builder = Build.VERSION.SDK_INT >= 26
            ? new Notification.Builder(this, CHANNEL_ID)
            : new Notification.Builder(this);
        builder.setSmallIcon(android.R.drawable.ic_media_play)
            .setContentTitle("二十斤 · 训练中")
            .setContentText("双击耳机开始语音识别")
            .setContentIntent(contentIntent)
            .setOngoing(true)
            .setOnlyAlertOnce(true)
            .setCategory(Notification.CATEGORY_TRANSPORT)
            .setPriority(Notification.PRIORITY_LOW)
            // 普通通知 + SECRET：锁屏不显示，通知栏下拉可见。
            .setVisibility(Notification.VISIBILITY_SECRET)
            .addAction(android.R.drawable.ic_media_pause, "语音识别",
                keyIntent(KeyEvent.KEYCODE_MEDIA_PLAY_PAUSE, 2));
        return builder.build();
    }

    private PendingIntent keyIntent(int keyCode, int requestCode) {
        Intent intent = new Intent(this, MediaButtonReceiver.class);
        intent.setAction(Intent.ACTION_MEDIA_BUTTON);
        intent.putExtra(Intent.EXTRA_KEY_EVENT,
            new KeyEvent(KeyEvent.ACTION_DOWN, keyCode));
        // 通知按钮是显式点击：直达触发，不走耳机双击时间窗
        intent.putExtra(MediaButtonReceiver.EXTRA_FORCE_TRIGGER, true);
        return PendingIntent.getBroadcast(
            this, requestCode, intent,
            PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    }
}
