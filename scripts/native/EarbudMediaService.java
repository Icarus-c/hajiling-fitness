package com.hajiling.fitness;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.pm.ServiceInfo;
import android.media.session.MediaSession;
import android.os.Build;
import android.os.IBinder;
import android.view.KeyEvent;

/**
 * 媒体播放前台服务（训练中耳机接管期间运行）。
 *
 * 为什么需要：蓝牙耳机媒体键的系统路由优先给「有媒体通知的前台服务
 * 会话」。只有裸 MediaSession（无通知、无真实播放）时，小米 HyperOS
 * 真机上双击/三击完全无反应——键被派给了上一个音乐 App 或直接丢弃。
 * 本服务发一条 MediaStyle 通知绑定插件的 MediaSession token，
 * 让系统把本会话认定为当前媒体会话；通知上的按钮也走同一条
 * MediaButtonReceiver 通道。训练结束插件 stopService 释放。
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
                startForeground(NOTIFICATION_ID, notification,
                    ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK);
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
                CHANNEL_ID, "耳机接管", NotificationManager.IMPORTANCE_LOW);
            channel.setDescription("训练中耳机键语音记录/下一动作");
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
            .setContentText("耳机双击语音记录/确认，三击下一动作")
            .setContentIntent(contentIntent)
            .setOngoing(true)
            .setVisibility(Notification.VISIBILITY_PUBLIC)
            .addAction(android.R.drawable.ic_media_previous, "撤销",
                keyIntent(KeyEvent.KEYCODE_MEDIA_PREVIOUS, 1))
            .addAction(android.R.drawable.ic_media_pause, "语音/确认",
                keyIntent(KeyEvent.KEYCODE_MEDIA_PLAY_PAUSE, 2))
            .addAction(android.R.drawable.ic_media_next, "下一动作",
                keyIntent(KeyEvent.KEYCODE_MEDIA_NEXT, 3));
        Notification.MediaStyle style = new Notification.MediaStyle()
            .setShowActionsInCompactView(0, 1, 2);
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
