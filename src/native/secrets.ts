import { Capacitor, registerPlugin } from "@capacitor/core";
import {
  aiKeyTail, createAiKeyVault, type AiKeyCryptoBackend, type AiKeyField,
  type AiKeyMigrationResult,
} from "../core/aiKeys";

/**
 * AI Key 原生加密桥。
 * Android：SecureSecretsPlugin（Java 注入）用 Android Keystore 里的
 * AES-256-GCM 密钥加解密，密钥材料不出 Keystore，JS 只见密文与
 * 调用瞬间短暂存在的明文。
 * 网页预览 / 非 Android：没有 Keystore，降级明文存浏览器并在设置页提示。
 */

interface SecureSecretsPlugin {
  status(): Promise<{ available: boolean; algorithm?: string }>;
  encrypt(options: { context: string; value: string }): Promise<{ value: string }>;
  decrypt(options: { context: string; value: string }): Promise<{ value: string }>;
  mask(options: { context: string; value: string }): Promise<{ tail: string }>;
}

const SecureSecrets = registerPlugin<SecureSecretsPlugin>("SecureSecrets");

const isAndroidNative = () =>
  Capacitor.isNativePlatform() && Capacitor.getPlatform() === "android";

const backend: AiKeyCryptoBackend = isAndroidNative()
  ? {
      mode: "keystore",
      async encrypt(context, plaintext) {
        const r = await SecureSecrets.encrypt({ context, value: plaintext });
        return r.value;
      },
      async decrypt(context, payload) {
        const r = await SecureSecrets.decrypt({ context, value: payload });
        return r.value;
      },
      async mask(context, payload) {
        const r = await SecureSecrets.mask({ context, value: payload });
        return r.tail;
      },
    }
  : {
      mode: "plaintext",
      async encrypt(_context, plaintext) { return plaintext; },
      async decrypt(_context, payload) { return payload; },
      async mask(_context, payload) { return aiKeyTail(payload); },
    };

const vault = createAiKeyVault(backend);

export type { AiKeyField, AiKeyMigrationResult };

export interface AiKeySecurityStatus {
  /** keystore=Android Keystore 加密；plaintext=网页/不支持环境明文降级；error=Android 插件不可用 */
  mode: "keystore" | "plaintext" | "error";
  /** 设置页说明文案 */
  hint: string;
}

/** 设置页展示用：确认当前环境到底是加密存还是明文降级。 */
export async function aiKeySecurityStatus(): Promise<AiKeySecurityStatus> {
  if (!isAndroidNative()) {
    return {
      mode: "plaintext",
      hint: Capacitor.isNativePlatform()
        ? "当前系统没有 Android Keystore，Key 只能明文存本机；不上传、不进备份"
        : "网页预览没有 Android Keystore，Key 只能明文存浏览器；正式 App 会加密保存。不上传、不进备份",
    };
  }
  try {
    const r = await SecureSecrets.status();
    if (!r.available) throw new Error("unavailable");
    return {
      mode: "keystore",
      hint: "Android Keystore 加密存这台手机，设置页只显示尾号、改 Key 需重新填写；不上传、不进备份",
    };
  } catch {
    return {
      mode: "error",
      hint: "Keystore 加密暂不可用：旧 Key 还没迁移，新填的 Key 不会明文保存，请重启 App 再试",
    };
  }
}

/** 保存明文 Key（Android 加密落盘，失败抛错不回退明文；空串清除）。 */
export function saveAiKey(field: AiKeyField, plaintext: string): Promise<string> {
  return vault.save(field, plaintext);
}

/** 读明文 Key（设置页编辑用）；没填空串，解密失败抛错。 */
export function resolveAiKey(field: AiKeyField): Promise<string> {
  return vault.resolve(field);
}

/** 当前服务商的明文 Key（调用 AI 前解密；没填空串）。 */
export function resolveProviderAiKey(scope: "meal" | "coach"): Promise<string> {
  return vault.resolveProvider(scope);
}

/** 设置页掩码尾号（不回完整 Key）；没填 null，尾号为空串表示不露尾号。 */
export function maskAiKey(field: AiKeyField): Promise<string | null> {
  return vault.mask(field);
}

/** 启动时把旧版明文 Key 自动迁移为 Keystore 密文（失败保留明文待重试）。 */
export function migratePlaintextAiKeys(): Promise<AiKeyMigrationResult> {
  return vault.migratePlaintext();
}
