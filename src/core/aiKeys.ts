/**
 * AI API Key 保险库逻辑（纯编排，可单测；原生加密在 native/secrets）。
 *
 * 存储形态：prefs 的 *KeyCipher 字段在 Android 上存
 * `keystore:v1:<base64(iv+ciphertext)>`，AES-GCM 密钥只在 Android
 * Keystore 里、永不进 JS；JS 只在真正调用 AI / 设置页编辑时短暂拿到明文。
 * 网页预览没有 Keystore，降级明文存浏览器（设置页明确提示）。
 * 旧版明文（无前缀）在 Android 启动时自动迁移加密；迁移失败的字段保留
 * 明文等下次重试，绝不因迁移失败把 Key 弄丢；新填的 Key 加密失败则
 * 明确报错、不回退明文落盘。
 */

import {
  loadPrefs, savePrefs, updatePrefs,
  type AiProvider, type Prefs,
} from "./prefs";

export type AiKeyField =
  | "zhipuKeyCipher" | "qwenKeyCipher" | "geminiKeyCipher" | "customKeyCipher"
  | "coachZhipuKeyCipher" | "coachQwenKeyCipher" | "coachGeminiKeyCipher" | "coachCustomKeyCipher";

export const AI_KEY_FIELDS: readonly AiKeyField[] = [
  "zhipuKeyCipher", "qwenKeyCipher", "geminiKeyCipher", "customKeyCipher",
  "coachZhipuKeyCipher", "coachQwenKeyCipher", "coachGeminiKeyCipher", "coachCustomKeyCipher",
];

/**
 * AES-GCM 附加认证数据（AAD）上下文：密文绑死用途+服务商，
 * 把拍照侧密文拷到教练侧/别的服务商字段也解不开。
 */
export const AI_KEY_CONTEXTS: Record<AiKeyField, string> = {
  zhipuKeyCipher: "meal:zhipu",
  qwenKeyCipher: "meal:qwen",
  geminiKeyCipher: "meal:gemini",
  customKeyCipher: "meal:custom",
  coachZhipuKeyCipher: "coach:zhipu",
  coachQwenKeyCipher: "coach:qwen",
  coachGeminiKeyCipher: "coach:gemini",
  coachCustomKeyCipher: "coach:custom",
};

export const ENCRYPTED_AI_KEY_PREFIX = "keystore:v1:";

export function isEncryptedAiKey(stored: string): boolean {
  return stored.startsWith(ENCRYPTED_AI_KEY_PREFIX)
    && stored.length > ENCRYPTED_AI_KEY_PREFIX.length;
}

/** 旧版明文：非空且没有密文前缀（Android 上待迁移，网页上是降级形态）。 */
export function isPlaintextAiKey(stored: string): boolean {
  return stored.trim() !== "" && !isEncryptedAiKey(stored);
}

export function aiKeyFieldFor(scope: "meal" | "coach", provider: AiProvider): AiKeyField {
  if (scope === "meal") {
    return provider === "zhipu" ? "zhipuKeyCipher"
      : provider === "qwen" ? "qwenKeyCipher"
      : provider === "gemini" ? "geminiKeyCipher"
      : "customKeyCipher";
  }
  return provider === "zhipu" ? "coachZhipuKeyCipher"
    : provider === "qwen" ? "coachQwenKeyCipher"
    : provider === "gemini" ? "coachGeminiKeyCipher"
    : "coachCustomKeyCipher";
}

/** 加密后端：Android Keystore 原生插件，或网页明文降级。 */
export interface AiKeyCryptoBackend {
  /** keystore = 真加密；plaintext = 网页/不支持环境降级 */
  readonly mode: "keystore" | "plaintext";
  /** 返回不带前缀的密文载荷（base64 iv+ciphertext）；明文降级原样返回 */
  encrypt(context: string, plaintext: string): Promise<string>;
  decrypt(context: string, payload: string): Promise<string>;
  /** 原生侧解密后只回尾号（设置页掩码用，明文不进 JS）；明文降级本地算 */
  mask(context: string, payload: string): Promise<string>;
}

/** 尾号掩码规则：长 Key 尾 4 位、短 Key 尾 2 位、太短不露。 */
export function aiKeyTail(plaintext: string): string {
  if (plaintext.length > 8) return plaintext.slice(-4);
  if (plaintext.length > 4) return plaintext.slice(-2);
  return "";
}

export interface AiKeyStorage {
  load(): Prefs;
  save(prefs: Prefs): void;
  update(patch: Partial<Prefs>): Prefs;
}

export interface AiKeyMigrationResult {
  mode: "keystore" | "plaintext";
  /** 本次成功迁移的字段数 */
  migrated: number;
  /** 本次迁移失败、仍是明文的字段数 */
  failed: number;
  /** 迁移后仍为明文的字段数（网页降级时等于已填 Key 数） */
  remainingPlaintext: number;
}

export interface AiKeyVault {
  readonly mode: "keystore" | "plaintext";
  /** 保存明文 Key：Android 加密后落盘（失败抛错不回退明文），网页明文落盘。空串=清除。 */
  save(field: AiKeyField, plaintext: string): Promise<string>;
  /** 读出明文 Key（调用 AI / 设置页编辑时用）；没填返回空串，解密失败抛错。 */
  resolve(field: AiKeyField): Promise<string>;
  resolveProvider(scope: "meal" | "coach"): Promise<string>;
  /**
   * 设置页掩码：只拿尾号，绝不回完整 Key。
   * 没填返回 null；已填返回尾号（太短/网页解不开密文时尾号为空串）。
   */
  mask(field: AiKeyField): Promise<string | null>;
  /** 旧明文批量迁移加密；并发调用共用同一次，失败字段下次调用重试。 */
  migratePlaintext(): Promise<AiKeyMigrationResult>;
}

