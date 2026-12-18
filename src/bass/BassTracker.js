// Convierte lo que ven las manos en notas: los dedos de una mano pisan cuerdas y trastes sobre el mástil,
// los de la otra puntean las cuerdas. Sin DOM ni audio: recibe las manos ya detectadas y devuelve el
// estado y los eventos de nota.
import { OneEuro } from '../tracking/oneEuroFilter.js';
import { TIP, palmOf, assignHands, makeLayout, pressAt, StringPlucker, stringNotes } from './bass.js';

const PLUCK_FINGERS = {
  im: ['index', 'middle'],
  imr: ['index', 'middle', 'ring'],
  imrp: ['index', 'middle', 'ring', 'pinky'],
  all: ['thumb', 'index', 'middle', 'ring', 'pinky'],
};
// dedos que pisan (el pulgar va detrás del mástil): nombre, punta, nudillo
const FRET_FINGERS = [['index', 8, 5], ['middle', 12, 9], ['ring', 16, 13], ['pinky', 20, 17]];
const HOLD_FRET_MS = 2500; // sin ver la mano del mástil, se conservan los trastes este tiempo
const CURL_DOWN = 0.86, CURL_UP = 0.92; // razón recta/larga del dedo: doblado = pisando

/** 1 = dedo estirado, menos = doblado (en un espacio sin deformar por el aspecto de la imagen). */
function curlRatio(pts, mcp, aspect) {
  const d = (a, b) => Math.hypot((pts[a].x - pts[b].x) * aspect, pts[a].y - pts[b].y);
  const total = d(mcp, mcp + 1) + d(mcp + 1, mcp + 2) + d(mcp + 2, mcp + 3);
  return total > 1e-6 ? d(mcp, mcp + 3) / total : 1;
}

export class BassTracker {
  constructor() {
    this.plucker = new StringPlucker();
    this.filters = new Map(); // "rol:punto" -> {x,y}
    this.prevRole = {};
    this.prevX = {};
    this.stringFrets = [];
    this.fingerState = new Map(); // dedo -> {string, fret, down}
    this.prevTips = new Map();    // dedo que puntea -> {x, y, px, py, t} en pantalla (el bajo puede moverse)
    this.fretSeenAt = -1e9;
    this.last = null; // {string, midi, fret, velocity, t}
  }

