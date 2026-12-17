// Manos y dedos con MediaPipe HandLandmarker (21 puntos por mano, hasta 2 manos).
// Devuelve los puntos en coordenadas de espejo (x = 1 − x) para que coincidan con lo que se ve en pantalla.
// El suavizado y el reparto de roles (mástil / cuerdas) se hacen después, en BassTracker.

const MP_VERSION = '0.10.14';
const MP_BASE = `https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@${MP_VERSION}`;
const MODEL_URL =
  'https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task';

export class HandSource {
  constructor() {
    this.landmarker = null;
  }

  async init() {
    const { FilesetResolver, HandLandmarker } = await import(`${MP_BASE}/vision_bundle.mjs`);
    const fileset = await FilesetResolver.forVisionTasks(`${MP_BASE}/wasm`);
    const create = (delegate) =>
      HandLandmarker.createFromOptions(fileset, {
        baseOptions: { modelAssetPath: MODEL_URL, delegate },
        runningMode: 'VIDEO',
        numHands: 2,
        minHandDetectionConfidence: 0.5,
        minHandPresenceConfidence: 0.5,
        minTrackingConfidence: 0.5,
      });
    try {
      this.landmarker = await create('GPU');
    } catch {
      this.landmarker = await create('CPU');
    }
  }

  /** @returns {{pts:{x:number,y:number}[]}[]} */
  detect(video, tMs) {
    const res = this.landmarker.detectForVideo(video, tMs);
    return (res.landmarks || []).map((lm) => ({ pts: lm.map((p) => ({ x: 1 - p.x, y: p.y })) }));
  }
}
