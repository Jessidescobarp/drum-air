import { HitPointSource } from './HitPointSource.js';
import { OneEuro } from './oneEuroFilter.js';
import { buildMask, findBlobs, pickTip, rgbToHsv } from './colorBlobs.js';

// La imagen se reduce a 320x240 antes de analizarla: es lo bastante nítida para una punta
// de baqueta a ~2 m y cuesta pocos ms por frame.
const W = 320;
const H = 240;
const STALE_MS = 400;

const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);

/** Fuente de puntos de golpe basada en el color de la punta de las baquetas. */
export class ColorStickSource extends HitPointSource {
  constructor() {
    super();
    this.canvas = document.createElement('canvas');
    this.canvas.width = W;
    this.canvas.height = H;
    this.ctx = this.canvas.getContext('2d', { willReadFrequently: true });
    this.mask = new Uint8Array(W * H);
    this.scratch = {
      visited: new Uint8Array(W * H),
      stack: new Int32Array(W * H),
      order: new Int32Array(W * H),
    };
    this.params = { hue: 120, hueTol: 22, satMin: 0.45, valMin: 0.35, minArea: 3, point: 'tip' };
    this.smoothing = { minCutoff: 1.2, beta: 8 };
    this.filters = new Map();
    this.prev = new Map(); // última posición cruda por id, para no confundir las dos baquetas
    this.maskCount = 0;
  }

  setParams(p) {
    Object.assign(this.params, p);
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

  /** Máscara actual (en coordenadas de imagen, sin espejo) para dibujarla en pantalla. */
  get maskInfo() {
    return { mask: this.mask, w: W, h: H };
  }

  #grab(video) {
    this.ctx.drawImage(video, 0, 0, W, H);
    return this.ctx.getImageData(0, 0, W, H).data;
  }

  #filterFor(id) {
    let f = this.filters.get(id);
    if (!f) {
      f = { x: new OneEuro(this.smoothing), y: new OneEuro(this.smoothing) };
      this.filters.set(id, f);
    }
    return f;
  }

  /**
   * Elige el color de la punta alrededor de un punto (coordenadas crudas 0..1, sin espejo).
   * Dentro de un cuadro de lado 2*radius+1 px toma los píxeles más vivos (saturación x brillo)
   * y promedia solo esos: así el fondo que rodea la punta no ensucia el color.
   * Devuelve {hue, sat, val, rgb} o null.
   */
  pickColor(video, xRaw, yRaw, radius = 6) {
    if (video.readyState < 2) return null;
    const data = this.#grab(video);
    const cx = Math.round(xRaw * W);
    const cy = Math.round(yRaw * H);
    const cand = [];
    for (let dy = -radius; dy <= radius; dy++) {
      for (let dx = -radius; dx <= radius; dx++) {
        const x = cx + dx, y = cy + dy;
        if (x < 0 || y < 0 || x >= W || y >= H) continue;
        const i = (y * W + x) * 4;
        const r = data[i], g = data[i + 1], b = data[i + 2];
        const max = Math.max(r, g, b);
        const min = Math.min(r, g, b);
        cand.push({ score: max ? ((max - min) / max) * (max / 255) : 0, r, g, b });
      }
    }
    if (!cand.length) return null;
    cand.sort((a, b) => b.score - a.score);
    const top = cand.slice(0, Math.max(4, Math.round(cand.length * 0.1)));
    let r = 0, g = 0, b = 0;
    for (const c of top) { r += c.r; g += c.g; b += c.b; }
    r /= top.length; g /= top.length; b /= top.length;
    const { h, s: sat, v } = rgbToHsv(r, g, b);
    return { hue: h, sat, val: v, rgb: [Math.round(r), Math.round(g), Math.round(b)] };
  }

  detect(video, tMs) {
    if (video.readyState < 2) return [];
    const p = this.params;
    const data = this.#grab(video);
    this.maskCount = buildMask(data, W, H, p, this.mask);
    if (this.maskCount < p.minArea) return [];

    const blobs = findBlobs(this.mask, W, H, p.minArea, 2, this.scratch);
    if (!blobs.length) return [];

    // Punto de golpe de cada mancha (coordenadas de imagen) y luego a coordenadas de espejo:
    // lo que ves en pantalla es lo que se detecta.
    const fresh = (id) => {
      const q = this.prev.get(id);
      return q && tMs - q.t < STALE_MS ? q : null;
    };
    const pts = blobs.map((b) => {
      let q;
      if (p.point === 'tip') {
        // pista para elegir el extremo: la punta anterior más cercana a esta mancha
        let prev = null;
        let best = Infinity;
        for (const id of ['stickL', 'stickR']) {
          const f = fresh(id);
          if (!f) continue;
          const d = Math.hypot(1 - f.x - b.cx, f.y - b.cy);
          if (d < best) { best = d; prev = { x: 1 - f.x, y: f.y }; }
        }
        q = pickTip(b, prev);
      } else if (p.point === 'bottom') {
        q = { x: b.bx, y: b.by };
      } else {
        q = { x: b.cx, y: b.cy };
      }
      return { x: 1 - q.x, y: q.y };
    });

    // Asignar ids: con dos manchas, la de la izquierda es stickL; con una, la más cercana
    // a la última posición conocida de cada baqueta.
    let assigned;
    if (pts.length >= 2) {
      pts.sort((a, b) => a.x - b.x);
      assigned = [['stickL', pts[0]], ['stickR', pts[1]]];
    } else {
      const pt = pts[0];
      const pl = fresh('stickL');
      const pr = fresh('stickR');
      let id;
      if (pl && pr) id = dist(pt, pl) <= dist(pt, pr) ? 'stickL' : 'stickR';
      else if (pl) id = dist(pt, pl) < 0.25 ? 'stickL' : 'stickR';
      else if (pr) id = dist(pt, pr) < 0.25 ? 'stickR' : 'stickL';
      else id = pt.x < 0.5 ? 'stickL' : 'stickR';
      assigned = [[id, pt]];
    }

    const tSec = tMs / 1000;
    return assigned.map(([id, pt]) => {
      this.prev.set(id, { x: pt.x, y: pt.y, t: tMs });
      const f = this.#filterFor(id);
      return { id, x: f.x.filter(pt.x, tSec), y: f.y.filter(pt.y, tSec), t: tMs };
    });
  }
}
