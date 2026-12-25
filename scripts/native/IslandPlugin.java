package com.hajiling.fitness;

import android.Manifest;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.graphics.drawable.Icon;
import android.os.Build;
import android.os.Bundle;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.PermissionState;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;

import org.json.JSONArray;
import org.json.JSONObject;

/**
 * 小米灵动岛 / HyperOS 焦点通知 + Android 16 Live Update 双保险插件。
 *
 * 小米路径：ongoing 常驻通知 extras 塞 miui.focus.param（param_v2，
 * protocol=3，字段按 HyperIsland-ToolKit 的 ParamV2/ParamIsland/
 * BigIslandArea/SmallIslandArea 模型补全：islandPriority 必填=2、
 * islandTimeout/expandedTime/highlightColor、小岛左右区、大岛左右区、
 * ticker/aodTitle、baseInfo）+ miui.focus.pics 图标 Bundle（键前缀
 * miui.focus.pic_）。顶层镜像 title/content/scene 兼容早期 HyperOS。
 * 原生路径：POST_PROMOTED_NOTIFICATIONS + android.requestPromotedOngoing
 * extra + API36 反射 ProgressStyle/setShortCriticalText，Android 16
 * QPR1+ 可晋升 Live Update 状态栏胶囊。任一路径不被系统认可时退化为
 * 普通常驻通知，不影响训练。正式上岛仍可能受小米场景白名单限制，
 * 是否真上岛只能真机验证。
 */
@CapacitorPlugin(name = "Island", permissions = {
    @Permission(strings = { Manifest.permission.POST_NOTIFICATIONS }, alias = "notifications")
})
public class IslandPlugin extends Plugin {
    // v2：旧渠道 IMPORTANCE_LOW 已在设备上创建无法程序升级，换新 id 用 DEFAULT
    private static final String CHANNEL_ID = "training_island_v2";
    private static final int NOTIFICATION_ID = 2001;

    /** 供 IslandActionReceiver 回调发 JS 事件；进程被杀时为 null，只落盘队列。 */
    static IslandPlugin instance;
    private int actionCounter = 0;

    /** 插件加载即建渠道：系统设置通知类别里能看到「训练进行中」，便于诊断。 */
    @Override
    public void load() {
        instance = this;
        createChannel();
    }

    /** 通知按钮被点（进程活着时）：通知 JS 去消费落盘队列。 */
    public void emitAction(String id, String kind) {
        try {
            notifyListeners("islandAction",
                new JSObject().put("id", id).put("kind", kind));
        } catch (Exception ignored) { /* JS 未监听时靠回前台 drain 兜底 */ }
    }

    /** JS 取走点击动作队列（取走即清空，JS 侧再按 id 去重防重复执行）。 */
    @PluginMethod
    public void consumeActions(PluginCall call) {
        try {
            JSONArray queue = IslandActionReceiver.drainQueue(getContext());
            call.resolve(new JSObject().put("actions", queue));
        } catch (Exception e) {
            call.reject("读动作队列失败: " + e, e);
        }
    }

    private void createChannel() {
        if (Build.VERSION.SDK_INT < 26) return;
        NotificationManager nm = (NotificationManager)
            getContext().getSystemService(Context.NOTIFICATION_SERVICE);
        if (nm == null) return;
        NotificationChannel channel = new NotificationChannel(
            CHANNEL_ID, "训练进行中", NotificationManager.IMPORTANCE_DEFAULT);
        channel.setDescription("训练进度与组间休息倒计时（灵动岛/焦点通知）");
        channel.setShowBadge(false);
        channel.setSound(null, null);
        channel.enableVibration(false);
        nm.createNotificationChannel(channel);
    }

    @PluginMethod
    public void show(PluginCall call) { post(call); }

    @PluginMethod
    public void update(PluginCall call) { post(call); }

    @PluginMethod
    public void hide(PluginCall call) {
        try {
            NotificationManager nm = (NotificationManager)
                getContext().getSystemService(Context.NOTIFICATION_SERVICE);
            if (nm != null) nm.cancel(NOTIFICATION_ID);
            call.resolve();
        } catch (Exception e) {
            call.reject("撤通知失败: " + e, e);
        }
    }

