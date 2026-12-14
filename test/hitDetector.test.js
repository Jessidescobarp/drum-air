// Prueba la cadena real de procesamiento (filtro One Euro + detector) con señales sintéticas a 30 fps.
import assert from 'node:assert/strict';
import { OneEuro } from '../src/tracking/oneEuroFilter.js';
import { HitDetector } from '../src/detection/HitDetector.js';

const FPS = 30;
const DT = 1000 / FPS;

// Pseudoaleatorio determinista para que el test sea reproducible
let seed = 42;
const rnd = () => ((seed = (seed * 1664525 + 1013904223) % 4294967296) / 4294967296) - 0.5;

function run(yOf, frames, noise = 0.002, cfg = {}) {
  const f = new OneEuro();
  const det = new HitDetector(cfg);
  const hits = [];
  for (let i = 0; i < frames; i++) {
    const t = i * DT;
    const y = f.filter(yOf(t) + rnd() * 2 * noise, t / 1000);
    hits.push(...det.update([{ id: 'wristR', x: 0.5, y, t }]));
  }
  return hits;
}

// Un golpe: baja de 0.3 a 0.7 en 150 ms y se detiene (perfil de velocidad suave)
const stroke = (t0) => (t) => {
  const k = Math.min(1, Math.max(0, (t - t0) / 150));
  return 0.3 + 0.4 * (k * k * (3 - 2 * k));
};

// 1) Quieta con ruido: cero golpes
assert.equal(run(() => 0.5, 90).length, 0, 'quieta con ruido no debe disparar');

// 2) Movimiento lento y amplio: cero golpes
assert.equal(run((t) => 0.5 + 0.2 * Math.sin(t / 1000), 120).length, 0, 'movimiento lento no debe disparar');

// 3) Un golpe claro: exactamente uno, con volumen > 0
const one = run(stroke(500), 60);
assert.equal(one.length, 1, `esperaba 1 golpe, hubo ${one.length}`);
assert.ok(one[0].velocity > 0, 'el golpe debe tener volumen');

// 4) Golpe fuerte suena más que uno suave
const slowStroke = (t) => {
  const k = Math.min(1, Math.max(0, (t - 500) / 400));
  return 0.3 + 0.4 * (k * k * (3 - 2 * k));
};
const soft = run(slowStroke, 60);
if (soft.length) assert.ok(one[0].velocity > soft[0].velocity, 'rápido > lento');

// 5) Dos golpes separados 300 ms: dos disparos
const cycle = (t) => {
  // sube y baja repetidamente: periodo 300 ms
  const p = ((t - 300) % 300 + 300) % 300;
  return t < 300 ? 0.3 : p < 150 ? stroke(0)(p) : 0.7 - 0.4 * ((p - 150) / 150);
};
const many = run(cycle, 60);
assert.ok(many.length >= 3, `esperaba varios golpes en el ciclo, hubo ${many.length}`);

// 6) Refractario: ningún par de golpes del mismo punto más cerca de 90 ms
for (let i = 1; i < many.length; i++) {
  assert.ok(many[i].t - many[i - 1].t >= 90, 'respeta el periodo refractario');
}

// 7) Anticipación: con lookahead dispara antes (o igual) y sigue siendo un solo golpe
const early = run(stroke(500), 60, 0.002, { lookaheadMs: 80 });
assert.equal(early.length, 1, `con anticipación esperaba 1 golpe, hubo ${early.length}`);
assert.ok(early[0].t <= one[0].t, 'la anticipación no debe retrasar el golpe');
assert.ok(early[0].velocity > 0, 'el golpe anticipado conserva volumen');

// 8) Punto de disparo alto dispara antes que uno bajo
const lowTrig = run(stroke(500), 60, 0.002, { decelRatio: 0.15 });
const highTrig = run(stroke(500), 60, 0.002, { decelRatio: 0.7 });
assert.equal(lowTrig.length, 1);
assert.equal(highTrig.length, 1);
assert.ok(highTrig[0].t <= lowTrig[0].t, 'decelRatio alto debe disparar antes');

// 9) Con anticipación no hay dobles disparos en un frenado largo
const longBrake = (t) => {
  const k = Math.min(1, Math.max(0, (t - 500) / 300));
  return 0.3 + 0.4 * (1 - (1 - k) * (1 - k)); // frena suave y largo
};
assert.ok(run(longBrake, 60, 0.002, { lookaheadMs: 120 }).length <= 1, 'un frenado = a lo sumo un golpe');

console.log('OK · golpe único:', one.length, '· vol', one[0].velocity.toFixed(2),
  '· ciclo:', many.length, 'golpes · anticipado en', (one[0].t-early[0].t).toFixed(0), 'ms');
