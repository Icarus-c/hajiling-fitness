/**
 * 二十斤印章 logo（Gemini 设计稿裁切，512px）。
 * 静态文件 public/logo-seal-512.png，不再 base64 内嵌进 JS 包
 * （原内嵌占主包约 390kB）。BASE_URL 为 "./"（vite base），
 * Capacitor file 协议与网页预览都走相对路径。
 * 推包通道只支持 UTF-8 文本：PNG 以 base64 文本存
 * scripts/assets/logo-seal-512.b64，npm run build 前置
 * scripts/decode-logo.mjs 解码生成 public/logo-seal-512.png
 * （已 gitignore，勿提交二进制、勿把 base64 塞回 JS）。
 */
export const LOGO_URL = `${import.meta.env.BASE_URL}logo-seal-512.png`;
