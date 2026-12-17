import { fretWires, noteName } from '../bass/bass.js';

// Dibuja el bajo virtual sobre el video: mástil con trastes, cuerdas que vibran al pulsarlas,
// zona de pulsación, las dos manos con sus dedos y la nota que suena.
// Todo en coordenadas de espejo (el canvas no se refleja con CSS).

const BONES = [
  [0, 1], [1, 2], [2, 3], [3, 4], [0, 5], [5, 6], [6, 7], [7, 8], [5, 9], [9, 10], [10, 11], [11, 12],
  [9, 13], [13, 14], [14, 15], [15, 16], [13, 17], [17, 18], [18, 19], [19, 20], [0, 17],
];
const TIPS = [4, 8, 12, 16, 20];
const FRET_COLOR = '#4cc9f0';
const PLUCK_COLOR = '#f72585';
const INLAYS = new Set([3, 5, 7, 9, 12, 15, 17, 19, 21, 24]);
const VIB_MS = 900;

export class BassOverlay {
  constructor() {
    this.vib = new Map();   // cuerda -> {t0, v}
    this.note = null;       // {text, t0}
  }

  /** Una cuerda acaba de sonar (showAt permite retrasarlo igual que la imagen). */
  pluck(string, velocity, text, showAt = performance.now()) {
    this.vib.set(string, { t0: showAt, v: velocity });
    this.note = { text, t0: showAt };
  }

