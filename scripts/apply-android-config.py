#!/usr/bin/env python3
"""Apply version + signing config to a freshly generated Capacitor android/ project.
CI regenerates android/ with `cap add android` (binary wrapper/icons are not committed),
then runs this script so version and signing match the release setup. Idempotent."""
import base64, json, pathlib, re, sys

# 版本单一来源：version.json（version + versionCode），不再手写死两处
_manifest = json.loads(pathlib.Path("version.json").read_text())
_version = str(_manifest["version"])
_version_code = int(_manifest["versionCode"])

path = pathlib.Path("android/app/build.gradle")
text = path.read_text()

text = re.sub(r"versionCode \d+", f"versionCode {_version_code}", text)
text = re.sub(r'versionName "[^"]*"', f'versionName "{_version}"', text)

signing = """    signingConfigs {
        release {
            def ksPath = System.getenv("KEYSTORE_PATH")
            if (ksPath) {
                storeFile file(ksPath)
                storeType "PKCS12"
                storePassword System.getenv("KEYSTORE_PASSWORD")
                keyAlias System.getenv("KEY_ALIAS")
                keyPassword System.getenv("KEY_PASSWORD")
            }
        }
    }
"""
if "signingConfigs" not in text:
    text = text.replace("    buildTypes {", signing + "    buildTypes {", 1)

if "signingConfig signingConfigs.release" not in text:
    text = text.replace(
        "            minifyEnabled true",
        "            minifyEnabled true\n"
        '            if (System.getenv("KEYSTORE_PATH")) {\n'
        "                signingConfig signingConfigs.release\n"
        "            }",
        1,
    )

# R8：模板已有 minifyEnabled true，再开 shrinkResources 删未用资源。
# 岛图标靠 getIdentifier 字符串引用（见 IslandPlugin），shrink 看不见，
# 靠下面注入的 res/raw/keep.xml 保住；插件类靠 proguard keep 规则保住。
if "shrinkResources" not in text:
    text = text.replace(
        "            minifyEnabled true",
        "            minifyEnabled true\n            shrinkResources true",
        1,
    )

path.write_text(text)
print(f"android config applied: versionCode {_version_code}, versionName {_version}, signing from env, R8 shrink")

# R8 keep 规则：Capacitor 自带 consumer rules 已保 @CapacitorPlugin 类与
# PluginMethod 注解方法，这里再显式保自家注入的类（岛/快捷方式/密钥插件
# 靠反射按名调用、接收器靠 Manifest 字符串），双保险防 R8 full mode 误删改名。
_PROGUARD = pathlib.Path("android/app/proguard-rules.pro")
_KEEP_RULES = """
# ---- 二十斤注入插件 keep（apply-android-config.py）----
-keep class com.hajiling.fitness.MainActivity { *; }
-keep class com.hajiling.fitness.IslandPlugin { *; }
-keep class com.hajiling.fitness.ShortcutPlugin { *; }
-keep class com.hajiling.fitness.EarbudVoicePlugin { *; }
-keep class com.hajiling.fitness.SecureSecretsPlugin { *; }
-keep class com.hajiling.fitness.ExternalLinkPlugin { *; }
-keep class com.hajiling.fitness.UpdateDownloadPlugin { *; }
-keep class com.hajiling.fitness.MediaButtonReceiver { *; }
-keep class com.hajiling.fitness.EarbudMediaService { *; }
-keep class com.hajiling.fitness.IslandActionReceiver { *; }
# Capacitor 插件方法/权限回调靠注解反射发现
-keep @interface com.getcapacitor.annotation.** { *; }
-keep @interface com.getcapacitor.PluginMethod { *; }
-keepclassmembers class * extends com.getcapacitor.Plugin {
    @com.getcapacitor.PluginMethod public <methods>;
    @com.getcapacitor.annotation.PermissionCallback <methods>;
    @com.getcapacitor.annotation.ActivityCallback <methods>;
}
"""
_pg_text = _PROGUARD.read_text() if _PROGUARD.exists() else ""
if "二十斤注入插件 keep" not in _pg_text:
    _PROGUARD.write_text(_pg_text.rstrip() + "\n" + _KEEP_RULES)
print("proguard keep rules applied: island/shortcut plugins + capacitor annotations")


# 图标 base64 外置在 scripts/assets/*.b64（文本文件可推送），脚本读取后解码写入。
_ASSETS = pathlib.Path(__file__).resolve().parent / "assets"


