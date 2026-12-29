package com.hajiling.fitness;

import android.app.DownloadManager;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.content.SharedPreferences;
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
import java.io.FileInputStream;
import java.io.InputStream;
import java.net.URI;
import java.security.MessageDigest;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;

/**
 * 应用内更新下载：系统 DownloadManager 后台下载 APK（关弹层/切后台都继续，
 * 通知栏自带进度），JS 轮询 getStatus 显示应用内进度，下载完成广播发
 * downloadComplete 事件，JS 再调 install 拉起系统安装器。不跳浏览器。
 *
 * 安全口径（与 src/core/update.ts 对齐，原生侧复检不信任 JS 传参）：
 * - 下载 URL 只放行本仓库 GitHub / jsDelivr 地址（域名+路径前缀白名单）；
 * - 清单给了 sha256 时 startDownload 登记期望哈希，install 拉安装器前
 *   流式计算文件 SHA256 比对，不一致拒绝安装并删掉坏包防循环重试；
 *   没给 sha256（旧清单）跳过校验，不挡更新。
 * - 清理旧 APK 时绝不删活动下载（pending/running/paused）的目标文件，
 *   下载登记表（id→文件名/期望哈希）存 SharedPreferences，进程被杀后
 *   清理仍知道哪些文件在用。
 */
@CapacitorPlugin(name = "UpdateDownload")
public class UpdateDownloadPlugin extends Plugin {

    private static final String REGISTRY_PREFS = "update_download_registry";
    // 域名 → 允许的路径前缀，与 update.ts UPDATE_URL_HOSTS 一致
    private static final Map<String, String> ALLOWED_HOSTS = new HashMap<>();
    static {
        ALLOWED_HOSTS.put("github.com",
            "/Icarus-c/hajiling-fitness/releases/download/");
        ALLOWED_HOSTS.put("raw.githubusercontent.com",
            "/Icarus-c/hajiling-fitness/");
        ALLOWED_HOSTS.put("cdn.jsdelivr.net",
            "/gh/Icarus-c/hajiling-fitness@");
    }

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

    private SharedPreferences registry() {
        return getContext().getSharedPreferences(REGISTRY_PREFS, Context.MODE_PRIVATE);
    }

    /** URL 白名单复检：https + 域名/路径前缀 + 无账号密码/非标端口。 */
    static boolean isAllowedUpdateUrl(String raw) {
        if (raw == null) return false;
        try {
            URI uri = new URI(raw.trim());
            if (!"https".equals(uri.getScheme())) return false;
            if (uri.getUserInfo() != null || uri.getPort() != -1) return false;
            String prefix = ALLOWED_HOSTS.get(uri.getHost());
            return prefix != null && uri.getPath() != null
                && uri.getPath().startsWith(prefix);
        } catch (Exception e) {
            return false;
        }
    }

    /** 归一化 sha256：没给返回 null；给了但格式坏返回空串（调用处拒绝）。 */
    static String normalizeSha256(String raw) {
        if (raw == null || raw.trim().isEmpty()) return null;
        String hex = raw.trim().toLowerCase();
        if (hex.startsWith("sha256:")) hex = hex.substring("sha256:".length());
        return hex.matches("[0-9a-f]{64}") ? hex : "";
    }

    private void registerDownload(long id, String fileName, String sha256) {
        SharedPreferences.Editor editor = registry().edit()
            .putString("file_" + id, fileName);
        if (sha256 != null) editor.putString("sha_" + id, sha256);
        editor.apply();
    }

    private void unregisterDownload(long id) {
        registry().edit()
            .remove("file_" + id)
            .remove("sha_" + id)
            .remove("verified_" + id)
            .apply();
    }

    private static class DownloadInfo {
        long id;
        int status;
        long downloaded;
        long total;
        int reason;
        long lastModified;
        String localName;
        String url;

        boolean isActive() {
            return status == DownloadManager.STATUS_PENDING
                || status == DownloadManager.STATUS_RUNNING
                || status == DownloadManager.STATUS_PAUSED;
        }
    }

