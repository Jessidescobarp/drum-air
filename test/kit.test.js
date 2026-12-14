import assert from 'node:assert/strict';
import { DEFAULT_ZONES, PIECE_INFO, sanitizeZones, cloneZones, zoneAt, routeHit, footOverrides, pieceVelocity } from '../src/kit/kit.js';
import { HitDetector } from '../src/detection/HitDetector.js';

// --- Diseño de fábrica: todas las piezas existen, caben en el cuadro y no se solapan
const A = 4 / 3;
for (const z of DEFAULT_ZONES) {
  assert.ok(PIECE_INFO[z.piece], `pieza conocida: ${z.piece}`);
  assert.ok(z.x - z.r / A >= 0 && z.x + z.r / A <= 1 && z.y - z.r >= 0 && z.y + z.r <= 1, `${z.id} cabe en el cuadro`);
}
for (let i = 0; i < DEFAULT_ZONES.length; i++) {
  for (let j = i + 1; j < DEFAULT_ZONES.length; j++) {
    const a = DEFAULT_ZONES[i], b = DEFAULT_ZONES[j];
    const d = Math.hypot((a.x - b.x) * A, a.y - b.y);
    assert.ok(d >= a.r + b.r, `${a.id} y ${b.id} no se solapan`);
  }
}
assert.equal(new Set(DEFAULT_ZONES.map((z) => z.id)).size, DEFAULT_ZONES.length, 'ids únicos');

// --- zoneAt
const snare = DEFAULT_ZONES.find((z) => z.id === 'snare');
assert.equal(zoneAt(DEFAULT_ZONES, snare.x, snare.y).id, 'snare', 'en el centro');
assert.equal(zoneAt(DEFAULT_ZONES, snare.x + 0.02, snare.y - 0.03).id, 'snare');
assert.equal(zoneAt(DEFAULT_ZONES, 0.62, 0.9).piece, 'snare', 'fuera de todo: la más cercana');
assert.equal(zoneAt(DEFAULT_ZONES, 0.62, 0.95, A, 1.15), null, 'estricto: fuera de toda pieza no suena');
assert.equal(zoneAt(DEFAULT_ZONES, snare.x, snare.y + snare.r * 1.1, A, 1.15).id, 'snare', 'estricto: borde con margen');
// el círculo es circular en pantalla (no elíptico): mismo alcance a los lados y arriba/abajo
const dx = snare.r / A * 0.95, dy = snare.r * 0.95;
assert.equal(zoneAt(DEFAULT_ZONES, snare.x + dx, snare.y, A, 1).id, 'snare');
assert.equal(zoneAt(DEFAULT_ZONES, snare.x, snare.y + dy, A, 1).id, 'snare');
assert.equal(zoneAt(DEFAULT_ZONES, snare.x + snare.r / A * 1.3, snare.y, A, 1), null);

// --- routeHit
const hand = (x, y, id = 'wristR') => ({ id, x, y, t: 0, velocity: 0.5 });
assert.deepEqual(routeHit(hand(snare.x, snare.y)), { piece: 'snare', zoneId: 'snare' });
assert.equal(routeHit(hand(0.82, 0.2)).piece, 'ride');
assert.equal(routeHit(hand(0.13, 0.56)).piece, 'hatc');
assert.deepEqual(routeHit(hand(0.5, 0.5), { kitOn: false }), { piece: 'snare', zoneId: null }, 'sin kit: todo es caja');
assert.deepEqual(routeHit(hand(0.5, 0.5, 'ankleR')), { piece: 'kick', zoneId: null }, 'pie derecho = bombo');
assert.deepEqual(routeHit(hand(0.1, 0.9, 'ankleL')), { piece: 'chik', zoneId: null }, 'pie izquierdo = pedal');
assert.equal(routeHit(hand(0.5, 0.97), { strict: true }), null, 'estricto: sin pieza no suena');
// mismo resultado para baquetas
assert.equal(routeHit(hand(0.82, 0.2, 'stickL')).piece, 'ride');

// --- sanitizeZones
assert.deepEqual(sanitizeZones(null), DEFAULT_ZONES);
assert.deepEqual(sanitizeZones('basura'), DEFAULT_ZONES);
const saved = cloneZones();
saved[4] = { id: 'snare', x: 0.5, y: 2, r: 9 };               // fuera de rango
saved.push({ id: 'desconocida', x: 0.1, y: 0.1, r: 0.1 });    // pieza que ya no existe
saved[0] = { id: 'crash', x: 'a', y: null, r: NaN };           // datos inválidos: queda la de fábrica
const s = sanitizeZones(saved);
assert.equal(s.length, DEFAULT_ZONES.length, 'ignora piezas desconocidas');
assert.deepEqual([s[4].x, s[4].y, s[4].r], [0.5, 1, 0.25], 'recorta a rango');
assert.deepEqual(s[0], DEFAULT_ZONES[0], 'datos inválidos -> valores de fábrica');
assert.notEqual(s[0], DEFAULT_ZONES[0], 'copia, no la misma referencia');
assert.equal(sanitizeZones([{ id: 'tom1', x: 0.9, y: 0.9, r: 0.1 }]).length, DEFAULT_ZONES.length, 'faltantes se completan');

// --- Pies: un pisotón de ~0.5 de velocidad cuenta solo con los umbrales de los pies
function stomp(det, id, peakV) {
  // baja con perfil triangular y frena; 60 fps
  const hits = [];
  let y = 0.6, t = 1000;
  const frame = 1000 / 60;
  const prof = [0.2, 0.5, 0.9, 1, 0.8, 0.4, 0.1, 0, 0, 0].map((k) => k * peakV);
  det.update([{ id, x: 0.5, y, t }]);
  for (const v of prof) {
    t += frame;
    y += (v * frame) / 1000;
    hits.push(...det.update([{ id, x: 0.5, y, t }]));
  }
  return hits;
}
const peak = 0.6;
assert.equal(stomp(new HitDetector(), 'ankleR', peak).length, 0, 'con umbrales de manos, un pisotón suave no cuenta');
const feetDet = new HitDetector();
feetDet.overrides = footOverrides(1);
assert.equal(stomp(feetDet, 'ankleR', peak).length, 1, 'con umbrales de pies sí');
const sensDet = new HitDetector();
sensDet.overrides = footOverrides(2);
const soft = stomp(sensDet, 'ankleL', 0.4);
assert.equal(soft.length, 1, 'más sensibilidad: pisada más suave');
// las manos no se ven afectadas por los umbrales de los pies
const mixed = new HitDetector();
mixed.overrides = footOverrides(1);
assert.equal(stomp(mixed, 'wristR', peak).length, 0, 'las muñecas siguen con los umbrales normales');
const o = footOverrides(1);
assert.ok(o.ankleL.minSpeed < new HitDetector().config.minSpeed && o.ankleL.refractoryMs > 0);

// --- Intensidad: el bombo tiene piso, el resto no se toca
assert.equal(pieceVelocity('kick', 0), 0.6, 'un pisotón suave igual suena con cuerpo');
assert.equal(pieceVelocity('kick', 1), 1);
assert.ok(pieceVelocity('kick', 0.5) > 0.5 && pieceVelocity('kick', 0.5) < 1);
assert.equal(pieceVelocity('chik', 0), 0.5);
assert.equal(pieceVelocity('snare', 0.3), 0.3, 'las manos no cambian');
assert.equal(pieceVelocity('kick', 7), 1, 'recorta fuera de rango');

console.log('OK · kit: zonas, ruteo de golpes, guardado y pies');