def _read_b64(name):
    return (_ASSETS / name).read_text()


# 二十斤印章桌面图标（CI 生成 android 后写入 mipmap）
LAUNCHER_ICONS = {k: _read_b64(f"launcher-{k}.b64") for k in ('mdpi', 'hdpi', 'xhdpi', 'xxhdpi', 'xxxhdpi', 'fg')}
_res = pathlib.Path("android/app/src/main/res")
for _density, _b64 in LAUNCHER_ICONS.items():
    if _density == "fg":
        _dir = _res / "mipmap-xxxhdpi"
        _dir.mkdir(parents=True, exist_ok=True)
        (_dir / "ic_launcher_foreground.png").write_bytes(base64.b64decode(_b64))
        continue
    _dir = _res / f"mipmap-{_density}"
    _dir.mkdir(parents=True, exist_ok=True)
    for _name in ("ic_launcher.png", "ic_launcher_round.png"):
        (_dir / _name).write_bytes(base64.b64decode(_b64))
print("launcher icons applied: 二十斤 seal")

# 哈基灵企鹅灵动岛图标（192px PNG，源 avatar-1798002881928193945-0-alpha.webp 透明版裁头肩）
ISLAND_ICON_B64 = _read_b64("island-icon.b64")
_island_dir = _res / "drawable-nodpi"
_island_dir.mkdir(parents=True, exist_ok=True)
(_island_dir / "island_icon.png").write_bytes(base64.b64decode(ISLAND_ICON_B64))
print("island icon applied: hajiling penguin")

# 哈基灵姿势图标：训练举杠铃 / 休息坐地（192px PNG，白底源图抠白转透明）
ISLAND_ICON_TRAIN_B64 = _read_b64("island-icon-train.b64")
ISLAND_ICON_REST_B64 = _read_b64("island-icon-rest.b64")
(_island_dir / "island_icon_train.png").write_bytes(base64.b64decode(ISLAND_ICON_TRAIN_B64))
(_island_dir / "island_icon_rest.png").write_bytes(base64.b64decode(ISLAND_ICON_REST_B64))
ISLAND_ICON_WARMUP_B64 = _read_b64("island-icon-warmup.b64")
(_island_dir / "island_icon_warmup.png").write_bytes(base64.b64decode(ISLAND_ICON_WARMUP_B64))
print("island pose icons applied: warmup treadmill / train barbell / rest sitting")



# ---------- 小米灵动岛/焦点通知原生插件（IslandPlugin） ----------
# android/ 不入库，CI 每次 cap add android 后由本脚本注入：
# 插件 Java 文件 + AndroidManifest 通知权限 + MainActivity 注册。幂等。
# Java 源码独立放在 scripts/native/*.java（可读可 grep），脚本只负责拷贝注入。
_NATIVE = pathlib.Path(__file__).resolve().parent / "native"
_ISLAND_JAVA = (_NATIVE / "IslandPlugin.java").read_text()


# 通知操作按钮广播接收器：点击先落 SharedPreferences 队列（进程被杀不丢），
# 进程活着时再回调插件发 JS 事件即时消费。Manifest 注册 exported=false。
_RECEIVER_JAVA = (_NATIVE / "IslandActionReceiver.java").read_text()

_java_dir = pathlib.Path(
    "android/app/src/main/java/com/hajiling/fitness")
_java_dir.mkdir(parents=True, exist_ok=True)
(_java_dir / "IslandPlugin.java").write_text(_ISLAND_JAVA.strip() + "\n")
(_java_dir / "IslandActionReceiver.java").write_text(_RECEIVER_JAVA.strip() + "\n")
_SHORTCUT_JAVA = (_NATIVE / "ShortcutPlugin.java").read_text()
(_java_dir / "ShortcutPlugin.java").write_text(_SHORTCUT_JAVA.strip() + "\n")
_EARBUD_JAVA = (_NATIVE / "EarbudVoicePlugin.java").read_text()
(_java_dir / "EarbudVoicePlugin.java").write_text(_EARBUD_JAVA.strip() + "\n")
# AI Key 加密插件：Android Keystore AES-GCM，密钥不出 Keystore
_SECRETS_JAVA = (_NATIVE / "SecureSecretsPlugin.java").read_text()
(_java_dir / "SecureSecretsPlugin.java").write_text(_SECRETS_JAVA.strip() + "\n")
# 外部 App 直达插件：B站 scheme 跳转，未装回退网页
_EXTERNAL_JAVA = (_NATIVE / "ExternalLinkPlugin.java").read_text()
(_java_dir / "ExternalLinkPlugin.java").write_text(_EXTERNAL_JAVA.strip() + "\n")
# 应用内更新下载插件：DownloadManager 后台下载 + 完成拉起安装器
_UPDATE_DL_JAVA = (_NATIVE / "UpdateDownloadPlugin.java").read_text()
(_java_dir / "UpdateDownloadPlugin.java").write_text(_UPDATE_DL_JAVA.strip() + "\n")
for _extra in ("MediaButtonReceiver.java", "EarbudMediaService.java"):
    (_java_dir / _extra).write_text((_NATIVE / _extra).read_text().strip() + "\n")

