package com.hajiling.fitness;

import android.os.Build;
import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyPermanentlyInvalidatedException;
import android.security.keystore.KeyProperties;
import android.util.Base64;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import org.json.JSONArray;

import java.nio.charset.StandardCharsets;
import java.security.KeyStore;
import java.util.Arrays;

import javax.crypto.Cipher;
import javax.crypto.KeyGenerator;
import javax.crypto.SecretKey;
import javax.crypto.spec.GCMParameterSpec;

/**
 * AI API Key 原生加密插件（Android Keystore AES-256-GCM）。
 *
 * 加密密钥在 Android Keystore 里生成、不可导出，JS 永远拿不到密钥材料；
 * prefs 里只存 keystore:v1:base64(iv+ciphertext)。明文只在 encrypt 入参、
 * decrypt 出参短暂经过桥（调用 AI 的瞬间），不落盘、不打日志。
 * mask 方法在原生侧解密后只回尾号几位，设置页连明文都拿不到。
 * AAD 绑定用途上下文（meal/coach + 服务商），密文换字段也解不开。
 *
 * 密钥按字段拆 alias（hajiling_ai_keys_v2_<context>）：某个字段的密钥
 * 永久失效（锁屏方式变更等）只作废该字段，不连累其余 7 个 Key。
 * 旧版共用 alias（hajiling_ai_keys_v1）只作解密回退：旧密文照常解得开，
 * 新加密一律走 per-field alias，用户重填/迁移后自然换新。
 */
@CapacitorPlugin(name = "SecureSecrets")
public class SecureSecretsPlugin extends Plugin {
    private static final String LEGACY_ALIAS = "hajiling_ai_keys_v1";
    private static final String ALIAS_PREFIX = "hajiling_ai_keys_v2_";
    private static final String PROBE_ALIAS = "hajiling_ai_keys_status_probe";
    private static final String TRANSFORMATION = "AES/GCM/NoPadding";
    private static final int GCM_TAG_BITS = 128;
    private static final int IV_BYTES = 12;
    private static final int MAX_PLAINTEXT_CHARS = 8192;
    private static final int MAX_PAYLOAD_CHARS = 16384;
    private static final Object LOCK = new Object();
    private static final String[] CONTEXTS = {
        "meal:zhipu", "meal:qwen", "meal:gemini", "meal:custom",
        "coach:zhipu", "coach:qwen", "coach:gemini", "coach:custom",
    };

    private static String aliasFor(String context) {
        return ALIAS_PREFIX + context.replace(':', '_');
    }

    /**
     * 可用性自检不止建密钥：临时 probe 密钥真跑一遍加密→解密往返
     * （密钥永久失效往往建得出来、Cipher init 才爆），用完即删。
     * 顺带扫已有 per-field/旧 alias，永久失效的删掉（旧密文已不可恢复，
     * 留着只会让下次加密继续失败），失效上下文回给 JS 供提示重填。
     */
    @PluginMethod
    public void status(PluginCall call) {
        synchronized (LOCK) {
            try {
                probeRoundtrip();
                JSONArray invalidated = sweepInvalidatedKeys();
                call.resolve(new JSObject()
                    .put("available", true)
                    .put("algorithm", TRANSFORMATION)
                    .put("probe", "roundtrip")
                    .put("invalidated", invalidated));
            } catch (Exception e) {
                call.reject("Android Keystore 不可用");
            }
        }
    }

    private void probeRoundtrip() throws Exception {
        String probe = "hajiling-keystore-probe";
        try {
            String payload = encryptWith(getOrCreateKey(PROBE_ALIAS), "status-probe", probe);
            String back = decryptWith(getExistingKey(PROBE_ALIAS), "status-probe", payload);
            if (!probe.equals(back)) {
                throw new IllegalStateException("probe mismatch");
            }
        } catch (KeyPermanentlyInvalidatedException e) {
            // 上次崩溃残留的 probe 密钥已失效：删掉重建再试一次
            deleteKey(PROBE_ALIAS);
            String payload = encryptWith(getOrCreateKey(PROBE_ALIAS), "status-probe", probe);
            String back = decryptWith(getExistingKey(PROBE_ALIAS), "status-probe", payload);
            if (!probe.equals(back)) {
                throw new IllegalStateException("probe mismatch");
            }
        } finally {
            try { deleteKey(PROBE_ALIAS); } catch (Exception ignored) { }
        }
    }

