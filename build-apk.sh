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
assets="$source_dir/assets"
if [ -n "${CODEX_BACKEND_URL:-}" ]; then
    cp -r "$assets" "$work/assets"
    assets="$work/assets"
    python3 - "$assets/index.html" <<'PYTHON'
import html
import os
import sys
from pathlib import Path
from urllib.parse import urlsplit

url = os.environ["CODEX_BACKEND_URL"].strip()
parsed = urlsplit(url)
if (parsed.scheme != "https" or not parsed.hostname or parsed.username is not None
        or parsed.password is not None or parsed.query or parsed.fragment
        or any(character.isspace() for character in url)):
    raise SystemExit("CODEX_BACKEND_URL must be a public HTTPS URL without credentials, query or fragment.")
index = Path(sys.argv[1])
placeholder = '<meta name="codex-backend" content="">'
source = index.read_text(encoding="utf-8")
if source.count(placeholder) != 1:
    raise SystemExit("Missing unique backend configuration field.")
index.write_text(source.replace(placeholder, '<meta name="codex-backend" content="' +
    html.escape(url.rstrip("/"), quote=True) + '">', 1), encoding="utf-8")
PYTHON
fi
"$tools/aapt2" compile --dir "$source_dir/res" -o "$work/res.zip"
"$tools/aapt2" link -I "$ANDROID_JAR" --manifest "$source_dir/AndroidManifest.xml" -A "$assets" -o "$work/resources.apk" "$work/res.zip"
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
