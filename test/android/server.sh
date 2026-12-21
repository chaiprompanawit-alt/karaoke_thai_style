#!/usr/bin/env bash
# เทสต์เซิร์ฟเวอร์ของแอปทีวีบนคอมพิวเตอร์ ต้องมี JDK (JAVA_HOME) ไม่ต้องมีทีวี
set -euo pipefail
cd "$(dirname "$(readlink -f "$0")")/../.."
OUT="$(mktemp -d)"; trap 'rm -rf "$OUT"' EXIT
JAVA="${JAVA_HOME:?ตั้ง JAVA_HOME ก่อน}/bin"
"$JAVA/javac" -encoding UTF-8 -d "$OUT" android/app/src/main/java/app/karaoke/tv/KaraokeServer.java test/android/ServerCheck.java
"$JAVA/java" -Dstdout.encoding=UTF-8 -cp "$OUT" ServerCheck public