_manifest = pathlib.Path("android/app/src/main/AndroidManifest.xml")
_mtext = _manifest.read_text()
_morig = _mtext
_perms = ""
if "android.permission.POST_NOTIFICATIONS" not in _mtext:
    _perms += '<uses-permission android:name="android.permission.POST_NOTIFICATIONS" />\n    '
if "android.permission.POST_PROMOTED_NOTIFICATIONS" not in _mtext:
    _perms += '<uses-permission android:name="android.permission.POST_PROMOTED_NOTIFICATIONS" />\n    '
if "android.permission.RECORD_AUDIO" not in _mtext:
    _perms += '<uses-permission android:name="android.permission.RECORD_AUDIO" />\n    '
if "android.permission.MODIFY_AUDIO_SETTINGS" not in _mtext:
    _perms += '<uses-permission android:name="android.permission.MODIFY_AUDIO_SETTINGS" />\n    '
if 'android:name="android.permission.FOREGROUND_SERVICE"' not in _mtext:
    _perms += '<uses-permission android:name="android.permission.FOREGROUND_SERVICE" />\n    '
if 'android:name="android.permission.FOREGROUND_SERVICE_MEDIA_PLAYBACK"' not in _mtext:
    _perms += ('<uses-permission android:name='
               '"android.permission.FOREGROUND_SERVICE_MEDIA_PLAYBACK" />\n    ')
if 'android:name="android.permission.FOREGROUND_SERVICE_MICROPHONE"' not in _mtext:
    _perms += ('<uses-permission android:name='
               '"android.permission.FOREGROUND_SERVICE_MICROPHONE" />\n    ')
if "android.permission.REQUEST_INSTALL_PACKAGES" not in _mtext:
    _perms += ('<uses-permission android:name='
               '"android.permission.REQUEST_INSTALL_PACKAGES" />\n    ')
if "android.speech.RecognitionService" not in _mtext:
    _queries = (
        "<queries>\n"
        "        <intent>\n"
        '            <action android:name="android.speech.RecognitionService" />\n'
        "        </intent>\n"
        "        <intent>\n"
        '            <action android:name="android.intent.action.TTS_SERVICE" />\n'
        "        </intent>\n"
        "    </queries>\n    "
    )
    _mtext = _mtext.replace("<application", _queries + "<application", 1)
if "tv.danmaku.bili" not in _mtext:
    _bq = ("<queries>\n        <package android:name=\"tv.danmaku.bili\" />\n"
           "    </queries>\n    ")
    _mtext = _mtext.replace("<application", _bq + "<application", 1)
if "android.speech.action.RECOGNIZE_SPEECH" not in _mtext:
    _rq = ("<queries>\n        <intent>\n"
           '            <action android:name="android.speech.action.RECOGNIZE_SPEECH" />\n'
           "        </intent>\n    </queries>\n    ")
    _mtext = _mtext.replace("<application", _rq + "<application", 1)
if _perms:
    _mtext = _mtext.replace("<application", _perms + "\n    <application", 1)
if "IslandActionReceiver" not in _mtext:
    _receiver_xml = (
        '        <receiver android:name=".IslandActionReceiver"'
        ' android:exported="false">\n'
        '            <intent-filter>\n'
        '                <action android:name="com.hajiling.fitness.ISLAND_ACTION" />\n'
        '            </intent-filter>\n'
        '        </receiver>\n'
    )
    _mtext = _mtext.replace("</application>", _receiver_xml + "    </application>", 1)
