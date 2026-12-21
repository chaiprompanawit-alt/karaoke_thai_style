// ใช้: node run.mjs <videoId,videoId,...>  (ครั้งละไม่เกินราว 10 คลิป)
import {spawn} from 'child_process';import http from 'http';import fs from 'fs';import os from 'os';import path from 'path';
const s=http.createServer((q,r)=>{r.setHeader('content-type','text/html');r.end(fs.readFileSync(new URL('./index.html',import.meta.url)))}).listen(8791,'127.0.0.1');
const ids=process.argv[2];const dir=fs.mkdtempSync(path.join(os.tmpdir(),'karaoke-probe-'));
const c=spawn('google-chrome',['--headless=new','--mute-audio','--autoplay-policy=no-user-gesture-required','--remote-debugging-port=9391','--user-data-dir='+dir,'http://localhost:8791/#'+ids],{stdio:'ignore'});
let title='';for(let n=0;n<50;n++){await new Promise(r=>setTimeout(r,1000));try{const j=await(await fetch('http://127.0.0.1:9391/json')).json();title=j.find(x=>x.url.includes('8791'))?.title||'';if(title.startsWith('DONE'))break}catch{}}
console.log(title.split(' | ').join('\n'));c.kill();s.close();process.exit()
