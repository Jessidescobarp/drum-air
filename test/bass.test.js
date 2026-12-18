import assert from 'node:assert/strict';
import { readFileSync, statSync } from 'node:fs';
import { MODELS, resolveType, stringNotes, noteName, fretWires, fretAt, fretStable, makeLayout, pressAt, assignHands, StringPlucker, palmOf } from '../src/bass/bass.js';

// afinaciones
assert.deepEqual(stringNotes(4), [28, 33, 38, 43]);
assert.deepEqual(stringNotes(5), [23, 28, 33, 38, 43]);
assert.deepEqual(stringNotes(6), [23, 28, 33, 38, 43, 48]);
assert.deepEqual(stringNotes(4, 'dropD'), [26, 33, 38, 43]);
assert.deepEqual(stringNotes(4, 'half'), [27, 32, 37, 42]);
assert.equal(noteName(28), 'E1'); assert.equal(noteName(23), 'B0'); assert.equal(noteName(48), 'C3'); assert.equal(noteName(33), 'A1');

// trastes: separación real (el 12 está a la mitad de la cuerda con 12 trastes... y 12 trastes = 1)
const w = fretWires(12);
assert.equal(w.length, 13); assert.equal(w[0], 0); assert.ok(Math.abs(w[12] - 1) < 1e-12);
assert.ok(w[1] > w[2] - w[1]); // las casillas se acortan hacia el cuerpo
assert.equal(fretAt(-0.2, 12), 0); assert.equal(fretAt(0.0, 12), 1); assert.equal(fretAt(w[1] + 1e-6, 12), 2);
assert.equal(fretAt(0.9999, 12), 12); assert.equal(fretAt(5, 12), 12);
// histéresis: pequeño temblor sobre el borde no cambia de traste
const edge = w[3];
assert.equal(fretStable(edge + 0.002, 12, 3), 3);
assert.equal(fretStable(edge + 0.05, 12, 3), 4);
assert.equal(fretStable(-0.3, 12, 5), 0);

// disposición diagonal: ida y vuelta entre pantalla y coordenadas locales, y geometría
const L = makeLayout({ count: 4, aspect: 16 / 9 });
for (const [sv, v] of [[0, 0], [0.3, 0.05], [1.0, -0.07], [-0.1, 0.2]]) {
  const q = L.toScreen(sv, v), r = L.toLocal(q.x, q.y);
  assert.ok(Math.abs(r.s - sv) < 1e-9 && Math.abs(r.v - v) < 1e-9, 'toLocal(toScreen(x)) = x');
}
// la cejuela queda arriba a la izquierda y el puente abajo a la derecha (diestro, espejo)
const nutP = L.toScreen(0, 0), brP = L.toScreen(L.Lstr, 0);
assert.ok(nutP.x < brP.x && nutP.y < brP.y);
// los ángulos son reales aunque la imagen sea 16:9 (se mide en espacio isótropo)
assert.ok(Math.abs(Math.atan2((brP.y - nutP.y), (brP.x - nutP.x) * (16 / 9)) - (28 * Math.PI) / 180) < 1e-9);
// cuerda 0 (la grave) arriba; las cuerdas se separan hacia el puente
assert.ok(L.laneV(0, 0.5) > L.laneV(3, 0.5)); assert.ok(L.laneV(0, 1) - L.laneV(3, 1) > L.laneV(0, 0) - L.laneV(3, 0));
// el bajo cabe en la imagen con los valores por defecto
for (const q of [nutP, brP, L.toScreen(-0.15, 0), L.toScreen(L.Lstr * 1.05, 0)]) assert.ok(q.x > 0 && q.x < 1 && q.y > 0 && q.y < 1, JSON.stringify(q));
// zurdo = espejo horizontal exacto
const Ll = makeLayout({ count: 4, aspect: 16 / 9, lefty: true });
for (const [sv, v] of [[0.2, 0.03], [0.9, -0.05]]) {
  const a1 = L.toScreen(sv, v), a2 = Ll.toScreen(sv, v);
  assert.ok(Math.abs(a1.x + a2.x - 1) < 1e-9 && Math.abs(a1.y - a2.y) < 1e-9);
}

