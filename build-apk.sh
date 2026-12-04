#!/usr/bin/env bash
set -eu
cd "$(dirname "$0")"
: "${ANDROID_JAR:?Set ANDROID_JAR to the Android 35 platform android.jar}"
: "${ANDROID_BUILD_TOOLS:?Set ANDROID_BUILD_TOOLS to the build-tools directory}"
: "${CODEX_SIGNING_KEY:?Set CODEX_SIGNING_KEY to a Java keystore}"
: "${CODEX_SIGNING_PASSWORD:?Set CODEX_SIGNING_PASSWORD to its password}"
tools="$ANDROID_BUILD_TOOLS"
source_dir=app/src/main
mkdir -p dist
work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT
mkdir "$work/classes" "$work/dex"
"$tools/aapt2" compile --dir "$source_dir/res" -o "$work/res.zip"
"$tools/aapt2" link -I "$ANDROID_JAR" --manifest "$source_dir/AndroidManifest.xml" -A "$source_dir/assets" -o "$work/resources.apk" "$work/res.zip"
find "$source_dir/java" -name '*.java' > "$work/java-sources"
if command -v javac >/dev/null; then
    javac --release 11 -classpath "$ANDROID_JAR" -d "$work/classes" @"$work/java-sources"
else
    : "${ECJ_JAR:?Install javac or set ECJ_JAR to the Eclipse Java compiler jar}"
    cp "$ANDROID_JAR" "$work/android-stubs.jar"
    zip -qd "$work/android-stubs.jar" "java/*" "javax/*" "org/w3c/dom/*" "org/xml/sax/*" || true
    java -jar "$ECJ_JAR" -11 -proc:none -classpath "$work/android-stubs.jar" -d "$work/classes" @"$work/java-sources"
fi
(cd "$work/classes" && zip -qr "$work/classes.jar" .)
"$tools/d8" --min-api 26 --lib "$ANDROID_JAR" --output "$work/dex" "$work/classes.jar"
cp "$work/resources.apk" "$work/unsigned.apk"
(cd "$work/dex" && zip -q "$work/unsigned.apk" classes.dex)
"$tools/zipalign" -f 4 "$work/unsigned.apk" "$work/aligned.apk"
"$tools/apksigner" sign --ks "$CODEX_SIGNING_KEY" --ks-pass env:CODEX_SIGNING_PASSWORD --v4-signing-enabled false --out dist/Codex-AI.apk "$work/aligned.apk"
"$tools/apksigner" verify --verbose dist/Codex-AI.apk
