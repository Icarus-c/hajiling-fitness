import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  AI_KEY_FIELDS, aiKeyTail, createAiKeyVault, isEncryptedAiKey,
  type AiKeyCryptoBackend, type AiKeyStorage,
} from "../src/core/aiKeys";
import { DEFAULT_PREFS, type Prefs } from "../src/core/prefs";

/** 假加密后端：载荷绑定 context，换字段解密必失败（模拟 AES-GCM AAD）。 */
function fakeBackend(
  mode: "keystore" | "plaintext" = "keystore",
  hooks: {
    failContext?: string;
    onEncrypt?: (context: string) => void;
    delayFirstMs?: number;
  } = {},
): AiKeyCryptoBackend {
  let calls = 0;
  return {
    mode,
    async encrypt(context, plaintext) {
      calls += 1;
      if (hooks.delayFirstMs && calls === 1) {
        await new Promise((r) => setTimeout(r, hooks.delayFirstMs));
      }
      hooks.onEncrypt?.(context);
      if (context === hooks.failContext) throw new Error("boom");
      return Buffer.from(`${context}\0${[...plaintext].reverse().join("")}`).toString("base64");
    },
    async decrypt(context, payload) {
      const raw = Buffer.from(payload, "base64").toString();
      const [ctx, body] = raw.split("\0");
      if (ctx !== context || !body) throw new Error("aad mismatch");
      return [...body].reverse().join("");
    },
    async mask(context, payload) {
      return aiKeyTail(await this.decrypt(context, payload));
    },
  };
}

function memoryStorage(initial: Partial<Prefs> = {}) {
  let prefs: Prefs = { ...DEFAULT_PREFS, ...initial };
  const storage: AiKeyStorage = {
    load: () => ({ ...prefs }),
    save: (p) => { prefs = { ...p }; },
    update: (patch) => { prefs = { ...prefs, ...patch }; return { ...prefs }; },
  };
  return { storage, get: () => prefs };
}

describe("AI Key 保险库", () => {
  it("Android 保存为密文，存档不含明文，调用时解密往返", async () => {
    const mem = memoryStorage();
    const vault = createAiKeyVault(fakeBackend(), mem.storage);
    const stored = await vault.save("zhipuKeyCipher", "sk-secret-123456");
    expect(isEncryptedAiKey(stored)).toBe(true);
    expect(stored).not.toContain("sk-secret");
    expect(JSON.stringify(mem.get())).not.toContain("sk-secret");
    expect(await vault.resolve("zhipuKeyCipher")).toBe("sk-secret-123456");
    expect(await vault.resolveProvider("meal")).toBe("sk-secret-123456");
  });

  it("掩码只回尾号：长尾4、短尾2、太短不露、没填 null", async () => {
    expect(aiKeyTail("sk-secret-123456")).toBe("3456");
    expect(aiKeyTail("abc123")).toBe("23");
    expect(aiKeyTail("abc")).toBe("");
    const mem = memoryStorage();
    const vault = createAiKeyVault(fakeBackend(), mem.storage);
    expect(await vault.mask("qwenKeyCipher")).toBeNull();
    await vault.save("qwenKeyCipher", "sk-secret-123456");
    expect(await vault.mask("qwenKeyCipher")).toBe("3456");
  });

  it("密文绑字段：拷到别的服务商/教练侧解不开", async () => {
    const mem = memoryStorage();
    const vault = createAiKeyVault(fakeBackend(), mem.storage);
    const stored = await vault.save("zhipuKeyCipher", "sk-secret-123456");
    mem.storage.update({ coachZhipuKeyCipher: stored, qwenKeyCipher: stored });
    await expect(vault.resolve("coachZhipuKeyCipher")).rejects.toThrow("解密失败");
    await expect(vault.mask("qwenKeyCipher")).rejects.toThrow();
  });

  it("旧明文 8 字段全部自动迁移，迁移后仍可解密", async () => {
    const initial = Object.fromEntries(
      AI_KEY_FIELDS.map((f, i) => [f, `old-plain-key-${i}-abcdef`]),
    ) as Partial<Prefs>;
    const mem = memoryStorage(initial);
    const vault = createAiKeyVault(fakeBackend(), mem.storage);
    const r = await vault.migratePlaintext();
    expect(r).toMatchObject({ migrated: 8, failed: 0, remainingPlaintext: 0 });
    for (const [i, f] of AI_KEY_FIELDS.entries()) {
      expect(isEncryptedAiKey(mem.get()[f])).toBe(true);
      expect(await vault.resolve(f)).toBe(`old-plain-key-${i}-abcdef`);
    }
    expect((await vault.migratePlaintext()).migrated).toBe(0);
  });

  it("迁移部分失败：成功的落盘，失败的保留明文且调用仍可用", async () => {
    const mem = memoryStorage({
      zhipuKeyCipher: "meal-plain-123456",
      coachQwenKeyCipher: "coach-plain-123456",
    });
    const vault = createAiKeyVault(
      fakeBackend("keystore", { failContext: "coach:qwen" }), mem.storage,
    );
    const r = await vault.migratePlaintext();
    expect(r).toMatchObject({ migrated: 1, failed: 1, remainingPlaintext: 1 });
    expect(isEncryptedAiKey(mem.get().zhipuKeyCipher)).toBe(true);
    expect(mem.get().coachQwenKeyCipher).toBe("coach-plain-123456");
    expect(await vault.resolve("coachQwenKeyCipher")).toBe("coach-plain-123456");
  });

  it("迁移期间用户改了 Key：不拿旧明文的密文覆盖新值", async () => {
    const mem = memoryStorage({ zhipuKeyCipher: "old-plain-123456" });
    const vault = createAiKeyVault(fakeBackend("keystore", {
      onEncrypt: () => mem.storage.update({ zhipuKeyCipher: "new-plain-654321" }),
    }), mem.storage);
    const r = await vault.migratePlaintext();
    expect(r.migrated).toBe(0);
    expect(mem.get().zhipuKeyCipher).toBe("new-plain-654321");
  });

  it("加密失败明确报错且不回退明文落盘", async () => {
    const mem = memoryStorage();
    const vault = createAiKeyVault(
      fakeBackend("keystore", { failContext: "meal:zhipu" }), mem.storage,
    );
    await expect(vault.save("zhipuKeyCipher", "sk-secret-123456")).rejects.toThrow();
    expect(mem.get().zhipuKeyCipher).toBe("");
  });

  it("同字段连改串行落盘，最后一次生效", async () => {
    const mem = memoryStorage();
    const vault = createAiKeyVault(
      fakeBackend("keystore", { delayFirstMs: 30 }), mem.storage,
    );
    const first = vault.save("zhipuKeyCipher", "first-key-111111");
    const second = vault.save("zhipuKeyCipher", "second-key-222222");
    await Promise.all([first, second]);
    expect(await vault.resolve("zhipuKeyCipher")).toBe("second-key-222222");
  });

  it("网页降级明文：可存可读可掩码，迁移不动；手机密文网页解不开", async () => {
    const mem = memoryStorage();
    const vault = createAiKeyVault(fakeBackend("plaintext"), mem.storage);
    expect(await vault.save("geminiKeyCipher", "web-plain-123456")).toBe("web-plain-123456");
    expect(await vault.resolve("geminiKeyCipher")).toBe("web-plain-123456");
    expect(await vault.mask("geminiKeyCipher")).toBe("3456");
    expect(await vault.migratePlaintext()).toMatchObject({
      mode: "plaintext", migrated: 0, remainingPlaintext: 1,
    });
    mem.storage.update({ zhipuKeyCipher: "keystore:v1:AAAA" });
    await expect(vault.resolve("zhipuKeyCipher")).rejects.toThrow("网页预览解不开");
    expect(await vault.mask("zhipuKeyCipher")).toBe("");
  });

  it("空串清除已保存 Key", async () => {
    const mem = memoryStorage();
    const vault = createAiKeyVault(fakeBackend(), mem.storage);
    await vault.save("customKeyCipher", "custom-key-123456");
    expect(await vault.save("customKeyCipher", "  ")).toBe("");
    expect(await vault.resolve("customKeyCipher")).toBe("");
    expect(await vault.mask("customKeyCipher")).toBeNull();
  });
});