// qué cuerda y traste pisa un dedo
const W12 = fretWires(12);
const at = (fret, string, frets = 12) => { const sv = ((W12[fret - 1] + W12[fret]) / 2) * L.neckLen; return pressAt(L, sv, L.laneV(string, sv), frets); };
for (let st = 0; st < 4; st++) for (const fr of [1, 3, 5, 12]) { const r = at(fr, st); assert.equal(r.string, st); assert.equal(r.fret, fr); }
assert.equal(pressAt(L, -0.05, 0, 12), null, 'antes de la cejuela no pisa');
assert.equal(pressAt(L, L.neckLen * 1.2, 0, 12), null, 'pasado el mástil no pisa');
assert.equal(pressAt(L, 0.3, L.laneV(0, 0.3) + 0.2, 12), null, 'fuera del ancho del mástil no pisa');
assert.equal(pressAt(L, 0.3, L.laneV(2, 0.3) + 0.2 * L.gapAt(0.3), 12).string, 2); // entre cuerdas: la más cercana
// histéresis de cuerda
const sM = 0.3, between = (L.laneV(1, sM) + L.laneV(2, sM)) / 2;
assert.equal(pressAt(L, sM, between - 0.01 * L.gapAt(sM), 12, 2, null).string, 2);
assert.equal(pressAt(L, sM, between + 0.2 * L.gapAt(sM), 12, null, null).string, 1);

// roles de las manos
const hand = (x) => ({ palm: { x } });
let r = assignHands([hand(0.7), hand(0.2)], {}, false);
assert.equal(r.fret.palm.x, 0.2); assert.equal(r.pluck.palm.x, 0.7);
r = assignHands([hand(0.7), hand(0.2)], {}, true);
assert.equal(r.fret.palm.x, 0.7); assert.equal(r.pluck.palm.x, 0.2);
r = assignHands([hand(0.8)], { fretX: 0.2, pluckX: 0.75 }, false);
assert.equal(r.pluck.palm.x, 0.8); assert.equal(r.fret, null);
r = assignHands([hand(0.3)], {}, false); assert.ok(r.fret);
r = assignHands([hand(0.3)], {}, true); assert.ok(r.pluck);
assert.deepEqual(assignHands([], {}, false), { fret: null, pluck: null });
const pts = Array.from({ length: 21 }, (_, i) => ({ x: i === 0 ? 0 : 0.1, y: 0.5 }));
assert.ok(palmOf(pts).x > 0);

