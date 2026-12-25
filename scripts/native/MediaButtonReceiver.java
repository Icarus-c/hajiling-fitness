package com.hajiling.fitness;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.view.KeyEvent;

/**
 * 媒体按钮广播接收器（Manifest 注册 android.intent.action.MEDIA_BUTTON）。
 *
 * 裸 MediaSession 在部分机型（小米 HyperOS 真机验证）上收不到蓝牙耳机
 * 双击/三击：系统把媒体键路由给最近的媒体通知/前台服务会话，没有
 * MediaButtonReceiver 的应用在路由表里排不上。注册本接收器并用
 * MediaSession.setMediaButtonReceiver 绑定后，系统才把耳机键派给我们。
 * 收到后转发给 EarbudVoicePlugin 统一记录诊断并派发 JS 事件；
 * 进程不在时插件会把按键落 SharedPreferences 队列，JS 回前台消费。
 */
public class MediaButtonReceiver extends BroadcastReceiver {
    @Override
    public void onReceive(Context context, Intent intent) {
        if (intent == null) return;
        KeyEvent event = intent.getParcelableExtra(Intent.EXTRA_KEY_EVENT);
        if (event == null) return;
        // 只处理按下（抬起是同一次敲击的后半程，处理会翻倍触发）
        if (event.getAction() != KeyEvent.ACTION_DOWN) return;
        if (event.getRepeatCount() != 0) return;
        boolean handled = EarbudVoicePlugin.handleExternalMediaKey(context, event);
        if (handled && isOrderedBroadcast()) {
            abortBroadcast();
        }
    }
}