    private void post(PluginCall call) {
        // 权限未授：走 Capacitor 权限流程请求，授权回调里补发，不再请求完就丢弃
        if (Build.VERSION.SDK_INT >= 33
                && getPermissionState("notifications") != PermissionState.GRANTED) {
            requestPermissionForAlias("notifications", call, "notificationPermissionCallback");
            return;
        }
        doPost(call);
    }

    @PermissionCallback
    private void notificationPermissionCallback(PluginCall call) {
        if (getPermissionState("notifications") == PermissionState.GRANTED) {
            doPost(call);
        } else {
            call.reject("通知权限未授予，去系统设置里给二十斤开通知");
        }
    }

    private void doPost(PluginCall call) {
        try {
            Context ctx = getContext();
            String title = call.getString("title", "训练进行中");
            String text = call.getString("text", "");
            String subText = call.getString("subText", "");
            // 分区文案（JS 新字段，缺失时回退旧三行）
            String smallText = call.getString("smallText", text);
            String bigLeftTitle = call.getString("bigLeftTitle", title);
            String bigLeftContent = call.getString("bigLeftContent", subText);
            String bigRightTitle = call.getString("bigRightTitle", text);
            String bigRightContent = call.getString("bigRightContent", "");
            int progress = call.getInt("progress", -1);
            String actionMode = call.getString("actionMode", "none");
            long workoutStartedAt = call.getLong("workoutStartedAt", 0L);

            NotificationManager nm = (NotificationManager)
                ctx.getSystemService(Context.NOTIFICATION_SERVICE);
            if (nm == null) { call.reject("系统通知服务不可用"); return; }
            createChannel();

            // 按状态切企鹅姿势：热身跑步机、休息坐地、训练举杠铃，
            // 其余（测试通知等）用默认头肩图
            String iconState = call.getString("iconState", "");
            String iconName = "warmup".equals(iconState) ? "island_icon_warmup"
                : "rest".equals(iconState) ? "island_icon_rest"
                : "train".equals(iconState) ? "island_icon_train"
                : ("rest".equals(actionMode) || "restPaused".equals(actionMode))
                    ? "island_icon_rest"
                    : ("workout".equals(actionMode) || "next".equals(actionMode))
                        ? "island_icon_train" : "island_icon";
            int iconRes = ctx.getResources().getIdentifier(
                iconName, "drawable", ctx.getPackageName());
            if (iconRes == 0) iconRes = ctx.getResources().getIdentifier(
                "island_icon", "drawable", ctx.getPackageName());
            if (iconRes == 0) iconRes = ctx.getResources().getIdentifier(
                "ic_launcher", "mipmap", ctx.getPackageName());
            if (iconRes == 0) iconRes = android.R.drawable.ic_dialog_info;

            Intent launch = ctx.getPackageManager()
                .getLaunchIntentForPackage(ctx.getPackageName());
            PendingIntent contentIntent = null;
            if (launch != null) {
                launch.addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP);
                contentIntent = PendingIntent.getActivity(ctx, 0, launch,
                    PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
            }

            Notification.Builder builder = Build.VERSION.SDK_INT >= 26
                ? new Notification.Builder(ctx, CHANNEL_ID)
                : new Notification.Builder(ctx);
            builder.setContentTitle(title)
                .setContentText(text)
                .setSubText(subText)
                .setTicker(smallText)
                .setSmallIcon(iconRes)
                // 朱砂强调色：进度/按钮/图标底色跟随，文字对比度交系统
                .setColor(0xFFD9481F)
                .setOngoing(true)
                .setOnlyAlertOnce(true)
                .setShowWhen(false)
                .setVisibility(Notification.VISIBILITY_PUBLIC)
                .setCategory(Notification.CATEGORY_WORKOUT);
            if (contentIntent != null) builder.setContentIntent(contentIntent);

            // Android 16 Live Update：晋升请求 extra（36.1 setter 的等价写法）
            Bundle extras = new Bundle();
            extras.putBoolean("android.requestPromotedOngoing", true);
            if (Build.VERSION.SDK_INT >= 36) {
                applyLiveUpdateStyle(builder, smallText, progress);
            } else if (progress >= 0) {
                builder.setProgress(100, Math.min(progress, 100), false);
            }

            // 操作按钮（对齐 openGym 参考展开态）：训练中「记录本组」
            // 「下一个动作」，当前动作打完只「下一个动作」，休息中
            // 「暂停」「+15S」「跳过」，暂停后「继续」「+15S」「跳过」。
            // 标准 Notification.Action 与小米 miui.focus.action_* 双写；
            // 动作 id 发通知时生成，同一条通知连点 id 相同，JS 去重防连打。
            JSONArray focusActions = new JSONArray();
            String actionId = System.currentTimeMillis() + "-" + (++actionCounter);
            if ("workout".equals(actionMode) || "next".equals(actionMode)) {
                int slot = 1;
                if ("workout".equals(actionMode)) {
                    PendingIntent record = actionPendingIntent(ctx, "completeSet",
                        actionId + "-record", workoutStartedAt, 2002);
                    builder.addAction(new Notification.Action.Builder(
                        Icon.createWithResource(ctx, android.R.drawable.ic_menu_add),
                        "记录本组", record).build());
                    extras.putParcelable("miui.focus.action_" + slot, record);
                    focusActions.put(focusAction("miui.focus.action_" + slot, "记录本组"));
                    slot++;
                }
                PendingIntent next = actionPendingIntent(ctx, "nextExercise",
                    actionId + "-next", workoutStartedAt, 2005);
                builder.addAction(new Notification.Action.Builder(
                    Icon.createWithResource(ctx, android.R.drawable.ic_media_next),
                    "下一个动作", next).build());
                extras.putParcelable("miui.focus.action_" + slot, next);
                focusActions.put(focusAction("miui.focus.action_" + slot, "下一个动作"));
            } else if ("rest".equals(actionMode) || "restPaused".equals(actionMode)) {
                boolean paused = "restPaused".equals(actionMode);
                PendingIntent pause = actionPendingIntent(ctx,
                    paused ? "resumeTimer" : "pauseTimer",
                    actionId + "-pause", workoutStartedAt, 2006);
                PendingIntent plus = actionPendingIntent(ctx, "plus15",
                    actionId + "-plus", workoutStartedAt, 2004);
                PendingIntent skip = actionPendingIntent(ctx, "skipRest",
                    actionId + "-skip", workoutStartedAt, 2003);
                String pauseLabel = paused ? "继续" : "暂停";
                builder.addAction(new Notification.Action.Builder(
                    Icon.createWithResource(ctx, paused
                        ? android.R.drawable.ic_media_play
                        : android.R.drawable.ic_media_pause),
                    pauseLabel, pause).build());
                builder.addAction(new Notification.Action.Builder(
                    Icon.createWithResource(ctx, android.R.drawable.ic_menu_recent_history),
                    "+15S", plus).build());
                builder.addAction(new Notification.Action.Builder(
                    Icon.createWithResource(ctx, android.R.drawable.ic_media_next),
                    "跳过", skip).build());
                extras.putParcelable("miui.focus.action_1", pause);
                extras.putParcelable("miui.focus.action_2", plus);
                extras.putParcelable("miui.focus.action_3", skip);
                focusActions.put(focusAction("miui.focus.action_1", pauseLabel));
                focusActions.put(focusAction("miui.focus.action_2", "+15S"));
                focusActions.put(focusAction("miui.focus.action_3", "跳过"));
            }

            Bundle pics = new Bundle();
            Icon icon = Icon.createWithResource(ctx, iconRes);
            pics.putParcelable("miui.focus.pic_ticker", icon);
            pics.putParcelable("miui.focus.pic_aod", icon);
            pics.putParcelable("miui.focus.pic_imageText", icon);
            pics.putParcelable("miui.focus.pic_small", icon);
            extras.putBundle("miui.focus.pics", pics);
            builder.addExtras(extras);

            Notification notification = builder.build();
            notification.extras.putString("miui.focus.param",
                buildFocusParam(title, text, subText, smallText,
                    bigLeftTitle, bigLeftContent, bigRightTitle, bigRightContent,
                    focusActions));
            nm.notify(NOTIFICATION_ID, notification);
            call.resolve(new JSObject()
                .put("shown", true)
                .put("notificationsEnabled", nm.areNotificationsEnabled()));
        } catch (Exception e) {
            call.reject("发通知失败: " + e, e);
        }
    }

