import { Capacitor, registerPlugin } from "@capacitor/core";
import { bilibiliAppUrl, bilibiliSearchUrl } from "../core/exercises";

/**
 * 外部链接打开：Android 原生走 ExternalLinkPlugin，先试目标 App
 * scheme 直达（如 B站 bilibili://search），未装回退网页；
 * 网页预览直接开网页链接。
 */

interface ExternalLinkPlugin {
  openAppOrWeb(options: {
    appUrl: string;
    webUrl: string;
    packageName?: string;
  }): Promise<{ opened: "app" | "web" }>;
}

const ExternalLink = registerPlugin<ExternalLinkPlugin>("ExternalLink");

const isAndroidNative = () =>
  Capacitor.isNativePlatform() && Capacitor.getPlatform() === "android";

/** B站教学视频：装了 B站 App 直接进 App 搜索页，没装开网页搜索。 */
export async function openBilibiliSearch(exerciseName: string): Promise<void> {
  const webUrl = bilibiliSearchUrl(exerciseName);
  if (isAndroidNative()) {
    try {
      await ExternalLink.openAppOrWeb({
        appUrl: bilibiliAppUrl(exerciseName),
        webUrl,
        packageName: "tv.danmaku.bili",
      });
      return;
    } catch {
      // 插件不可用/无浏览器接手时落到 window.open 兜底
    }
  }
  window.open(webUrl, "_blank", "noopener,noreferrer");
}
