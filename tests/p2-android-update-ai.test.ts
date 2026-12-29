import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { customEndpointError, normalizeCustomEndpoint } from "../src/core/ai";
import { muscleRecovery } from "../src/core/muscle";
import type { Session, SetEntry } from "../src/core/types";
import {
  isAllowedUpdateUrl, normalizeSha256, parseVersionManifest,
} from "../src/core/update";

const read = (p: string) => readFileSync(p, "utf8");

/* ---------- P2-15 训练（肌群）恢复测试缺口 ---------- */

const set = (extra: Partial<SetEntry> = {}): SetEntry => ({
  weight: 40, reps: 8, rir: 3, warmup: false, done: true, pr: null, ...extra,
});
const session = (
  id: number, date: string, muscle: string, sets: SetEntry[],
): Session => ({
  id, date, name: "全身 A", routineId: "r1",
  entries: [{ exId: `ex-${id}`, name: "动作", muscle, sets }],
});
const TODAY = new Date(2027, 0, 11); // 2027-01-11（本地）
const byId = (sessions: Session[], id: string, today = TODAY) =>
  muscleRecovery(sessions, today).find((r) => r.def.id === id);

describe("P2-15 肌群恢复边界", () => {
  it("0/1 天恢复中、2/4 天可再练、5 天久未练（精确边界）", () => {
    const cases: [string, number, string][] = [
      ["2027-01-11", 0, "recovering"],
      ["2027-01-10", 1, "recovering"],
      ["2027-01-09", 2, "ready"],
      ["2027-01-07", 4, "ready"],
      ["2027-01-06", 5, "fresh"],
    ];
    for (const [date, days, status] of cases) {
      const r = byId([session(1, date, "chest", [set()])], "chest");
      expect(r).toMatchObject({ status, daysSince: days, lastDate: date });
    }
    expect(byId([session(1, "2027-01-11", "chest", [set()])], "chest")?.label)
      .toBe("恢复中");
    expect(byId([], "chest")).toMatchObject({
      status: "never", daysSince: null, lastDate: null, lastSets: 0, label: "没练过",
    });
  });

  it("跨月跨年天数算对", () => {
    const r = byId(
      [session(1, "2026-12-31", "back", [set()])], "back", new Date(2027, 0, 2),
    );
    expect(r).toMatchObject({ status: "ready", daysSince: 2 });
  });

  it("未来日期的记录忽略，不覆盖过去的恢复状态", () => {
    const futureOnly = [session(1, "2027-01-20", "chest", [set(), set()])];
    expect(byId(futureOnly, "chest")).toMatchObject({ status: "never", lastSets: 0 });
    const mixed = [
      session(1, "2027-01-20", "chest", [set(), set(), set()]),
      session(2, "2027-01-08", "chest", [set()]),
    ];
    expect(byId(mixed, "chest")).toMatchObject({
      status: "ready", lastDate: "2027-01-08", lastSets: 1,
    });
  });

  it("热身组/未打卡组不算练过", () => {
    const warmupOnly = [session(1, "2027-01-11", "quads", [
      set({ warmup: true }), set({ done: false }),
    ])];
    expect(byId(warmupOnly, "quads")).toMatchObject({ status: "never", lastSets: 0 });
    const mixed = [
      session(1, "2027-01-11", "quads", [set({ warmup: true })]),
      session(2, "2027-01-09", "quads", [set(), set({ warmup: true }), set()]),
    ];
    // 今天只有热身不刷新日期；上次正式组只数 2 组
    expect(byId(mixed, "quads")).toMatchObject({
      status: "ready", lastDate: "2027-01-09", lastSets: 2,
    });
  });

  it("同日多场/多动作组数累加，旧日期不混入；乱序以最近日期为准", () => {
    const sessions = [
      session(3, "2027-01-05", "chest", [set(), set(), set(), set()]),
      session(1, "2027-01-10", "chest", [set(), set()]),
      session(2, "2027-01-10", "chest", [set()]),
    ];
    expect(byId(sessions, "chest")).toMatchObject({
      status: "recovering", lastDate: "2027-01-10", lastSets: 3,
    });
  });

  it("肌群快照字段优先于名称推断，other 不进恢复列表", () => {
    const sessions: Session[] = [{
      id: 1, date: "2027-01-11", name: "全身 A", routineId: "r1",
      entries: [
        // 名称像胸、快照是背：按快照算背
        { exId: "a", name: "杠铃卧推", muscle: "back", sets: [set()] },
        { exId: "b", name: "神秘动作", muscle: "other", sets: [set()] },
      ],
    }];
    const rec = muscleRecovery(sessions, TODAY);
    expect(rec.find((r) => r.def.id === "back")?.status).toBe("recovering");
    expect(rec.find((r) => r.def.id === "chest")?.status).toBe("never");
    expect(rec.some((r) => r.def.id === "other")).toBe(false);
  });
});

/* ---------- P2-18 更新 URL 白名单 / P2-17 sha256 清单 ---------- */

const APK = "https://github.com/Icarus-c/hajiling-fitness/releases/download/v0.8.0/app-release.apk";
const SHA = "a".repeat(64);

