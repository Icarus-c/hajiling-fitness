/**
 * 备份可选密码加密：PBKDF2-SHA256 派生密钥 + AES-256-GCM。
 * 导出文件是 JSON 信封（盐/IV/密文 base64），导入时识别信封、要密码解密，
 * 解出的明文仍走 validateBackup 完整校验。密码不存任何地方，忘了无法恢复。
 *
 * 信封校验（P2-05）：导入的信封先过 validateEncryptedEnvelope——
 * 格式/版本/KDF/迭代次数/盐与 IV 长度/base64 合法性/密文大小全查，
 * 防超大文件、超高迭代次数（解密卡死）和畸形信封滑进解密或计划解析。
 */

export const ENCRYPTED_BACKUP_FORMAT = "ershijin-encrypted-backup";
const PBKDF2_ITERATIONS = 210_000;
/** 迭代次数可接受区间：太低不安全，太高解密会卡死（恶意信封 DoS）。 */
export const MIN_PBKDF2_ITERATIONS = 10_000;
export const MAX_PBKDF2_ITERATIONS = 1_000_000;
/** 明文备份上限（字符）：账本 JSON 正常远小于此，超了多半不是自家备份。 */
export const MAX_BACKUP_PLAINTEXT_CHARS = 8_000_000;
/** 密文 base64 上限（字符，约对应明文上限的 4/3 再留余量）。 */
export const MAX_CIPHERTEXT_B64_CHARS = 12_000_000;

export interface EncryptedBackupEnvelope {
  format: typeof ENCRYPTED_BACKUP_FORMAT;
  version: 1;
  kdf: "PBKDF2-SHA256";
  iterations: number;
  salt: string;
  iv: string;
  ciphertext: string;
  createdAt: string;
}

function toB64(bytes: Uint8Array): string {
  let bin = "";
  const CHUNK = 0x8000;
  for (let i = 0; i < bytes.length; i += CHUNK) {
    bin += String.fromCharCode(...bytes.subarray(i, i + CHUNK));
  }
  return btoa(bin);
}

const B64_RE = /^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/;

/** 严格 base64 解码：字符集/长度/填充不对返回 null，不靠 atob 宽容吞错。 */
function fromB64Strict(s: unknown): Uint8Array | null {
  if (typeof s !== "string" || !s || s.length % 4 !== 0 || !B64_RE.test(s)) return null;
  try {
    const bin = atob(s);
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  } catch {
    return null;
  }
}

async function deriveKey(password: string, salt: Uint8Array, iterations: number): Promise<CryptoKey> {
  const material = await crypto.subtle.importKey(
    "raw", new TextEncoder().encode(password), "PBKDF2", false, ["deriveKey"],
  );
  return crypto.subtle.deriveKey(
    { name: "PBKDF2", salt: salt as BufferSource, iterations, hash: "SHA-256" },
    material,
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt", "decrypt"],
  );
}

/** 只是「看起来像」加密备份（format 对得上）：导入识别用，坏信封也要走加密分支报错。 */
export function looksLikeEncryptedBackup(v: unknown): boolean {
  return !!v && typeof v === "object" && !Array.isArray(v)
    && (v as Record<string, unknown>).format === ENCRYPTED_BACKUP_FORMAT;
}

export type EnvelopeValidation =
  | { ok: true; envelope: EncryptedBackupEnvelope }
  | { ok: false; error: string };

