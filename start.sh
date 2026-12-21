#!/usr/bin/env bash
# เปิดโปรแกรมคาราโอเกะ กดซ้ำได้
# ปรับได้ด้วยตัวแปร: KARAOKE_PORT, KARAOKE_PROFILE, KARAOKE_CHROME, KARAOKE_CHROME_FLAGS
# KARAOKE_WINDOW="" ถ้าไม่ต้องการเปิดเต็มจอ
set -u
DIR="$(dirname "$(readlink -f "$0")")"
PORT="${KARAOKE_PORT:-8787}"
PROFILE="${KARAOKE_PROFILE:-$HOME/.local/share/karaoke-chrome}"
URL="http://localhost:$PORT"
# เปิดจากไอคอนจะไม่ได้ PATH ของเทอร์มินัล
PATH="$PATH:$HOME/.local/bin"

fail() {
  echo "คาราโอเกะ: $1" >&2
  if [ ! -t 2 ] && command -v notify-send >/dev/null; then notify-send "คาราโอเกะ" "$1"; fi
  exit 1
}

NODE="$(command -v node || ls -d "$HOME"/.nvm/versions/node/*/bin/node 2>/dev/null | sort -V | tail -n 1)"
[ -n "$NODE" ] || fail "ไม่พบ Node.js"
CHROME="${KARAOKE_CHROME:-$(command -v google-chrome || command -v chromium || command -v chromium-browser)}"
[ -n "$CHROME" ] || fail "ไม่พบ Google Chrome"

# ติดตั้งส่วนเสริมปรับคีย์ (ครั้งเดียว) ลงในโปรไฟล์ของคาราโอเกะ ไม่ยุ่งกับ Chrome ที่ใช้ประจำ
if [ "${1:-}" = "--setup-key" ]; then
  echo "ในหน้าต่างที่เปิดขึ้นมา"
  echo "1. พิมพ์ chrome://extensions ในช่องที่อยู่ แล้วกด Enter"
  echo '2. เปิดสวิตช์ "โหมดนักพัฒนาซอฟต์แวร์" มุมขวาบน'
  echo "3. กด \"โหลดส่วนขยายที่แตกไฟล์แล้ว\" มุมซ้ายบน แล้วเลือกโฟลเดอร์ $DIR/extension"
  echo "4. ปิดหน้าต่าง แล้วเปิดคาราโอเกะตามปกติ"
  # shellcheck disable=SC2086
  exec "$CHROME" --user-data-dir="$PROFILE" --no-first-run --no-default-browser-check --new-window ${KARAOKE_CHROME_FLAGS:-}
fi

ours() { curl -s --max-time 8 "$URL/api/health" 2>/dev/null | grep -q '"app":"karaoke"'; }
busy() { (exec 3<>"/dev/tcp/localhost/$PORT") 2>/dev/null; }

if ! ours; then
  if busy; then fail "พอร์ต $PORT มีโปรแกรมอื่นใช้อยู่ ปิดโปรแกรมนั้นเอง หรือเปิดด้วย KARAOKE_PORT=8788"; fi
  KARAOKE_PORT="$PORT" setsid nohup "$NODE" "$DIR/server.js" >>"$DIR/server.log" 2>&1 </dev/null &
  for _ in $(seq 50); do ours && break; sleep 0.2; done
  ours || fail "เปิดเซิร์ฟเวอร์ไม่สำเร็จ ดู $DIR/server.log"
fi

# shellcheck disable=SC2086
exec "$CHROME" --app="$URL" --user-data-dir="$PROFILE" --autoplay-policy=no-user-gesture-required --auto-accept-this-tab-capture \
  ${KARAOKE_WINDOW---start-fullscreen} --no-first-run --no-default-browser-check ${KARAOKE_CHROME_FLAGS:-}
