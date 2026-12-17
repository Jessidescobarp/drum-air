import assert from 'node:assert/strict';
import { BassTracker } from '../src/bass/BassTracker.js';
import { makeLayout, fretWires } from '../src/bass/bass.js';

const ASPECT = 16 / 9;
const cfg = {
  count: 4, tuning: 'standard', frets: 12, lefty: false, aspect: ASPECT, press: 'over', fingers: "imr", sens: 1, fingerOnly: false,
  smoothing: { minCutoff: 50, beta: 50 },
};
const L = makeLayout({ count: 4, aspect: ASPECT });
const W = fretWires(12);
const sOfFret = (f, lay = L) => ((W[f - 1] + W[f]) / 2) * lay.neckLen;

// Mano sintética: 21 puntos juntos alrededor de `center` (coordenadas de pantalla); `tips` pone las puntas {8,12,16,20}.
function hand(center, tips = {}, curled = false) {
  const pts = Array.from({ length: 21 }, (_, i) => ({ x: center.x + (i % 5) * 0.003, y: center.y + (i % 3) * 0.003 }));
  if (curled) { // dedos doblados: la punta cerca del nudillo
    for (const m of [5, 9, 13, 17]) { pts[m + 1] = { x: pts[m].x + 0.03, y: pts[m].y }; pts[m + 2] = { x: pts[m].x + 0.03, y: pts[m].y + 0.03 }; pts[m + 3] = { x: pts[m].x + 0.005, y: pts[m].y + 0.03 }; }
  } else {
    for (const m of [5, 9, 13, 17]) for (let k = 1; k <= 3; k++) pts[m + k] = { x: pts[m].x + 0.03 * k, y: pts[m].y };
  }
  for (const i of [8, 12, 16, 20]) pts[i] = { x: 0.03, y: 0.97 }; // dedos sin usar: lejos del mástil
  for (const [i, q] of Object.entries(tips)) pts[+i] = { x: q.x, y: q.y };
  return { pts };
}
const at = (s, v, lay = L) => lay.toScreen(s, v);
const fretCenter = at(0.2, 0.5 * L.gapAt(0.2) * 0); // mano del mástil en el medio del mástil (la mueve el test)
// mano del mástil con un dedo (índice 8) en la cuerda `string`, traste `fret`
const fretHand = (fingers, lay = L) => {
  const tips = {};
  for (const [tipIdx, string, fret] of fingers) tips[tipIdx] = at(sOfFret(fret, lay), lay.laneV(string, sOfFret(fret, lay)), lay);
  return hand(at(lay.neckLen * 0.3, 0, lay), tips);
};
const sPl = (L.pluck0 + L.pluck1) / 2;
const pluckHand = (string, d, lay = L, curled = false) => hand(at(sPl, -0.3, lay), { 8: at(sPl, lay.laneV(string, sPl) + d, lay) }, curled);

const run = (tr, frames, cfgx = cfg) => { let out; for (const [hs, t] of frames) out = tr.update(hs, t, cfgx); return out; };
let t = 0;
const step = () => (t += 16);

// ---- cada dedo pisa la cuerda y el traste que tiene debajo
let tr = new BassTracker(); t = 0;
let out;
for (let i = 0; i < 6; i++) out = tr.update([fretHand([[8, 2, 5], [12, 0, 7]]), pluckHand(2, 0.05)], step(), cfg);
assert.deepEqual(out.stringFrets, [7, 0, 5, 0], 'índice en cuerda 3 traste 5, medio en cuerda 1 traste 7, el resto al aire');
assert.deepEqual(out.fretHand.fingers.filter((f) => f.down).map((f) => [f.name, f.string, f.fret]), [['index', 2, 5], ['middle', 0, 7]]);

// al cruzar la cuerda 3 suena su nota con el traste de SU dedo (D + 5 = G)
out = tr.update([fretHand([[8, 2, 5], [12, 0, 7]]), pluckHand(2, -0.05)], step(), cfg);
assert.equal(out.events.length, 1, 'suena al cruzar');
let e = out.events[0];
assert.equal(e.string, 2); assert.equal(e.fret, 5); assert.equal(e.midi, 38 + 5);
assert.ok(e.velocity > 0 && e.velocity <= 1);
// y la cuerda 1 con el suyo (E + 7 = B)
for (let i = 0; i < 6; i++) out = tr.update([fretHand([[8, 2, 5], [12, 0, 7]]), pluckHand(0, 0.05)], step(), cfg);
out = tr.update([fretHand([[8, 2, 5], [12, 0, 7]]), pluckHand(0, -0.05)], step(), cfg);
assert.equal(out.events[0].string, 0); assert.equal(out.events[0].midi, 28 + 7);
// cuerda sin dedo = al aire
for (let i = 0; i < 6; i++) out = tr.update([fretHand([[8, 2, 5]]), pluckHand(1, 0.05)], step(), cfg);
out = tr.update([fretHand([[8, 2, 5]]), pluckHand(1, -0.05)], step(), cfg);
assert.equal(out.events[0].midi, 33); assert.equal(out.events[0].fret, 0);

// dos dedos en la misma cuerda: manda el más cercano al puente
tr = new BassTracker(); t = 0;
for (let i = 0; i < 6; i++) out = tr.update([fretHand([[8, 1, 3], [12, 1, 6]]), pluckHand(1, 0.05)], step(), cfg);
assert.equal(out.stringFrets[1], 6);

