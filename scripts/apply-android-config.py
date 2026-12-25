#!/usr/bin/env python3
"""Apply version + signing config to a freshly generated Capacitor android/ project.
CI regenerates android/ with `cap add android` (binary wrapper/icons are not committed),
then runs this script so version and signing match the release setup. Idempotent."""
import base64, pathlib, re, sys

path = pathlib.Path("android/app/build.gradle")
text = path.read_text()

text = re.sub(r"versionCode \d+", "versionCode 4", text)
text = re.sub(r'versionName "[^"]*"', 'versionName "0.4.0"', text)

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

path.write_text(text)
print("android config applied: versionCode 4, versionName 0.4.0, signing from env")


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

_manifest = pathlib.Path("android/app/src/main/AndroidManifest.xml")
_mtext = _manifest.read_text()
_morig = _mtext
_perms = ""
if "android.permission.POST_NOTIFICATIONS" not in _mtext:
    _perms += '<uses-permission android:name="android.permission.POST_NOTIFICATIONS" />\n    '
if "android.permission.POST_PROMOTED_NOTIFICATIONS" not in _mtext:
    _perms += '<uses-permission android:name="android.permission.POST_PROMOTED_NOTIFICATIONS" />\n    '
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
if _mtext != _morig:
    _manifest.write_text(_mtext)

_main = _java_dir / "MainActivity.java"
if _main.exists():
    _atext = _main.read_text()
    # 旧版注入把 registerPlugin 放在 super.onCreate 之后：Bridge 在 super 里
    # 就已创建，之后注册无效（插件根本没加载）。先清掉旧行再按正确顺序注入。
    _atext = _atext.replace("        registerPlugin(IslandPlugin.class);\n", "")
    _atext = _atext.replace("        registerPlugin(ShortcutPlugin.class);\n", "")
    _register = ("registerPlugin(IslandPlugin.class);\n"
                 "        registerPlugin(ShortcutPlugin.class);")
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
print("island plugin injected: IslandPlugin.java + IslandActionReceiver.java"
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
