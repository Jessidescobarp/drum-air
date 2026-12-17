import assert from 'node:assert/strict';
import { BassTracker } from '../src/bass/BassTracker.js';
import { makeLayout, fretWires, TIP } from '../src/bass/bass.js';

// Mano sintética: 21 puntos pegados alrededor de (cx, cy); la punta `tip` se puede mover.
const hand = (cx, cy, tipY = cy) => ({
  pts: Array.from({ length: 21 }, (_, i) => ({ x: cx + (i % 5) * 0.004, y: i === TIP.index ? tipY : cy + (i % 3) * 0.004 })),
});
const cfg = { count: 4, tuning: 'standard', frets: 12, lefty: false, fretPoint: 'palm', fingers: 'im', sens: 1, fingerOnly: false, y: 0.5, spread: 0.3, neck: 0.55, smoothing: { minCutoff: 50, beta: 50 } };
const L = makeLayout({ count: 4, y: 0.5, spread: 0.3, neck: 0.55 });
const xPluck = (L.pluck0 + L.pluck1) / 2;
const xOfFret = (f) => L.nut + ((fretWires(12)[f - 1] + fretWires(12)[f]) / 2) * (L.neckEnd - L.nut);

// la mano izquierda sobre el traste 5 fija el traste; el índice derecho cruza la cuerda 2 (D)
const tr = new BassTracker();
let t = 0;
let out;
const frame = (fretX, tipY) => { out = tr.update([hand(fretX, 0.5), hand(xPluck, 0.5, tipY)], t, cfg); t += 16; return out; };
for (let i = 0; i < 5; i++) frame(xOfFret(5), L.strings[2] - 0.05);
assert.equal(out.fret, 5);
assert.equal(out.events.length, 0);
out = frame(xOfFret(5), L.strings[2] + 0.04);
assert.equal(out.events.length, 1, 'debe sonar al cruzar');
const e = out.events[0];
assert.equal(e.string, 2); assert.equal(e.fret, 5); assert.equal(e.midi, 38 + 5);
assert.ok(e.velocity > 0 && e.velocity <= 1);

// cambia de traste al mover la mano (con filtros casi transparentes)
for (let i = 0; i < 6; i++) frame(xOfFret(9), L.strings[2] + 0.04);
assert.equal(out.fret, 9);

// cuerda al aire: mano del mástil antes de la cejuela
for (let i = 0; i < 6; i++) frame(L.nut - 0.05, L.strings[2] + 0.04);
assert.equal(out.fret, 0);

// sin mano del mástil se conserva el traste un rato y luego vuelve al aire
for (let i = 0; i < 6; i++) frame(xOfFret(7), L.strings[2] + 0.04);
assert.equal(out.fret, 7);
t += 100; out = tr.update([hand(xPluck, 0.5, L.strings[2] + 0.04)], t, cfg); // solo mano de cuerdas (por posición: derecha)
assert.equal(out.fret, 7); assert.equal(out.fretHand, null);
t += 4000; out = tr.update([hand(xPluck, 0.5, L.strings[2] + 0.04)], t, cfg);
assert.equal(out.fret, 0);

// zurdo: el espejo
const tl = new BassTracker(); t = 0;
const lcfg = { ...cfg, lefty: true };
const mxs = (x) => 1 - x;
for (let i = 0; i < 5; i++) { tl.update([hand(mxs(xOfFret(4)), 0.5), hand(mxs(xPluck), 0.5, L.strings[1] - 0.05)], t, lcfg); t += 16; }
out = tl.update([hand(mxs(xOfFret(4)), 0.5), hand(mxs(xPluck), 0.5, L.strings[1] + 0.04)], t, lcfg);
assert.equal(out.fret, 4); assert.equal(out.events.length, 1); assert.equal(out.events[0].string, 1);

// 5 y 6 cuerdas: la cuerda 0 es el si grave (23)
const t5 = new BassTracker(); const c5 = { ...cfg, count: 5 }; const L5 = makeLayout({ count: 5, y: 0.5, spread: 0.3, neck: 0.55 }); t = 0;
for (let i = 0; i < 4; i++) { t5.update([hand(xOfFret(3), 0.5), hand(xPluck, 0.5, L5.strings[0] - 0.05)], t, c5); t += 16; }
out = t5.update([hand(xOfFret(3), 0.5), hand(xPluck, 0.5, L5.strings[0] + 0.04)], t, c5);
assert.equal(out.events[0].midi, 23 + 3);
console.log('bassTracker.test.js OK');