describe("AI Key 原生与界面接线（静态）", () => {
  const read = (p: string) => readFileSync(new URL(p, import.meta.url), "utf8");

  it("Java 插件用 Android Keystore AES-GCM，掩码只回尾号，不打日志", () => {
    const java = read("../scripts/native/SecureSecretsPlugin.java");
    expect(java).toContain('KeyStore.getInstance("AndroidKeyStore")');
    expect(java).toContain('"AES/GCM/NoPadding"');
    expect(java).toContain("KeyGenParameterSpec.Builder");
    expect(java).toContain("setRandomizedEncryptionRequired(true)");
    expect(java).toContain("updateAAD");
    expect(java).toContain('put("tail", tailOf(plain))');
    expect(java).not.toContain("Log.");
    expect(java).not.toContain("System.out");
  });

  it("apply 脚本注入插件、super 前注册、R8 keep", () => {
    const apply = read("../scripts/apply-android-config.py");
    expect(apply).toContain("SecureSecretsPlugin.java");
    expect(apply).toContain("-keep class com.hajiling.fitness.SecureSecretsPlugin");
    expect(apply).toContain("registerPlugin(SecureSecretsPlugin.class);");
  });

  it("设置页只显示尾号、无查看完整入口、修改需重新填写", () => {
    const settings = read("../src/pages/Settings.tsx");
    expect(settings).toContain("尾号 ••••");
    expect(settings).toContain("完整 Key 不可查看，修改请重新填写");
    expect(settings).toContain("重新填写整串以修改");
    expect(settings).not.toContain("showKey");
    expect(settings).not.toContain("共 ${key.length} 位");
    expect(settings).toContain("maskAiKey(keyField)");
    expect(settings).toContain("saveAiKey(field, value)");
  });

  it("调用点先解密、启动自动迁移、导出备份不碰 Key", () => {
    expect(read("../src/components/sheets.tsx")).toContain('resolveProviderAiKey("meal")');
    expect(read("../src/pages/Coach.tsx")).toContain('resolveProviderAiKey("coach")');
    expect(read("../src/App.tsx")).toContain("migratePlaintextAiKeys()");
    const backup = read("../src/store/useImportExport.ts");
    expect(backup).not.toContain("KeyCipher");
    expect(backup).toContain("stateRef.current");
  });
});