/** 信封完整校验：任何一处不对都给出人话原因，绝不带着畸形参数去解密。 */
export function validateEncryptedEnvelope(v: unknown): EnvelopeValidation {
  if (!looksLikeEncryptedBackup(v)) {
    return { ok: false, error: "不是加密备份文件" };
  }
  const o = v as Record<string, unknown>;
  if (o.version !== 1) {
    return {
      ok: false,
      error: typeof o.version === "number" && o.version > 1
        ? `加密备份是新版格式（v${o.version}），先升级 App 再导入`
        : "加密备份版本不对，文件可能已损坏",
    };
  }
  if (o.kdf !== "PBKDF2-SHA256") {
    return { ok: false, error: "加密备份的密钥派生方式不对，文件可能已损坏" };
  }
  if (typeof o.iterations !== "number" || !Number.isInteger(o.iterations)
    || o.iterations < MIN_PBKDF2_ITERATIONS || o.iterations > MAX_PBKDF2_ITERATIONS) {
    return { ok: false, error: "加密备份的迭代次数不合理，文件可能已损坏" };
  }
  const salt = fromB64Strict(o.salt);
  if (!salt || salt.length < 16 || salt.length > 32) {
    return { ok: false, error: "加密备份的盐损坏，无法解密" };
  }
  const iv = fromB64Strict(o.iv);
  if (!iv || iv.length < 12 || iv.length > 16) {
    return { ok: false, error: "加密备份的 IV 损坏，无法解密" };
  }
  if (typeof o.ciphertext !== "string" || !o.ciphertext) {
    return { ok: false, error: "加密备份没有密文，文件可能已损坏" };
  }
  if (o.ciphertext.length > MAX_CIPHERTEXT_B64_CHARS) {
    return { ok: false, error: "加密备份文件太大，不像自家备份，已拒绝导入" };
  }
  const cipher = fromB64Strict(o.ciphertext);
  // AES-GCM 密文至少带 16 字节认证标签
  if (!cipher || cipher.length < 16) {
    return { ok: false, error: "加密备份的密文损坏，无法解密" };
  }
  if (o.createdAt !== undefined
    && (typeof o.createdAt !== "string" || Number.isNaN(Date.parse(o.createdAt)))) {
    return { ok: false, error: "加密备份的创建时间损坏，文件可能已损坏" };
  }
  return {
    ok: true,
    envelope: {
      format: ENCRYPTED_BACKUP_FORMAT,
      version: 1,
      kdf: "PBKDF2-SHA256",
      iterations: o.iterations,
      salt: o.salt as string,
      iv: o.iv as string,
      ciphertext: o.ciphertext,
      createdAt: typeof o.createdAt === "string" ? o.createdAt : "",
    },
  };
}


export async function encryptBackupText(
  plaintext: string,
  password: string,
): Promise<EncryptedBackupEnvelope> {
  if (password.length < 6) throw new Error("备份密码至少 6 位");
  if (password.length > 256) throw new Error("备份密码太长（最多 256 位）");
  if (plaintext.length > MAX_BACKUP_PLAINTEXT_CHARS) {
    throw new Error("账本太大，超出加密备份上限，先导出普通备份");
  }
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const key = await deriveKey(password, salt, PBKDF2_ITERATIONS);
  const cipher = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv: iv as BufferSource },
    key,
    new TextEncoder().encode(plaintext),
  );
  return {
    format: ENCRYPTED_BACKUP_FORMAT,
    version: 1,
    kdf: "PBKDF2-SHA256",
    iterations: PBKDF2_ITERATIONS,
    salt: toB64(salt),
    iv: toB64(iv),
    ciphertext: toB64(new Uint8Array(cipher)),
    createdAt: new Date().toISOString(),
  };
}

export async function decryptBackupText(
  envelope: EncryptedBackupEnvelope,
  password: string,
): Promise<string> {
  const checked = validateEncryptedEnvelope(envelope);
  if (!checked.ok) throw new Error(`${checked.error}，现有数据没动`);
  if (!password) throw new Error("没输入密码，现有数据没动");
  const env = checked.envelope;
  const salt = fromB64Strict(env.salt) as Uint8Array;
  const iv = fromB64Strict(env.iv) as Uint8Array;
  const cipher = fromB64Strict(env.ciphertext) as Uint8Array;
  const key = await deriveKey(password, salt, env.iterations);
  let plain: ArrayBuffer;
  try {
    plain = await crypto.subtle.decrypt(
      { name: "AES-GCM", iv: iv as BufferSource },
      key,
      cipher as BufferSource,
    );
  } catch {
    throw new Error("密码不对或加密备份已损坏，现有数据没动");
  }
  const text = new TextDecoder().decode(plain);
  if (text.length > MAX_BACKUP_PLAINTEXT_CHARS) {
    throw new Error("解密出的备份太大，不像自家备份，已拒绝导入，现有数据没动");
  }
  return text;
}
