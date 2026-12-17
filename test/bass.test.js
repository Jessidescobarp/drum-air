import assert from 'node:assert/strict';
import { readFileSync, statSync } from 'node:fs';
import { MODELS, resolveType, stringNotes, noteName, fretWires, fretAt, fretStable, makeLayout, mx, neckU, assignHands, StringPlucker, palmOf } from '../src/bass/bass.js';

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

// zurdo = espejo
const L = makeLayout({ count: 4 });
assert.equal(L.strings.length, 4); assert.ok(L.strings[0] < L.strings[3]);
assert.equal(mx(0.2, true), 0.8);
assert.ok(Math.abs(neckU(0.06, L, false)) < 1e-9); assert.ok(Math.abs(neckU(0.94, L, true)) < 1e-9);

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
const lay = makeLayout({ count: 4, y: 0.5, spread: 0.3 });
const xIn = (lay.pluck0 + lay.pluck1) / 2;
const mk = () => new StringPlucker();
let p = mk(), ev;
p.update([{ id: 'i', x: xIn, y: lay.strings[1] - 0.03, t: 0 }], lay, {});
ev = p.update([{ id: 'i', x: xIn, y: lay.strings[1] + 0.03, t: 16 }], lay, {}); // 3.75 alturas/s
assert.equal(ev.length, 1); assert.equal(ev[0].string, 1); assert.ok(ev[0].velocity > 0.9);
assert.ok(ev[0].t > 0 && ev[0].t < 16);
p = mk(); p.update([{ id: 'i', x: xIn, y: lay.strings[1] - 0.002, t: 0 }], lay, {});
assert.equal(p.update([{ id: 'i', x: xIn, y: lay.strings[1] + 0.002, t: 16 }], lay, {}).length, 0); // lento
p = mk(); p.update([{ id: 'i', x: 0.2, y: lay.strings[1] - 0.03, t: 0 }], lay, {});
assert.equal(p.update([{ id: 'i', x: 0.2, y: lay.strings[1] + 0.03, t: 16 }], lay, {}).length, 0); // sobre el mástil
p = mk(); p.update([{ id: 'i', x: xIn, y: lay.strings[1] - 0.03, t: 0 }], lay, {});
p.update([{ id: 'i', x: xIn, y: lay.strings[1] + 0.03, t: 16 }], lay, {});
p.update([{ id: 'i', x: xIn, y: lay.strings[1] - 0.03, t: 32 }], lay, {});
assert.equal(p.update([{ id: 'i', x: xIn, y: lay.strings[1] + 0.03, t: 48 }], lay, {}).length, 0); // dentro de 70 ms
ev = p.update([{ id: 'i', x: xIn, y: lay.strings[1] - 0.03, t: 130 }], lay, {});
assert.equal(ev.length, 1); // ya pasó el refractario (cruce hacia arriba)
// barrer varias cuerdas de una pasada
p = mk(); p.update([{ id: 'i', x: xIn, y: lay.strings[0] - 0.02, t: 0 }], lay, {});
ev = p.update([{ id: 'i', x: xIn, y: lay.strings[3] + 0.02, t: 16 }], lay, {});
assert.deepEqual(ev.map((e) => e.string).sort(), [0, 1, 2, 3]);
// sensibilidad
p = mk(); p.update([{ id: 'i', x: xIn, y: 0.5 - 0.01, t: 0 }], lay, { sens: 1 });
assert.equal(p.update([{ id: 'i', x: xIn, y: 0.5 + 0.01, t: 33 }], lay, { sens: 1 }).length, 0);
p = mk(); p.update([{ id: 'i', x: xIn, y: lay.strings[0] - 0.01, t: 0 }], lay, { sens: 3 });
assert.equal(p.update([{ id: 'i', x: xIn, y: lay.strings[0] + 0.01, t: 33 }], lay, { sens: 3 }).length, 1);
// zurdo: la zona de pulsación queda a la izquierda de la pantalla
p = mk(); p.update([{ id: 'i', x: 1 - xIn, y: lay.strings[1] - 0.03, t: 0 }], lay, { lefty: true });
assert.equal(p.update([{ id: 'i', x: 1 - xIn, y: lay.strings[1] + 0.03, t: 16 }], lay, { lefty: true }).length, 1);
// solo dedos: mover toda la mano no suena
p = mk(); p.update([{ id: 'i', x: xIn, y: lay.strings[1] - 0.03, py: 0.4, t: 0 }], lay, { fingerOnly: true });
assert.equal(p.update([{ id: 'i', x: xIn, y: lay.strings[1] + 0.03, py: 0.46, t: 16 }], lay, { fingerOnly: true }).length, 0);
// un hueco largo de frames (dedo perdido) no dispara
p = mk(); p.update([{ id: 'i', x: xIn, y: lay.strings[1] - 0.2, t: 0 }], lay, {});
assert.equal(p.update([{ id: 'i', x: xIn, y: lay.strings[1] + 0.2, t: 400 }], lay, {}).length, 0);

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
