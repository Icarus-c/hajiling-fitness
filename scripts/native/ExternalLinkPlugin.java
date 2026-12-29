package com.hajiling.fitness;

import android.content.Intent;
import android.net.Uri;
import android.util.Base64;

import androidx.core.content.FileProvider;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import java.io.File;
import java.io.FileOutputStream;

/**
 * 外部 App 直达 + 系统分享插件：优先用目标 App 的 scheme 打开
 * （如 bilibili://），未装/打不开时回退网页链接。WebView 里直接跳
 * 自定义 scheme 会被拦，所以走原生 Intent。
 *
 * shareBase64File：分享图 PNG / 备份文件兜底保存。Android WebView 的
 * blob: + <a download> 静默失败、Web Share files 不可用，必须写缓存
 * 文件经 FileProvider 调系统分享/保存面板（用户选保存图片/文件助手/
 * 文件管理器），JS 侧不许再假报「已下载保存」。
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
            } catch (Exception e) {
                // 未装目标 App / 目标 Activity 被禁 / 厂商异常：一律落网页回退，
                // 不能只 catch ActivityNotFoundException 让其他异常漏掉回退。
            }
        }
        // 2) 网页回退
        try {
            Intent intent = new Intent(Intent.ACTION_VIEW, Uri.parse(webUrl));
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            getContext().startActivity(intent);
            call.resolve(new JSObject().put("opened", "web"));
        } catch (Exception e) {
            call.reject("no app can open link");
        }
    }

    /**
     * 把 base64 写入应用 cache/shared 并调系统分享面板。
     * resolve 只表示面板已打开，不表示用户已保存（JS 文案须如实）。
     */
    @PluginMethod
    public void shareBase64File(PluginCall call) {
        String fileName = call.getString("fileName", "share.png");
        String base64 = call.getString("base64", "");
        String mime = call.getString("mimeType", "application/octet-stream");
        if (fileName == null || fileName.isEmpty()) fileName = "share.bin";
        fileName = fileName.replaceAll("[^A-Za-z0-9._-]", "_");
        if (fileName.equals(".") || fileName.equals("..")
                || fileName.startsWith(".")) {
            fileName = "share" + fileName;
        }
        if (base64 == null || base64.isEmpty()) {
            call.reject("base64 required");
            return;
        }
        // 分享图/备份 JSON 都远小于此；超限拒绝防桥内存爆掉
        if (base64.length() > 32 * 1024 * 1024) {
            call.reject("file too large");
            return;
        }
        if (mime == null || !mime.matches("[A-Za-z0-9.+-]+/[A-Za-z0-9.+-]+")) {
            mime = "application/octet-stream";
        }
        try {
            File dir = new File(getContext().getCacheDir(), "shared");
            if (!dir.exists() && !dir.mkdirs()) {
                call.reject("cannot create cache dir");
                return;
            }
            File f = new File(dir, fileName);
            byte[] bytes = Base64.decode(base64, Base64.DEFAULT);
            try (FileOutputStream out = new FileOutputStream(f)) {
                out.write(bytes);
                out.flush();
            }
            String authority = getContext().getPackageName() + ".fileprovider";
            Uri uri = FileProvider.getUriForFile(getContext(), authority, f);
            Intent send = new Intent(Intent.ACTION_SEND);
            send.setType(mime);
            send.putExtra(Intent.EXTRA_STREAM, uri);
            send.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
            Intent chooser = Intent.createChooser(send, "保存或分享");
            chooser.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            getContext().startActivity(chooser);
            call.resolve(new JSObject().put("shared", true));
        } catch (Exception e) {
            call.reject("share failed: " + e.getMessage(), e);
        }
    }
}
