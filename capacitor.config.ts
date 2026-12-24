import type { CapacitorConfig } from "@capacitor/cli";

const config: CapacitorConfig = {
  appId: "com.hajiling.fitness",
  appName: "二十斤",
  webDir: "dist",
  plugins: {
    // 原生 HTTP：AI 请求绕开 WebView CORS（智谱接口不带 CORS 头，fetch 会被拦）
    CapacitorHttp: { enabled: true },
  },
};

export default config;