    /** 按钮 PendingIntent：显式广播给 IslandActionReceiver 落盘队列。 */
    private PendingIntent actionPendingIntent(Context ctx, String kind,
            String actionId, long workoutStartedAt, int requestCode) {
        Intent intent = new Intent(ctx, IslandActionReceiver.class);
        intent.setAction(IslandActionReceiver.ACTION);
        intent.putExtra("kind", kind);
        intent.putExtra("id", actionId);
        intent.putExtra("workoutStartedAt", workoutStartedAt);
        return PendingIntent.getBroadcast(ctx, requestCode, intent,
            PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    }

    private JSONObject focusAction(String key, String title) throws Exception {
        return new JSONObject().put("action", key).put("title", title);
    }

    /** API36+ ProgressStyle + 短临界文本（反射，低版本不触碰）。 */
    private void applyLiveUpdateStyle(Notification.Builder builder, String text, int progress) {
        try {
            builder.getClass()
                .getMethod("setShortCriticalText", CharSequence.class)
                .invoke(builder, text);
            if (progress >= 0) {
                Class<?> styleCls = Class.forName("android.app.Notification$ProgressStyle");
                Object style = styleCls.getDeclaredConstructor().newInstance();
                styleCls.getMethod("setProgress", int.class)
                    .invoke(style, Math.min(progress, 100));
                builder.setStyle((Notification.Style) style);
            }
        } catch (Exception ignored) {
            if (progress >= 0) builder.setProgress(100, Math.min(progress, 100), false);
        }
    }

    private JSONObject textInfo(String title, String content, boolean highlight)
            throws Exception {
        // 双写字段名兼容：ToolKit 模型 showHighlightColor，
        // 小米官方示例 useHighLight + frontTitle
        return new JSONObject()
            .put("frontTitle", "")
            .put("title", title)
            .put("content", content)
            .put("showHighlightColor", highlight)
            .put("useHighLight", highlight)
            .put("narrowFont", false);
    }

    private JSONObject picInfo(String picKey) throws Exception {
        return new JSONObject().put("type", 1).put("pic", picKey);
    }

    /** param_v2（protocol=3，HyperIsland-ToolKit 模型字段）。 */
    private String buildFocusParam(String title, String text, String subText,
            String smallText, String bigLeftTitle, String bigLeftContent,
            String bigRightTitle, String bigRightContent,
            JSONArray focusActions) {
        try {
            // 大岛展开：左区动作名大字+组次，右区朱砂高亮大字
            // （已打卡 x/y 或休息倒计时 mm:ss）
            JSONObject bigLeft = new JSONObject()
                .put("type", 1)
                .put("picInfo", picInfo("miui.focus.pic_imageText"))
                .put("textInfo", textInfo(bigLeftTitle, bigLeftContent, false));
            JSONObject bigRight = new JSONObject()
                .put("type", 2)
                .put("textInfo", textInfo(bigRightTitle, bigRightContent, true));
            JSONObject bigIsland = new JSONObject()
                .put("imageTextInfoLeft", bigLeft)
                .put("imageTextInfoRight", bigRight);
            // 小岛摘要：左图标，右短状态高亮（mm:ss / 第N组）
            JSONObject smallLeft = new JSONObject()
                .put("type", 1)
                .put("picInfo", picInfo("miui.focus.pic_small"))
                .put("textInfo", textInfo("", "", false));
            JSONObject smallRight = new JSONObject()
                .put("type", 2)
                .put("textInfo", textInfo(smallText, "", true));
            JSONObject smallIsland = new JSONObject()
                .put("imageTextInfoLeft", smallLeft)
                .put("imageTextInfoRight", smallRight)
                .put("picInfo", picInfo("miui.focus.pic_small"));
            JSONObject paramIsland = new JSONObject()
                .put("islandProperty", 1)
                .put("islandPriority", 2)
                .put("islandTimeout", 3600000)
                .put("islandOrder", false)
                .put("dismissIsland", false)
                .put("maxSize", false)
                .put("needCloseAnimation", true)
                .put("expandedTime", 5000)
                .put("highlightColor", "#D9481F")
                .put("bigIslandArea", bigIsland)
                .put("smallIslandArea", smallIsland);
            // 展开卡显式深底白字（柔光玻璃材质下系统不反色，
            // 标准渲染与只补 *Dark 两轮真机均黑底黑字）：
            // BgInfo{type:1 全卡,colorBg} 是 ToolKit 文档的背景
            // 字段；baseInfo 颜色浅/深两套全设白字系——系统在
            // 浅色模式取浅色版渲染恒深底展开卡，浅色版必须白。
            // 代价：通知栏卡片也变深底白字，与展开卡一致可接受。
            // 别名字段 bgColor/backgroundColor/colorBgDark 全写
            // 兼容不同 HyperOS 版本字段名。
            JSONObject bgInfo = new JSONObject()
                .put("type", 1)
                .put("colorBg", "#1E1B16")
                .put("colorBgDark", "#1E1B16")
                .put("bgColor", "#1E1B16")
                .put("bgColorDark", "#1E1B16")
                .put("backgroundColor", "#1E1B16")
                .put("colorBackground", "#1E1B16");
            JSONObject baseInfo = new JSONObject()
                .put("type", 1)
                .put("title", title)
                .put("subTitle", subText)
                .put("content", text)
                .put("subContent", "")
                .put("picFunction", "miui.focus.pic_imageText")
                .put("colorTitle", "#FFFFFF")
                .put("colorTitleDark", "#FFFFFF")
                .put("colorSubTitle", "#CFC6B8")
                .put("colorSubTitleDark", "#CFC6B8")
                .put("colorContent", "#FFFFFF")
                .put("colorContentDark", "#FFFFFF")
                .put("colorSubContent", "#CFC6B8")
                .put("colorSubContentDark", "#CFC6B8")
                .put("colorBg", "#1E1B16")
                .put("colorBgDark", "#1E1B16")
                .put("bgColor", "#1E1B16")
                .put("backgroundColor", "#1E1B16");
            JSONObject hintInfo = new JSONObject()
                .put("type", 1)
                .put("title", smallText)
                .put("content", text)
                .put("colorTitle", "#FFFFFF")
                .put("colorTitleDark", "#FFFFFF")
                .put("colorContent", "#CFC6B8")
                .put("colorContentDark", "#CFC6B8")
                .put("colorBg", "#1E1B16")
                .put("bgColor", "#1E1B16");
            JSONObject paramV2 = new JSONObject()
                .put("baseInfo", baseInfo)
                .put("hintInfo", hintInfo)
                .put("bgInfo", bgInfo)
                .put("protocol", 3)
                .put("business", "workout")
                .put("enableFloat", true)
                .put("islandFirstFloat", true)
                .put("updatable", true)
                .put("reopen", "reopen")
                .put("timeout", 720)
                .put("ticker", smallText)
                .put("tickerPic", "miui.focus.pic_ticker")
                .put("aodTitle", bigLeftTitle + " " + smallText)
                .put("aodPic", "miui.focus.pic_aod")
                .put("param_island", paramIsland)
                .put("actions", focusActions);
            return new JSONObject()
                .put("param_v2", paramV2)
                .put("title", title)
                .put("content", text)
                .put("scene", "workout")
                .toString();
        } catch (Exception e) {
            return "{}";
        }
    }
}
