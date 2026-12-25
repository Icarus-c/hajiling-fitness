# 二十斤 · 架构地图

给协作者（人或 AI）的项目地图。改代码前先读这里，再读 `CLAUDE.md` 的规矩。
（结构参考 openGym 的 docs/ARCHITECTURE.md + CLAUDE.md 双文档做法。）

## 这是什么

个人健身手账 App「二十斤」：Vite + React 19 + TypeScript + Capacitor 9，
打包 Android APK（appId `com.hajiling.fitness`），本地优先、无账号、无遥测。
网页预览与 App 共用同一份代码；原生能力（灵动岛、震动、通知、原生 HTTP）
在网页环境自动降级为 no-op。

## 目录职责

```
src/
  core/        纯逻辑层：无 React、无 DOM 依赖（除 appearance/theme 的 html 属性），
               每个模块配 tests/ 单测。新增逻辑先放这里。
    types.ts       全局数据模型（AppState/Routine/Session…）
    seed.ts        APP_VERSION + 空种子状态（新人无计划）
    logic.ts       双重进阶建议、PR 判定
    prefs.ts       偏好（键 hajiling-fitness-prefs）：主题/简洁/AI 配置/岛开关…
    theme.ts       浅/深/跟随系统（键 hajiling-fitness-theme）
    appearance.ts  节日主题应用（html[data-festival]）
    festival.ts    中国节日判定（农历 Intl + 锚点校正）与主题窗口
    calendar.ts / homeExpand.ts   首页展开卡数据
    templates.ts   新手/老手双模板库 + 强化变体
    planImport.ts  简易计划格式容错解析（任意 AI 可生成）
    opengym.ts     openGym 备份/计划格式互转
    exercises.ts   动作库（66 动作：肌群/要点/常见错误/替代）
    muscle.ts      肌肉量周统计（动作→肌群映射）
    superset.ts    超级组绑定清洗与打卡后决策
    stats.ts       数据分析（容量/1RM/热力图/PR）
    warmup.ts      热身递增组 + 动态热身 + 放松拉伸
    rest.ts        休息时长按动作自动（复合180/150、孤立90）
    coach.ts       离线教练规则 + AI 教练提示词拼装
    coachBadge.ts  教练「新建议」徽章（键 hajiling-fitness-coach-seen）
    ai.ts          AI 请求（拍照识餐/AI 教练；原生 CapacitorHttp 绕 CORS）
    islandActions.ts 岛按钮动作队列纯逻辑（去重/过期/场次校验）
    update.ts      应用内更新检查（版本比较/清单校验/双源拉取）
    time.ts / tour.ts / logo.ts   计时格式化 / 引导气泡定位 / Logo 静态路径
    format.ts     日期格式化统一入口（pad2/ymd/ym）
  data/
    repository.ts  存储仓储接口；现 localStorage（键 hajiling-fitness-v1），
                   TODO SQLite + Supabase 同步（开练前一周注册，勿提前）
  native/
    island.ts      灵动岛 JS 桥：内容生成（iconState 三姿势）+ 动作队列消费
    feedback.ts    震动、休息到点本地通知
  pages/         页面：Home/Plan/Train/Food/More/Coach/Settings/Onboarding/
                 Muscle/Library/Superset/Stats/Tutorial
  components/    sheets（弹层）/ bits / planTools / warmup / Tour /
                 ExerciseFigure（小人演示）/ GlassTabBar（液态玻璃底栏）
  store.tsx      全局状态中枢：AppState、页面路由、休息计时、岛同步、
                 岛动作执行、导入导出。职责偏重，Supabase 接入时再拆 hook。
  App.tsx        刊头、开屏、底栏、自动更新检查挂载
  styles.css     全局样式（zine 纸感 + 液态玻璃；无绿色，朱砂唯一强调色）
tests/           vitest 单测，与 core 模块对应（19 文件 200+ 用例）
scripts/
  apply-android-config.py  CI 生成 android/ 后注入：版本号、签名、图标、
                           IslandPlugin/IslandActionReceiver/ShortcutPlugin 三个 Java 类、
                           桌面长按快捷方式 shortcuts.xml、
                           Manifest 权限与 Receiver 注册（幂等，可重跑）
  check.mjs      零依赖自检：死字段/未用导出/styles 死类/版本一致性
version.json     更新清单（version/versionCode/notes/apkUrl），随代码推 main，
                 App 经 jsDelivr 读取（raw.githubusercontent 兜底）
.github/workflows/build-apk.yml  CI：测试→构建→生成 android→注入→签名打包
```

