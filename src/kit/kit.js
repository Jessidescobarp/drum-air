// Kit de batería: qué pieza suena según DÓNDE cae el golpe (manos/baquetas) o QUÉ pie lo da.
// Lógica pura (sin DOM): se prueba con Node. Las coordenadas son las del video en espejo,
// normalizadas 0..1; el radio r se mide en "alto del frame" (así las piezas son círculos).

/** Piezas con sonido. Las claves coinciden con los nombres de las muestras (src/audio/samples). */
export const PIECE_INFO = {
  snare: { label: 'Caja', color: '#f72585' },
  kick:  { label: 'Bombo', color: '#f9c74f' },
  hatc:  { label: 'Hi-hat', color: '#4cc9f0' },
  hato:  { label: 'Hi-hat abierto', color: '#90e0ef' },
  chik:  { label: 'Pedal hi-hat', color: '#90be6d' },
  tom1:  { label: 'Tom', color: '#b5179e' },
  tom2:  { label: 'Tom de piso', color: '#7209b7' },
  crash: { label: 'Crash', color: '#ffd166' },
  ride:  { label: 'Ride', color: '#06d6a0' },
};

/** Posiciones iniciales vistas en pantalla (tú frente al espejo): hi-hat y crash a tu izquierda. */
export const DEFAULT_ZONES = [
  { id: 'crash',   piece: 'crash', x: 0.30, y: 0.18, r: 0.11, label: 'Crash' },
  { id: 'hatopen', piece: 'hato',  x: 0.13, y: 0.36, r: 0.08, label: 'Abierto' },
  { id: 'hihat',   piece: 'hatc',  x: 0.13, y: 0.56, r: 0.10, label: 'Hi-hat' },
  { id: 'tom1',    piece: 'tom1',  x: 0.46, y: 0.38, r: 0.10, label: 'Tom' },
  { id: 'snare',   piece: 'snare', x: 0.40, y: 0.66, r: 0.12, label: 'Caja' },
  { id: 'ride',    piece: 'ride',  x: 0.82, y: 0.20, r: 0.11, label: 'Ride' },
  { id: 'tom2',    piece: 'tom2',  x: 0.80, y: 0.50, r: 0.12, label: 'Tom de piso' },
];

export const R_MIN = 0.04;
export const R_MAX = 0.25;
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

export const cloneZones = (zones = DEFAULT_ZONES) => zones.map((z) => ({ ...z }));

/**
 * Valida las posiciones guardadas por el usuario. Se combinan por id con las de fábrica, así
 * que una pieza nueva en una versión futura aparece sola y un dato corrupto no rompe nada.
 */
export function sanitizeZones(saved) {
  const base = cloneZones();
  if (!Array.isArray(saved)) return base;
  for (const z of base) {
    const s = saved.find((q) => q && q.id === z.id);
    if (!s) continue;
    if (Number.isFinite(s.x)) z.x = clamp(s.x, 0, 1);
    if (Number.isFinite(s.y)) z.y = clamp(s.y, 0, 1);
    if (Number.isFinite(s.r)) z.r = clamp(s.r, R_MIN, R_MAX);
  }
  return base;
}

/**
 * Zona que contiene (o está más cerca de) un punto.
 * @param {number} maxRatio distancia máxima en radios: 1 = solo dentro; Infinity = la más cercana
 */
export function zoneAt(zones, x, y, aspect = 4 / 3, maxRatio = Infinity) {
  let best = null;
  let bestK = Infinity;
  for (const z of zones) {
    const k = Math.hypot((x - z.x) * aspect, y - z.y) / z.r;
    if (k < bestK) {
      bestK = k;
      best = z;
    }
  }
  return bestK <= maxRatio ? best : null;
}

/**
 * Decide qué suena para un golpe.
 * @returns {{piece:string, zoneId:string|null}|null} null = no suena nada
 */
export function routeHit(hit, { kitOn = true, zones = DEFAULT_ZONES, strict = false, aspect = 4 / 3 } = {}) {
  if (hit.id === 'ankleR') return { piece: 'kick', zoneId: null };
  if (hit.id === 'ankleL') return { piece: 'chik', zoneId: null };
  if (!kitOn) return { piece: 'snare', zoneId: null };
  const z = zoneAt(zones, hit.x, hit.y, aspect, strict ? 1.15 : Infinity);
  return z ? { piece: z.piece, zoneId: z.id } : null;
}

/**
 * Los pies se mueven menos que los brazos: umbrales de velocidad propios (más bajos).
 * `sens` > 1 dispara con pisadas más suaves.
 */
export function footOverrides(sens = 1) {
  const o = { minSpeed: 0.35 / sens, maxSpeed: 1.8 / sens, refractoryMs: 130 };
  return { ankleL: { ...o }, ankleR: { ...o } };
}

/**
 * Intensidad con la que suena cada pieza. Un bombo casi nunca se toca flojito y un pisotón mide
 * mucho menos "velocidad" que un golpe de brazo, así que sin esto el bombo caería siempre en las
 * capas más suaves y sonaría sin cuerpo. Los pies tienen un piso de intensidad.
 */
export function pieceVelocity(piece, v) {
  const x = Math.min(1, Math.max(0, v));
  if (piece === 'kick') return 0.6 + 0.4 * x;
  if (piece === 'chik') return 0.5 + 0.5 * x;
  return x;
}
