import assert from 'node:assert/strict';
import { encodeWav, peakOf } from '../src/audio/wav.js';

// 1 s de seno de 440 Hz a 44.1 kHz repartido en bloques de 128 (el último más corto)
const SR = 44100;
const N = SR;
const L = [], R = [];
for (let i = 0; i < N; i += 128) {
  const n = Math.min(128, N - i);
  const l = new Float32Array(n), r = new Float32Array(n);
  for (let j = 0; j < n; j++) { l[j] = 0.5 * Math.sin((2 * Math.PI * 440 * (i + j)) / SR); r[j] = -l[j]; }
  L.push(l); R.push(r);
}
const wav = encodeWav(L, R, SR);
const dv = new DataView(wav.buffer);
const tag = (o) => String.fromCharCode(...wav.slice(o, o + 4));

assert.equal(tag(0), 'RIFF'); assert.equal(tag(8), 'WAVE'); assert.equal(tag(12), 'fmt '); assert.equal(tag(36), 'data');
assert.equal(dv.getUint16(20, true), 1, 'PCM');
assert.equal(dv.getUint16(22, true), 2, 'estéreo');
assert.equal(dv.getUint32(24, true), SR);
assert.equal(dv.getUint32(28, true), SR * 4, 'bytes por segundo');
assert.equal(dv.getUint16(34, true), 16, '16 bits');
assert.equal(dv.getUint32(40, true), N * 4, 'tamaño de datos');
assert.equal(dv.getUint32(4, true), wav.length - 8, 'tamaño RIFF');
assert.equal(wav.length, 44 + N * 4);

// muestra 100: izquierda = 0.5*sin, derecha = lo opuesto
const i = 100;
const expectL = Math.round(0.5 * Math.sin((2 * Math.PI * 440 * i) / SR) * 32767);
assert.ok(Math.abs(dv.getInt16(44 + i * 4, true) - expectL) <= 1, 'canal izquierdo');
assert.ok(Math.abs(dv.getInt16(44 + i * 4 + 2, true) + expectL) <= 1, 'canal derecho');

// recorte (clipping) sin desbordar
const clip = encodeWav([new Float32Array([2, -2, 1, -1])], [new Float32Array([0, 0, 0, 0])], SR);
const cv = new DataView(clip.buffer);
assert.deepEqual([cv.getInt16(44, true), cv.getInt16(48, true), cv.getInt16(52, true), cv.getInt16(56, true)], [32767, -32768, 32767, -32768]);

assert.ok(Math.abs(peakOf(L) - 0.5) < 1e-3);
assert.equal(peakOf([]), 0);
assert.equal(encodeWav([], [], SR).length, 44, 'vacío: solo cabecera');

console.log('OK · WAV: cabecera, estéreo 16 bits, recorte');
