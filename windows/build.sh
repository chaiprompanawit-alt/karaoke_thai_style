#!/usr/bin/env bash
# สร้าง dist/Karaoke-Setup-<รุ่น>.exe บน Linux ต้องมี makensis (sudo apt install nsis) หรือชี้ด้วย MAKENSIS=
set -euo pipefail
cd "$(dirname "$(readlink -f "$0")")/.."
MAKENSIS="${MAKENSIS:-makensis}"
VERSION="$(sed -n 's/.*"version": "\(.*\)".*/\1/p' package.json)"
CACHE=build/cache
STAGE="$PWD/build/stage"
mkdir -p "$CACHE" dist

# ดาวน์โหลดครั้งเดียว ตรวจ sha256 ทุกครั้ง
fetch() { # ไฟล์ sha256 url
  [ -f "$CACHE/$1" ] || curl -fL --retry 2 -o "$CACHE/$1" "$3"
  echo "$2  $CACHE/$1" | sha256sum -c --quiet
}
fetch node-v24.18.0.exe 9a4eb5f1c29c6a2e93852ead46b999e284a6a5ca8bab4d4e241d587d025a52de https://nodejs.org/dist/v24.18.0/win-x64/node.exe
fetch node-LICENSE.txt 148eacf7863ef4329224a29398623077200a27194aa075569faf4a0a85566ca5 https://raw.githubusercontent.com/nodejs/node/v24.18.0/LICENSE
fetch yt-dlp-2026.12.12.exe 4ecf269cf8d492df9a1e5c8b52658a2b531bb18cb7739045229707fa3d8c76b6 https://github.com/yt-dlp/yt-dlp/releases/download/2026.12.12/yt-dlp.exe

rm -rf "$STAGE"
mkdir -p "$STAGE/app/windows" "$STAGE/app/data" "$STAGE/bin"
cp "$CACHE/node-v24.18.0.exe" "$STAGE/node.exe"
cp "$CACHE/yt-dlp-2026.12.12.exe" "$STAGE/bin/yt-dlp.exe"
touch -d 2026-12-12 "$STAGE/bin/yt-dlp.exe" # ให้ตัวติดตั้งรู้ว่าเก่ากว่าที่ผู้ใช้อัปเดตเอง
cp -r server.js package.json lib public extension "$STAGE/app/"
cp data/seeds.json "$STAGE/app/data/"
cp windows/launch.mjs windows/local.mjs windows/stop.mjs windows/update-search.cmd windows/setup-key.cmd "$STAGE/app/windows/"
cp "$CACHE/node-LICENSE.txt" "$STAGE/app/node-LICENSE.txt"

OUT="$PWD/dist/Karaoke-Setup-$VERSION.exe"
"$MAKENSIS" -V2 -INPUTCHARSET UTF8 -DVERSION="$VERSION" -DSTAGE="$STAGE" windows/launcher.nsi
"$MAKENSIS" -V2 -INPUTCHARSET UTF8 -DVERSION="$VERSION" -DSTAGE="$STAGE" -DOUT="$OUT" -DSIZE_KB="$(du -sk "$STAGE" | cut -f1)" windows/installer.nsi
ls -lh "$OUT"