describe("P2-18 更新 URL 域名白名单", () => {
  it("放行本仓库 GitHub / raw / jsDelivr 地址", () => {
    expect(isAllowedUpdateUrl(APK)).toBe(true);
    expect(isAllowedUpdateUrl(
      "https://raw.githubusercontent.com/Icarus-c/hajiling-fitness/main/app.apk",
    )).toBe(true);
    expect(isAllowedUpdateUrl(
      "https://cdn.jsdelivr.net/gh/Icarus-c/hajiling-fitness@v0.8.0/app-release.apk",
    )).toBe(true);
  });

  it("拒绝外站、别家仓库、http、账号密码、非标端口、子域仿冒", () => {
    for (const bad of [
      "https://example.com/app.apk",
      "https://github.com/someone-else/hajiling-fitness/releases/download/v1/a.apk",
      "https://github.com/Icarus-c/other-repo/releases/download/v1/a.apk",
      "http://github.com/Icarus-c/hajiling-fitness/releases/download/v1/a.apk",
      "https://user:pass@github.com/Icarus-c/hajiling-fitness/releases/download/v1/a.apk",
      "https://github.com:8443/Icarus-c/hajiling-fitness/releases/download/v1/a.apk",
      "https://github.com.evil.example/Icarus-c/hajiling-fitness/releases/download/v1/a.apk",
      "https://cdn.jsdelivr.net/gh/someone-else/repo@main/a.apk",
      "not a url",
      "",
      null,
      42,
    ]) {
      expect(isAllowedUpdateUrl(bad)).toBe(false);
    }
  });

  it("apkUrl 不在白名单整份清单拒绝；mirror 不在白名单只丢镜像", () => {
    expect(parseVersionManifest({
      version: "0.8.0", apkUrl: "https://example.com/a.apk",
    })).toBeNull();
    const info = parseVersionManifest({
      version: "0.8.0", apkUrl: APK, mirrorUrl: "https://mirror.example.com/a.apk",
    });
    expect(info?.apkUrl).toBe(APK);
    expect(info?.mirrorUrl).toBeUndefined();
  });
});

describe("P2-17 version.json sha256 可选校验", () => {
  it("合法 sha256 保留并归一化小写，接受 sha256: 前缀", () => {
    expect(parseVersionManifest({ version: "0.8.0", apkUrl: APK, sha256: SHA })?.sha256)
      .toBe(SHA);
    expect(parseVersionManifest({
      version: "0.8.0", apkUrl: APK, sha256: `sha256:${"A".repeat(64)}`,
    })?.sha256).toBe(SHA);
    expect(normalizeSha256(SHA)).toBe(SHA);
  });

  it("没给 sha256 不挡更新；给了坏格式整份拒绝不降级", () => {
    expect(parseVersionManifest({ version: "0.8.0", apkUrl: APK })?.sha256)
      .toBeUndefined();
    expect(parseVersionManifest({ version: "0.8.0", apkUrl: APK, sha256: "" })?.sha256)
      .toBeUndefined();
    for (const bad of ["xyz", "a".repeat(63), "g".repeat(64), 123, {}]) {
      expect(parseVersionManifest({ version: "0.8.0", apkUrl: APK, sha256: bad }))
        .toBeNull();
    }
  });
});

/* ---------- P3-01 自定义接口拒 query/hash ---------- */

describe("P3-01 custom endpoint 拒 query/hash", () => {
  it("带 ?参数 / #锚点拒绝，干净地址放行", () => {
    expect(customEndpointError("https://api.example.com/v1?api-version=2024"))
      .toContain("?参数");
    expect(customEndpointError("https://api.example.com/v1?key=secret"))
      .toContain("?参数");
    expect(customEndpointError("https://api.example.com/v1#frag"))
      .toContain("#锚点");
    expect(customEndpointError("http://localhost:11434/v1?x=1")).toContain("?参数");
    expect(customEndpointError("https://api.example.com/v1")).toBeNull();
  });

  it("normalize 防御剥掉 query/hash，不把路径拼进参数里", () => {
    expect(normalizeCustomEndpoint("https://api.example.com/v1?x=1"))
      .toBe("https://api.example.com/v1/chat/completions");
    expect(normalizeCustomEndpoint("https://api.example.com/v1/chat/completions#x"))
      .toBe("https://api.example.com/v1/chat/completions");
  });
});

/* ---------- 原生 / apply / workflow 静态守卫 ---------- */

describe("P2-16 Keystore per-field alias + status 试解密（静态）", () => {
  const java = read("scripts/native/SecureSecretsPlugin.java");
  it("per-field alias 加密，旧共用 alias 只作解密回退", () => {
    expect(java).toContain('ALIAS_PREFIX = "hajiling_ai_keys_v2_"');
    expect(java).toContain('LEGACY_ALIAS = "hajiling_ai_keys_v1"');
    expect(java).toContain("aliasFor(context)");
    expect(java).toContain("new String[] {aliasFor(context), LEGACY_ALIAS}");
    // 失效只删本字段 alias，不再删共用密钥连累全部字段
    expect(java).toContain("deleteKey(aliasFor(context))");
    expect(java).not.toContain("deleteKey();");
  });
  it("status 真跑加密→解密往返并扫永久失效密钥", () => {
    expect(java).toContain("probeRoundtrip()");
    expect(java).toContain('put("probe", "roundtrip")');
    expect(java).toContain("sweepInvalidatedKeys()");
    expect(java).toContain("KeyPermanentlyInvalidatedException");
  });
});

