import test from 'node:test';
import assert from 'node:assert/strict';
import { lanAddresses, revealAddress } from '../lib/cast.js';
import { startFast } from '../public/cast.js';

const v4 = (address, internal = false) => [{ family: 'IPv4', address, internal }];

test('เลือกที่อยู่ Wi-Fi จริง ข้ามการ์ดจำลองและ VPN', () => {
  assert.deepEqual(lanAddresses({
    lo: v4('127.0.0.1', true), eth0: v4('10.0.0.5'), docker0: v4('172.17.0.1'), 'br-2ed996ce5809': v4('172.18.0.1'), tailscale0: v4('100.127.27.32'), wlo1: v4('192.168.1.10'),
  }), ['192.168.1.10', '10.0.0.5']);
  assert.deepEqual(lanAddresses({
    'vEthernet (WSL)': v4('172.20.0.1'), 'Wi-Fi': v4('192.168.0.12'), 'VMware Network Adapter VMnet8': v4('192.168.80.1'), 'Loopback Pseudo-Interface 1': v4('127.0.0.1', true), Ethernet: v4('169.254.3.3'),
  }), ['192.168.0.12']);
});

test('แทนชื่อ .local ด้วย IP จริง และไม่แตะข้อมูลอื่น', () => {
  const candidate = 'candidate:1 1 udp 2113937151 8b0c2a7e-11aa-4bcd-9f00-aabbccddeeff.local 50000 typ host';
  const data = { candidate: { candidate, sdpMid: '0' } };
  assert.deepEqual(revealAddress(data, '192.168.1.10'), { candidate: { candidate: 'candidate:1 1 udp 2113937151 192.168.1.10 50000 typ host', sdpMid: '0' } });
  assert.equal(data.candidate.candidate, candidate);
  assert.deepEqual(revealAddress({ playing: true }, '1.1.1.1'), { playing: true });
  assert.doesNotThrow(() => revealAddress({ sdp: 5, candidate: { candidate: null } }, '1.1.1.1'));
});

test('เร่งความเร็วเฉพาะวิดีโอ ไม่ยุ่งกับเสียงและบรรทัดส่งซ้ำ', () => {
  const sdp = 'v=0\r\nm=audio 9 X 111\r\na=fmtp:111 minptime=10\r\nm=video 9 X 103 104\r\na=fmtp:103 packetization-mode=1\r\na=fmtp:104 apt=103\r\n';
  assert.equal(startFast(sdp), sdp.replace('packetization-mode=1', 'packetization-mode=1;x-google-start-bitrate=4000'));
});
