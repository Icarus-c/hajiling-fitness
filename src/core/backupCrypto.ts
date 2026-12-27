/**
 * 备份可选密码加密：PBKDF2-SHA256 派生密钥 + AES-256-GCM。
 * 导出文件是 JSON 信封（盐/IV/密文 base64），导入时识别信封、要密码解密，
 * 解出的明文仍走 validateBackup 完整校验。密码不存任何地方，忘了无法恢复。
 */

export const ENCRYPTED_BACKUP_FORMAT = "ershijin-encrypted-backup";
const PBKDF2_ITERATIONS = 210_000;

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
  bytes.forEach((b) => { bin += String.fromCharCode(b); });
  return btoa(bin);
}

function fromB64(s: string): Uint8Array {
  const bin = atob(s);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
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

export function isEncryptedBackup(v: unknown): v is EncryptedBackupEnvelope {
  if (!v || typeof v !== "object") return false;
  const o = v as Record<string, unknown>;
  return o.format === ENCRYPTED_BACKUP_FORMAT
    && typeof o.salt === "string" && typeof o.iv === "string"
    && typeof o.ciphertext === "string";
}

export async function encryptBackupText(
  plaintext: string,
  password: string,
): Promise<EncryptedBackupEnvelope> {
  if (password.length < 6) throw new Error("备份密码至少 6 位");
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
  const iterations = Number.isFinite(envelope.iterations) && envelope.iterations >= 10_000
    ? Math.min(envelope.iterations, 2_000_000)
    : PBKDF2_ITERATIONS;
  const key = await deriveKey(password, fromB64(envelope.salt), iterations);
  try {
    const plain = await crypto.subtle.decrypt(
      { name: "AES-GCM", iv: fromB64(envelope.iv) as BufferSource },
      key,
      fromB64(envelope.ciphertext) as BufferSource,
    );
    return new TextDecoder().decode(plain);
  } catch {
    throw new Error("密码不对或加密备份已损坏，现有数据没动");
  }
}