  #f(key, smoothing) {
    let f = this.filters.get(key);
    if (!f) {
      f = { x: new OneEuro(), y: new OneEuro() };
      this.filters.set(key, f);
    }
    for (const k of ['x', 'y']) { f[k].minCutoff = smoothing.minCutoff; f[k].beta = smoothing.beta; }
    return f;
  }

  #smooth(role, name, p, t, sm) {
    const f = this.#f(`${role}:${name}`, sm);
    return { x: f.x.filter(p.x, t / 1000), y: f.y.filter(p.y, t / 1000) };
  }

  reset() {
    this.filters.clear();
    this.plucker.reset();
    this.prevX = {};
    this.prevRole = {};
    this.fingerState.clear();
    this.prevTips.clear();
    this.stringFrets = [];
  }

  /**
   * @param {{pts:{x:number,y:number}[]}[]} hands  hasta 2 manos, 21 puntos en coordenadas de espejo
   * @param {number} t ms
   * @param {object} cfg {count,tuning,frets,lefty,aspect,press,fingers,sens,fingerOnly,smoothing,gap,size,angle,bx,by}
   */
  update(hands, t, cfg) {
    const aspect = cfg.aspect || 16 / 9;
    const layout = makeLayout({
      count: cfg.count, gap: cfg.gap, size: cfg.size, angle: cfg.angle, bx: cfg.bx, by: cfg.by, aspect, lefty: cfg.lefty,
    });
    const strings = stringNotes(cfg.count, cfg.tuning);
    if (this.stringFrets.length !== cfg.count) this.stringFrets = new Array(cfg.count).fill(0);
    const sm = cfg.smoothing || { minCutoff: 1.2, beta: 8 };
    const withPalm = hands.map((h) => ({ ...h, palm: palmOf(h.pts) }));
    const roles = assignHands(withPalm, this.prevX, cfg.lefty);

    // si una mano cambia de rol, sus filtros y su historial ya no valen
    for (const role of ['fret', 'pluck']) {
      const now = roles[role] ? 1 : 0;
      if (this.prevRole[role] !== undefined && this.prevRole[role] !== now) {
        for (const k of [...this.filters.keys()]) if (k.startsWith(role + ':')) this.filters.delete(k);
        if (role === 'pluck') this.plucker.reset();
        else this.fingerState.clear();
      }
      this.prevRole[role] = now;
    }

    const out = { layout, strings, fretHand: null, pluckHand: null, stringFrets: this.stringFrets, events: [], fretVisible: false };

    // ---- mano del mástil: cada dedo pisa la cuerda y el traste que tiene debajo
    if (roles.fret) {
      // el traste no necesita tanto suavizado como la pulsación: así sigue a la mano sin quedarse atrás
      const smFret = { minCutoff: sm.minCutoff * 2, beta: sm.beta * 2 };
      const pts = roles.fret.pts.map((p, i) => this.#smooth('fret', i, p, t, smFret));
      const palm = palmOf(pts);
      const frets = new Array(cfg.count).fill(0);
      const fingers = [];
      for (const [name, tipIdx, mcp] of FRET_FINGERS) {
        const prev = this.fingerState.get(name);
        let down = true;
        if (cfg.press === 'curl') {
          const r = curlRatio(pts, mcp, aspect);
          down = r < (prev?.down ? CURL_UP : CURL_DOWN);
        }
        const tip = pts[tipIdx];
        const loc = layout.toLocal(tip.x, tip.y);
        const hit = down ? pressAt(layout, loc.s, loc.v, cfg.frets, prev?.down ? prev.string : null, prev?.down ? prev.fret : null) : null;
        this.fingerState.set(name, hit ? { string: hit.string, fret: hit.fret, down: true } : { down: false });
        if (hit) frets[hit.string] = Math.max(frets[hit.string], hit.fret);
        fingers.push({ name, x: tip.x, y: tip.y, down: !!hit, string: hit?.string ?? -1, fret: hit?.fret ?? 0 });
      }
      this.stringFrets = frets;
      this.fretSeenAt = t;
      this.prevX.fretX = palm.x;
      out.stringFrets = frets;
      out.fretHand = { pts, palm, fingers };
      out.fretVisible = true;
    } else if (t - this.fretSeenAt > HOLD_FRET_MS) {
      this.stringFrets = new Array(cfg.count).fill(0);
      this.fingerState.clear();
      out.stringFrets = this.stringFrets;
    }

    // ---- mano de las cuerdas: puntas de los dedos que cruzan cuerdas
    if (roles.pluck) {
      const ids = PLUCK_FINGERS[cfg.fingers] || PLUCK_FINGERS.im;
      const pts = roles.pluck.pts.map((p, i) => this.#smooth('pluck', i, p, t, sm));
      const palm = palmOf(pts);
      this.prevX.pluckX = palm.x;
      const pv = layout.toLocal(palm.x, palm.y).v;
      const tips = ids.map((n) => {
        const q = pts[TIP[n]];
        const loc = layout.toLocal(q.x, q.y);
        const o = this.prevTips.get(n);
        let prev;
        if (o) { // dónde estaba el dedo en el frame anterior, medido en la disposición de ahora
          const l0 = layout.toLocal(o.x, o.y), lp = layout.toLocal(o.px, o.py);
          prev = { s: l0.s, v: l0.v, pv: lp.v, t: o.t };
        }
        this.prevTips.set(n, { x: q.x, y: q.y, px: palm.x, py: palm.y, t });
        return { id: n, s: loc.s, v: loc.v, pv, t, prev };
      });
      for (const k of [...this.prevTips.keys()]) if (!ids.includes(k)) this.prevTips.delete(k);
      const events = this.plucker.update(tips, layout, { sens: cfg.sens, fingerOnly: cfg.fingerOnly, palmComp: cfg.palmComp });
      for (const e of events) {
        e.fret = out.stringFrets[e.string] || 0;
        e.midi = strings[e.string] + e.fret;
        this.last = { ...e };
      }
      out.events = events;
      out.pluckHand = { pts, palm, tips: ids };
    } else {
      this.plucker.reset();
      this.prevTips.clear();
    }
    return out;
  }
}