if "MediaButtonReceiver" in _mtext and 'android:priority="1000"' not in _mtext:
    # 旧 Manifest 已有接收器但无优先级时原地补最高优先级，不重复添加
    _mtext = re.sub(
        r'(<receiver\b[^>]*android:name="(?:\.|com\.hajiling\.fitness\.)?MediaButtonReceiver"[^>]*>\s*<intent-filter)(?![^>]*android:priority)',
        r'\1 android:priority="1000"',
        _mtext, count=1,
    )
if "MediaButtonReceiver" not in _mtext:
    _media_xml = (
        '        <receiver android:name=".MediaButtonReceiver"'
        ' android:exported="true">\n'
        '            <intent-filter android:priority="1000">\n'
        '                <action android:name="android.intent.action.MEDIA_BUTTON" />\n'
        '            </intent-filter>\n'
        '        </receiver>\n'
    )
    _mtext = _mtext.replace("</application>", _media_xml + "    </application>", 1)
# 前台服务同时承担媒体键路由与后台语音识别：旧版 Manifest 只有
# mediaPlayback 时原地升级，已是组合类型时重复注入保持不变。
_FGS_TYPE = "mediaPlayback|microphone"
_service_match = re.search(
    r'<service\b[^>]*android:name="'
    r'(?:\.|com\.hajiling\.fitness\.)?EarbudMediaService"[^>]*>',
    _mtext,
)
if _service_match is None:
    _service_xml = (
        '        <service android:name=".EarbudMediaService"'
        ' android:exported="false"'
        f' android:foregroundServiceType="{_FGS_TYPE}" />\n'
    )
    _mtext = _mtext.replace(
        "</application>", _service_xml + "    </application>", 1)
else:
    _service_tag = _service_match.group(0)
    if "android:foregroundServiceType=" in _service_tag:
        _service_tag = re.sub(
            r'android:foregroundServiceType="[^"]*"',
            f'android:foregroundServiceType="{_FGS_TYPE}"',
            _service_tag,
            count=1,
        )
    elif _service_tag.endswith("/>"):
        _service_tag = (
            _service_tag[:-2].rstrip()
            + f' android:foregroundServiceType="{_FGS_TYPE}" />'
        )
    else:
        _service_tag = (
            _service_tag[:-1].rstrip()
            + f' android:foregroundServiceType="{_FGS_TYPE}">'
        )
    _mtext = (
        _mtext[:_service_match.start()]
        + _service_tag
        + _mtext[_service_match.end():]
    )
# FileProvider：分享图 PNG / 备份兜底经 cache/shared 调系统分享面板。
# Capacitor 模板自带 provider + file_paths（cache-path "."），这里幂等
# 兜底：模板变化导致缺失时补齐，避免分享在真机报 authority 未找到。
_fp_xml_dir = _res / "xml"
_fp_xml_dir.mkdir(parents=True, exist_ok=True)
_fp_paths = _fp_xml_dir / "file_paths.xml"
if not _fp_paths.exists() or "cache-path" not in _fp_paths.read_text():
    _fp_paths.write_text(
        '<?xml version="1.0" encoding="utf-8"?>\n'
        '<paths xmlns:android="http://schemas.android.com/apk/res/android">\n'
        '    <cache-path name="shared" path="shared/" />\n'
        '    <external-path name="my_images" path="." />\n'
        '</paths>\n')
if "androidx.core.content.FileProvider" not in _mtext:
    _provider_xml = (
        '        <provider android:name="androidx.core.content.FileProvider"\n'
        '            android:authorities="${applicationId}.fileprovider"\n'
        '            android:exported="false"\n'
        '            android:grantUriPermissions="true">\n'
        '            <meta-data android:name="android.support.FILE_PROVIDER_PATHS"\n'
        '                android:resource="@xml/file_paths" />\n'
        '        </provider>\n'
    )
    _mtext = _mtext.replace(
        "</application>", _provider_xml + "    </application>", 1)
if "android.app.shortcuts" not in _mtext:
    _shortcut_meta = (
        '            <meta-data android:name="android.app.shortcuts"'
        ' android:resource="@xml/shortcuts" />\n'
        '            <intent-filter>\n'
        '                <action android:name="android.intent.action.VIEW" />\n'
        '                <category android:name="android.intent.category.DEFAULT" />\n'
        '                <category android:name="android.intent.category.BROWSABLE" />\n'
        '                <data android:scheme="ershijin" />\n'
        '            </intent-filter>\n'
    )
    _mtext = _mtext.replace("</activity>", _shortcut_meta + "        </activity>", 1)
