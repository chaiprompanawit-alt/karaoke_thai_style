#!/usr/bin/env bash
# สร้าง dist/Karaoke-TV-<รุ่น>.apk ต้องมี JDK 17 ขึ้นไป (JAVA_HOME) และ Android SDK (ANDROID_HOME)
set -euo pipefail
cd "$(dirname "$(readlink -f "$0")")"
export ANDROID_HOME="${ANDROID_HOME:-$HOME/Android/Sdk}"
if [ -z "${JAVA_HOME:-}" ]; then for d in "$HOME/dev-tools/jdk21" /usr/lib/jvm/*; do if [ -x "$d/bin/javac" ]; then export JAVA_HOME="$d"; break; fi; done; fi
VERSION="$(sed -n 's/.*"version": "\(.*\)".*/\1/p' ../package.json)"

# กุญแจเซ็นแอป สร้างครั้งเดียว เก็บนอก repo รุ่นใหม่ต้องเซ็นด้วยกุญแจเดิม ทีวีจึงจะยอมให้ลงทับ
KEYS="${KARAOKE_KEYS:-$HOME/.local/share/karaoke-android}"
if [ ! -f "$KEYS/karaoke.p12" ]; then
  (umask 077; mkdir -p "$KEYS"; head -c 24 /dev/urandom | base64 | tr -d '/+=\n' >"$KEYS/password")
  "$JAVA_HOME/bin/keytool" -J-Duser.language=en -J-Duser.country=US -genkeypair -keystore "$KEYS/karaoke.p12" -storetype PKCS12 -storepass:file "$KEYS/password" \
    -alias karaoke -keyalg RSA -keysize 3072 -validity 18250 -dname "CN=Karaoke TV"
  chmod 600 "$KEYS/karaoke.p12"
  echo "สร้างกุญแจเซ็นแอปไว้ที่ $KEYS สำรองโฟลเดอร์นี้ไว้ด้วย"
fi
export KARAOKE_KEYSTORE="$KEYS/karaoke.p12"
KARAOKE_KEYSTORE_PASS="$(cat "$KEYS/password")"; export KARAOKE_KEYSTORE_PASS

./gradlew assembleRelease -q
mkdir -p ../dist
OUT="../dist/Karaoke-TV-$VERSION.apk"
cp app/build/outputs/apk/release/app-release.apk "$OUT"
"$ANDROID_HOME/build-tools/36.0.0/apksigner" verify "$OUT"
ls -lh "$OUT"