`android/` 不进仓库：二进制 wrapper/图标无法经连接器推送，CI 现场
`cap add android` 生成后由 apply 脚本注入。本地 `android/` 只是模拟验证残留。

## 数据流

- 唯一数据源：`store.tsx` 的 `AppState`，每次变更经 `repository.save`
  写 localStorage（键 `hajiling-fitness-v1`，**永不改名**，改名=用户数据丢失）。
- 偏好独立键 `hajiling-fitness-prefs`；主题 `hajiling-fitness-theme`；
  教练已读 `hajiling-fitness-coach-seen`。AI Key 只存 prefs、本机，
  不进导出备份、不进仓库。
- 导入统一入口 `store.importAnyText`：自家备份 / openGym / 简易计划格式
  三路自动识别。导出备份 JSON 可回导。
- 页面只读 store context + 调 store 动作；纯计算下沉 core，页面不写业务规则。

## 原生注入机制（重要）

三个 Java 类独立放在 `scripts/native/*.java`，`apply-android-config.py`
只负责拷贝注入生成工程。本地无 JDK 不编译，靠 CI 兜底——改 Java 必须格外小心：

- `IslandPlugin`：小米焦点通知（`miui.focus.param` param_v2 + pics）+
  Android 16 Live Update 晋升（POST_PROMOTED_NOTIFICATIONS +
  requestPromotedOngoing + ProgressStyle 反射）双写；通知渠道
  `training_island_v2` 在插件 load() 即创建。
- `IslandActionReceiver`：岛/通知按钮点击落盘 SharedPreferences 队列。
- `ShortcutPlugin`：桌面长按快捷方式（静态 shortcuts.xml 四项：开始训练/
  记体重/记一餐/数据分析，朱砂底白字形图标）目标暂存；冷启动
  handleOnNewIntent 与热启动 onNewIntent 同路暂存，JS 消费取走即清
  （`core/shortcut.ts` 解析、`native/shortcut.ts` 桥、App ShortcutHandler
  落点，向导期间暂缓消费）。
- **`registerPlugin(...)`（Island/Shortcut 两插件）必须插在 `super.onCreate()` 之前**：
  BridgeActivity 在 super.onCreate 里 load 插件，之后注册永不生效
  （2026-12-25 真机踩坑：通知从未发出且错误被静默吞）。
- 注入脚本幂等：双跑结果一致、旧错误顺序自动迁移。改脚本后用模拟工程
  （假 build.gradle/Manifest/MainActivity）双跑验证再交付。
- 图标 base64 外置 `scripts/assets/*.b64`，脚本读后解码：启动图标
  （朱砂印章）+ 岛三姿势企鹅（warmup 跑步机 / train 举杠铃 / rest 坐地）
  + 默认头肩，写 drawable-nodpi。App 内 logo 存
  `scripts/assets/logo-seal-512.b64` 文本（推包通道只支持 UTF-8），
  `npm run build` 前置 `scripts/decode-logo.mjs` 解码生成
  `public/logo-seal-512.png`（gitignore）静态文件（相对路径），不进 JS 包。

## 岛动作队列

按钮：训练态「记录本组/下一个动作」，休息态「暂停/+15S/跳过」
（标准 Notification.Action + 小米 miui.focus.action_* 双写）。