# 备份关闭：账本只存本机、AI Key 密文绑本机 Keystore（换机也解不开），
# 系统云备份/换机直传/adb backup 都不许带走应用数据，用户靠导出 JSON
# 自行迁移。allowBackup=false 管 Android 11- 与 adb；12+ 再用
# dataExtractionRules 把 cloud-backup 与 device-transfer 全域排除；
# fullBackupContent=false 兜底旧版 Auto Backup 规则。幂等：已有属性
# 原地改值，缺失才插入；tools:replace 防库 Manifest 同属性冲突合并失败。
_xml_dir_backup = _res / "xml"
_xml_dir_backup.mkdir(parents=True, exist_ok=True)
(_xml_dir_backup / "data_extraction_rules.xml").write_text(
    '<?xml version="1.0" encoding="utf-8"?>\n'
    '<data-extraction-rules>\n'
    '    <cloud-backup>\n'
    '        <exclude domain="root" path="." />\n'
    '        <exclude domain="file" path="." />\n'
    '        <exclude domain="database" path="." />\n'
    '        <exclude domain="sharedpref" path="." />\n'
    '        <exclude domain="external" path="." />\n'
    '    </cloud-backup>\n'
    '    <device-transfer>\n'
    '        <exclude domain="root" path="." />\n'
    '        <exclude domain="file" path="." />\n'
    '        <exclude domain="database" path="." />\n'
    '        <exclude domain="sharedpref" path="." />\n'
    '        <exclude domain="external" path="." />\n'
    '    </device-transfer>\n'
    '</data-extraction-rules>\n')
if "xmlns:tools=" not in _mtext:
    _mtext = re.sub(
        r"(<manifest\b[^>]*?)(\s*>)",
        r'\1\n    xmlns:tools="http://schemas.android.com/tools"\2',
        _mtext, count=1)
_app_match = re.search(r"<application\b[^>]*>", _mtext)
if _app_match is not None:
    _app_tag = _app_match.group(0)
    for _attr, _value in (
        ("android:allowBackup", "false"),
        ("android:dataExtractionRules", "@xml/data_extraction_rules"),
        ("android:fullBackupContent", "false"),
        ("tools:replace",
         "android:allowBackup,android:dataExtractionRules,"
         "android:fullBackupContent"),
    ):
        if f'{_attr}="' in _app_tag:
            _app_tag = re.sub(
                rf'{re.escape(_attr)}="[^"]*"',
                f'{_attr}="{_value}"', _app_tag, count=1)
        elif _app_tag.endswith("/>"):
            _app_tag = _app_tag[:-2].rstrip() + f'\n        {_attr}="{_value}" />'
        else:
            _app_tag = _app_tag[:-1].rstrip() + f'\n        {_attr}="{_value}">'
    _mtext = _mtext[:_app_match.start()] + _app_tag + _mtext[_app_match.end():]
print("backup disabled: allowBackup=false + data_extraction_rules exclude all")
if _mtext != _morig:
    _manifest.write_text(_mtext)

_main = _java_dir / "MainActivity.java"
if _main.exists():
    _atext = _main.read_text()
    # 旧版注入把 registerPlugin 放在 super.onCreate 之后：Bridge 在 super 里
    # 就已创建，之后注册无效（插件根本没加载）。先清掉旧行再按正确顺序注入。
    _atext = _atext.replace("        registerPlugin(IslandPlugin.class);\n", "")
    _atext = _atext.replace("        registerPlugin(ShortcutPlugin.class);\n", "")
    _atext = _atext.replace("        registerPlugin(EarbudVoicePlugin.class);\n", "")
    _atext = _atext.replace("        registerPlugin(SecureSecretsPlugin.class);\n", "")
    _atext = _atext.replace("        registerPlugin(ExternalLinkPlugin.class);\n", "")
    _atext = _atext.replace("        registerPlugin(UpdateDownloadPlugin.class);\n", "")
    _register = ("registerPlugin(IslandPlugin.class);\n"
                 "        registerPlugin(ShortcutPlugin.class);\n"
                 "        registerPlugin(EarbudVoicePlugin.class);\n"
                 "        registerPlugin(SecureSecretsPlugin.class);\n"
                 "        registerPlugin(ExternalLinkPlugin.class);\n"
                 "        registerPlugin(UpdateDownloadPlugin.class);")
    if "super.onCreate" in _atext:
        _atext = re.sub(
            r"(super\.onCreate\([^)]*\);)",
            _register + "\n        \\1",
            _atext, count=1,
        )
    else:
        _atext = _atext.replace(
            "public class MainActivity extends BridgeActivity {",
            "public class MainActivity extends BridgeActivity {\n"
            "    @Override\n"
            "    public void onCreate(android.os.Bundle savedInstanceState) {\n"
            "        " + _register + "\n"
            "        super.onCreate(savedInstanceState);\n"
            "    }\n",
            1,
        )
    _main.write_text(_atext)
