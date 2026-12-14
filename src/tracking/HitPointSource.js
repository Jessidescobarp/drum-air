/**
 * Contrato entre la captura y el resto de la app.
 *
 * Un HitPoint es "el punto que golpea": hoy la muñeca, mañana la punta de la baqueta.
 * El detector de golpes y el kit solo conocen esta forma, nunca MediaPipe ni colores.
 *
 * @typedef {Object} HitPoint
 * @property {string} id  Identificador estable: "wristL", "wristR", "ankleL", "ankleR", "stickL"...
 * @property {number} x   0..1, ya en coordenadas de espejo (0 = izquierda de la pantalla)
 * @property {number} y   0..1, 0 = arriba, 1 = abajo
 * @property {number} t   Tiempo en ms (performance.now())
 */
export class HitPointSource {
  /** Carga modelos / recursos. */
  async init() {}

  /**
   * Procesa el frame actual del video.
   * @param {HTMLVideoElement} video
   * @param {number} tMs
   * @returns {HitPoint[]}
   */
  detect(video, tMs) {
    return [];
  }
}