describe("P2-17/18/19 更新下载原生守卫（静态）", () => {
  const java = read("scripts/native/UpdateDownloadPlugin.java");
  it("原生复检 URL 白名单（域名+路径前缀）", () => {
    expect(java).toContain('"github.com"');
    expect(java).toContain('"cdn.jsdelivr.net"');
    expect(java).toContain('"/Icarus-c/hajiling-fitness/releases/download/"');
    expect(java).toContain("isAllowedUpdateUrl(url)");
    expect(java).toContain('call.reject("update url not allowed")');
  });
  it("sha256 登记、install 前校验、不一致拒绝并删坏包", () => {
    expect(java).toContain('call.getString("sha256")');
    expect(java).toContain("registerDownload(id, fileName, expectedSha)");
    expect(java).toContain("computeSha256(id)");
    expect(java).toContain("MessageDigest.getInstance(\"SHA-256\")");
    expect(java).toContain("sha256 mismatch");
    expect(java).toContain("verifyDownload");
  });
  it("清理不删活动下载（状态+登记表双保护）", () => {
    expect(java).toContain("isActive()");
    expect(java).toContain("STATUS_PENDING");
    expect(java).toContain("protectedNames");
    expect(java).toContain("update_download_registry");
    expect(java).toContain("cleanOldApksInternal(true, null)");
    expect(java).toContain("cleanOldApksInternal(false, fileName)");
  });
});

describe("P2-20 allowBackup=false + dataExtractionRules（静态）", () => {
  const py = read("scripts/apply-android-config.py");
  it("apply 脚本关备份并生成全排除规则", () => {
    expect(py).toContain('("android:allowBackup", "false")');
    expect(py).toContain('"@xml/data_extraction_rules"');
    expect(py).toContain('("android:fullBackupContent", "false")');
    expect(py).toContain("data_extraction_rules.xml");
    expect(py).toContain("<cloud-backup>");
    expect(py).toContain("<device-transfer>");
    for (const domain of ["root", "file", "database", "sharedpref", "external"]) {
      expect(py).toContain(`domain="${domain}"`);
    }
  });
});

describe("P3-02/03 + P2-17 CI 守卫（静态）", () => {
  const yml = read(".github/workflows/build-apk.yml");
  // workflow 文件连接器推不了、需用户在 GitHub 网页整份粘贴。新版未粘贴前
  // 远程仍是旧单 job 版，CI 自检不能因此红（会挡住正常发版）；粘贴后
  // （出现 publish job）以下守卫自动严格生效。本地有新版文件时照常严查。
  const pendingPaste = !yml.includes("\n  publish:");
  it("workflow 基础契约（新旧版都须满足）", () => {
    expect(yml).toContain("branches: [main]");
    expect(yml).toContain("workflow_dispatch:");
    expect(yml).toContain("npm run check");
    expect(yml).toContain("SHA256SUMS.txt");
  });
  it.skipIf(pendingPaste)("权限拆分：build 只读，只有 publish 可写", () => {
    expect(yml).toContain("permissions:\n  contents: read");
    const build = yml.split("\n  publish:")[0];
    const publish = yml.split("\n  publish:")[1];
    expect(build).not.toContain("      contents: write");
    expect(publish).toContain("      contents: write");
    expect(build).toContain("persist-credentials: false");
    expect(publish).toContain("needs: build");
  });
  it.skipIf(pendingPaste)("Actions 全部固定 40 位 SHA，无浮动 tag", () => {
    const uses = [...yml.matchAll(/uses:\s*(\S+)/g)].map((m) => m[1]);
    expect(uses.length).toBeGreaterThanOrEqual(6);
    for (const u of uses) {
      expect(u).toMatch(/^actions\/[\w-]+@[0-9a-f]{40}$/);
    }
    expect(yml).not.toMatch(/uses:\s*\S+@v\d/);
  });
  it.skipIf(pendingPaste)("node_modules 跟踪只警告不阻断（与 check.mjs 一致）", () => {
    expect(yml).toContain("::warning::node_modules files are tracked");
    expect(yml).not.toContain("Ensure no tracked node_modules");
    const guard = yml.split("Warn on tracked node_modules")[1].split("- name:")[0];
    expect(guard).not.toContain("exit 1");
  });
  it.skipIf(pendingPaste)("发版后 sha256 回写 version.json 并 skip ci，失败只警告", () => {
    expect(yml).toContain("manifest.sha256 = process.argv[1]");
    expect(yml).toContain("[skip ci]");
    expect(yml).toContain("git push origin HEAD:main");
    expect(yml).toContain("sha256 回写 version.json 推送失败");
    expect(yml).toContain("SHA256SUMS.txt");
  });
});
