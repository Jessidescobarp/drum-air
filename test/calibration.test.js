import assert from 'node:assert/strict';
import { OnsetDetector, matchOnsets, summarize, recommend } from '../src/calibration/calibration.js';

// --- Secuencia sintética de bloques de 128 muestras a 48 kHz (2.667 ms), ruido bajo + golpes que decaen
const BLOCK = (128 / 48000) * 1000;
function stream(impacts, totalMs, noise = 0.004) {
  const out = [];
  let seed = 7;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  for (let t = 0; t < totalMs; t += BLOCK) {
    let p = noise * rnd();
    for (const i of impacts) if (t >= i) p = Math.max(p, 0.4 * Math.exp(-(t - i) / 40));
    out.push([t, p]);
  }
  return out;
}

const impacts = [2000, 3000, 4010, 5000, 6100, 7000];
const det = new OnsetDetector();
const found = [];
for (const [t, p] of stream(impacts, 8000)) {
  const o = det.push(t, p);
  if (o != null) found.push(o);
}
assert.equal(found.length, impacts.length, `un inicio por golpe (hubo ${found.length})`);
found.forEach((f, i) => assert.ok(f >= impacts[i] && f - impacts[i] <= BLOCK + 0.01, 'inicio con error < 1 bloque'));
assert.ok(det.floor < 0.01 && !det.inFloor, 'mide el ruido de fondo al principio');

// Golpes durante la medición del silencio no cuentan y no rompen nada
const early = new OnsetDetector();
let n = 0;
for (const [t, p] of stream([300], 3000)) if (early.push(t, p) != null) n++;
assert.equal(n, 0, 'durante el ruido de fondo no se detectan golpes');

// Ruido alto: sube el umbral y no dispara con él
const noisy = new OnsetDetector();
let nn = 0;
for (const [t, p] of stream([], 4000, 0.05)) if (noisy.push(t, p) != null) nn++;
assert.equal(nn, 0, 'el ruido de fondo no dispara');

// --- Emparejamiento: la app detecta 120 ms tarde (+ ruido), con un disparo falso y un golpe sin detectar
const onsets = [2000, 3000, 4000, 5000, 6000, 7000];
const detections = [2118, 3123, 4119, 4500 /* falso */, 5121, /* sin 6000 */ 7116];
const offs = matchOnsets(detections, onsets);
assert.equal(offs.length, 5, 'el golpe sin detectar queda fuera');
const s = summarize(offs);
assert.ok(Math.abs(s.median - 119) <= 5, `mediana ≈ 120 (fue ${s.median})`);
assert.ok(s.std < 10);

// Un valor atípico se descarta
const s2 = summarize([118, 120, 122, 119, 121, 300]);
assert.equal(s2.dropped, 1);
assert.ok(Math.abs(s2.median - 120) < 2);
assert.equal(summarize([]), null);

// Una detección no se usa dos veces
assert.equal(matchOnsets([1100], [1000, 1010]).length, 1);
// Detección anticipada (antes del golpe) también se empareja: offset negativo
assert.deepEqual(matchOnsets([950], [1000]), [-50]);

// --- Recomendación
let r = recommend({ medianMs: 120, stdMs: 8, lookaheadMs: 0 });
assert.deepEqual([r.lookaheadMs, r.changed, r.status], [60, true, 'adjusted'], 'paso limitado a 60 ms');
r = recommend({ medianMs: 40, stdMs: 8, lookaheadMs: 60 });
assert.equal(r.lookaheadMs, 85, 'paso proporcional');
r = recommend({ medianMs: -50, stdMs: 8, lookaheadMs: 100 });
assert.equal(r.lookaheadMs, 70, 'si ya llega antes de tiempo, la reduce');
r = recommend({ medianMs: 8, stdMs: 5, lookaheadMs: 80 });
assert.deepEqual([r.changed, r.status], [false, 'ok'], 'dentro de ±15 ms no toca nada');
r = recommend({ medianMs: 90, stdMs: 5, lookaheadMs: 200 });
assert.deepEqual([r.lookaheadMs, r.changed, r.status], [200, false, 'limit'], 'en el tope avisa');
r = recommend({ medianMs: 30, stdMs: 40, lookaheadMs: 0 });
assert.ok(r.noisy, 'avisa si las medidas están muy dispersas');

console.log('OK · calibración con micrófono');
