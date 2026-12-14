import { PIECE_INFO } from '../kit/kit.js';

// Dibuja encima del video: los puntos seguidos, la máscara de color y un destello donde cae cada golpe.
// Trabaja en coordenadas de espejo (x ya invertida), por eso el canvas no se refleja con CSS.

const COLORS = {
  wristL: '#4cc9f0', wristR: '#f72585', ankleL: '#90be6d', ankleR: '#f9c74f',
  stickL: '#4cc9f0', stickR: '#f72585',
};
const FLASH_MS = 320;
const LIGHT_MS = 260; // cuánto se ilumina una pieza al sonar

/** h 0..360, s y v 0..1 -> [r,g,b] 0..255 */
function hsvToRgb(h, s, v) {
  const f = (n) => {
    const k = (n + h / 60) % 6;
    return Math.round(255 * (v - v * s * Math.max(0, Math.min(k, 4 - k, 1))));
  };
  return [f(5), f(3), f(1)];
}

export class Overlay {
  constructor(canvas) {
    this.canvas = canvas;
    this.g = canvas.getContext('2d');
    this.flashes = [];
    this.maskCanvas = null;
    this.guide = null;
    this.maskRGB = [255, 0, 200];
    this.kit = { zones: [], show: false, edit: false };
    this.lights = new Map(); // id de zona -> instante (ms) en que se ilumina
  }

  /** Piezas a dibujar. `zones` se comparte por referencia: si se mueven, se ven al instante. */
  setKit({ zones, show, edit }) {
    this.kit = { zones, show, edit };
  }

  /** Ilumina una pieza (con `showAt` se puede retrasar igual que el destello). */
  lightZone(id, showAt = performance.now()) {
    this.lights.set(id, showAt);
  }

  /** La máscara se pinta con el color opuesto al de las baquetas para que se vea siempre. */
  setMaskHue(hue) {
    this.maskRGB = hsvToRgb((hue + 180) % 360, 1, 1);
  }

  /** Recuadro central con una etiqueta (cuenta atrás para elegir color). null lo quita. */
  setGuide(guide) {
    this.guide = guide;
  }

  resize(w, h) {
    this.canvas.width = w;
    this.canvas.height = h;
  }

  /** `showAt` (ms, reloj de performance.now) permite mostrar el destello con retardo. */
  flash(hit, showAt = performance.now()) {
    this.flashes.push({ x: hit.x, y: hit.y, v: hit.velocity, id: hit.id, t0: showAt });
  }

