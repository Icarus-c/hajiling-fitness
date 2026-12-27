package com.hajiling.fitness;

import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.net.Uri;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/**
 * 外部 App 直达插件：优先用目标 App 的 scheme 打开（如 bilibili://），
 * 未装/打不开时回退网页链接。WebView 里直接跳自定义 scheme 会被拦，
 * 所以走原生 Intent。
 */
@CapacitorPlugin(name = "ExternalLink")
public class ExternalLinkPlugin extends Plugin {

    @PluginMethod
    public void openAppOrWeb(PluginCall call) {
        String appUrl = call.getString("appUrl", "");
        String webUrl = call.getString("webUrl", "");
        String pkg = call.getString("packageName", "");
        if (webUrl == null || webUrl.isEmpty()) {
            call.reject("webUrl required");
            return;
        }
        // 1) 目标 App 直达（限定包名，避免被其他 App 截走 scheme）
        if (appUrl != null && !appUrl.isEmpty()) {
            try {
                Intent intent = new Intent(Intent.ACTION_VIEW, Uri.parse(appUrl));
                if (pkg != null && !pkg.isEmpty()) intent.setPackage(pkg);
                intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                getContext().startActivity(intent);
                call.resolve(new JSObject().put("opened", "app"));
                return;
            } catch (ActivityNotFoundException | SecurityException e) {
                // 未装目标 App，落到网页回退
            }
        }
        // 2) 网页回退
        try {
            Intent intent = new Intent(Intent.ACTION_VIEW, Uri.parse(webUrl));
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            getContext().startActivity(intent);
            call.resolve(new JSObject().put("opened", "web"));
        } catch (ActivityNotFoundException e) {
            call.reject("no app can open link");
        }
    }
}