print("native plugins injected: Island/Shortcut/EarbudVoice/SecureSecrets"
      " + POST_NOTIFICATIONS + registerPlugin")


# ---------- 桌面长按快捷方式（App Shortcuts） ----------
# 静态 shortcuts.xml 四项（开始训练/记体重/记一餐/数据分析），intent 显式
# 指向 MainActivity 带 ershijin://<target> + shortcut_target extra；
# ShortcutPlugin 暂存目标，JS 消费跳转。图标朱砂底白字形 PNG（b64 外置）。
_SHORTCUTS = [
    ("train", "开始训练", "开始今天的训练"),
    ("weight", "记体重", "记录今天的体重"),
    ("food", "记一餐", "记录一餐蛋白质"),
    ("stats", "数据分析", "查看训练数据分析"),
]
for _sid, _short, _long in _SHORTCUTS:
    (_island_dir / f"shortcut_{_sid}.png").write_bytes(
        base64.b64decode(_read_b64(f"shortcut-{_sid}.b64")))

_xml_dir = _res / "xml"
_xml_dir.mkdir(parents=True, exist_ok=True)
_shortcut_items = ""
for _sid, _short, _long in _SHORTCUTS:
    _shortcut_items += f"""    <shortcut
        android:shortcutId="{_sid}"
        android:enabled="true"
        android:icon="@drawable/shortcut_{_sid}"
        android:shortcutShortLabel="@string/shortcut_{_sid}_short"
        android:shortcutLongLabel="@string/shortcut_{_sid}_long"
        android:shortcutDisabledMessage="@string/shortcut_disabled">
        <intent
            android:action="android.intent.action.VIEW"
            android:targetPackage="com.hajiling.fitness"
            android:targetClass="com.hajiling.fitness.MainActivity"
            android:data="ershijin://{_sid}">
            <extra android:name="shortcut_target" android:value="{_sid}" />
        </intent>
    </shortcut>
"""
(_xml_dir / "shortcuts.xml").write_text(
    '<?xml version="1.0" encoding="utf-8"?>\n'
    '<shortcuts xmlns:android="http://schemas.android.com/apk/res/android">\n'
    + _shortcut_items + "</shortcuts>\n")

_values_dir = _res / "values"
_values_dir.mkdir(parents=True, exist_ok=True)
_string_items = "".join(
    f'    <string name="shortcut_{_sid}_short">{_short}</string>\n'
    f'    <string name="shortcut_{_sid}_long">{_long}</string>\n'
    for _sid, _short, _long in _SHORTCUTS)
(_values_dir / "shortcut_strings.xml").write_text(
    '<?xml version="1.0" encoding="utf-8"?>\n<resources>\n'
    + _string_items
    + '    <string name="shortcut_disabled">这个快捷方式暂时不可用</string>\n'
    + "</resources>\n")
print("app shortcuts injected: shortcuts.xml x4 + icons + ShortcutPlugin")


# 资源 keep：岛三姿势图标在 Java 里用 getIdentifier("island_icon_train"...)
# 字符串引用，shrinkResources 静态分析看不见，不保会被删（岛图标变系统默认）。
# 长按快捷方式图标虽被 shortcuts.xml 引用，一并保住防工具链差异。
_raw_dir = _res / "raw"
_raw_dir.mkdir(parents=True, exist_ok=True)
(_raw_dir / "keep.xml").write_text(
    '<?xml version="1.0" encoding="utf-8"?>\n'
    '<resources xmlns:tools="http://schemas.android.com/tools"\n'
    '    tools:keep="@drawable/island_icon,@drawable/island_icon_train,'
    '@drawable/island_icon_rest,@drawable/island_icon_warmup,'
    '@drawable/shortcut_train,@drawable/shortcut_weight,'
    '@drawable/shortcut_food,@drawable/shortcut_stats" />\n')
print("resource keep applied: island + shortcut drawables")