// pulsación: cruzar una cuerda rápido suena, lento no, fuera de la zona no, y respeta el refractario
const lay = makeLayout({ count: 4 });
const sIn = (lay.pluck0 + lay.pluck1) / 2;
const vOf = (i, d) => lay.laneV(i, sIn) + d; // d > 0: por el lado grave de la cuerda i
const tip = (i, d, t, extra = {}) => ({ id: 'i', s: sIn, v: vOf(i, d), t, ...extra });
const mk = () => new StringPlucker();
let p = mk(), ev;
p.update([tip(1, 0.03, 0)], lay, {});
ev = p.update([tip(1, -0.03, 16)], lay, {}); // 3.75 alturas/s
assert.equal(ev.length, 1); assert.equal(ev[0].string, 1); assert.ok(ev[0].velocity > 0.9);
assert.ok(ev[0].t > 0 && ev[0].t < 16);
p = mk(); p.update([tip(1, 0.002, 0)], lay, {});
assert.equal(p.update([tip(1, -0.002, 16)], lay, {}).length, 0); // lento
p = mk(); p.update([{ id: 'i', s: 0.3, v: lay.laneV(1, 0.3) + 0.03, t: 0 }], lay, {});
assert.equal(p.update([{ id: 'i', s: 0.3, v: lay.laneV(1, 0.3) - 0.03, t: 16 }], lay, {}).length, 0); // sobre el mástil
p = mk(); p.update([tip(1, 0.03, 0)], lay, {});
p.update([tip(1, -0.03, 16)], lay, {});
p.update([tip(1, 0.03, 32)], lay, {});
assert.equal(p.update([tip(1, -0.03, 48)], lay, {}).length, 0); // dentro de 70 ms
ev = p.update([tip(1, 0.03, 130)], lay, {});
assert.equal(ev.length, 1); // ya pasó el refractario (cruce hacia el otro lado)
// barrer varias cuerdas de una pasada
p = mk(); p.update([tip(0, 0.02, 0)], lay, {});
ev = p.update([tip(3, -0.02, 16)], lay, {});
assert.deepEqual(ev.map((e) => e.string).sort(), [0, 1, 2, 3]);
// sensibilidad
p = mk(); p.update([tip(0, 0.008, 0)], lay, { sens: 1 });
assert.equal(p.update([tip(0, -0.008, 33)], lay, { sens: 1 }).length, 0);
p = mk(); p.update([tip(0, 0.008, 0)], lay, { sens: 3 });
assert.equal(p.update([tip(0, -0.008, 33)], lay, { sens: 3 }).length, 1);
// solo dedos: mover toda la mano no suena
p = mk(); p.update([tip(1, 0.03, 0, { pv: 0 })], lay, { fingerOnly: true });
assert.equal(p.update([tip(1, -0.03, 16, { pv: -0.06 })], lay, { fingerOnly: true }).length, 0);
// ... pero un dedo que se mueve respecto a la palma sí
p = mk(); p.update([tip(1, 0.03, 0, { pv: 0 })], lay, { fingerOnly: true });
assert.equal(p.update([tip(1, -0.03, 16, { pv: 0 })], lay, { fingerOnly: true }).length, 1);
// compensación parcial de la palma: a medias, un movimiento mixto de mano y dedo sigue sonando
p = mk(); p.update([tip(1, 0.03, 0, { pv: 0 })], lay, { palmComp: 0.5 });
assert.equal(p.update([tip(1, -0.03, 16, { pv: -0.03 })], lay, { palmComp: 0.5 }).length, 1);
p = mk(); p.update([tip(1, 0.03, 0, { pv: 0 })], lay, { palmComp: 1 });
assert.equal(p.update([tip(1, -0.03, 16, { pv: -0.06 })], lay, { palmComp: 1 }).length, 0);
// si el bajo se movió, la posición previa viene recalculada: un dedo quieto no cruza nada aunque se desplacen las cuerdas
p = mk(); p.update([tip(1, 0.03, 0)], lay, {});
assert.equal(p.update([tip(1, 0.03, 16, { prev: { s: sIn, v: vOf(1, 0.03), pv: 0, t: 0 } })], lay, {}).length, 0);
// un hueco largo de frames (dedo perdido) no dispara
p = mk(); p.update([tip(1, 0.2, 0)], lay, {});
assert.equal(p.update([tip(1, -0.2, 400)], lay, {}).length, 0);

// modelos -> sets que existen en el manifiesto
const manifest = JSON.parse(readFileSync(new URL('../src/audio/bass/manifest.json', import.meta.url)));
const ids = new Set(manifest.types.map((t) => t.id));
for (const m of MODELS) for (const [tech, id] of Object.entries(m.techs)) assert.ok(ids.has(id), `${m.id}/${tech} -> ${id} no existe`);
assert.equal(resolveType('rickenbacker', 'slap').typeId, 'rick-slap');
const f = resolveType('jazz', 'slap'); assert.equal(f.exact, false); assert.equal(f.typeId, 'jazz-dedos');
assert.equal(resolveType('nope', 'dedos').model.id, MODELS[0].id);
for (const t of manifest.types) {
  assert.ok(t.notes.length >= 10); assert.ok(t.layers >= 1);
  for (const n of t.notes) { assert.equal(n.layers.length, t.layers); for (const l of n.layers) { assert.ok(l.length >= 1); for (const r of l) assert.ok(r.n > 500 && r.o >= 0); } }
}
for (const t of manifest.types) assert.ok(statSync(new URL(`../src/audio/bass/${t.id}.pack`, import.meta.url)).size > 10000, t.id);
console.log('bass.test.js OK');