  /**
   * @param {CanvasRenderingContext2D} g
   * @param {{layout:object, strings:number[], fret:number, frets:number, lefty:boolean,
   *          fretHand:object|null, pluckHand:object|null, showHands:boolean}} s
   */
  draw(g, W, H, s) {
    const { layout: L, strings, fret, frets, lefty } = s;
    const X = (x) => (lefty ? 1 - x : x) * W;
    const now = performance.now();
    const n = L.count;
    const gap = n > 1 ? L.spread / (n - 1) : 0.1;
    const top = (L.strings[0] - gap * 0.75) * H, bot = (L.strings[n - 1] + gap * 0.75) * H;
    const u = Math.max(0.7, H / 480);
    const wires = fretWires(frets);
    const nutX = X(L.nut), endX = X(L.neckEnd);
    const wireX = (f) => X(L.nut + wires[f] * (L.neckEnd - L.nut));
    g.save();

    // ---- mástil
    const rect = (xa, xb, y0, y1) => [Math.min(xa, xb), y0, Math.abs(xb - xa), y1 - y0];
    g.fillStyle = 'rgba(70,40,20,.55)';
    g.fillRect(...rect(nutX, endX, top, bot));
    // casilla del traste que se está pisando
    g.fillStyle = 'rgba(76,201,240,.28)';
    if (fret === 0) g.fillRect(...rect(nutX, nutX + (lefty ? 1 : -1) * 26 * u, top, bot));
    else g.fillRect(...rect(wireX(fret - 1), wireX(fret), top, bot));
    // alambres e incrustaciones
    g.lineWidth = 2 * u;
    g.strokeStyle = 'rgba(220,220,220,.8)';
    for (let f = 1; f <= frets; f++) {
      g.beginPath(); g.moveTo(wireX(f), top); g.lineTo(wireX(f), bot); g.stroke();
    }
    g.lineWidth = 5 * u;
    g.strokeStyle = '#f5f0e0';
    g.beginPath(); g.moveTo(nutX, top); g.lineTo(nutX, bot); g.stroke();
    g.fillStyle = 'rgba(245,240,224,.75)';
    g.textAlign = 'center'; g.textBaseline = 'bottom';
    g.font = `${Math.max(10, Math.round(11 * u))}px system-ui, sans-serif`;
    for (let f = 1; f <= frets; f++) {
      const cx = (wireX(f - 1) + wireX(f)) / 2;
      if (INLAYS.has(f)) {
        const cy = (top + bot) / 2;
        for (const dy of f % 12 === 0 ? [-gap * H * 0.8, gap * H * 0.8] : [0]) {
          g.beginPath(); g.arc(cx, cy + dy, 4.5 * u, 0, Math.PI * 2); g.fill();
        }
      }
      if (Math.abs(wireX(f) - wireX(f - 1)) > 15 * u) g.fillText(String(f), cx, top - 3 * u);
    }

    // ---- zona de pulsación
    const p0 = X(L.pluck0), p1 = X(L.pluck1);
    g.fillStyle = 'rgba(247,37,133,.10)';
    g.fillRect(...rect(p0, p1, top - gap * 0.2 * H, bot + gap * 0.2 * H));
    g.strokeStyle = 'rgba(247,37,133,.5)';
    g.lineWidth = 2 * u; g.setLineDash([8 * u, 6 * u]);
    g.strokeRect(...rect(p0, p1, top - gap * 0.2 * H, bot + gap * 0.2 * H));
    g.setLineDash([]);

    // ---- cuerdas (la más grave arriba, como las ves al tocar) y nombre de la nota que da cada una
    g.textBaseline = 'middle';
    for (let i = 0; i < n; i++) {
      const y = L.strings[i] * H;
      const vib = this.vib.get(i);
      const k = vib && now >= vib.t0 ? 1 - (now - vib.t0) / VIB_MS : 0;
      const amp = k > 0 ? (0.004 + 0.012 * vib.v) * H * k * k : 0;
      g.lineWidth = (1.2 + (n - 1 - i) * 0.55) * u * (k > 0 ? 1.15 : 1);
      g.strokeStyle = k > 0 ? '#fff6c8' : i < 2 ? '#d9b44a' : '#cfd3d6';
      g.beginPath();
      const x0 = nutX, x1 = lefty ? X(L.pluck1) : X(L.pluck1);
      const steps = 24;
      for (let j = 0; j <= steps; j++) {
        const f = j / steps;
        const x = x0 + (x1 - x0) * f;
        const yy = y + (amp ? amp * Math.sin(Math.PI * f) * Math.cos((now - vib.t0) * 0.09 + f * 2) : 0);
        if (j === 0) g.moveTo(x, yy); else g.lineTo(x, yy);
      }
      g.stroke();
      g.fillStyle = k > 0 ? '#fff' : 'rgba(255,255,255,.85)';
      g.font = `600 ${Math.max(11, Math.round(12 * u))}px system-ui, sans-serif`;
      g.textAlign = lefty ? 'left' : 'right';
      g.fillText(noteName(strings[i]), nutX + (lefty ? 8 : -8) * u, y);        // al aire
      g.textAlign = lefty ? 'right' : 'left';
      g.fillStyle = k > 0 ? '#ffd24d' : 'rgba(255,210,77,.75)';
      g.fillText(noteName(strings[i] + fret), p1 + (lefty ? -8 : 8) * u, y);   // con el traste actual
    }

    // ---- manos
    const hand = (h, color) => {
      if (!h) return;
      g.strokeStyle = color; g.fillStyle = color;
      g.lineWidth = 3 * u;
      if (s.showHands) {
        g.globalAlpha = 0.85;
        for (const [a, b] of BONES) {
          g.beginPath(); g.moveTo(h.pts[a].x * W, h.pts[a].y * H); g.lineTo(h.pts[b].x * W, h.pts[b].y * H); g.stroke();
        }
        for (const p of h.pts) { g.beginPath(); g.arc(p.x * W, p.y * H, 3 * u, 0, Math.PI * 2); g.fill(); }
        g.globalAlpha = 1;
      }
      for (const i of TIPS) {
        const p = h.pts[i];
        g.beginPath(); g.arc(p.x * W, p.y * H, 7 * u, 0, Math.PI * 2); g.fill();
        g.lineWidth = 2 * u; g.strokeStyle = '#000'; g.stroke();
      }
    };
    hand(s.fretHand, FRET_COLOR);
    hand(s.pluckHand, PLUCK_COLOR);
    if (s.fretHand?.anchor) {
      g.beginPath(); g.arc(s.fretHand.anchor.x * W, s.fretHand.anchor.y * H, 11 * u, 0, Math.PI * 2);
      g.lineWidth = 3 * u; g.strokeStyle = '#fff'; g.stroke();
    }

    // ---- nota que acaba de sonar
    if (this.note) {
      const k = 1 - (now - this.note.t0) / 1100;
      if (k > 0 && now >= this.note.t0) {
        g.globalAlpha = Math.min(1, k * 1.6);
        g.font = `700 ${Math.round(34 * u)}px system-ui, sans-serif`;
        g.textAlign = 'center'; g.textBaseline = 'alphabetic';
        g.lineWidth = 5 * u; g.strokeStyle = 'rgba(0,0,0,.7)';
        g.strokeText(this.note.text, W / 2, 44 * u);
        g.fillStyle = '#ffd24d';
        g.fillText(this.note.text, W / 2, 44 * u);
        g.globalAlpha = 1;
      }
    }
    if (!s.fretHand || !s.pluckHand) {
      g.font = `${Math.round(14 * u)}px system-ui, sans-serif`;
      g.textAlign = 'center'; g.textBaseline = 'alphabetic';
      g.fillStyle = 'rgba(0,0,0,.6)';
      const msg = !s.fretHand && !s.pluckHand ? 'No veo tus manos: ponlas frente a la cámara'
        : !s.fretHand ? `Falta la mano del mástil (${lefty ? 'derecha' : 'izquierda'})` : `Falta la mano que puntea (${lefty ? 'izquierda' : 'derecha'})`;
      const tw = g.measureText(msg).width + 24 * u;
      g.fillRect(W / 2 - tw / 2, H - 38 * u, tw, 26 * u);
      g.fillStyle = '#fff';
      g.fillText(msg, W / 2, H - 20 * u);
    }
    g.restore();
  }
}
