import { HitPointSource } from './HitPointSource.js';
import { OneEuro } from './oneEuroFilter.js';

const MP_VERSION = '0.10.14';
const MP_BASE = `https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@${MP_VERSION}`;
const MODEL_URL =
  'https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/1/pose_landmarker_lite.task';

// Índices de landmarks de MediaPipe Pose. "L" y "R" son de la persona, no de la imagen.
const LANDMARK = { wristL: 15, wristR: 16, ankleL: 27, ankleR: 28 };

/** Fuente de puntos de golpe basada en MediaPipe Pose (fase "manos vacías"). */
export class PoseSource extends HitPointSource {
  /** @param {{ids?: string[], minVisibility?: number}} opts */
  constructor({ ids = ['wristL', 'wristR'], minVisibility = 0.5 } = {}) {
    super();
    this.ids = ids;
    this.minVisibility = minVisibility;
    this.filters = new Map(ids.map((id) => [id, { x: new OneEuro(), y: new OneEuro() }]));
    this.landmarker = null;
  }

  /** Cambia qué puntos se siguen (p. ej. añadir los tobillos). Conserva los filtros ya creados. */
  setIds(ids) {
    this.ids = ids;
    for (const id of ids) {
      if (!this.filters.has(id)) this.filters.set(id, { x: new OneEuro(), y: new OneEuro() });
    }
    if (this.smoothing) this.setSmoothing(this.smoothing);
  }

  setSmoothing({ minCutoff, beta }) {
    this.smoothing = { minCutoff, beta };
    for (const f of this.filters.values()) {
      for (const k of ['x', 'y']) {
        f[k].minCutoff = minCutoff;
        f[k].beta = beta;
      }
    }
  }

  async init() {
    const { FilesetResolver, PoseLandmarker } = await import(`${MP_BASE}/vision_bundle.mjs`);
    const fileset = await FilesetResolver.forVisionTasks(`${MP_BASE}/wasm`);
    const create = (delegate) =>
      PoseLandmarker.createFromOptions(fileset, {
        baseOptions: { modelAssetPath: MODEL_URL, delegate },
        runningMode: 'VIDEO',
        numPoses: 1,
      });
    try {
      this.landmarker = await create('GPU');
    } catch {
      this.landmarker = await create('CPU');
    }
  }

  /** Landmarks crudos (x sin espejo) de la primera persona, o null. Sirve para seguir el cuerpo. */
  landmarks(video, tMs) {
    return this.landmarker.detectForVideo(video, tMs).landmarks?.[0] ?? null;
  }

  detect(video, tMs) {
    const result = this.landmarker.detectForVideo(video, tMs);
    const lms = result.landmarks?.[0];
    if (!lms) return [];

    const tSec = tMs / 1000;
    const points = [];
    for (const id of this.ids) {
      const lm = lms[LANDMARK[id]];
      if (!lm || (lm.visibility ?? 1) < this.minVisibility) continue;
      const f = this.filters.get(id);
      points.push({
        id,
        x: f.x.filter(1 - lm.x, tSec), // espejo: lo que ves en pantalla es lo que se detecta
        y: f.y.filter(lm.y, tSec),
        t: tMs,
      });
    }
    return points;
  }
}
