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
    exercises.ts   动作库（113 动作：肌群/要点/常见错误/替代/进阶退阶）
    exercise3d.ts  TalktoFit 3D 映射（113 全覆盖，93 精确/20 近似明示）+
                   全套打包清单；talktofit-manifest.json 全套 542 文件哈希清单
                   （构建时压成 talktofit-full.zip 约 34.7MB 进 APK）
  player3d/        TalktoFit Web 播放器 vendored（MIT，锁定 commit；注入式
                   加载/DPR 封顶/旋转+双指缩放平移/正误绿红），three 懒加载 chunk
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
    setInput.ts    训练页重量/次数输入解析 + 打卡后后续组带入实际值
    backup.ts      完整备份结构校验清洗（缺字段补默认、坏结构拒绝）
    backupReminder.ts 备份提醒（>30天提醒、延后7天，prefs 记导出日）
    backupCrypto.ts 备份可选密码加密（PBKDF2+AES-256-GCM 信封，导入识别解密）
    muscleMap.ts   肌肉图适配（muscle-map 包映射/色阶）；muscle.ts 含恢复状态估算
    voiceCommand.ts/voiceAi.ts 语音指令解析 + 未知句 AI 兜底（确认后执行）
    shareImage.ts/artFont.ts 分享图四款 + 129 张 zine 底图池 + 书法字体子集
    reminder.ts    训练日提醒排期（计划星期/已练跳过/未来 21 天）
    format.ts     日期格式化统一入口（pad2/ymd/ym）
  data/
    repository.ts  存储仓储接口；现 localStorage（键 hajiling-fitness-v1），
                   TODO SQLite + Supabase 同步（开练前一周注册，勿提前）
  native/
    island.ts      灵动岛 JS 桥：内容生成（iconState 三姿势）+ 动作队列消费
    feedback.ts    震动、休息到点本地通知
    exercise3dAssets.ts 3D 数据加载：全套包内按需解压单个文件（fflate），
                   包缺失才回退 CDN 下载+Filesystem Cache 缓存
  pages/         页面：Home/Plan/Train/Food/More/Coach/Settings/Onboarding/
                 Muscle/Library/Superset/Stats/Tutorial/Profile（数字档案，入口固定首页最开头）
  components/    sheets（弹层）/ bits / planTools / warmup / Tour /
                 ExerciseFigure（小人演示）/ GlassTabBar（液态玻璃底栏）
  store.tsx      全局状态组装层（AppState/路由/toast/弹层/写盘防抖），
                 职责拆在 store/ 下：context（类型+useApp）、useWorkout（训练编排）、
                 useRestTimer（休息计时）、useIslandSync（岛同步+按钮消费）、
                 useReminders（训练日提醒）、useLedger（饮食/体重/照片/设置）、
                 useImportExport（导入导出/重置/快照/向导落账）。
                 训练状态变换是 core/workoutMachine.ts 纯函数（有单测）。
  App.tsx        刊头、开屏、底栏、自动更新检查挂载；非首屏页 React.lazy
                 （附录子页/教练/设置/向导），底栏五页随主包
  styles.css     样式 @import 入口，分片在 styles/01~13（顺序即级联顺序勿调）；
                 颜色全走 token（01 浅色+固定色+RGB 三元组，04 深色，07 节日/简洁；
                 无绿色，朱砂唯一强调色）
tests/           vitest 单测，与 core 模块对应（50+ 文件 550+ 用例）
scripts/
  apply-android-config.py  CI 生成 android/ 后注入：版本号、签名、图标、
                           scripts/native/ 下全部 Java 类（岛/耳机语音/密钥/外链/更新下载…）、
                           桌面长按快捷方式 shortcuts.xml、
                           Manifest 权限与 Receiver 注册、R8 shrinkResources +
                           proguard keep + res/raw/keep.xml（岛图标字符串引用防删）
                           （幂等，可重跑）
  check.mjs      零依赖自检：死字段/未用导出/styles 死类/版本一致性；
                 npm run check = check.mjs + ESLint（react-hooks 两条核心规则，
                 Babel parser 解析 TS——typescript-eslint 暂不支持 TS7）
version.json     更新清单（version/versionCode/notes/apkUrl），随代码推 main，
                 App 经 raw.githubusercontent 读取（jsDelivr CDN 兜底）
