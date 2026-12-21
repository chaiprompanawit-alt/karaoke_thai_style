// ขั้น 4: จบ 5 รอบได้ 5 เพลงไม่ซ้ำ และเพลงจองมาก่อนเพลงอัตโนมัติ
// ใช้หน้าต่างจริง เพราะโหมดไม่มีหน้าจอ YouTube ตัดสตรีมหลังราว 45 วินาที
import { launch, check, done, assert, root, needsWindow } from './lib.js';
import { readFileSync } from 'node:fs';
import { isKaraoke, isSung, sameSong, artistSet } from '../../lib/rank.js';

needsWindow();

const seeds = JSON.parse(readFileSync(new URL('data/seeds.json', root)));
const artists = artistSet(seeds.artists);
const app = await launch({ port: 8803, headful: true });

await app.playing();

await check('คิวว่าง จบเพลง 5 รอบ ได้ 5 เพลงไม่ซ้ำ เป็นเพลงที่มีคนร้องทั้งหมด', async () => {
  const got = [];
  for (let i = 0; i < 5; i++) {
    await app.finishSong();
    const song = await app.playing();
    assert.ok(song.auto);
    got.push((await app.state()).current);
  }
  const all = [(await app.state()).history.at(-1), ...got];
  for (const s of got) assert.ok(isSung(s), s.title);
  for (let i = 0; i < all.length; i++) {
    for (let j = i + 1; j < all.length; j++) {
      assert.notEqual(all[i].id, all[j].id);
      assert.ok(!sameSong(all[i].title, all[j].title, artists), `ซ้ำ: ${all[i].title} / ${all[j].title}`);
    }
  }
  return '\n      ' + got.map((s) => s.title).join('\n      ');
});

await check('จองระหว่างเพลงอัตโนมัติ เพลงถัดไปต้องเป็นเพลงที่จอง ไม่ตัดเพลงที่เล่นอยู่', async () => {
  const before = await app.playing();
  await app.book('ทะเลใจ');
  await app.wait('คิวมี 1', 'window.karaoke.state.queue.length === 1');
  const message = await app.text('msg');
  assert.ok(message.includes('กด F5 เพื่อร้องเลย'), message);
  assert.equal((await app.state()).current.id, before.id);
  const booked = (await app.state()).queue[0];
  await app.finishSong();
  assert.equal((await app.playing()).id, booked.id);
  assert.ok(isKaraoke(booked), 'เพลงที่จองยังต้องเป็นคาราโอเกะ');
  const next = await app.wait('เพลงต่อจากคาราโอเกะ', 'window.karaoke.upcoming', 30000);
  assert.ok(isSung(next) && !sameSong(next.title, booked.title, artists), next.title);
  return `${message} → ต่อด้วย ${next.title}`;
});

await app.close();
done();
