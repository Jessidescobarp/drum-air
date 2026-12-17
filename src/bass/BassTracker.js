// Convierte lo que ven las manos en notas: una mano fija el traste, la otra puntea las cuerdas.
// Sin DOM ni audio: recibe las manos ya detectadas y devuelve el estado y los eventos de nota.
import { OneEuro } from '../tracking/oneEuroFilter.js';
import { TIP, palmOf, assignHands, makeLayout, neckU, fretStable, StringPlucker, stringNotes } from './bass.js';

const FINGER_SETS = {
  im: ['index', 'middle'],
  imr: ['index', 'middle', 'ring'],
  all: ['thumb', 'index', 'middle', 'ring', 'pinky'],
};
const HOLD_FRET_MS = 2500; // sin ver la mano del mástil, se conserva el último traste este tiempo

export class BassTracker {
  constructor() {
    this.plucker = new StringPlucker();
    this.filters = new Map(); // "rol:punto" -> {x,y}
    this.prevRole = {};
    this.prevX = {};
    this.fret = 0;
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
  }

  /**
   * @param {{pts:{x:number,y:number}[]}[]} hands  hasta 2 manos, 21 puntos en coordenadas de espejo
   * @param {number} t ms
   * @param {object} cfg {count,tuning,frets,lefty,fretPoint,fingers,sens,fingerOnly,smoothing,y,spread,neck}
   */
  update(hands, t, cfg) {
    const layout = makeLayout({ count: cfg.count, y: cfg.y, spread: cfg.spread, neck: cfg.neck });
    const strings = stringNotes(cfg.count, cfg.tuning);
    const sm = cfg.smoothing || { minCutoff: 1.2, beta: 8 };
    const withPalm = hands.map((h) => ({ ...h, palm: palmOf(h.pts) }));
    const roles = assignHands(withPalm, this.prevX, cfg.lefty);

    // si una mano cambia de rol, sus filtros y su historial ya no valen
    for (const role of ['fret', 'pluck']) {
      const now = roles[role] ? 1 : 0;
      if (this.prevRole[role] !== undefined && this.prevRole[role] !== now) {
        for (const k of [...this.filters.keys()]) if (k.startsWith(role + ':')) this.filters.delete(k);
        if (role === 'pluck') this.plucker.reset();
      }
      this.prevRole[role] = now;
    }

    const out = { layout, strings, fretHand: null, pluckHand: null, fret: this.fret, events: [], fretVisible: false };

    // ---- mano del mástil: palma o punta del índice -> traste
    if (roles.fret) {
      // el traste no necesita tanto suavizado como la pulsación: así sigue a la mano sin quedarse atrás
      const smFret = { minCutoff: sm.minCutoff * 2, beta: sm.beta * 2 };
      const pts = roles.fret.pts.map((p, i) => this.#smooth('fret', i, p, t, smFret));
      const anchor = cfg.fretPoint === 'index' ? pts[TIP.index] : palmOf(pts);
      this.fret = fretStable(neckU(anchor.x, layout, cfg.lefty), cfg.frets, this.fret);
      this.fretSeenAt = t;
      this.prevX.fretX = anchor.x;
      out.fretHand = { pts, anchor };
      out.fretVisible = true;
    } else if (t - this.fretSeenAt > HOLD_FRET_MS) {
      this.fret = 0;
    }
    out.fret = this.fret;

    // ---- mano de las cuerdas: puntas de los dedos que cruzan cuerdas
    if (roles.pluck) {
      const ids = FINGER_SETS[cfg.fingers] || FINGER_SETS.im;
      const pts = roles.pluck.pts.map((p, i) => this.#smooth('pluck', i, p, t, sm));
      const palm = palmOf(pts);
      this.prevX.pluckX = palm.x;
      const tips = ids.map((n) => ({ id: n, x: pts[TIP[n]].x, y: pts[TIP[n]].y, py: palm.y, t }));
      const events = this.plucker.update(tips, layout, {
        lefty: cfg.lefty, sens: cfg.sens, fingerOnly: cfg.fingerOnly,
      });
      for (const e of events) {
        e.fret = this.fret;
        e.midi = strings[e.string] + this.fret;
        this.last = { ...e };
      }
      out.events = events;
      out.pluckHand = { pts, palm, tips: ids };
    } else {
      this.plucker.reset();
    }
    return out;
  }
}