    /** 扫已有密钥的永久失效：Cipher init 触发判定，失效 alias 删除并记录。 */
    private JSONArray sweepInvalidatedKeys() {
        JSONArray invalidated = new JSONArray();
        for (String context : CONTEXTS) {
            if (isPermanentlyInvalidated(aliasFor(context))) {
                invalidated.put(context);
                try { deleteKey(aliasFor(context)); } catch (Exception ignored) { }
            }
        }
        if (isPermanentlyInvalidated(LEGACY_ALIAS)) {
            invalidated.put("legacy");
            try { deleteKey(LEGACY_ALIAS); } catch (Exception ignored) { }
        }
        return invalidated;
    }

    private boolean isPermanentlyInvalidated(String alias) {
        try {
            SecretKey key = getExistingKey(alias);
            if (key == null) return false;
            Cipher cipher = Cipher.getInstance(TRANSFORMATION);
            cipher.init(Cipher.ENCRYPT_MODE, key);
            return false;
        } catch (KeyPermanentlyInvalidatedException e) {
            return true;
        } catch (Exception e) {
            // 其他异常不下失效结论，留给真正加解密时报错
            return false;
        }
    }

    @PluginMethod
    public void encrypt(PluginCall call) {
        String context = validContext(call.getString("context"));
        String value = call.getString("value");
        if (context == null || value == null || value.isEmpty()
                || value.length() > MAX_PLAINTEXT_CHARS) {
            call.reject("加密参数不合法");
            return;
        }
        synchronized (LOCK) {
            try {
                call.resolve(new JSObject().put("value", encryptInternal(context, value)));
            } catch (KeyPermanentlyInvalidatedException e) {
                // 本字段密钥永久失效：只删本字段 alias 重建再加密新 Key；
                // 本字段旧密文作废（用户重填），其余字段不受影响，不回退明文。
                try {
                    deleteKey(aliasFor(context));
                    call.resolve(new JSObject().put("value", encryptInternal(context, value)));
                } catch (Exception retryError) {
                    call.reject("API Key 加密失败，未保存");
                }
            } catch (Exception e) {
                call.reject("API Key 加密失败，未保存");
            }
        }
    }

    @PluginMethod
    public void decrypt(PluginCall call) {
        String context = validContext(call.getString("context"));
        String payload = call.getString("value");
        if (context == null || payload == null || payload.isEmpty()
                || payload.length() > MAX_PAYLOAD_CHARS) {
            call.reject("解密参数不合法");
            return;
        }
        synchronized (LOCK) {
            try {
                call.resolve(new JSObject().put("value", decryptInternal(context, payload)));
            } catch (Exception e) {
                call.reject("API Key 解密失败");
            }
        }
    }

    /** 只回尾号掩码：长 Key 尾 4 位、短 Key 尾 2 位、太短不露。明文不出原生侧。 */
    @PluginMethod
    public void mask(PluginCall call) {
        String context = validContext(call.getString("context"));
        String payload = call.getString("value");
        if (context == null || payload == null || payload.isEmpty()
                || payload.length() > MAX_PAYLOAD_CHARS) {
            call.reject("掩码参数不合法");
            return;
        }
        synchronized (LOCK) {
            try {
                String plain = decryptInternal(context, payload);
                call.resolve(new JSObject().put("tail", tailOf(plain)));
            } catch (Exception e) {
                call.reject("API Key 解密失败");
            }
        }
    }

    private String encryptInternal(String context, String plaintext) throws Exception {
        return encryptWith(getOrCreateKey(aliasFor(context)), context, plaintext);
    }

    private String encryptWith(SecretKey key, String context, String plaintext)
            throws Exception {
        Cipher cipher = Cipher.getInstance(TRANSFORMATION);
        cipher.init(Cipher.ENCRYPT_MODE, key);
        cipher.updateAAD(aad(context));
        byte[] iv = cipher.getIV();
        if (iv == null || iv.length != IV_BYTES) {
            throw new IllegalStateException("unexpected IV");
        }
        byte[] cipherBytes = cipher.doFinal(plaintext.getBytes(StandardCharsets.UTF_8));
        byte[] joined = new byte[iv.length + cipherBytes.length];
        System.arraycopy(iv, 0, joined, 0, iv.length);
        System.arraycopy(cipherBytes, 0, joined, iv.length, cipherBytes.length);
        return Base64.encodeToString(joined, Base64.NO_WRAP);
    }

