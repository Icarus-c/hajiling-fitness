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
 */
@CapacitorPlugin(name = "SecureSecrets")
public class SecureSecretsPlugin extends Plugin {
    private static final String KEY_ALIAS = "hajiling_ai_keys_v1";
    private static final String TRANSFORMATION = "AES/GCM/NoPadding";
    private static final int GCM_TAG_BITS = 128;
    private static final int IV_BYTES = 12;
    private static final int MAX_PLAINTEXT_CHARS = 8192;
    private static final int MAX_PAYLOAD_CHARS = 16384;
    private static final Object LOCK = new Object();

    @PluginMethod
    public void status(PluginCall call) {
        synchronized (LOCK) {
            try {
                getOrCreateKey();
                call.resolve(new JSObject()
                    .put("available", true)
                    .put("algorithm", TRANSFORMATION));
            } catch (Exception e) {
                call.reject("Android Keystore 不可用");
            }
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
                // 旧密钥永久失效（锁屏方式变更等）：删掉重建再加密新 Key；
                // 旧密文随之作废，用户重新填写即可，不回退明文。
                try {
                    deleteKey();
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
        Cipher cipher = Cipher.getInstance(TRANSFORMATION);
        cipher.init(Cipher.ENCRYPT_MODE, getOrCreateKey());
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

    private String decryptInternal(String context, String payload) throws Exception {
        byte[] joined = Base64.decode(payload, Base64.NO_WRAP);
        if (joined.length <= IV_BYTES + GCM_TAG_BITS / 8) {
            throw new IllegalArgumentException("payload too short");
        }
        byte[] iv = Arrays.copyOfRange(joined, 0, IV_BYTES);
        byte[] cipherBytes = Arrays.copyOfRange(joined, IV_BYTES, joined.length);
        Cipher cipher = Cipher.getInstance(TRANSFORMATION);
        cipher.init(Cipher.DECRYPT_MODE, getOrCreateKey(),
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
        switch (context) {
            case "meal:zhipu":
            case "meal:qwen":
            case "meal:gemini":
            case "meal:custom":
            case "coach:zhipu":
            case "coach:qwen":
            case "coach:gemini":
            case "coach:custom":
                return context;
            default:
                return null;
        }
    }

    private SecretKey getOrCreateKey() throws Exception {
        KeyStore keyStore = KeyStore.getInstance("AndroidKeyStore");
        keyStore.load(null);
        if (keyStore.containsAlias(KEY_ALIAS)) {
            KeyStore.Entry entry = keyStore.getEntry(KEY_ALIAS, null);
            if (entry instanceof KeyStore.SecretKeyEntry) {
                return ((KeyStore.SecretKeyEntry) entry).getSecretKey();
            }
            // 别名被别的类型占用：删掉重建，避免一直失败。
            keyStore.deleteEntry(KEY_ALIAS);
        }
        return generateKey(keyStore);
    }

    private SecretKey generateKey(KeyStore keyStore) throws Exception {
        // 有 StrongBox（独立安全芯片）的机型优先用，没有就普通 Keystore。
        // 部分厂商 ROM 把 StrongBox 不支持包装成 ProviderException /
        // KeyStoreException / IllegalArgumentException 而非
        // StrongBoxUnavailableException：StrongBox 尝试阶段任何异常都
        // 清理残留别名后回退普通 Keystore，只要非 StrongBox 能成就不阻塞。
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
            try {
                return generateKeyInternal(true);
            } catch (Exception e) {
                try {
                    if (keyStore.containsAlias(KEY_ALIAS)) {
                        keyStore.deleteEntry(KEY_ALIAS);
                    }
                } catch (Exception ignored) { }
            }
        }
        return generateKeyInternal(false);
    }

    private SecretKey generateKeyInternal(boolean strongBox) throws Exception {
        KeyGenerator generator = KeyGenerator.getInstance(
            KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore");
        KeyGenParameterSpec.Builder builder = new KeyGenParameterSpec.Builder(
                KEY_ALIAS,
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

    private void deleteKey() throws Exception {
        KeyStore keyStore = KeyStore.getInstance("AndroidKeyStore");
        keyStore.load(null);
        if (keyStore.containsAlias(KEY_ALIAS)) {
            keyStore.deleteEntry(KEY_ALIAS);
        }
    }
}
