# 增肌变壮 · 健身 App（v0.3 工程版）

全面替代 openGym 的个人健身 App：全身 A/B/C（周一三五）、双重递进建议带理由、
逐组打卡、休息计时震动+通知、蛋白质/体重账本、离线规则教练、openGym JSON 导入导出。
设计为 zine 纸质编辑风 + 液态玻璃底栏，与健身空间同一套语言。

技术栈：Vite + React + TypeScript + Capacitor 9（Android）。数据本地优先
（当前 localStorage，仓储层已抽象，v0.4 换 SQLite + Supabase 同步，接口不变）。

## 本地运行（网页预览）

需要 Node 24+。

```bash
npm install
npm run dev      # 开发预览
npm test         # 单元测试（核心逻辑 / openGym 往返 / 教练）
npm run build    # 构建 dist/
```

## GitHub 云端打包 APK（不用自己电脑）

工程已含 `.github/workflows/build-apk.yml` 和 `android/` 工程。步骤：

1. **建仓库**：在 GitHub 新建一个仓库（建议 Private），把本目录全部文件推上去
   （`node_modules/`、`dist/` 已在 .gitignore 里，不用推）。
2. **生成签名钥匙**（只需一次，见下一节），把 keystore 文件转成 base64：
   - Mac/Linux：`base64 -i release.keystore | pbcopy`（或重定向到文件）
   - Windows PowerShell：`[Convert]::ToBase64String([IO.File]::ReadAllBytes("release.keystore")) | Set-Clipboard`
3. **配 Secrets**：仓库页面 → Settings → Secrets and variables → Actions →
   New repository secret，依次添加四个：
   - `KEYSTORE_BASE64`：上一步的 base64 文本
   - `KEYSTORE_PASSWORD`：keystore 密码
   - `KEY_ALIAS`：钥匙别名
   - `KEY_PASSWORD`：钥匙密码
4. **触发打包**：push 到 `main` 分支会自动跑；也可以在仓库 Actions 页手动
   Run workflow。流程：Node 24 + JDK 21 + Android SDK → `npm ci` → 测试 →
   `npm run build` → `cap sync android` → `gradle assembleRelease`（签名）。
5. **下载 APK**：Actions 里点开这次运行，在 Artifacts 下载
   `hajiling-fitness-release-apk`，解压得到 APK，传到手机安装
   （首次需允许「未知来源」安装）。

> 没配签名 Secrets 也能跑，但产物会降级为 debug 包，Artifact 名带
> `DEBUG-UNSIGNED` 标注，只能临时装机验证，**不能当正式版用**
> （之后正式签名包无法覆盖安装 debug 包，得先卸载）。

## 签名钥匙：生成与备份警告

生成（需要 JDK 的 keytool，装了 Android Studio 或 JDK 21 都有）：

```bash
keytool -genkeypair -v -keystore release.keystore -alias hajiling \
  -keyalg RSA -keysize 2048 -validity 10000
```

按提示设密码并填信息（姓名组织随便填，个人 App 不影响）。

**⚠️ 备份警告**：所有版本必须用同一把签名钥匙，覆盖安装（更新）才不会失败。
keystore 文件和密码一旦丢失，就只能卸载重装，App 内本地数据会没
（靠导出的备份 JSON / 以后的 Supabase 同步恢复）。请至少存两份：
一份在自己电脑/网盘，一份交给哈基灵存保险库。keystore 文件本身
**不要提交进 Git 仓库**（.gitignore 已拦 `*.keystore`），只通过 Secrets 注入。

## 与 openGym 并行验证清单（删 openGym 前逐项核对）

- [ ] 导入 openGym 备份 JSON：计划 A/B/C、周一三五、16 个动作与 openGym 一致
- [ ] 体重记录、目标 65.2kg、休息 150 秒导入正确
- [ ] 完整练一场：建议重量/次数与理由可信，逐组打卡顺手
- [ ] 休息计时到点震动 + 通知可靠（锁屏、切后台各试一次）
- [ ] 热身组、RIR、PR 判定、杠铃片计算无误
- [ ] 记一餐蛋白质进度、记体重趋势正常
- [ ] 教练页：本周复盘数字与实际一致，复制复盘文本能粘贴发送
- [ ] 导出 openGym 计划 JSON，能导回 openGym 且内容一致
- [ ] 导出完整备份 JSON 并妥善保存
- [ ] 并行用一周，数据核对无误后再删 openGym

## 目录结构

```
src/core/       纯逻辑：双重递进、PR、1RM、杠铃片、openGym 兼容、规则教练
src/data/       仓储层（localStorage 实现，SQLite/Supabase 接口预留）
src/native/     Capacitor 原生能力封装（Haptics / LocalNotifications，Web 降级）
src/components/ 玻璃底栏、弹层、计时器等
src/pages/      首页 / 计划 / 训练（卡片叠）/ 饮食 / 附录 / 教练
tests/          vitest 单元测试
android/        Capacitor 生成的 Android 工程（纳入仓库）
.github/        GitHub Actions 云端打包
```

<!-- signed release -->

<!-- signed release retry -->
