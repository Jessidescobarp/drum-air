import assert from 'node:assert/strict';
import { BodyFollow } from '../src/bass/BodyFollow.js';
import { BassTracker } from '../src/bass/BassTracker.js';
import { makeLayout, fretWires, TIP } from '../src/bass/bass.js';

const A = 4 / 3;
// hombros crudos (x sin espejo): centro (cx, cy) en pantalla espejo, ancho sw en alturas, inclinación tilt
const shoulders = (cx, cy, sw, tilt = 0) => {
  const half = sw / A / 2;
  const mk = (sx, dy) => ({ x: 1 - (cx + sx), y: cy + dy, visibility: 0.95 });
  const lms = new Array(33).fill(null);
  lms[11] = mk(half, (Math.tan(tilt) * sw) / 2);   // en espejo queda a la derecha
  lms[12] = mk(-half, (-Math.tan(tilt) * sw) / 2);
  return lms;
};
const base = { bx: 0.82, by: 0.68, size: 0.62, angle: 28 };

const bf = new BodyFollow();
assert.equal(bf.layout(base, A, false), null, 'sin cuerpo no hay disposición');
assert.equal(bf.update(null, 0, A), false);
const bad = shoulders(0.5, 0.4, 0.4); bad[11].visibility = 0.2;
assert.equal(bf.update(bad, 0, A), false, 'hombro poco visible: se ignora');
assert.ok(bf.update(shoulders(0.5, 0.4, 0.4), 0, A));
const l0 = bf.layout(base, A, false);
assert.ok(l0.size > 0.3 && l0.size < 0.7, 'tamaño ligado al ancho de hombros: ' + l0.size);
assert.ok(l0.by > 0.6 && l0.by < 0.95, 'puente hacia la barriga');

// acercarse a la cámara (hombros más anchos) => bajo más grande; moverse a un lado => el bajo se mueve con él
for (let t = 16; t < 3000; t += 16) bf.update(shoulders(0.6, 0.4, 0.5), t, A);
const l1 = bf.layout(base, A, false);
assert.ok(l1.size > l0.size * 1.15, 'más grande al acercarse');
for (let t = 3000; t < 6000; t += 16) bf.update(shoulders(0.45, 0.4, 0.5), t, A);
const l2 = bf.layout(base, A, false);
assert.ok(l2.bx < l1.bx - 0.05, 'se mueve con el cuerpo: ' + l1.bx + ' -> ' + l2.bx);
// suavizado: un salto brusco de un frame no lo mueve de golpe
const before = bf.layout(base, A, false).bx;
bf.update(shoulders(0.8, 0.4, 0.5), 6016, A);
assert.ok(Math.abs(bf.layout(base, A, false).bx - before) < 0.05, 'suavizado');
// los ajustes del panel se suman como diferencias, y todo queda dentro de la imagen
const moved = bf.layout({ ...base, bx: base.bx + 0.05, by: base.by - 0.05 }, A, false);
const same = bf.layout(base, A, false);
assert.ok(moved.bx >= same.bx || same.bx >= 0.97); assert.ok(moved.by <= same.by);
for (const q of [bf.layout({ ...base, bx: 5, by: 5 }, A, false), bf.layout({ ...base, bx: -5, by: -5 }, A, false)]) {
  assert.ok(q.bx >= 0.3 && q.bx <= 0.97 && q.by >= 0.45 && q.by <= 0.95);
}
// la cabeza del bajo siempre queda dentro de la imagen, aunque el cuerpo esté en una esquina
for (const [cx, cy, sw] of [[0.2, 0.4, 0.3], [0.8, 0.3, 0.5], [0.3, 0.5, 0.6]]) {
  const f = new BodyFollow();
  for (let t = 0; t < 3000; t += 16) f.update(shoulders(cx, cy, sw), t, A);
  const o = f.layout(base, A, false), L = makeLayout({ count: 4, aspect: A, ...o });
  const head = L.toScreen(-0.25 * L.neckLen, 0);
  assert.ok(head.x > 0.02 && head.y > 0.02, `cabeza visible (${cx},${cy},${sw}): ${JSON.stringify(head)}`);
}
// inclinación de hombros => inclina el mástil (acotado)
const bt = new BodyFollow();
for (let t = 0; t < 3000; t += 16) bt.update(shoulders(0.5, 0.4, 0.4, 0.2), t, A);
const lt = bt.layout(base, A, false);
assert.ok(lt.angle > 28 && lt.angle <= 43);
// zurdo: la disposición va reflejada (bx en el espacio del diseño)
const lz = bf.layout(base, A, true), lr = bf.layout(base, A, false);
assert.ok(lz.bx > 0.3 && lz.bx < 0.97 && lr.bx > 0.3);

// el bajo se mueve y los dedos quietos NO tocan cuerdas (la posición previa se recalcula con la disposición actual)
const cfg = { count: 4, tuning: 'standard', frets: 12, lefty: false, aspect: A, press: 'over', fingers: 'imrp', sens: 1.2, palmComp: 0.7, smoothing: { minCutoff: 50, beta: 50 } };
const tr = new BassTracker();
const Lx = (bx) => makeLayout({ count: 4, aspect: A, bx });
const handAt = (lay, tipS, tipV) => {
  const c = lay.toScreen(lay.pluck0 + 0.1, -0.3);
  const pts = Array.from({ length: 21 }, (_, i) => ({ x: c.x + (i % 5) * 0.003, y: c.y + (i % 3) * 0.003 }));
  for (const i of [8, 12, 16, 20]) pts[i] = { x: 0.03, y: 0.97 };
  pts[TIP.index] = lay.toScreen(tipS, tipV);
  return { pts };
};
let t = 0, spurious = 0;
const sIn = (Lx(0.8).pluck0 + Lx(0.8).pluck1) / 2;
// un dedo clavado en pantalla mientras el bajo se desplaza 8 cm de pantalla: antes sonaría; ahora no
const fixedTip = Lx(0.8).toScreen(sIn, Lx(0.8).laneV(1, sIn) + 0.02);
for (let i = 0; i < 40; i++) {
  const lay = Lx(0.8 + i * 0.004);
  const h = handAt(lay, sIn, 0); h.pts[TIP.index] = { ...fixedTip };
  const out = tr.update([{ pts: handAt(lay, 0.1, 0).pts.map((q) => q) }, h], (t += 16), { ...cfg, bx: 0.8 + i * 0.004 });
  spurious += out.events.length;
}
assert.equal(spurious, 0, 'dedo quieto + bajo en movimiento = ninguna nota sin querer');
console.log('bodyFollow.test.js OK');