const defaultStorage: AiKeyStorage = {
  load: loadPrefs,
  save: savePrefs,
  update: updatePrefs,
};

export function createAiKeyVault(
  backend: AiKeyCryptoBackend,
  storage: AiKeyStorage = defaultStorage,
): AiKeyVault {
  const saveQueues = new Map<AiKeyField, Promise<unknown>>();
  let migration: Promise<AiKeyMigrationResult> | null = null;

  async function encryptForStorage(field: AiKeyField, plaintext: string): Promise<string> {
    const value = plaintext.trim();
    if (!value) return "";
    if (backend.mode === "plaintext") return value;
    const payload = await backend.encrypt(AI_KEY_CONTEXTS[field], value);
    if (!payload || payload === value) {
      throw new Error("API Key 加密失败，未保存（不会明文落盘）");
    }
    return ENCRYPTED_AI_KEY_PREFIX + payload;
  }

  async function decryptStored(field: AiKeyField, stored: string): Promise<string> {
    if (!stored) return "";
    if (!isEncryptedAiKey(stored)) return stored;
    if (backend.mode === "plaintext") {
      throw new Error("这个 API Key 是在手机 App 里加密保存的，网页预览解不开；请在 App 内使用，或在这里重新填写覆盖");
    }
    try {
      return await backend.decrypt(
        AI_KEY_CONTEXTS[field],
        stored.slice(ENCRYPTED_AI_KEY_PREFIX.length),
      );
    } catch {
      throw new Error("API Key 解密失败，请到设置 · AI 配置重新填写");
    }
  }

  function save(field: AiKeyField, plaintext: string): Promise<string> {
    // 同字段串行：连打/连改时按顺序落盘，最后一次输入最终生效，
    // 不会被先发后到的旧加密结果覆盖。
    const previous = saveQueues.get(field) ?? Promise.resolve();
    const task = previous.catch(() => undefined).then(async () => {
      const stored = await encryptForStorage(field, plaintext);
      storage.update({ [field]: stored } as Partial<Prefs>);
      if (storage.load()[field] !== stored) {
        throw new Error("API Key 保存失败：本机存储写不进去");
      }
      return stored;
    });
    saveQueues.set(field, task);
    void task.catch(() => undefined).finally(() => {
      if (saveQueues.get(field) === task) saveQueues.delete(field);
    });
    return task;
  }

  async function migratePlaintext(): Promise<AiKeyMigrationResult> {
    if (migration) return migration;
    migration = (async (): Promise<AiKeyMigrationResult> => {
      const countPlaintext = () =>
        AI_KEY_FIELDS.filter((f) => isPlaintextAiKey(storage.load()[f])).length;
      if (backend.mode === "plaintext") {
        return { mode: backend.mode, migrated: 0, failed: 0, remainingPlaintext: countPlaintext() };
      }
      const initial = storage.load();
      const pending = AI_KEY_FIELDS
        .map((field) => ({ field, original: initial[field] }))
        .filter(({ original }) => isPlaintextAiKey(original));
      let migrated = 0;
      let failed = 0;
      // 逐个迁移：单个失败不拖累其他字段，成功的先落盘。
      for (const { field, original } of pending) {
        try {
          const cipher = await encryptForStorage(field, original);
          const current = storage.load();
          // 迁移期间用户改了这个字段：以新值为准，不拿旧明文的密文覆盖。
          if (current[field] !== original) continue;
          storage.save({ ...current, [field]: cipher });
          if (storage.load()[field] !== cipher) throw new Error("write failed");
          migrated += 1;
        } catch {
          failed += 1;
        }
      }
      return { mode: backend.mode, migrated, failed, remainingPlaintext: countPlaintext() };
    })();
    try {
      return await migration;
    } finally {
      migration = null;
    }
  }

  async function resolve(field: AiKeyField): Promise<string> {
    const stored = storage.load()[field];
    if (!stored) return "";
    if (isPlaintextAiKey(stored) && backend.mode === "keystore") {
      // 调用前先迁移；迁移失败也先用手里的明文把这次调用走完，
      // 下次启动/调用再重试迁移，不因加密故障挡住 AI 功能。
      await migratePlaintext().catch(() => undefined);
      const after = storage.load()[field];
      if (isEncryptedAiKey(after)) return decryptStored(field, after);
      return stored;
    }
    return decryptStored(field, stored);
  }

  async function mask(field: AiKeyField): Promise<string | null> {
    let stored = storage.load()[field];
    if (!stored) return null;
    if (isPlaintextAiKey(stored) && backend.mode === "keystore") {
      await migratePlaintext().catch(() => undefined);
      stored = storage.load()[field];
      if (isPlaintextAiKey(stored)) return aiKeyTail(stored);
    }
    if (isEncryptedAiKey(stored)) {
      if (backend.mode === "plaintext") return "";
      return backend.mask(
        AI_KEY_CONTEXTS[field],
        stored.slice(ENCRYPTED_AI_KEY_PREFIX.length),
      );
    }
    return aiKeyTail(stored);
  }

  async function resolveProvider(scope: "meal" | "coach"): Promise<string> {
    const prefs = storage.load();
    const provider = scope === "meal" ? prefs.provider : prefs.coachProvider;
    return resolve(aiKeyFieldFor(scope, provider));
  }

  return { mode: backend.mode, save, resolve, resolveProvider, mask, migratePlaintext };
}