.github/workflows/build-apk.yml  CI：测试→构建→生成 android→注入→签名打包
```

`android/` 不进仓库：二进制 wrapper/图标无法经连接器推送，CI 现场
`cap add android` 生成后由 apply 脚本注入。本地 `android/` 只是模拟验证残留。

## 数据流

- 唯一数据源：`store.tsx` 的 `AppState`，变更经 `core/draft.produce`
  copy-on-write 增量分支更新（只克隆被写分支，未碰分支共享引用），
  写盘经 300ms 防抖合并后 `repository.save` 写 localStorage
  （键 `hajiling-fitness-v1`，**永不改名**，改名=用户数据丢失）；
  切后台/记账完成/照片增删立即 flush，导入/恢复/重置同步写盘前
  cancel 待写，防旧状态覆盖。
- 热量账本：`FoodEntry.kcal` 可选（旧记录无字段按 0），目标热量
  `core/calories` 按方向估算（维持=体重×33，增肌+300/减脂−400，
  `settings.kcalTarget` 手动优先）；拍照识别同时估 kcal。
- 进度照片：文件经 `@capacitor/filesystem` 存 Directory.Data
  `progress-photos/<id>.jpg`，状态只存 `{id,date,path}` 元数据，
  绝不 base64 进 localStorage；备份 JSON 只带元数据不带文件，
  换机导入后文件缺失显示占位；删照片同步删文件，重置账本清文件。
- 偏好独立键 `hajiling-fitness-prefs`；主题 `hajiling-fitness-theme`；
  教练已读 `hajiling-fitness-coach-seen`。AI Key 只存 prefs、本机，
  不进导出备份、不进仓库；Android 上 prefs 里是 `keystore:v1:` 前缀的
  AES-256-GCM 密文（`SecureSecretsPlugin`，密钥在 Android Keystore
  不可导出、AAD 绑用途+服务商），调用 AI 前才经 `native/secrets`
  解密，设置页只显示尾号掩码、修改需重新填写整串；旧版明文启动时
  自动迁移加密，迁移失败保留明文重试、新填加密失败不回退明文；
  网页预览无 Keystore 降级明文并在设置页明示。
- 导入统一入口 `store.importAnyText`：自家备份 / openGym / 简易计划格式
  三路自动识别。备份先经 `core/backup.validateBackup` 完整校验
  （缺字段补默认，food:null / sessions 缺 entries / active 半截等坏结构
  明确拒绝且不写盘）；任何导入覆盖前自动快照当前账本到
  `hajiling-fitness-import-snapshot`，设置·数据可恢复（恢复前再快照，
  可来回切）。设置可重置为空白账本（二次确认，重置前留快照）；
  页面崩溃由 ErrorBoundary 兜底（导出原始账本/重置，不白屏）。
  本地账本读入也过同一校验，坏原文隔离到
  `hajiling-fitness-corrupt-backup` 后以空白账本开 App。
  导出可加密码加密（设置·数据「加密导出备份」，PBKDF2+AES-GCM，
  密码不保存、忘了无法恢复）；导入识别加密信封、输密码解密后
  仍走同一校验+快照。自定义 AI 接口必须 https（localhost 回环除外），
  Key 不走明文。PR 本场同动作同类型只报最高一条；徒手动作按单组
  次数判 PR 并上 PR 榜。教练诊断含停滞判定（≥4 次、跨 ≥3 周、
  近 3 次最好成绩未超之前），AI 教练卡含结构化 AI 周报生成。
- 训练日提醒：prefs `workoutReminder` + `workoutReminderTime`（默认
  17:00），`core/reminder` 按 routines weekday 排未来 21 天一次性
  本地通知（同日合并、今天已练/进行中跳过、时刻已过不补发），
  `native/feedback.syncWorkoutReminders` 整段取消重排（id 2000 段，
  渠道「训练日提醒」）；计划/记录变化 store 自动重排，关开关取消。
  网页无本地通知，设置页明确提示并回退开关。
- 页面只读 store context + 调 store 动作；纯计算下沉 core，页面不写业务规则。

## 原生注入机制（重要）

Java 原生类独立放在 `scripts/native/*.java`（Island/IslandActionReceiver/
Shortcut/EarbudVoice/EarbudMediaService/MediaButtonReceiver/SecureSecrets/
ExternalLink/UpdateDownload），`apply-android-config.py`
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
- **`registerPlugin(...)`（全部插件）必须插在 `super.onCreate()` 之前**：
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
设置/附录可手动查。源顺序：raw.githubusercontent（无缓存）→ jsDelivr CDN（国内通，有缓存延迟）。
清单 `version.json` 校验：version 合法、apkUrl 必须 https。
有新版弹层 → 点下载先自动备份（快照+导出升级前备份文件）→ 应用内后台下载（原生 UpdateDownloadPlugin，系统 DownloadManager，进度条+通知栏进度，关弹层继续）→ 完成自动拉起系统安装器覆盖安装（同签名钥匙，数据保留）；未知来源未授权先跳系统设置，浏览器下载仅作兜底按钮。

## 发版流程

1. 改版本号四处同步：`src/core/seed.ts` APP_VERSION、
   `scripts/apply-android-config.py` versionName + **versionCode 递增**、
   `version.json` version/versionCode/notes/apkUrl、package.json（顺手）。
   跑 `npm run check` 验一致性。
2. `npm run build` + `npm test` 全过。
3. **推包闸门：用户点头才推**（见 CLAUDE.md）。推送走连接器 push-files，
   路径文件 NUL 分隔且以 NUL 结尾；推前删 `scripts/__pycache__`。
4. workflow 文件连接器推不了（无 workflows 权限）：改
   `.github/workflows/build-apk.yml` 需用户在 GitHub 网页端粘贴整份，
   把粘贴内容备好给他。
5. CI：自检（check+test，TZ=Asia/Shanghai）→ 打签名包（Secrets:
   KEYSTORE_BASE64/KEYSTORE_PASSWORD/KEY_ALIAS/KEY_PASSWORD）→
   push main 且 version.json 升版时自动建/更新 GitHub Release
   （资产 app-release.apk + SHA256SUMS.txt），不用手动打 tag；
   没升版且同版 Release 已有 APK 则跳过，缺失则补发。
   产物 artifact `hajiling-fitness-release-apk`。
   推包体积大时分批：资产批先、代码批后，避免代码先到触发 CI
   时底图 b64 还没齐（ENOENT）与单请求 413。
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
- [ ] 训练页连续输入 62.5 不失焦；删空/输一半点打卡不写坏值；
      改第一组重量打卡后，后面预填组自动跟上
- [ ] 导入坏备份（改 food 为 null）明确报错且原数据不动；
      导入好备份后设置·数据能恢复导入前数据；重置二次确认后空白
- [ ] P2 手账工具：智能添加确认写入、自定义动作、计划编辑/轮换、
      围度趋势、历史编辑补记、分享图 PNG、里程碑、教练记忆
- [ ] 训练中换同肌群动作；数据分析 e1RM 趋势；教练减载/记忆文案
- [ ] 语音智能添加与耳机媒体键（FreeBuds 5i）：WebView 不支持时
      明确提示且文字版可用；休息播报开关生效
- [ ] 训练日提醒开：训练日到点通知（可把时刻改到 1 分钟后验）；
      今天已练不提醒；关开关后不再提醒

## 已知取舍

- localStorage 静默失败（存储满）不挡训练；SQLite 接入后解决。
- 休息计时不持久化：杀进程后计时丢失（岛队列的跳过/+15 会被忽略，
  记录本组不受影响）。
- logo/图标已外置（2026-12-25）：主包 835→445kB。logo PNG 以
  .b64 文本存仓库、构建时解码生成，推包无二进制文件。
- Supabase/网页重后台：开练前一周再注册接入，现在不提前开户。

## P2（2026-12-26 攒批）

- `core/p2.ts` 纯逻辑：同肌群替代、围度趋势、减载检测、轮换下一次、
  智能添加解析、e1RM 趋势、里程碑、教练记忆、周总结、计划移动。
- 附录「手账工具」页（懒加载）承接智能添加/自定义动作/计划编辑/
  围度/历史编辑补记/分享图/里程碑/教练记忆；训练页换动作、
  教练页减载与记忆、数据分析 e1RM 定点接入。
- 新账本字段均可选（customExercises/measurements/coachMemories/
  settings.planMode），备份校验同步，旧备份可导。
- 语音/耳机走原生 EarbudVoicePlugin（MediaSession 媒体键+Manifest MediaButtonReceiver+mediaPlayback|microphone 前台服务 MediaStyle 通知+静音 AudioTrack 真实播放四层接管、按键诊断落盘设置状态入口可查最近键码/时间/来源、只接播放/暂停键触发 SpeechRecognizer 离线优先识别、TextToSpeech 中文播报），Web Speech/MediaSession 兜底；分享走
  Web Share files，均为系统能力降级：不支持时明示，文字/下载兜底。

- 返回键：App 内导航栈（core/navigation 纯逻辑）——本地弹层（展开卡/引导/向导/详情，useBackHandler 注册）→ sheet 栈 → 页面栈 → 兜底父页 → 首页双击退出（提示+2 秒窗）；原生 @capacitor/app backButton，网页 history 哨兵+popstate 同步。
- TODO 12-28 Supabase+存储迁移做完且真机没问题后，重写使用教程。