  /** La máscara viene en coordenadas de imagen (sin espejo): se voltea al dibujarla. */
  #drawMask({ mask, w, h }) {
    if (!this.maskCanvas || this.maskCanvas.width !== w || this.maskCanvas.height !== h) {
      this.maskCanvas = document.createElement('canvas');
      this.maskCanvas.width = w;
      this.maskCanvas.height = h;
      this.maskCtx = this.maskCanvas.getContext('2d');
      this.maskImg = this.maskCtx.createImageData(w, h);
    }
    const d = this.maskImg.data;
    for (let j = 0, i = 0; j < w * h; j++, i += 4) {
      if (mask[j]) { d[i] = this.maskRGB[0]; d[i + 1] = this.maskRGB[1]; d[i + 2] = this.maskRGB[2]; d[i + 3] = 170; }
      else d[i + 3] = 0;
    }
    this.maskCtx.putImageData(this.maskImg, 0, 0);
    const g = this.g;
    g.save();
    g.imageSmoothingEnabled = false;
    g.translate(this.canvas.width, 0);
    g.scale(-1, 1);
    g.drawImage(this.maskCanvas, 0, 0, this.canvas.width, this.canvas.height);
    g.restore();
  }


  #drawKit() {
    const { zones, show, edit } = this.kit;
    if (!show) return;
    const { g, canvas } = this;
    const W = canvas.width, H = canvas.height;
    const now = performance.now();
    g.save();
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.font = `600 ${Math.max(11, Math.round(H / 32))}px system-ui, sans-serif`;
    for (const z of zones) {
      const color = PIECE_INFO[z.piece]?.color || '#fff';
      const t0 = this.lights.get(z.id);
      const k = t0 != null && now >= t0 ? 1 - (now - t0) / LIGHT_MS : 0;
      const cx = z.x * W, cy = z.y * H, r = z.r * H;
      g.beginPath();
      g.arc(cx, cy, r, 0, Math.PI * 2);
      g.globalAlpha = 0.12 + (k > 0 ? 0.5 * k : 0);
      g.fillStyle = color;
      g.fill();
      g.globalAlpha = k > 0 ? 1 : 0.85;
      g.lineWidth = k > 0 ? 5 : 3;
      g.strokeStyle = color;
      g.setLineDash(edit ? [8, 6] : []);
      g.stroke();
      g.setLineDash([]);
      g.globalAlpha = 1;
      g.lineWidth = 3;
      g.strokeStyle = 'rgba(0,0,0,.7)';
      g.strokeText(z.label, cx, cy);
      g.fillStyle = '#fff';
      g.fillText(z.label, cx, cy);
    }
    if (edit) {
      g.fillStyle = 'rgba(0,0,0,.6)';
      g.fillRect(0, H - 26, W, 26);
      g.fillStyle = '#fff';
      g.font = `${Math.max(11, Math.round(H / 36))}px system-ui, sans-serif`;
      g.fillText('Editando: arrastra una pieza · rueda del mouse = tamaño · clic = oír su sonido', W / 2, H - 13);
    }
    g.restore();
  }

  draw(points, maskInfo = null) {
    const { g, canvas } = this;
    const W = canvas.width, H = canvas.height;
    g.clearRect(0, 0, W, H);

    if (maskInfo) this.#drawMask(maskInfo);
    this.#drawKit();

    for (const p of points) {
      g.beginPath();
      g.arc(p.x * W, p.y * H, 10, 0, Math.PI * 2);
      g.fillStyle = COLORS[p.id] || '#fff';
      g.fill();
      g.lineWidth = 2;
      g.strokeStyle = '#000';
      g.stroke();
    }

    if (this.guide) {
      const side = this.guide.half * 2 * Math.min(W, H);
      const x0 = W / 2 - side / 2, y0 = H / 2 - side / 2;
      g.save();
      g.setLineDash([10, 8]);
      g.lineWidth = 4;
      g.strokeStyle = '#fff';
      g.strokeRect(x0, y0, side, side);
      g.restore();
      g.fillStyle = '#fff';
      g.font = `bold ${Math.round(H / 8)}px system-ui, sans-serif`;
      g.textAlign = 'center';
      g.fillText(this.guide.label, W / 2, y0 - 14);
    }

    const now = performance.now();
    this.flashes = this.flashes.filter((f) => now - f.t0 < FLASH_MS);
    for (const f of this.flashes) {
      if (now < f.t0) continue; // todavía no toca mostrarlo
      const k = (now - f.t0) / FLASH_MS;
      g.beginPath();
      g.arc(f.x * W, f.y * H, 18 + k * (40 + f.v * 60), 0, Math.PI * 2);
      g.strokeStyle = COLORS[f.id] || '#fff';
      g.globalAlpha = 1 - k;
      g.lineWidth = 4;
      g.stroke();
      g.globalAlpha = 1;
    }
  }

  /**
   * Panel de estadísticas en vivo sobre el video: fps de la cámara, tiempo de proceso,
   * retraso cámara -> app y una gráfica de los últimos intervalos entre frames.
   * @param {{fps:number, procMs:number, lagMs:number|null, intervals:number[]}} st
   */
  drawStats({ fps, procMs, lagMs, intervals }) {
    const g = this.g;
    const u = Math.max(0.6, this.canvas.width / 640); // escala con la resolución
    const pad = 8 * u;
    const boxW = 220 * u;
    const boxH = 112 * u;
    const ox = this.canvas.width - boxW - pad; // esquina inferior derecha: no tapa las piezas del kit
    const oy = this.canvas.height - boxH - pad;
    const col = fps >= 55 ? '#7CFC7C' : fps >= 40 ? '#ffd24d' : '#ff6b6b';

    g.save();
    g.fillStyle = 'rgba(0,0,0,0.62)';
    g.fillRect(ox, oy, boxW, boxH);
    g.textAlign = 'left';
    g.textBaseline = 'top';
    g.font = `bold ${16 * u}px system-ui, sans-serif`;
    g.fillStyle = col;
    g.fillText(`Cámara ${fps ? fps.toFixed(0) : '–'} fps`, ox + pad, oy + pad * 1.5);
    g.font = `${13 * u}px system-ui, sans-serif`;
    g.fillStyle = '#ddd';
    g.fillText(`Proceso ${procMs.toFixed(1)} ms`, ox + pad, oy + pad * 1.5 + 21 * u);
    g.fillText(lagMs != null ? `Cámara → app ${Math.round(lagMs)} ms` : 'Cámara → app n/d', ox + pad, oy + pad * 1.5 + 39 * u);

    // Gráfica de intervalos entre frames (0..50 ms); líneas guía en 16.7 ms (60 fps) y 33.3 ms (30 fps)
    const gx = ox + pad, gw = boxW - pad * 2, gh = 32 * u, gy = oy + boxH - gh - pad;
    const maxMs = 50;
    const yOf = (ms) => gy + gh - (Math.min(ms, maxMs) / maxMs) * gh;
    g.lineWidth = 1;
    g.strokeStyle = 'rgba(255,255,255,0.25)';
    for (const ms of [1000 / 60, 1000 / 30]) {
      g.beginPath();
      g.moveTo(gx, yOf(ms));
      g.lineTo(gx + gw, yOf(ms));
      g.stroke();
    }
    if (intervals.length > 1) {
      g.beginPath();
      intervals.forEach((v, i) => {
        const x = gx + (i / (intervals.length - 1)) * gw;
        if (i === 0) g.moveTo(x, yOf(v)); else g.lineTo(x, yOf(v));
      });
      g.strokeStyle = col;
      g.lineWidth = 1.5 * u;
      g.stroke();
    }
    g.restore();
  }
}
