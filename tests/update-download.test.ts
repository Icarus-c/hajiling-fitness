import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  downloadPercent, downloadProgressLabel, formatMB, type DownloadStatus,
} from "../src/native/updateDownload";

const st = (partial: Partial<DownloadStatus>): DownloadStatus => ({
  id: 1, status: "running", downloaded: 0, total: -1, reason: 0, ...partial,
});

describe("downloadPercent / formatMB", () => {
  it("百分比向下取整并夹在 0-100", () => {
    expect(downloadPercent(0, 100)).toBe(0);
    expect(downloadPercent(1, 3)).toBe(33);
    expect(downloadPercent(150, 100)).toBe(100);
  });
  it("总量未知返回 null", () => {
    expect(downloadPercent(100, -1)).toBeNull();
    expect(downloadPercent(100, 0)).toBeNull();
  });
  it("MB 一位小数", () => {
    expect(formatMB(0)).toBe("0 MB");
    expect(formatMB(1024 * 1024)).toBe("1.0 MB");
    expect(formatMB(7.5 * 1024 * 1024)).toBe("7.5 MB");
  });
});

describe("downloadProgressLabel", () => {
  it("各状态文案", () => {
    expect(downloadProgressLabel(st({ status: "pending" }))).toBe("排队下载…");
    expect(downloadProgressLabel(st({ status: "paused" }))).toContain("暂停");
    expect(downloadProgressLabel(st({ status: "success" }))).toBe("下载完成");
    expect(downloadProgressLabel(st({ status: "failed" }))).toBe("下载失败");
  });
  it("运行中报百分比与大小，总量未知只报已下", () => {
    const mb = 1024 * 1024;
    expect(downloadProgressLabel(st({ downloaded: 3 * mb, total: 6 * mb })))
      .toBe("50% · 3.0 MB / 6.0 MB");
    expect(downloadProgressLabel(st({ downloaded: 2 * mb, total: -1 })))
      .toBe("已下载 2.0 MB");
  });
});

describe("原生注入守卫", () => {
  const apply = readFileSync("scripts/apply-android-config.py", "utf8");
  const java = readFileSync("scripts/native/UpdateDownloadPlugin.java", "utf8");
  const sheets = readFileSync("src/components/sheets.tsx", "utf8");

  it("插件拷贝/注册/权限/keep 齐全", () => {
    expect(apply).toContain("UpdateDownloadPlugin.java");
    expect(apply).toContain("registerPlugin(UpdateDownloadPlugin.class)");
    expect(apply).toContain("REQUEST_INSTALL_PACKAGES");
    expect(apply).toContain("-keep class com.hajiling.fitness.UpdateDownloadPlugin");
  });
  it("原生走 DownloadManager + 完成广播 + 安装器，未知来源先跳设置", () => {
    expect(java).toContain("DownloadManager.Request");
    expect(java).toContain("ACTION_DOWNLOAD_COMPLETE");
    expect(java).toContain("getUriForDownloadedFile");
    expect(java).toContain("canRequestPackageInstalls");
    expect(java).toContain("ACTION_MANAGE_UNKNOWN_APP_SOURCES");
    expect(java).toContain('url.startsWith("https://")');
  });
  it("弹层应用内下载带进度，不再默认跳浏览器", () => {
    expect(sheets).toContain("startUpdateDownload");
    expect(sheets).toContain("downloadProgressLabel");
    expect(sheets).toContain("立即安装");
    expect(sheets).toContain("浏览器下载（兜底）");
  });
});
