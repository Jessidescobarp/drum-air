import { fretWires, noteName, TIP } from '../bass/bass.js';

// Dibuja el bajo virtual sobre el video, en diagonal como se toca de verdad: cuerpo con pastillas, puente y
// controles, mástil con trastes e incrustaciones, cabeza con clavijas, cuerdas que vibran (y se doblan bajo
// los dedos que las tocan), los dedos que pisan con su traste y las dos manos.
// Todo en coordenadas de espejo (el canvas no se refleja con CSS).

const BONES = [
  [0, 1], [1, 2], [2, 3], [3, 4], [0, 5], [5, 6], [6, 7], [7, 8], [5, 9], [9, 10], [10, 11], [11, 12],
  [9, 13], [13, 14], [14, 15], [15, 16], [13, 17], [17, 18], [18, 19], [19, 20], [0, 17],
];
const TIPS = [4, 8, 12, 16, 20];
const FRET_COLOR = '#4cc9f0';
const PLUCK_COLOR = '#f72585';
const INLAYS = new Set([3, 5, 7, 9, 12, 15, 17, 19, 21, 24]);
const FINGER_NUM = { index: '1', middle: '2', ring: '3', pinky: '4' };
const VIB_MS = 900;

// contorno del cuerpo (doble cutaway): [a lo largo (0 = unión con el mástil, 1 = cola), a lo ancho (+ = lado grave)]
const BODY = [
  [-0.08, 0.13], [-0.22, 0.45], [-0.17, 0.72], [0.0, 0.8], [0.2, 0.6], [0.36, 0.72], [0.55, 0.95], [0.78, 1.0],
  [0.95, 0.8], [1.02, 0.4], [1.02, -0.4], [0.92, -0.85], [0.72, -1.0], [0.52, -0.92], [0.36, -0.66], [0.2, -0.55],
  [0.08, -0.72], [-0.02, -0.6], [-0.06, -0.35], [-0.08, -0.13],
];

