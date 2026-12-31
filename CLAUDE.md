# CLAUDE.md — 给 AI 协作者的规矩

「二十斤」健身 App。动手前先读 `docs/ARCHITECTURE.md`（项目地图、数据流、
原生注入、发版流程、真机验收清单），本文件只写规矩，不重复架构。

## 铁律

1. **推包闸门**：本地改完先攒着，**用户明确点头才推 GitHub**。
   用户说「先不推/给我看不推/暂时不推」就停在本地；预览和真机不是一回事，
   没在用户手机上验证过的功能不许说「已好」，说清哪部分待真机实测。
2. **数据键不动**：`hajiling-fitness-v1`（主数据）、`hajiling-fitness-prefs`、
   `hajiling-fitness-theme`、`hajiling-fitness-coach-seen` 永不改名。
   prefs 新增字段必须给默认值 + 坏值回退，旧数据无字段不能崩。
3. **无绿色**：任何界面/主题/图标不许出现绿色（含节日主题：端午用米黄粽纸+墨色）。
   朱砂红 `#d9481f` 是唯一饱和强调色；纸面 `#f2ecdd`、卡片 `#faf5e9`、
   墨 `#29241d`、3px 圆角、硬阴影。浅/深/简洁三模式都要适配。
4. **节日主题是隐藏彩蛋**：不加开关、界面文案和教程不说破；
   简洁模式只保留春节组切换。节日只认中国节日。
5. **密钥不进聊天/仓库**：AI Key 用户在 App 设置里填，Android 上以
   Keystore AES-GCM 密文存本机 prefs（设置页只显尾号、改需重填），
   不进导出备份；网页预览明文降级必须明示。签名 keystore 密码只在用户手里的文件，
   不写进代码、文档、提交信息。

## 代码规矩

- **core 纯函数配单测**：新逻辑放 `src/core/`，写成纯函数，
  同步加 `tests/` 用例；页面组件只做渲染和调用，不写业务规则。
- 全 TypeScript 严格模式：零 `any`、零 ts-ignore，别开这个口子。
- 不加新依赖，除非先说明理由并经用户同意（现依赖为 Capacitor 插件族 + React + muscle-map，见 package.json）。
- 改完必跑：`npm run build`、`npm test`、`npm run check`，三样全过才交付；
  check 报的死类/死字段删前人工确认（粗查有误报，动态拼接类名除外）。
- 底栏液态玻璃是点按切换、**不做拖拽**；训练卡片只点按、滑动只是飞走动画。
- 训练页一屏显示全部、不用滑动；完成行永远可见。

## 原生/Java 注入注意事项

- Java 插件在 `scripts/native/*.java`，apply 脚本只拷贝注入；本地不编译、靠 CI。
  改 Java 前读 ARCHITECTURE 的「原生注入机制」一节。
- **`registerPlugin(...)` 必须在 `super.onCreate()` 之前**，之后注册永不生效
  且错误会被 JS catch 吞掉（已踩坑，见架构文档）。
- 注入脚本必须幂等：改完用模拟工程双跑验证（registerPlugin 1 处、
  Receiver 1 处、Manifest XML 合法、Java 括号配平）。
- 岛/通知失败不许静默吞：测试按钮要报具体错误；训练中失败不打扰用户。
- 耳机只认双击（用户决定）：单击不触发语音，来电接听键 HEADSETHOOK 与
  纯 PLAY/PAUSE 绝不拦截；分享图/备份兜底走原生分享面板，WebView 里
  不许用 blob 下载假报「已下载保存」。
- workflow 文件连接器推不了：需要改时把粘贴内容备好给用户网页端手改，
  不要假装已推。

## 发版

`version.json`（version + versionCode + apkUrl）为唯一版本来源；
`seed.ts` 的 `APP_VERSION` / `APP_VERSION_CODE` 与 `package.json` 的
`version` 须与之同步（`scripts/check.mjs` 把关，含 UI 硬编码旧版本扫描），
apply 脚本自动读 `version.json` 注入 Android 工程，不手改脚本里的版本。
流程与验收清单见 ARCHITECTURE「发版流程」；**推前逐项过
ARCHITECTURE「推版门槛清单台账」**（批准/版本同步/本地验证/推送内容/
workflow 顺序/CI 确认/真机验收七道门槛，缺一不推；台账四态：
已验/待验/暂缓/不做，记着≠做完）。
推前删 `scripts/__pycache__`（.pyc 过不了 UTF-8 检查）。

## 协作方式

- 用户中文短消息、纠正直接：被纠正立刻认、立刻改，不辩解。
- 先结论后短步骤；一次一个决定，给明确选项。
- 设计迭代先给预览、用户点头再推；他没点头的批次攒着并报清攒了什么。
- Supabase 开练前一周再注册，现在不要替他开户、不要连外部账号。