    private DownloadInfo readRow(Cursor cursor) {
        DownloadInfo info = new DownloadInfo();
        info.id = cursor.getLong(
            cursor.getColumnIndexOrThrow(DownloadManager.COLUMN_ID));
        info.status = cursor.getInt(
            cursor.getColumnIndexOrThrow(DownloadManager.COLUMN_STATUS));
        info.downloaded = cursor.getLong(cursor.getColumnIndexOrThrow(
            DownloadManager.COLUMN_BYTES_DOWNLOADED_SO_FAR));
        info.total = cursor.getLong(cursor.getColumnIndexOrThrow(
            DownloadManager.COLUMN_TOTAL_SIZE_BYTES));
        info.reason = cursor.getInt(
            cursor.getColumnIndexOrThrow(DownloadManager.COLUMN_REASON));
        int modifiedIdx = cursor.getColumnIndex(
            DownloadManager.COLUMN_LAST_MODIFIED_TIMESTAMP);
        info.lastModified = modifiedIdx >= 0 ? cursor.getLong(modifiedIdx) : 0;
        int uriIdx = cursor.getColumnIndex(DownloadManager.COLUMN_URI);
        info.url = uriIdx >= 0 ? cursor.getString(uriIdx) : null;
        int localIdx = cursor.getColumnIndex(DownloadManager.COLUMN_LOCAL_FILENAME);
        String localPath = localIdx >= 0 ? cursor.getString(localIdx) : null;
        if (localPath != null && !localPath.isEmpty()) {
            info.localName = new File(localPath).getName();
        }
        return info;
    }

    private List<DownloadInfo> queryAllDownloads() {
        List<DownloadInfo> out = new ArrayList<>();
        Cursor cursor = null;
        try {
            cursor = manager().query(new DownloadManager.Query());
            if (cursor != null) {
                while (cursor.moveToNext()) out.add(readRow(cursor));
            }
        } catch (Exception ignored) {
            // 查不到就当没有活动下载，清理走保守的登记表保护
        } finally {
            if (cursor != null) cursor.close();
        }
        return out;
    }

    private DownloadInfo queryDownload(long id) {
        Cursor cursor = null;
        try {
            cursor = manager().query(new DownloadManager.Query().setFilterById(id));
            if (cursor != null && cursor.moveToFirst()) return readRow(cursor);
        } catch (Exception ignored) {
            // 查不到返回 null，调用处按 none 处理
        } finally {
            if (cursor != null) cursor.close();
        }
        return null;
    }

    /** 按登记表文件名找已有下载（同名目标只应有一个）。 */
    private DownloadInfo findByFileName(String fileName, List<DownloadInfo> all) {
        for (DownloadInfo info : all) {
            String registered = registry().getString("file_" + info.id, null);
            if (fileName.equals(registered) || fileName.equals(info.localName)) {
                return info;
            }
        }
        return null;
    }

    @PluginMethod
    public void startDownload(PluginCall call) {
        String url = call.getString("url", "");
        String fileName = call.getString("fileName", "ershijin-update.apk");
        if (!isAllowedUpdateUrl(url)) {
            call.reject("update url not allowed");
            return;
        }
        String expectedSha = normalizeSha256(call.getString("sha256"));
        if (expectedSha != null && expectedSha.isEmpty()) {
            call.reject("invalid sha256");
            return;
        }
        if (fileName == null || fileName.isEmpty()) fileName = "ershijin-update.apk";
        // 文件名只留安全字符，防路径穿越
        fileName = fileName.replaceAll("[^A-Za-z0-9._-]", "_");
        if (!fileName.endsWith(".apk")) fileName += ".apk";

        // 同名已有下载：活动且同 URL/哈希直接复用 id，不重复入队；
        // 其余（换源、已完成要重下、已失败）先移除再下，免得文件打架。
        List<DownloadInfo> all = queryAllDownloads();
        DownloadInfo existing = findByFileName(fileName, all);
        if (existing != null) {
            String registeredSha = registry().getString("sha_" + existing.id, null);
            boolean sameTarget = url.trim().equals(existing.url)
                && (expectedSha == null || expectedSha.equals(registeredSha));
            if (existing.isActive() && sameTarget) {
                if (expectedSha != null) {
                    registerDownload(existing.id, fileName, expectedSha);
                }
                call.resolve(new JSObject().put("id", existing.id));
                return;
            }
            try { manager().remove(existing.id); } catch (Exception ignored) { }
            unregisterDownload(existing.id);
        }

        // 入队前清旧残留，但不删其他活动下载的文件；本次目标同名孤儿删掉，
        // 免得 DownloadManager 改名/覆盖异常。
        cleanOldApksInternal(false, fileName);
        try {
            DownloadManager.Request request = new DownloadManager.Request(Uri.parse(url.trim()));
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
            registerDownload(id, fileName, expectedSha);
            call.resolve(new JSObject().put("id", id));
        } catch (Exception e) {
            call.reject("enqueue failed: " + e.getMessage());
        }
    }

