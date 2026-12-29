package com.hajiling.fitness;

import android.app.DownloadManager;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.database.Cursor;
import android.net.Uri;
import android.os.Build;
import android.os.Environment;
import android.provider.Settings;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import java.io.File;

/**
 * 应用内更新下载：系统 DownloadManager 后台下载 APK（关弹层/切后台都继续，
 * 通知栏自带进度），JS 轮询 getStatus 显示应用内进度，下载完成广播发
 * downloadComplete 事件，JS 再调 install 拉起系统安装器。不跳浏览器。
 */
@CapacitorPlugin(name = "UpdateDownload")
public class UpdateDownloadPlugin extends Plugin {

    private BroadcastReceiver completeReceiver;

    @Override
    public void load() {
        completeReceiver = new BroadcastReceiver() {
            @Override
            public void onReceive(Context context, Intent intent) {
                long id = intent.getLongExtra(DownloadManager.EXTRA_DOWNLOAD_ID, -1);
                JSObject data = new JSObject();
                data.put("id", id);
                notifyListeners("downloadComplete", data);
            }
        };
        IntentFilter filter = new IntentFilter(DownloadManager.ACTION_DOWNLOAD_COMPLETE);
        if (Build.VERSION.SDK_INT >= 33) {
            getContext().registerReceiver(completeReceiver, filter, Context.RECEIVER_EXPORTED);
        } else {
            getContext().registerReceiver(completeReceiver, filter);
        }
    }

    @Override
    protected void handleOnDestroy() {
        if (completeReceiver != null) {
            try {
                getContext().unregisterReceiver(completeReceiver);
            } catch (IllegalArgumentException ignored) {
                // 已注销
            }
            completeReceiver = null;
        }
        super.handleOnDestroy();
    }

    private DownloadManager manager() {
        return (DownloadManager) getContext().getSystemService(Context.DOWNLOAD_SERVICE);
    }

    @PluginMethod
    public void startDownload(PluginCall call) {
        String url = call.getString("url", "");
        String fileName = call.getString("fileName", "ershijin-update.apk");
        if (url == null || !url.startsWith("https://")) {
            call.reject("https url required");
            return;
        }
        if (fileName == null || fileName.isEmpty()) fileName = "ershijin-update.apk";
        // 文件名只留安全字符，防路径穿越
        fileName = fileName.replaceAll("[^A-Za-z0-9._-]", "_");
        if (!fileName.endsWith(".apk")) fileName += ".apk";
        // 入队前清掉上一版残留安装包：已安装的旧 APK 从不清理会逐版堆积，
        // 同名残留还会让 DownloadManager 改名/覆盖异常。当前这次要下的
        // 文件名也在清理范围内（重新下载即覆盖旧文件，符合预期）。
        cleanOldApks();
        try {
            DownloadManager.Request request = new DownloadManager.Request(Uri.parse(url));
            request.setTitle("二十斤更新");
            request.setDescription("正在下载新版安装包");
            request.setMimeType("application/vnd.android.package-archive");
            request.setNotificationVisibility(
                DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED);
            request.setAllowedOverMetered(true);
            request.setAllowedOverRoaming(true);
            request.setDestinationInExternalFilesDir(
                getContext(), Environment.DIRECTORY_DOWNLOADS, fileName);
            long id = manager().enqueue(request);
            call.resolve(new JSObject().put("id", id));
        } catch (Exception e) {
            call.reject("enqueue failed: " + e.getMessage());
        }
    }

    /** 删除外部 files/Download 下所有 ershijin-*.apk 残留（尽力而为）。 */
    private void cleanOldApks() {
        try {
            File dir = getContext().getExternalFilesDir(
                Environment.DIRECTORY_DOWNLOADS);
            if (dir == null || !dir.isDirectory()) return;
            File[] olds = dir.listFiles((d, name) ->
                name.startsWith("ershijin-") && name.endsWith(".apk"));
            if (olds == null) return;
            for (File f : olds) {
                try { if (f.exists()) f.delete(); } catch (Exception ignored) { }
            }
        } catch (Exception ignored) { }
    }

    @PluginMethod
    public void cleanOldApks(PluginCall call) {
        cleanOldApks();
        call.resolve(new JSObject().put("ok", true));
    }

    @PluginMethod
    public void getStatus(PluginCall call) {
        long id = call.getLong("id", -1L);
        JSObject result = new JSObject();
        result.put("id", id);
        if (id < 0) {
            result.put("status", "none");
            call.resolve(result);
            return;
        }
        Cursor cursor = null;
        try {
            cursor = manager().query(new DownloadManager.Query().setFilterById(id));
            if (cursor == null || !cursor.moveToFirst()) {
                result.put("status", "none");
                call.resolve(result);
                return;
            }
            int status = cursor.getInt(
                cursor.getColumnIndexOrThrow(DownloadManager.COLUMN_STATUS));
            long downloaded = cursor.getLong(cursor.getColumnIndexOrThrow(
                DownloadManager.COLUMN_BYTES_DOWNLOADED_SO_FAR));
            long total = cursor.getLong(cursor.getColumnIndexOrThrow(
                DownloadManager.COLUMN_TOTAL_SIZE_BYTES));
            int reason = cursor.getInt(
                cursor.getColumnIndexOrThrow(DownloadManager.COLUMN_REASON));
            String name;
            switch (status) {
                case DownloadManager.STATUS_PENDING: name = "pending"; break;
                case DownloadManager.STATUS_RUNNING: name = "running"; break;
                case DownloadManager.STATUS_PAUSED: name = "paused"; break;
                case DownloadManager.STATUS_SUCCESSFUL: name = "success"; break;
                case DownloadManager.STATUS_FAILED: name = "failed"; break;
                default: name = "none"; break;
            }
            result.put("status", name);
            result.put("downloaded", downloaded);
            result.put("total", total);
            result.put("reason", reason);
            call.resolve(result);
        } catch (Exception e) {
            result.put("status", "none");
            call.resolve(result);
        } finally {
            if (cursor != null) cursor.close();
        }
    }

    @PluginMethod
    public void cancelDownload(PluginCall call) {
        long id = call.getLong("id", -1L);
        if (id >= 0) {
            try {
                manager().remove(id);
            } catch (Exception ignored) {
                // 已不存在
            }
        }
        call.resolve(new JSObject().put("ok", true));
    }

    @PluginMethod
    public void install(PluginCall call) {
        long id = call.getLong("id", -1L);
        Context context = getContext();
        // Android 8+ 未知来源安装要用户给本 App 授权，没给先跳系统设置页
        if (Build.VERSION.SDK_INT >= 26
                && !context.getPackageManager().canRequestPackageInstalls()) {
            try {
                Intent settings = new Intent(
                    Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
                    Uri.parse("package:" + context.getPackageName()));
                settings.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                context.startActivity(settings);
                call.resolve(new JSObject().put("needsPermission", true));
            } catch (Exception e) {
                call.reject("cannot open install settings");
            }
            return;
        }
        Uri uri = id >= 0 ? manager().getUriForDownloadedFile(id) : null;
        if (uri == null) {
            call.reject("downloaded file not found");
            return;
        }
        try {
            Intent intent = new Intent(Intent.ACTION_VIEW);
            intent.setDataAndType(uri, "application/vnd.android.package-archive");
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK
                | Intent.FLAG_GRANT_READ_URI_PERMISSION);
            context.startActivity(intent);
            call.resolve(new JSObject().put("needsPermission", false));
        } catch (Exception e) {
            call.reject("cannot start installer: " + e.getMessage());
        }
    }
}
