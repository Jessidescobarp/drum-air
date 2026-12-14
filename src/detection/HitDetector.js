// Detector de golpes. No sabe nada de cámara, MediaPipe ni audio: recibe HitPoints y emite golpes.
//
// Un golpe es: el punto baja rápido (velocidad vertical positiva) y luego se frena o invierte.
// Se dispara en el momento de la desaceleración, que es cuando una baqueta toca el parche,
// no cuando el punto cruza una zona.
//
// Dos formas de dispararlo, ajustables:
//  - decelRatio: dispara cuando la velocidad cae por debajo de esa fracción del pico.
//    Más alto = dispara antes (a mitad del frenado); más bajo = espera a que se detenga.
//  - lookaheadMs: estima cuánto falta para que el punto se detenga (velocidad / desaceleración)
//    y dispara si faltan menos de esos ms. Compensa el retraso de cámara y audio.
//
// Unidades: coordenadas normalizadas (alto del frame = 1) por segundo.

export const DEFAULTS = {
  minSpeed: 0.9,     // velocidad mínima previa al frenado para contar como golpe
  maxSpeed: 4.5,     // a esta velocidad (o más) el volumen es máximo
  decelRatio: 0.35,  // golpe cuando la velocidad cae por debajo de este % del pico
  lookaheadMs: 0,    // 0 = desactivado
  refractoryMs: 90,  // tiempo mínimo entre golpes del mismo punto
  maxGapMs: 150,     // si se pierde el punto más tiempo que esto, se reinicia su estado
};

/**
 * @typedef {Object} Hit
 * @property {string} id
 * @property {number} x
 * @property {number} y
 * @property {number} t
 * @property {number} velocity  0..1
 */

export class HitDetector {
  constructor(config = {}) {
    this.config = { ...DEFAULTS, ...config };
    this.tracks = new Map();
    /** Ajustes propios de algunos puntos, p. ej. { ankleR: { minSpeed: 0.3 } } (pies). */
    this.overrides = {};
  }

  /**
   * @param {import('../tracking/HitPointSource.js').HitPoint[]} points
   * @returns {Hit[]}
   */
  update(points) {
    const hits = [];

    for (const p of points) {
      const o = this.overrides[p.id];
      const { minSpeed, maxSpeed, decelRatio, lookaheadMs, refractoryMs, maxGapMs } = o ? { ...this.config, ...o } : this.config;
      const s = this.tracks.get(p.id);
      if (!s) {
        this.tracks.set(p.id, { y: p.y, t: p.t, vy: 0, ay: 0, peak: 0, armed: true, lastHit: -Infinity });
        continue;
      }

      const dtMs = p.t - s.t;
      if (dtMs <= 0) continue;
      if (dtMs > maxGapMs) {
        s.y = p.y; s.t = p.t; s.vy = 0; s.ay = 0; s.peak = 0; s.armed = true;
        continue;
      }

      const dt = dtMs / 1000;
      const vy = (p.y - s.y) / dt; // positivo = bajando
      s.ay = 0.25 * s.ay + 0.75 * ((vy - s.vy) / dt); // aceleración con poco suavizado (reacciona rápido)

      // Después de un golpe no se vuelve a armar hasta que el punto casi se detiene,
      // así un mismo frenado largo no dispara dos veces.
      if (!s.armed && vy < minSpeed * 0.4) s.armed = true;

      if (s.armed) {
        if (vy > s.peak) s.peak = vy;

        if (s.peak > 0) {
          let fire = vy < s.peak * decelRatio;
          if (!fire && lookaheadMs > 0 && s.peak >= minSpeed && s.ay < 0 && vy < s.peak * 0.9) {
            // Velocidad extrapolada `lookaheadMs` hacia adelante: si ya habrá caído por debajo
            // del umbral de disparo, suena ahora en vez de esperar al siguiente frame.
            fire = vy + s.ay * (lookaheadMs / 1000) < s.peak * decelRatio;
          }
          if (fire) {
            if (s.peak >= minSpeed && p.t - s.lastHit >= refractoryMs) {
              const range = Math.max(maxSpeed - minSpeed, 1e-6);
              const velocity = Math.min(1, Math.max(0, (s.peak - minSpeed) / range));
              hits.push({ id: p.id, x: p.x, y: p.y, t: p.t, velocity });
              s.lastHit = p.t;
              s.armed = false;
            }
            s.peak = 0;
          }
        }
      }

      s.y = p.y;
      s.t = p.t;
      s.vy = vy;
    }
    return hits;
  }
}