    /**
     * 删除外部 files/Download 下 ershijin-*.apk 残留（尽力而为），
     * 但绝不删活动下载（pending/running/paused）的目标文件：
     * 保护名单 = 活动下载的本地文件名 + 登记表文件名（pending 时
     * 本地文件名可能还没生成，靠登记表兜底）。
     * protectLatestSuccess 时连最新一个已完成包一起保护（独立清理入口
     * 不删正等安装的包）；startDownload 清理时旧完成包已被新版取代，可删。
     */
    private void cleanOldApksInternal(boolean protectLatestSuccess, String forceDeleteName) {
        try {
            List<DownloadInfo> all = queryAllDownloads();
            Set<String> protectedNames = new HashSet<>();
            Set<Long> liveIds = new HashSet<>();
            DownloadInfo latestSuccess = null;
            for (DownloadInfo info : all) {
                liveIds.add(info.id);
                if (info.isActive()) {
                    if (info.localName != null) protectedNames.add(info.localName);
                    String registered = registry().getString("file_" + info.id, null);
                    if (registered != null) protectedNames.add(registered);
                } else if (info.status == DownloadManager.STATUS_SUCCESSFUL
                        && (latestSuccess == null
                            || info.lastModified > latestSuccess.lastModified)) {
                    latestSuccess = info;
                }
            }
            if (protectLatestSuccess && latestSuccess != null) {
                if (latestSuccess.localName != null) {
                    protectedNames.add(latestSuccess.localName);
                }
                String registered =
                    registry().getString("file_" + latestSuccess.id, null);
                if (registered != null) protectedNames.add(registered);
            }
            if (forceDeleteName != null) protectedNames.remove(forceDeleteName);
            // 登记表里已不存在/已失败的下载清掉登记，文件按残留处理
            for (String key : new ArrayList<>(registry().getAll().keySet())) {
                if (!key.startsWith("file_")) continue;
                try {
                    long id = Long.parseLong(key.substring("file_".length()));
                    if (!liveIds.contains(id)) unregisterDownload(id);
                } catch (NumberFormatException ignored) { }
            }
            File dir = getContext().getExternalFilesDir(
                Environment.DIRECTORY_DOWNLOADS);
            if (dir == null || !dir.isDirectory()) return;
            File[] olds = dir.listFiles((d, name) ->
                name.startsWith("ershijin-") && name.endsWith(".apk"));
            if (olds == null) return;
            for (File f : olds) {
                if (protectedNames.contains(f.getName())) continue;
                try { if (f.exists()) f.delete(); } catch (Exception ignored) { }
            }
        } catch (Exception ignored) { }
    }

    @PluginMethod
    public void cleanOldApks(PluginCall call) {
        cleanOldApksInternal(true, null);
        call.resolve(new JSObject().put("ok", true));
    }

    @PluginMethod
    public void getStatus(PluginCall call) {
        long id = call.getLong("id", -1L);
        JSObject result = new JSObject();
        result.put("id", id);
        // 轮询只报登记状态，不在这里算哈希（600ms 一轮算全文件太费）；
        // 真正校验在 install 前，verified 是上次校验通过的缓存标记。
        String expectedSha = id >= 0
            ? registry().getString("sha_" + id, null) : null;
        result.put("sha256Expected", expectedSha != null);
        result.put("sha256Verified", expectedSha != null
            && expectedSha.equals(registry().getString("verified_" + id, null)));
        if (id < 0) {
            result.put("status", "none");
            call.resolve(result);
            return;
        }
        DownloadInfo info = queryDownload(id);
        if (info == null) {
            result.put("status", "none");
            call.resolve(result);
            return;
        }
        String name;
        switch (info.status) {
            case DownloadManager.STATUS_PENDING: name = "pending"; break;
            case DownloadManager.STATUS_RUNNING: name = "running"; break;
            case DownloadManager.STATUS_PAUSED: name = "paused"; break;
            case DownloadManager.STATUS_SUCCESSFUL: name = "success"; break;
            case DownloadManager.STATUS_FAILED: name = "failed"; break;
            default: name = "none"; break;
        }
        result.put("status", name);
        result.put("downloaded", info.downloaded);
        result.put("total", info.total);
        result.put("reason", info.reason);
        call.resolve(result);
    }

