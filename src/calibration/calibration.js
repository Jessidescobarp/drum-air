// Calibración de latencia con el micrófono (lógica pura, sin navegador: se prueba con Node).
//
// Idea: al golpear una superficie con la baqueta, el micrófono oye el impacto REAL casi al
// instante. La app detecta ese mismo golpe más tarde (la cámara y el análisis tardan).
// La diferencia entre ambos instantes es la latencia que hay que compensar.

/** Detecta el instante de cada golpe en una secuencia de picos de volumen por bloque. */
export class OnsetDetector {
  /**
   * @param {{floorMs?:number, k?:number, absMin?:number, holdoffMs?:number, quietMs?:number}} o
   *  floorMs: al principio se mide el ruido de fondo (silencio) durante este tiempo.
   *  k: el golpe debe superar k veces el ruido de fondo.
   *  absMin: umbral mínimo absoluto (0..1) para no disparar con ruido.
   */
  constructor({ floorMs = 1200, k = 4, absMin = 0.02, holdoffMs = 200, quietMs = 50 } = {}) {
    Object.assign(this, { floorMs, k, absMin, holdoffMs, quietMs });
    this.t0 = null;
    this.floorPeaks = [];
    this.floor = 0;
    this.threshold = absMin;
    this.lastOnset = -Infinity;
    this.armed = true;
    this.quietSince = null;
    this.level = 0; // último pico, para mostrar el nivel en pantalla
    this.inFloor = true; // midiendo el ruido de fondo
  }

  /** @returns {number|null} instante (ms) del inicio del golpe, o null. */
  push(tMs, peak) {
    this.level = peak;
    if (this.t0 == null) this.t0 = tMs;
    if (this.inFloor) {
      this.floorPeaks.push(peak);
      if (tMs - this.t0 < this.floorMs) return null;
      const s = [...this.floorPeaks].sort((a, b) => a - b);
      this.floor = s[Math.min(s.length - 1, Math.floor(0.95 * s.length))];
      this.threshold = Math.max(this.absMin, this.floor * this.k);
      this.inFloor = false;
      return null;
    }

    if (peak < this.threshold) {
      if (this.quietSince == null) this.quietSince = tMs;
      if (!this.armed && tMs - this.quietSince >= this.quietMs && tMs - this.lastOnset >= this.holdoffMs) {
        this.armed = true;
      }
      return null;
    }
    this.quietSince = null;
    if (!this.armed) return null;
    this.armed = false;
    this.lastOnset = tMs;
    return tMs;
  }
}

/**
 * Empareja cada golpe oído con la detección de la app más cercana.
 * @param {number[]} detections instantes (ms) en que la app disparó el sonido
 * @param {number[]} onsets instantes (ms) de los golpes oídos por el micrófono
 * @returns {number[]} offsets = detección − golpe real (ms); positivo = la app llega tarde
 */
export function matchOnsets(detections, onsets, { beforeMs = 150, afterMs = 450 } = {}) {
  const used = new Set();
  const offsets = [];
  for (const o of onsets) {
    let best = -1;
    let bestAbs = Infinity;
    detections.forEach((d, i) => {
      const off = d - o;
      if (used.has(i) || off < -beforeMs || off > afterMs) return;
      if (Math.abs(off) < bestAbs) {
        bestAbs = Math.abs(off);
        best = i;
      }
    });
    if (best >= 0) {
      used.add(best);
      offsets.push(detections[best] - o);
    }
  }
  return offsets;
}

/** Mediana robusta: descarta valores muy alejados (MAD) y resume el resto. */
export function summarize(offsets) {
  if (!offsets.length) return null;
  const sorted = [...offsets].sort((a, b) => a - b);
  const med = (a) => {
    const m = a.length >> 1;
    return a.length % 2 ? a[m] : (a[m - 1] + a[m]) / 2;
  };
  const m0 = med(sorted);
  const mad = med(sorted.map((v) => Math.abs(v - m0)).sort((a, b) => a - b));
  const limit = Math.max(25, 3 * 1.4826 * mad);
  const kept = sorted.filter((v) => Math.abs(v - m0) <= limit);
  const mean = kept.reduce((a, b) => a + b, 0) / kept.length;
  const std = Math.sqrt(kept.reduce((a, b) => a + (b - mean) ** 2, 0) / kept.length);
  return { n: kept.length, dropped: sorted.length - kept.length, median: med(kept), mean, std, min: kept[0], max: kept[kept.length - 1] };
}

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

/**
 * Propone una nueva anticipación a partir de la latencia medida CON la anticipación actual.
 * Es un paso proporcional (no intenta quitarlo todo de golpe): repite la calibración hasta que
 * el retraso residual sea pequeño o deje de bajar. La anticipación tiene un tope porque predecir
 * demasiado adelante dispara golpes falsos.
 */
export function recommend({ medianMs, stdMs, lookaheadMs, gain = 0.6, maxStep = 60, maxLookahead = 200, okBandMs = 15 }) {
  if (Math.abs(medianMs) <= okBandMs) {
    return { lookaheadMs, changed: false, status: 'ok' };
  }
  const step = clamp(medianMs * gain, -maxStep, maxStep);
  const next = clamp(Math.round((lookaheadMs + step) / 5) * 5, 0, maxLookahead);
  if (next === lookaheadMs) {
    return { lookaheadMs, changed: false, status: medianMs > 0 ? 'limit' : 'ok' };
  }
  return { lookaheadMs: next, changed: true, status: next >= maxLookahead ? 'limit' : 'adjusted', noisy: stdMs > 25 };
}