    /**
     * 解密先试 per-field alias，失败再试旧共用 alias（旧版密文）。
     * 两把都解不开才抛错；解密不新建密钥，免得空 alias 污染回退判断。
     */
    private String decryptInternal(String context, String payload) throws Exception {
        Exception last = null;
        for (String alias : new String[] {aliasFor(context), LEGACY_ALIAS}) {
            SecretKey key = getExistingKey(alias);
            if (key == null) continue;
            try {
                return decryptWith(key, context, payload);
            } catch (Exception e) {
                last = e;
            }
        }
        if (last != null) throw last;
        throw new IllegalStateException("no key for context");
    }

    private String decryptWith(SecretKey key, String context, String payload)
            throws Exception {
        if (key == null) throw new IllegalStateException("key missing");
        byte[] joined = Base64.decode(payload, Base64.NO_WRAP);
        if (joined.length <= IV_BYTES + GCM_TAG_BITS / 8) {
            throw new IllegalArgumentException("payload too short");
        }
        byte[] iv = Arrays.copyOfRange(joined, 0, IV_BYTES);
        byte[] cipherBytes = Arrays.copyOfRange(joined, IV_BYTES, joined.length);
        Cipher cipher = Cipher.getInstance(TRANSFORMATION);
        cipher.init(Cipher.DECRYPT_MODE, key,
            new GCMParameterSpec(GCM_TAG_BITS, iv));
        cipher.updateAAD(aad(context));
        return new String(cipher.doFinal(cipherBytes), StandardCharsets.UTF_8);
    }

    private byte[] aad(String context) {
        return ("hajiling-fitness:ai-key:v1:" + context)
            .getBytes(StandardCharsets.UTF_8);
    }

    private String tailOf(String plain) {
        int len = plain.length();
        if (len > 8) return plain.substring(len - 4);
        if (len > 4) return plain.substring(len - 2);
        return "";
    }

    /** 上下文白名单：meal/coach × 四家服务商，和 JS 侧 AI_KEY_CONTEXTS 对齐。 */
    private String validContext(String context) {
        if (context == null) return null;
        for (String known : CONTEXTS) {
            if (known.equals(context)) return context;
        }
        return null;
    }

    private KeyStore loadKeyStore() throws Exception {
        KeyStore keyStore = KeyStore.getInstance("AndroidKeyStore");
        keyStore.load(null);
        return keyStore;
    }

    /** 只取已有密钥（解密/自检用），没有返回 null，绝不顺手新建。 */
    private SecretKey getExistingKey(String alias) throws Exception {
        KeyStore keyStore = loadKeyStore();
        if (!keyStore.containsAlias(alias)) return null;
        KeyStore.Entry entry = keyStore.getEntry(alias, null);
        if (entry instanceof KeyStore.SecretKeyEntry) {
            return ((KeyStore.SecretKeyEntry) entry).getSecretKey();
        }
        // 别名被别的类型占用：删掉，避免一直失败。
        keyStore.deleteEntry(alias);
        return null;
    }

    private SecretKey getOrCreateKey(String alias) throws Exception {
        SecretKey existing = getExistingKey(alias);
        if (existing != null) return existing;
        return generateKey(loadKeyStore(), alias);
    }

    private SecretKey generateKey(KeyStore keyStore, String alias) throws Exception {
        // 有 StrongBox（独立安全芯片）的机型优先用，没有就普通 Keystore。
        // 部分厂商 ROM 把 StrongBox 不支持包装成 ProviderException /
        // KeyStoreException / IllegalArgumentException 而非
        // StrongBoxUnavailableException：StrongBox 尝试阶段任何异常都
        // 清理残留别名后回退普通 Keystore，只要非 StrongBox 能成就不阻塞。
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
            try {
                return generateKeyInternal(alias, true);
            } catch (Exception e) {
                try {
                    if (keyStore.containsAlias(alias)) {
                        keyStore.deleteEntry(alias);
                    }
                } catch (Exception ignored) { }
            }
        }
        return generateKeyInternal(alias, false);
    }

    private SecretKey generateKeyInternal(String alias, boolean strongBox)
            throws Exception {
        KeyGenerator generator = KeyGenerator.getInstance(
            KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore");
        KeyGenParameterSpec.Builder builder = new KeyGenParameterSpec.Builder(
                alias,
                KeyProperties.PURPOSE_ENCRYPT | KeyProperties.PURPOSE_DECRYPT)
            .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
            .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
            .setKeySize(256)
            .setRandomizedEncryptionRequired(true);
        if (strongBox && Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
            builder.setIsStrongBoxBacked(true);
        }
        generator.init(builder.build());
        return generator.generateKey();
    }

    private void deleteKey(String alias) throws Exception {
        KeyStore keyStore = loadKeyStore();
        if (keyStore.containsAlias(alias)) {
            keyStore.deleteEntry(alias);
        }
    }
}