// cambiar de traste al mover el dedo
for (let i = 0; i < 6; i++) out = tr.update([fretHand([[8, 1, 9]]), pluckHand(1, 0.05)], step(), cfg);
assert.equal(out.stringFrets[1], 9);

// dedo antes de la cejuela o más allá del mástil: no pisa
const off = (s) => hand(at(0.2, 0), { 8: at(s, L.laneV(1, Math.max(0, s))) });
for (let i = 0; i < 6; i++) out = tr.update([off(-0.06), pluckHand(1, 0.05)], step(), cfg);
assert.deepEqual(out.stringFrets, [0, 0, 0, 0]);
for (let i = 0; i < 6; i++) out = tr.update([off(L.neckLen * 1.3), pluckHand(1, 0.05)], step(), cfg);
assert.deepEqual(out.stringFrets, [0, 0, 0, 0]);

// modo "solo doblados": el dedo estirado no pisa, el doblado sí
tr = new BassTracker(); t = 0;
const cCurl = { ...cfg, press: 'curl' };
const tipPos = at(sOfFret(5), L.laneV(2, sOfFret(5)));
const indexHand = (bent) => {
  const h = hand(at(L.neckLen * 0.3, 0), { 8: tipPos });
  // cadena del índice 5-6-7-8 (nudillo -> punta): estirada en línea, o doblada con la punta de vuelta junto al nudillo
  if (bent) {
    h.pts[5] = { x: tipPos.x - 0.004, y: tipPos.y - 0.03 }; h.pts[6] = { x: tipPos.x + 0.02, y: tipPos.y - 0.045 };
    h.pts[7] = { x: tipPos.x + 0.03, y: tipPos.y - 0.015 };
  } else {
    h.pts[5] = { x: tipPos.x - 0.09, y: tipPos.y }; h.pts[6] = { x: tipPos.x - 0.06, y: tipPos.y }; h.pts[7] = { x: tipPos.x - 0.03, y: tipPos.y };
  }
  return h;
};
for (let i = 0; i < 6; i++) out = tr.update([indexHand(false), pluckHand(2, 0.05)], step(), cCurl);
assert.equal(out.stringFrets[2], 0, 'estirado no pisa');
for (let i = 0; i < 6; i++) out = tr.update([indexHand(true), pluckHand(2, 0.05)], step(), cCurl);
assert.equal(out.stringFrets[2], 5, 'doblado pisa');
for (let i = 0; i < 6; i++) out = tr.update([indexHand(false), pluckHand(2, 0.05)], step(), cCurl);
assert.equal(out.stringFrets[2], 0, 'al estirarlo suelta la cuerda');

// sin mano del mástil se conservan los trastes un rato y luego vuelven al aire
tr = new BassTracker(); t = 0;
for (let i = 0; i < 6; i++) out = tr.update([fretHand([[8, 1, 7]]), pluckHand(1, 0.05)], step(), cfg);
assert.equal(out.stringFrets[1], 7);
t += 100; out = tr.update([pluckHand(1, 0.05)], t, cfg); // solo la mano de las cuerdas (por posición: la derecha)
assert.equal(out.stringFrets[1], 7); assert.equal(out.fretHand, null);
t += 4000; out = tr.update([pluckHand(1, 0.05)], t, cfg);
assert.deepEqual(out.stringFrets, [0, 0, 0, 0]);

// zurdo: todo en espejo
const Ll = makeLayout({ count: 4, aspect: ASPECT, lefty: true });
const lcfg = { ...cfg, lefty: true };
tr = new BassTracker(); t = 0;
for (let i = 0; i < 6; i++) out = tr.update([fretHand([[8, 1, 4]], Ll), pluckHand(1, 0.05, Ll)], step(), lcfg);
assert.equal(out.stringFrets[1], 4);
out = tr.update([fretHand([[8, 1, 4]], Ll), pluckHand(1, -0.05, Ll)], step(), lcfg);
assert.equal(out.events.length, 1); assert.equal(out.events[0].string, 1); assert.equal(out.events[0].midi, 33 + 4);

// 5 cuerdas: la cuerda 0 es el si grave (23)
const L5 = makeLayout({ count: 5, aspect: ASPECT });
const c5 = { ...cfg, count: 5 };
tr = new BassTracker(); t = 0;
for (let i = 0; i < 6; i++) out = tr.update([fretHand([[8, 0, 3]], L5), pluckHand(0, 0.05, L5)], step(), c5);
out = tr.update([fretHand([[8, 0, 3]], L5), pluckHand(0, -0.05, L5)], step(), c5);
assert.equal(out.events[0].midi, 23 + 3);

// solo cuentan los dedos: mover toda la mano de la palma no suena, pero un dedo que se flexiona sí
tr = new BassTracker(); t = 0;
const cf = { ...cfg, fingerOnly: true };
const shifted = (dv) => { const h = pluckHand(1, 0.03); const d = L.toScreen(sPl, L.laneV(1, sPl) + dv); const base = L.toScreen(sPl, L.laneV(1, sPl)); return { pts: h.pts.map((q) => ({ x: q.x + (d.x - base.x), y: q.y + (d.y - base.y) })) }; };
for (let i = 0; i < 6; i++) out = tr.update([fretHand([]), shifted(0.04)], step(), cf);
out = tr.update([fretHand([]), shifted(-0.04)], step(), cf);
assert.equal(out.events.length, 0, 'mover toda la mano no suena con "solo dedos"');

console.log('bassTracker.test.js OK');
