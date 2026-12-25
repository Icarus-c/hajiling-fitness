package com.hajiling.fitness;

import android.content.Intent;
import android.net.Uri;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/**
 * 桌面长按快捷方式（App Shortcuts）目标暂存插件。
 *
 * 静态 shortcuts.xml 四项（开始训练/记体重/记一餐/数据分析）的 intent
 * 显式指向 MainActivity，带 ershijin://<target> deep link 与
 * shortcut_target extra。冷启动 BridgeActivity.load() 会回调
 * handleOnNewIntent(启动 intent)，热启动 singleTask 走 onNewIntent，
 * 两条路都在这里把目标暂存进静态字段；JS 启动/回前台/收到事件时
 * consume() 取走（取走即清，同一点击只跳一次）。进程被杀后冷启动
 * 同样走暂存，不丢目标。目标白名单校验，认不出的 intent 不暂存
 * （普通桌面图标启动不受影响）。
 */
@CapacitorPlugin(name = "Shortcut")
public class ShortcutPlugin extends Plugin {
    private static String pendingTarget = null;

    @Override
    public void load() {
        // 兜底：万一 handleOnNewIntent 未回调启动 intent，这里再抓一次
        if (getActivity() != null) capture(getActivity().getIntent());
    }

    @Override
    protected void handleOnNewIntent(Intent intent) {
        if (capture(intent)) {
            try {
                notifyListeners("shortcut",
                    new JSObject().put("target", pendingTarget));
            } catch (Exception ignored) { /* JS 未监听时靠回前台消费兜底 */ }
        }
    }

    /** JS 取走暂存目标（取走即清，防重复跳转）。 */
    @PluginMethod
    public void consume(PluginCall call) {
        String target;
        synchronized (ShortcutPlugin.class) {
            target = pendingTarget;
            pendingTarget = null;
        }
        JSObject result = new JSObject();
        if (target != null) result.put("target", target);
        call.resolve(result);
    }

    /** 从 intent 提取并暂存目标；提取到合法目标返回 true。 */
    private boolean capture(Intent intent) {
        String target = extractTarget(intent);
        if (target == null) return false;
        synchronized (ShortcutPlugin.class) {
            pendingTarget = target;
        }
        return true;
    }

    private String extractTarget(Intent intent) {
        if (intent == null) return null;
        String extra = intent.getStringExtra("shortcut_target");
        String fromExtra = whitelist(extra);
        if (fromExtra != null) return fromExtra;
        Uri data = intent.getData();
        if (data != null && "ershijin".equalsIgnoreCase(data.getScheme())) {
            String fromHost = whitelist(data.getHost());
            if (fromHost != null) return fromHost;
            for (String segment : data.getPathSegments()) {
                String fromSegment = whitelist(segment);
                if (fromSegment != null) return fromSegment;
            }
        }
        return null;
    }

    private String whitelist(String raw) {
        if (raw == null) return null;
        String key = raw.trim().toLowerCase();
        if ("train".equals(key) || "weight".equals(key)
                || "food".equals(key) || "stats".equals(key)) {
            return key;
        }
        return null;
    }
}
