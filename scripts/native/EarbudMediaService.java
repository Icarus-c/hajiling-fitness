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
import android.media.session.MediaSession;
import android.os.Build;
import android.os.IBinder;
import android.view.KeyEvent;

/**
 * 媒体播放 + 麦克风前台服务（训练中耳机语音开启期间运行）。
 *
 * 为什么需要：蓝牙耳机媒体键的系统路由优先给「有媒体通知的前台服务
 * 会话」。只有裸 MediaSession（无通知、无真实播放）时，小米 HyperOS
 * 真机上双击完全无反应——键被派给了上一个音乐 App 或直接丢弃。
 * 本服务发一条 MediaStyle 通知绑定插件的 MediaSession token，
 * 让系统把本会话认定为当前媒体会话；通知上的按钮也走同一条
 * MediaButtonReceiver 通道。训练结束插件 stopService 释放。
 * 通知不能整条去掉：前台服务必须有通知，MediaStyle+token 也是
 * HyperOS 把耳机键路由给本会话的关键一层；但锁屏上不需要它，
 * 故 VISIBILITY_SECRET 隐藏锁屏媒体大卡，通知栏里仍是低重要性
 * 小通知，耳机路由不受影响（待真机复验双击）。
 *
 * microphone 类型用于耳机触发时 App 可能不在前台的语音识别，避免
 * Android 后台录音限制拦截。Android 14 起启动 microphone 类型前台
 * 服务要求 RECORD_AUDIO 已授权；未授权时只以 mediaPlayback 启动，
 * 授权成功后插件会再次 start 本服务补上 microphone 类型。
 */
public class EarbudMediaService extends Service {
    public static final String EXTRA_TOKEN = "media_session_token";
    private static final String CHANNEL_ID = "earbud_media";
    private static final int NOTIFICATION_ID = 7311;

    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        MediaSession.Token token = intent == null
            ? null
            : intent.getParcelableExtra(EXTRA_TOKEN);
        Notification notification = buildNotification(token);
        try {
            if (Build.VERSION.SDK_INT >= 29) {
                int foregroundServiceType =
                    ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK;
                // microphone 前台服务类型 API 30 起可用；未取得录音
                // 权限时带上它会在新系统上被拒绝，连媒体键接管一起丢。
                if (Build.VERSION.SDK_INT >= 30
                        && checkSelfPermission(Manifest.permission.RECORD_AUDIO)
                            == PackageManager.PERMISSION_GRANTED) {
                    foregroundServiceType |=
                        ServiceInfo.FOREGROUND_SERVICE_TYPE_MICROPHONE;
                }
                startForeground(NOTIFICATION_ID, notification,
                    foregroundServiceType);
            } else {
                startForeground(NOTIFICATION_ID, notification);
            }
        } catch (Exception e) {
            // 前台服务启动被系统拒绝（后台启动限制等）：不崩，
            // 插件侧诊断里 fgsStarted=false，耳机键仍有接收器通道。
            stopSelf();
        }
        return START_NOT_STICKY;
    }

    private Notification buildNotification(MediaSession.Token token) {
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
            .setCategory(Notification.CATEGORY_SERVICE)
            // 锁屏不显示媒体大卡（训练进度看岛通知那张就够）；
            // 通知栏下拉仍可见，MediaStyle 会话绑定保持不变。
            .setVisibility(Notification.VISIBILITY_SECRET)
            .addAction(android.R.drawable.ic_media_pause, "语音识别",
                keyIntent(KeyEvent.KEYCODE_MEDIA_PLAY_PAUSE, 2));
        Notification.MediaStyle style = new Notification.MediaStyle()
            .setShowActionsInCompactView(0);
        if (token != null) style.setMediaSession(token);
        builder.setStyle(style);
        return builder.build();
    }

    private PendingIntent keyIntent(int keyCode, int requestCode) {
        Intent intent = new Intent(this, MediaButtonReceiver.class);
        intent.setAction(Intent.ACTION_MEDIA_BUTTON);
        intent.putExtra(Intent.EXTRA_KEY_EVENT,
            new KeyEvent(KeyEvent.ACTION_DOWN, keyCode));
        return PendingIntent.getBroadcast(
            this, requestCode, intent,
            PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    }
}