点击 → Receiver 写 SharedPreferences 队列（commit 同步落盘、同 id 不重复）
→ 进程活着时插件事件即时通知 JS；进程被杀则下次启动/回前台 drain。
JS 侧 `core/islandActions.ts` 三层防重复：队列内同 id 去重 →
已执行 id 存 localStorage（留最近 50）→ 一次消费最多一个 completeSet
和一个 nextExercise。动作带 `workoutStartedAt` 场次校验，过期（>2h）丢弃。
执行复用 store 现有逻辑（toggleSet/advanceAfterFly/timerPauseToggle 等），
打卡后岛内容由 store effect 自动刷新。

## 应用内更新检查

启动延迟 4 秒自动查（每天最多一次，prefs `lastUpdateCheck`），
设置/附录可手动查。源顺序：jsDelivr CDN（国内通）→ raw.githubusercontent。
清单 `version.json` 校验：version 合法、apkUrl 必须 https。
有新版弹层 → 系统浏览器打开 apkUrl 下载覆盖安装（同签名钥匙，数据保留）。

## 发版流程

1. 改版本号四处同步：`src/core/seed.ts` APP_VERSION、
   `scripts/apply-android-config.py` versionName + **versionCode 递增**、
   `version.json` version/versionCode/notes/apkUrl、package.json（顺手）。
   跑 `npm run check` 验一致性。
2. `npm run build` + `npm test` 全过。
3. **推包闸门：用户点头才推**（见 CLAUDE.md）。推送走连接器 push-files，
   路径文件 NUL 分隔且以 NUL 结尾；推前删 `scripts/__pycache__`。
4. workflow 文件连接器推不了（无 workflows 权限）：改
   `.github/workflows/build-apk.yml` 需用户在 GitHub 网页端手改，
   把粘贴内容备好给他。当前待办：四处 actions 升 v5（本地已改）、
   加 Release 发布步骤（tag vX.Y.Z、资产名 app-release.apk，
   否则 version.json 的 apkUrl 是 404）。
5. CI 打签名包（Secrets: KEYSTORE_BASE64/KEYSTORE_PASSWORD/KEY_ALIAS/
   KEY_PASSWORD），产物 artifact `hajiling-fitness-release-apk`。
   签名钥匙只有一把，丢了无法覆盖安装——文件在用户处妥善保管，
   密码永不进聊天/仓库。

## 真机验收清单（每版推后）

- [ ] 覆盖安装成功、旧数据还在（计划/记录/设置/AI Key）
- [ ] 系统设置通知类别有「训练进行中」；设置·训练「测试上岛通知」有反应
- [ ] 开始训练：岛展开三行文案+按钮，图标热身跑步机→训练举杠铃→休息坐地
- [ ] 岛上「记录本组」打卡并切休息倒计时；「暂停/+15S/跳过」可用
- [ ] 杀进程后点通知「记录本组」，重开 App 该组已打卡且只打一组
- [ ] 智谱/通义 AI 测试连接（原生 HTTP）；拍照识餐出结果
- [ ] 引导气泡首次出现（tourDone 未设时）；教程页可打开
- [ ] 应用内更新：手动检查有正确结果（已是最新/新版弹层）
- [ ] 长按桌面图标四快捷方式齐全；冷/热启动点击分别直达训练页/记体重
      弹层/饮食页记餐弹层/数据分析页，重复回前台不重复跳
- [ ] 浅/深/简洁模式、节日主题（节前 3 天）显示正常，无绿色

## 已知取舍

- localStorage 静默失败（存储满）不挡训练；SQLite 接入后解决。
- 休息计时不持久化：杀进程后计时丢失（岛队列的跳过/+15 会被忽略，
  记录本组不受影响）。
- logo/图标已外置（2026-12-25）：主包 835→445kB。logo PNG 以
  .b64 文本存仓库、构建时解码生成，推包无二进制文件。
- Supabase/网页重后台：开练前一周再注册接入，现在不提前开户。
