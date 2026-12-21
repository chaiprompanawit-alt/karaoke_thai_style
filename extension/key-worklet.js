// เลื่อนระดับเสียงโดยไม่เปลี่ยนความเร็ว
// อ่านเสียงจากบัฟเฟอร์เร็วหรือช้ากว่าที่เขียน พอระยะห่างเกินช่วงที่กำหนดก็กระโดดไปจุดที่รูปคลื่นเข้ากันที่สุดแล้วเฟดข้าม
const SIZE = 1 << 15;
const MASK = SIZE - 1;

export class PitchShifter {
  constructor(sampleRate, channels = 2) {
    const ms = (n) => Math.round((sampleRate * n) / 1000);
    this.fade = ms(12);
    this.near = ms(20); // ใกล้จุดเขียนสุดที่ยอมให้อ่าน ต้องเหลือพอให้เฟดจบ
    this.jumpMin = ms(12);
    this.jumpMax = ms(42); // ครอบเสียงเบสต่ำราว 30 Hz หนึ่งลูกคลื่น
    this.far = this.near + this.jumpMax;
    this.buffers = Array.from({ length: channels }, () => new Float32Array(SIZE));
    this.mono = new Float32Array(SIZE);
    this.write = 0;
    this.delay = this.near + ms(5);
    this.old = 0; // ระยะห่างของหัวอ่านเดิมระหว่างเฟด
    this.fading = 0;
    this.ratio = 1;
  }

  sample(buffer, at) {
    const i = Math.floor(at);
    const f = at - i;
    const a = buffer[(i - 1) & MASK], b = buffer[i & MASK], c = buffer[(i + 1) & MASK], d = buffer[(i + 2) & MASK];
    return b + 0.5 * f * (c - a + f * (2 * a - 5 * b + 4 * c - d + f * (3 * (b - c) + d - a)));
  }

  // หาระยะกระโดดที่คลื่นตรงกับของเดิมที่สุด sign: +1 ถอยหลังไปหาเสียงเก่า, -1 ไปข้างหน้า
  findJump(sign) {
    const from = Math.floor(this.write - this.delay);
    // เทียบเฉพาะเสียงที่เข้ามาแล้ว
    const length = Math.min(this.fade, Math.floor(this.write - from) - 2);
    const score = (jump, step) => {
      let dot = 0, energy = 1e-9;
      for (let i = 0; i < length; i += step) {
        const y = this.mono[(from - sign * jump + i) & MASK];
        dot += this.mono[(from + i) & MASK] * y;
        energy += y * y;
      }
      return dot / Math.sqrt(energy);
    };
    const best = (a, b, by, step) => {
      let top = -Infinity, at = a;
      for (let j = a; j <= b; j += by) { const s = score(j, step); if (s > top) { top = s; at = j; } }
      return at;
    };
    const rough = best(this.jumpMin, this.jumpMax, 4, 3);
    return best(Math.max(this.jumpMin, rough - 4), Math.min(this.jumpMax, rough + 4), 1, 1);
  }

  process(input, output) {
    const n = output[0].length;
    const channels = Math.min(output.length, this.buffers.length);
    for (let i = 0; i < n; i++) {
      let sum = 0;
      for (let c = 0; c < this.buffers.length; c++) {
        const v = (input[c] || input[0])?.[i] || 0;
        this.buffers[c][this.write & MASK] = v;
        sum += v;
      }
      this.mono[this.write & MASK] = sum;
      this.write += 1;
      this.delay += 1 - this.ratio;
      if (this.fading) this.old += 1 - this.ratio;
      else if ((this.ratio > 1 && this.delay < this.near) || (this.ratio < 1 && this.delay > this.far)) {
        const sign = this.ratio > 1 ? 1 : -1;
        const jump = this.findJump(sign);
        this.old = this.delay;
        this.delay += sign * jump;
        this.fading = this.fade;
      }
      const g = this.fading / this.fade; // น้ำหนักของหัวอ่านเดิม
      for (let c = 0; c < channels; c++) {
        let v = this.sample(this.buffers[c], this.write - 1 - this.delay);
        if (this.fading) v = v * (1 - g) + this.sample(this.buffers[c], this.write - 1 - this.old) * g;
        output[c][i] = v;
      }
      if (this.fading) this.fading -= 1;
    }
  }
}

if (typeof registerProcessor === 'function') {
  registerProcessor('key-shift', class extends AudioWorkletProcessor {
    constructor() {
      super();
      this.shifter = new PitchShifter(sampleRate);
      this.port.onmessage = (e) => { this.shifter.ratio = 2 ** (e.data / 12); };
    }

    process([input], [output]) {
      this.shifter.process(input, output);
      return true;
    }
  });
}