function smoothClosed(g, pts) {
  const n = pts.length;
  g.beginPath();
  g.moveTo(pts[0][0], pts[0][1]);
  for (let i = 0; i < n; i++) {
    const p0 = pts[(i - 1 + n) % n], p1 = pts[i], p2 = pts[(i + 1) % n], p3 = pts[(i + 2) % n];
    g.bezierCurveTo(
      p1[0] + (p2[0] - p0[0]) / 6, p1[1] + (p2[1] - p0[1]) / 6,
      p2[0] - (p3[0] - p1[0]) / 6, p2[1] - (p3[1] - p1[1]) / 6,
      p2[0], p2[1],
    );
  }
  g.closePath();
}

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
   * @param {{layout:object, strings:number[], stringFrets:number[], frets:number,
   *          fretHand:object|null, pluckHand:object|null, showHands:boolean}} s
   */
  draw(g, W, H, s) {
    const L = s.layout;
    const { strings, stringFrets, frets } = s;
    const now = performance.now();
    const n = L.count;
    const nl = L.neckLen;
    const u = Math.max(0.7, H / 480);
    const wires = fretWires(frets);
    const sf = (f) => wires[f] * nl;                                  // s del alambre f
    const cellMid = (f) => (f === 0 ? -0.035 * nl : (sf(f - 1) + sf(f)) / 2);
    const halfW = (sv) => (L.half + 0.85) * L.gapAt(sv);             // medio ancho del mástil en s
    const scr = (sv, v) => { const p = L.toScreen(sv, v); return [p.x * W, p.y * H]; };
    const hasFingers = s.fretHand && s.fretHand.fingers;

    // ---- dedos de la mano que puntea sobre las cuerdas: doblan la cuerda que tocan
    const bend = new Map();
    if (s.pluckHand) {
      for (const id of s.pluckHand.tips) {
        const q = s.pluckHand.pts[TIP[id]];
        const loc = L.toLocal(q.x, q.y);
        if (loc.s < L.pluck0 - 0.06 || loc.s > L.pluck1 + 0.06) continue;
        for (let i = 0; i < n; i++) {
          const dv = loc.v - L.laneV(i, loc.s);
          if (Math.abs(dv) < 0.55 * L.gapAt(loc.s) && (!bend.has(i) || Math.abs(dv) < Math.abs(bend.get(i).dv))) bend.set(i, { s: loc.s, dv });
        }
      }
    }

    // ================= dibujo en coordenadas locales (s a lo largo, v a lo ancho)
    g.save();
    if (L.lefty) { g.translate(W, 0); g.scale(-1, 1); }
    g.translate(L.N.x * H, L.N.y * H);
    g.rotate(L.angle);
    const P = (sv, v) => [sv * H, -v * H];
    const line = (s0, v0, s1, v1) => { g.beginPath(); g.moveTo(...P(s0, v0)); g.lineTo(...P(s1, v1)); g.stroke(); };
    const poly = (pts) => { g.beginPath(); pts.forEach(([a, b], i) => (i ? g.lineTo(...P(a, b)) : g.moveTo(...P(a, b)))); g.closePath(); };

    // ---- cuerpo
    const x0 = nl * 0.9, Lb = nl * 0.82, Wb = nl * 0.4;
    const body = BODY.map(([a, b]) => P(x0 + a * Lb, b * Wb));
    g.globalAlpha = 0.8;
    const grad = g.createRadialGradient(...P(x0 + 0.5 * Lb, 0.15 * Wb), 4 * u, ...P(x0 + 0.5 * Lb, 0.15 * Wb), Wb * H * 1.15);
    grad.addColorStop(0, '#e08a3c'); grad.addColorStop(0.55, '#b0431a'); grad.addColorStop(1, '#4a1205');
    smoothClosed(g, body);
    g.fillStyle = grad; g.fill();
    g.lineWidth = 3 * u; g.strokeStyle = 'rgba(25,8,2,.9)'; g.stroke();
    g.globalAlpha = 1;
    g.strokeStyle = 'rgba(255,214,150,.35)'; g.lineWidth = 1.5 * u;
    smoothClosed(g, BODY.map(([a, b]) => P(x0 + (a * 0.94 + 0.03) * Lb, b * 0.93 * Wb)));
    g.stroke();

    // ---- mástil: diapasón con trastes, incrustaciones y cejuela
    g.globalAlpha = 0.9;
    g.fillStyle = '#3a2218';
    poly([[0, halfW(0)], [nl + 0.02, halfW(nl + 0.02)], [nl + 0.02, -halfW(nl + 0.02)], [0, -halfW(0)]]);
    g.fill();
    g.globalAlpha = 1;
    g.fillStyle = '#6b4a2c';                                          // madera del mástil bajo el cuerpo
    poly([[nl + 0.02, halfW(nl + 0.02)], [x0 + 0.12 * Lb, halfW(x0 + 0.12 * Lb)], [x0 + 0.12 * Lb, -halfW(x0 + 0.12 * Lb)], [nl + 0.02, -halfW(nl + 0.02)]]);
    g.fill();
    g.lineWidth = 2 * u; g.strokeStyle = 'rgba(214,214,214,.85)';
    for (let f = 1; f <= frets; f++) line(sf(f), halfW(sf(f)), sf(f), -halfW(sf(f)));
    g.fillStyle = 'rgba(245,240,224,.8)';
    for (let f = 1; f <= frets; f++) {
      if (!INLAYS.has(f)) continue;
      const cs = cellMid(f), r = Math.min(0.13 * L.gapAt(cs) * H, 6 * u);
      for (const dv of f % 12 === 0 ? [-L.gapAt(cs) * 0.9, L.gapAt(cs) * 0.9] : [0]) {
        g.beginPath(); g.arc(...P(cs, dv), Math.max(3 * u, r), 0, Math.PI * 2); g.fill();
      }
    }
    g.lineWidth = 5 * u; g.strokeStyle = '#f5f0e0'; line(0, halfW(0), 0, -halfW(0)); // cejuela

    // ---- cabeza con clavijas
    const hl = nl * 0.22, hw = halfW(0);
    g.fillStyle = 'rgba(96,62,36,.92)';
    g.beginPath();
    g.moveTo(...P(0, hw * 0.8)); g.lineTo(...P(-hl * 0.45, hw * 1.15)); g.quadraticCurveTo(...P(-hl * 1.1, hw * 1.7), ...P(-hl * 1.0, hw * 0.9));
    g.lineTo(...P(-hl * 1.0, -hw * 0.9)); g.quadraticCurveTo(...P(-hl * 1.1, -hw * 1.7), ...P(-hl * 0.45, -hw * 1.15)); g.lineTo(...P(0, -hw * 0.8));
    g.closePath(); g.fill();
    g.lineWidth = 2 * u; g.strokeStyle = 'rgba(25,8,2,.85)'; g.stroke();
    const pegs = [];
    for (let i = 0; i < n; i++) {
      const top = i < Math.ceil(n / 2);
      const k = top ? i : i - Math.ceil(n / 2);
      pegs.push({ i, v: (top ? 1 : -1) * hw * 1.05, s: -hl * (0.25 + k * 0.28) });
    }
    for (const pg of pegs) {
      g.fillStyle = '#c9ccd1';
      g.beginPath(); g.arc(...P(pg.s, pg.v), 5 * u, 0, Math.PI * 2); g.fill();
      g.strokeStyle = '#555'; g.lineWidth = 1.2 * u; g.stroke();
    }

    // ---- pastillas, puente, controles
    const pw = (L.count - 1) * L.gap * 1.25 + L.gap * 1.2;
    g.fillStyle = '#16161a'; g.strokeStyle = '#888'; g.lineWidth = 1.5 * u;
    for (const sp of [nl * 1.14, nl * 1.31]) {
      const ww = pw * (1 + L.taper * sp / L.Lstr * 0.6);
      poly([[sp - nl * 0.03, ww / 2], [sp + nl * 0.03, ww / 2], [sp + nl * 0.03, -ww / 2], [sp - nl * 0.03, -ww / 2]]); g.fill(); g.stroke();
    }
    g.fillStyle = '#b8bcc4';
    const bw = L.gapAt(L.Lstr) * (L.half * 2 + 1.6);
    poly([[L.Lstr - nl * 0.025, bw / 2], [L.Lstr + nl * 0.035, bw / 2], [L.Lstr + nl * 0.035, -bw / 2], [L.Lstr - nl * 0.025, -bw / 2]]); g.fill();
    g.strokeStyle = '#555'; g.stroke();
    g.fillStyle = '#d8d8d8';
    for (let i = 0; i < n; i++) { g.beginPath(); g.arc(...P(L.Lstr, L.laneV(i, L.Lstr)), 3.2 * u, 0, Math.PI * 2); g.fill(); }
    for (const [ks, kv] of [[nl * 1.22, -0.55], [nl * 1.33, -0.62], [nl * 1.44, -0.52]]) {
      g.fillStyle = '#d9d9de'; g.beginPath(); g.arc(...P(ks, kv * Wb), 7 * u, 0, Math.PI * 2); g.fill();
      g.strokeStyle = '#222'; g.lineWidth = 1.5 * u; g.stroke();
      g.strokeStyle = '#222'; line(ks, kv * Wb, ks + 0.012, kv * Wb + 0.012);
    }

    // ---- zona de pulsación (sobre las pastillas)
    const zw = (sv) => (L.half + 0.9) * L.gapAt(sv);
    g.fillStyle = 'rgba(247,37,133,.13)';
    poly([[L.pluck0, zw(L.pluck0)], [L.pluck1, zw(L.pluck1)], [L.pluck1, -zw(L.pluck1)], [L.pluck0, -zw(L.pluck0)]]); g.fill();
    g.setLineDash([8 * u, 6 * u]); g.lineWidth = 2 * u; g.strokeStyle = 'rgba(247,37,133,.6)'; g.stroke(); g.setLineDash([]);

    // ---- traste que se está pisando en cada cuerda
    for (let i = 0; i < n; i++) {
      const f = stringFrets?.[i] || 0;
      if (!f) continue;
      const a = sf(f - 1), b = sf(f), v = L.laneV(i, (a + b) / 2), gp = L.gapAt((a + b) / 2);
      g.fillStyle = 'rgba(76,201,240,.35)';
      poly([[a, v + gp * 0.5], [b, v + gp * 0.5], [b, v - gp * 0.5], [a, v - gp * 0.5]]); g.fill();
    }

    // ---- cuerdas
    for (let i = 0; i < n; i++) {
      const vib = this.vib.get(i);
      const k = vib && now >= vib.t0 ? 1 - (now - vib.t0) / VIB_MS : 0;
      const amp = k > 0 ? (0.004 + 0.012 * vib.v) * k * k : 0;
      const bd = bend.get(i);
      const fret = stringFrets?.[i] || 0;
      const sFret = fret ? sf(fret) - 0.01 : 0;
      g.lineWidth = (1.2 + (n - 1 - i) * 0.55) * u * (k > 0 ? 1.15 : 1);
      const peg = pegs[i];
      // tramo de la cabeza hasta la cejuela
      g.strokeStyle = 'rgba(200,200,205,.8)'; g.lineWidth = Math.max(1, g.lineWidth * 0.8);
      line(peg.s, peg.v, 0, L.laneV(i, 0));
      g.lineWidth = (1.2 + (n - 1 - i) * 0.55) * u * (k > 0 ? 1.15 : 1);
      const steps = 40;
      const stroke = (fromS, toS, color) => {
        if (toS <= fromS) return;
        g.strokeStyle = color;
        g.beginPath();
        for (let j = 0; j <= steps; j++) {
          const sv = fromS + (toS - fromS) * (j / steps);
          const f = sv / L.Lstr;
          let v = L.laneV(i, sv);
          if (amp) v += amp * Math.sin(Math.PI * f) * Math.cos((now - vib.t0) * 0.09 + f * 2);
          if (bd) v += bd.dv * Math.max(0, 1 - Math.abs(sv - bd.s) / (0.22 * nl));
          if (j === 0) g.moveTo(...P(sv, v)); else g.lineTo(...P(sv, v));
        }
        g.stroke();
      };
      const base = k > 0 ? '#fff6c8' : i < 2 ? '#d9b44a' : '#cfd3d6';
      stroke(0, sFret || L.Lstr, sFret ? 'rgba(150,150,155,.8)' : base); // la parte de la cuerda que no suena se ve apagada
      if (sFret) stroke(sFret, L.Lstr, k > 0 ? '#fff6c8' : '#bff0ff');
    }
    g.restore();

    // ================= texto y marcas (sin girar)
    const fs = Math.max(10, Math.round(11 * u));
    g.textBaseline = 'middle';
    g.textAlign = 'center';
    g.font = `${fs}px system-ui, sans-serif`;
    for (let f = 1; f <= frets; f++) {
      if (Math.abs(sf(f) - sf(f - 1)) * H < 15 * u && f % 12 !== 0 && ![3, 5, 7, 9].includes(f)) continue;
      const [tx, ty] = scr(cellMid(f), halfW(cellMid(f)) + 0.03);
      g.fillStyle = 'rgba(255,255,255,.85)'; g.strokeStyle = 'rgba(0,0,0,.6)'; g.lineWidth = 3 * u;
      g.strokeText(String(f), tx, ty); g.fillText(String(f), tx, ty);
    }
    g.font = `700 ${Math.max(11, Math.round(12 * u))}px system-ui, sans-serif`;
    for (let i = 0; i < n; i++) {
      const vib = this.vib.get(i);
      const hot = vib && now >= vib.t0 && now - vib.t0 < VIB_MS;
      const label = (text, sv, color) => {
        const [tx, ty] = scr(sv, L.laneV(i, sv));
        g.lineWidth = 3.5 * u; g.strokeStyle = 'rgba(0,0,0,.7)'; g.strokeText(text, tx, ty);
        g.fillStyle = color; g.fillText(text, tx, ty);
      };
      label(noteName(strings[i]), -0.24 * nl - 0.03, 'rgba(255,255,255,.9)');                                    // al aire (junto a la cabeza)
      label(noteName(strings[i] + (stringFrets?.[i] || 0)), L.Lstr + 0.075 * nl, hot ? '#ffd24d' : 'rgba(255,210,77,.85)'); // la que suena ahora
    }

    // ---- dedos que pisan: marca sobre su cuerda y traste
    if (hasFingers) {
      for (const f of s.fretHand.fingers) {
        if (!f.down) continue;
        const a = f.fret === 0 ? 0 : sf(f.fret - 1), b = sf(f.fret);
        const cs = (a + b) / 2;
        const [mx, my] = scr(cs, L.laneV(f.string, cs));
        g.strokeStyle = 'rgba(255,255,255,.7)'; g.lineWidth = 2 * u;
        g.beginPath(); g.moveTo(f.x * W, f.y * H); g.lineTo(mx, my); g.stroke();
        g.fillStyle = FRET_COLOR; g.strokeStyle = '#fff'; g.lineWidth = 2.5 * u;
        const r = Math.max(9 * u, 0.4 * L.gapAt(cs) * H);
        g.beginPath(); g.arc(mx, my, r, 0, Math.PI * 2); g.fill(); g.stroke();
        g.fillStyle = '#04222b'; g.font = `700 ${Math.round(r * 1.05)}px system-ui, sans-serif`;
        g.fillText(String(f.fret), mx, my + 1);
      }
    }

    // ---- manos
    const hand = (h, color, active) => {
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
        g.fillStyle = active?.has(i) ? '#fff' : color;
        g.beginPath(); g.arc(p.x * W, p.y * H, 7 * u, 0, Math.PI * 2); g.fill();
        g.lineWidth = 2 * u; g.strokeStyle = '#000'; g.stroke();
      }
    };
    const downTips = new Set(hasFingers ? s.fretHand.fingers.filter((f) => f.down).map((f) => ({ index: 8, middle: 12, ring: 16, pinky: 20 })[f.name]) : []);
    hand(s.fretHand, FRET_COLOR, downTips);
    hand(s.pluckHand, PLUCK_COLOR, new Set((s.pluckHand?.tips || []).map((id) => TIP[id])));
    if (hasFingers) {
      g.font = `700 ${Math.round(11 * u)}px system-ui, sans-serif`;
      for (const f of s.fretHand.fingers) {
        g.fillStyle = '#04222b';
        g.fillText(FINGER_NUM[f.name], f.x * W, f.y * H + 0.5);
      }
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
        : !s.fretHand ? `Falta la mano del mástil (${L.lefty ? 'derecha' : 'izquierda'})` : `Falta la mano que puntea (${L.lefty ? 'izquierda' : 'derecha'})`;
      const tw = g.measureText(msg).width + 24 * u;
      g.fillRect(W / 2 - tw / 2, H - 38 * u, tw, 26 * u);
      g.fillStyle = '#fff';
      g.fillText(msg, W / 2, H - 20 * u);
    }
  }
}
