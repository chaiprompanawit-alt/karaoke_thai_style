// ครอบ YouTube IFrame Player API และตัดสินว่าจะทำอย่างไรเมื่อคลิปมีปัญหา

export const STALL_SECONDS = 45;
export const MAX_FAILED_SONGS = 3;

// ฟังก์ชันล้วน: คลิปมีปัญหาแล้วทำอะไรต่อ
//   fatal = หยุดและบอกให้เปิดผ่านตัวเปิด, retry = ลองคลิปเดิมอีกครั้ง,
//   alternate = ใช้คลิปสำรอง, skip = ข้ามเพลง, offline = หยุดวนแล้วรอลองใหม่
export function decideFailure({ code, retried, alternatesLeft, failedSongs, online = true }) {
  if (code === 153) return 'fatal';
  if (!online) return 'offline';
  if ((code === 2 || code === 5) && !retried) return 'retry';
  if (alternatesLeft > 0) return 'alternate';
  return failedSongs + 1 >= MAX_FAILED_SONGS ? 'offline' : 'skip';
}

// นับเวลาค้าง: รีเซ็ตเมื่อเล่นได้ เวลาเดินหน้า หรือผู้ใช้กดหยุดเอง
export function createStallTimer(limit = STALL_SECONDS) {
  let seconds = 0;
  let lastTime = -1;
  return {
    reset() { seconds = 0; lastTime = -1; },
    tick({ expected, state, time }) {
      const moved = time !== lastTime;
      lastTime = time;
      if (!expected || state === 1 || (moved && time > 0)) { seconds = 0; return false; }
      seconds += 1;
      if (seconds <= limit) return false;
      seconds = 0;
      return true;
    },
  };
}

const API_SRC = 'https://www.youtube.com/iframe_api';

// โหลด API ถ้าโหลดไม่ได้ (เน็ตหลุด) ให้แจ้งแล้วลองใหม่ทุก 30 วินาที
export function loadApi(onFail, retryMs = 30000) {
  return new Promise((resolve) => {
    const attempt = () => {
      if (window.YT?.Player) return resolve(window.YT);
      const script = document.createElement('script');
      script.src = API_SRC;
      let done = false;
      const fail = () => {
        if (done) return;
        done = true;
        clearTimeout(timer);
        script.remove();
        onFail();
        setTimeout(attempt, retryMs);
      };
      const timer = setTimeout(fail, 15000);
      window.onYouTubeIframeAPIReady = () => { done = true; clearTimeout(timer); resolve(window.YT); };
      script.onerror = fail;
      document.head.append(script);
    };
    attempt();
  });
}

export function createPlayer(YT, elementId, { onEnded, onError, onPlaying, onStall, onState, controls = 1 }) {
  return new Promise((resolve) => {
    let wanted = null; // id ที่สั่งเล่นล่าสุด
    let from = 0; // วินาทีที่เริ่มเล่น (ข้ามอินโทรของค่าย)
    let expected = false; // ควรกำลังเล่นอยู่ไหม (false เมื่อหยุดเอง)
    let endedFor = null;
    const stall = createStallTimer();
    const player = new YT.Player(elementId, {
      width: '100%',
      height: '100%',
      playerVars: { autoplay: 1, controls, disablekb: 1, rel: 0, playsinline: 1, origin: location.origin },
      events: {
        onReady: () => resolve(api),
        onError: (e) => { if (wanted) onError(Number(e.data)); },
        onStateChange: (e) => {
          const id = player.getVideoData?.()?.video_id;
          if (e.data === YT.PlayerState.ENDED && wanted && endedFor !== wanted && (!id || id === wanted)) {
            endedFor = wanted;
            expected = false;
            onEnded();
          } else if (e.data === YT.PlayerState.PLAYING) {
            expected = true;
            onPlaying();
          } else if (e.data === YT.PlayerState.PAUSED) {
            expected = false; // ผู้ใช้หยุดเอง (จากปุ่มหรือคลิกที่วิดีโอ)
          }
          onState?.(e.data);
        },
      },
    });
    const api = {
      raw: player,
      load(id, startSeconds = 0) { wanted = id; from = startSeconds; endedFor = null; expected = true; stall.reset(); player.loadVideoById({ videoId: id, startSeconds: from }); },
      toggle() {
        if (!wanted) return false;
        if (player.getPlayerState() === YT.PlayerState.PLAYING) { expected = false; player.pauseVideo(); return true; }
        expected = true;
        stall.reset();
        player.playVideo();
        return false;
      },
      restart() { if (!wanted) return; endedFor = null; expected = true; stall.reset(); player.seekTo(from, true); player.playVideo(); },
      stop() { wanted = null; expected = false; player.stopVideo(); },
    };
    setInterval(() => {
      if (!wanted) return;
      if (stall.tick({ expected, state: player.getPlayerState(), time: player.getCurrentTime() })) onStall();
    }, 1000);
  });
}
