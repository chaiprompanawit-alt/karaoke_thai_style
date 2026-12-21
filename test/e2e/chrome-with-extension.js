#!/usr/bin/env node
// ใช้ในเทสต์เท่านั้น: เปิด Chrome พร้อมส่วนเสริมโดยไม่ต้องกดติดตั้งเอง
// ห้ามใช้เปิดโปรแกรมจริง เพราะ Chrome จะแจ้งเว็บว่าถูกโปรแกรมควบคุม แล้ว YouTube เล่นไม่จบเพลง
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
const chrome = spawn(process.env.KARAOKE_TEST_CHROME || 'google-chrome', [...process.argv.slice(2), '--remote-debugging-pipe', '--enable-unsafe-extension-debugging'], { stdio: ['ignore', 'ignore', 'ignore', 'pipe', 'pipe'] });
chrome.stdio[4].resume();
chrome.stdio[3].write(`${JSON.stringify({ id: 1, method: 'Extensions.loadUnpacked', params: { path: fileURLToPath(new URL('../../extension', import.meta.url)) } })}\0`);
chrome.on('exit', (code) => process.exit(code ?? 0));
for (const s of ['SIGTERM', 'SIGINT']) process.on(s, () => chrome.kill());