    /** 流式计算已下载文件的 SHA256（小写 hex），读不到返回 null。 */
    private String computeSha256(long id) {
        InputStream in = null;
        try {
            Uri uri = manager().getUriForDownloadedFile(id);
            if (uri != null) {
                try {
                    in = getContext().getContentResolver().openInputStream(uri);
                } catch (Exception ignored) {
                    in = null; // 下面回退本地文件路径
                }
            }
            if (in == null) {
                DownloadInfo info = queryDownload(id);
                String fileName = info != null && info.localName != null
                    ? info.localName
                    : registry().getString("file_" + id, null);
                File dir = getContext().getExternalFilesDir(
                    Environment.DIRECTORY_DOWNLOADS);
                if (fileName == null || dir == null) return null;
                in = new FileInputStream(new File(dir, fileName));
            }
            MessageDigest digest = MessageDigest.getInstance("SHA-256");
            byte[] buffer = new byte[64 * 1024];
            int read;
            while ((read = in.read(buffer)) != -1) {
                digest.update(buffer, 0, read);
            }
            StringBuilder hex = new StringBuilder();
            for (byte b : digest.digest()) {
                hex.append(String.format("%02x", b));
            }
            return hex.toString();
        } catch (Exception e) {
            return null;
        } finally {
            if (in != null) {
                try { in.close(); } catch (Exception ignored) { }
            }
        }
    }

    /**
     * 显式校验已下载包：期望哈希取入参或登记表。
     * 回 {sha256: 实际哈希, verified: 是否与期望一致, sha256Expected}。
     */
    @PluginMethod
    public void verifyDownload(PluginCall call) {
        long id = call.getLong("id", -1L);
        String expectedSha = normalizeSha256(call.getString("sha256"));
        if (expectedSha != null && expectedSha.isEmpty()) {
            call.reject("invalid sha256");
            return;
        }
        if (expectedSha == null && id >= 0) {
            expectedSha = registry().getString("sha_" + id, null);
        }
        String actual = id >= 0 ? computeSha256(id) : null;
        if (actual == null) {
            call.reject("downloaded file not found");
            return;
        }
        boolean verified = expectedSha != null && expectedSha.equals(actual);
        if (verified) {
            registry().edit().putString("verified_" + id, actual).apply();
        }
        call.resolve(new JSObject()
            .put("id", id)
            .put("sha256", actual)
            .put("sha256Expected", expectedSha != null)
            .put("verified", verified));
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
            unregisterDownload(id);
        }
        call.resolve(new JSObject().put("ok", true));
    }

    @PluginMethod
    public void install(PluginCall call) {
        long id = call.getLong("id", -1L);
        Context context = getContext();
        // 有期望哈希先校验再拉安装器（也先于未知来源授权跳转）：
        // 入参哈希与登记哈希都给且不一致，说明清单/登记对不上，直接拒绝。
        String passedSha = normalizeSha256(call.getString("sha256"));
        if (passedSha != null && passedSha.isEmpty()) {
            call.reject("invalid sha256");
            return;
        }
        String registeredSha = id >= 0
            ? registry().getString("sha_" + id, null) : null;
        if (passedSha != null && registeredSha != null
                && !passedSha.equals(registeredSha)) {
            call.reject("sha256 mismatch: manifest changed, download again");
            return;
        }
        String expectedSha = passedSha != null ? passedSha : registeredSha;
        if (expectedSha != null) {
            String actual = id >= 0 ? computeSha256(id) : null;
            if (!expectedSha.equals(actual)) {
                // 坏包删掉防反复点安装循环，JS 轮询到 none 后回到可下载态
                if (id >= 0) {
                    try { manager().remove(id); } catch (Exception ignored) { }
                    unregisterDownload(id);
                }
                call.reject("sha256 mismatch: package corrupted, download again");
                return;
            }
            registry().edit().putString("verified_" + id, actual).apply();
        }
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
