#!/usr/bin/env python3
"""Apply version + signing config to a freshly generated Capacitor android/ project.
CI regenerates android/ with `cap add android` (binary wrapper/icons are not committed),
then runs this script so version and signing match the release setup. Idempotent."""
import pathlib, re, sys

path = pathlib.Path("android/app/build.gradle")
text = path.read_text()

text = re.sub(r"versionCode \d+", "versionCode 3", text)
text = re.sub(r'versionName "[^"]*"', 'versionName "0.3.0"', text)

signing = """    signingConfigs {
        release {
            def ksPath = System.getenv("KEYSTORE_PATH")
            if (ksPath) {
                storeFile file(ksPath)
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
print("android config applied: versionCode 3, versionName 0.3.0, signing from env")
