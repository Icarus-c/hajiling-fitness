package com.hajiling.fitness;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.view.KeyEvent;

/**
 * 媒体按钮广播接收器（Manifest 注册 android.intent.action.MEDIA_BUTTON）。
 *
 * 裸 MediaSession 在部分机型（小米 HyperOS 真机验证）上收不到蓝牙耳机
 * 双击：系统把媒体键路由给最近的媒体通知/前台服务会话，没有
 * MediaButtonReceiver 的应用在路由表里排不上。注册本接收器并用
 * MediaSession.setMediaButtonReceiver 绑定后，系统才把耳机键派给我们。
 *
 * 用户决定耳机只双击：只认 KEYCODE_MEDIA_PLAY_PAUSE 且过双击时间窗
 * （见 EarbudVoicePlugin.registerTap）才触发语音并 abortBroadcast；
 * 单击不拦截、透传给音乐 App；来电接听键 HEADSETHOOK 与纯
 * PLAY/PAUSE 一律放行，绝不抢通话与音乐单击控制。通知栏「语音识别」
 * 按钮带 EXTRA_FORCE_TRIGGER，是显式点击，直达触发。
 */
public class MediaButtonReceiver extends BroadcastReceiver {
    public static final String EXTRA_FORCE_TRIGGER = "force_trigger";

    @Override
    public void onReceive(Context context, Intent intent) {
        if (intent == null) return;
        KeyEvent event = intent.getParcelableExtra(Intent.EXTRA_KEY_EVENT);
        if (event == null) return;
        // 只处理按下（抬起是同一次敲击的后半程，处理会翻倍触发）
        if (event.getAction() != KeyEvent.ACTION_DOWN) return;
        if (event.getRepeatCount() != 0) return;
        // 通话键（接听/挂断）与纯播放/暂停单击绝不拦截
        if (event.getKeyCode() != KeyEvent.KEYCODE_MEDIA_PLAY_PAUSE) return;
        boolean force = intent.getBooleanExtra(EXTRA_FORCE_TRIGGER, false);
        boolean handled = EarbudVoicePlugin.handleExternalMediaKey(
            context, event, force);
        if (handled && isOrderedBroadcast()) {
            abortBroadcast();
        }
    }
}
