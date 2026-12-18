// Lógica pura del bajo (sin DOM ni audio): modelos, afinaciones, trastes, roles de las manos
// y detección de la pulsación. Todo en coordenadas de espejo (x ya invertida), como el resto de la app.

// ---------------------------------------------------------------- modelos y técnicas
export const TECHNIQUES = [
  ['dedos', 'Dedos'],
  ['pua', 'Púa'],
  ['apagado', 'Apagado (palm mute)'],
  ['slap', 'Slap'],
];

/**
 * `real`: true = las muestras son de ese instrumento (o de su familia directa);
 * false = son las del bajo real más parecido en timbre (la app lo avisa en pantalla).
 * techs: técnica -> id del set en src/audio/bass/manifest.json
 */
export const MODELS = [
  { id: 'precision', name: 'Fender Precision', real: false, nearest: 'Bass VI de cuerdas planas (grave y redondo)', techs: { dedos: 'bass6-dedos', apagado: 'bass6-pua-apagada' } },
  { id: 'jazz', name: 'Fender Jazz Bass', real: true, nearest: 'Squier Jazz Bass', techs: { dedos: 'jazz-dedos', apagado: 'jazz-apagado' } },
  { id: 'stingray', name: 'Music Man StingRay', real: false, nearest: 'Baby Blue (brillante y con mordiente)', techs: { dedos: 'babyblue' } },
  { id: 'rickenbacker', name: 'Rickenbacker 4003', real: true, nearest: 'Rickenbacker 4001', techs: { dedos: 'rick-dedos', pua: 'rick-pua', apagado: 'rick-apagado', slap: 'rick-slap' } },
  { id: 'hofner', name: 'Höfner 500/1 (violín)', real: false, nearest: 'Bass VI con púa de cuerdas planas / contrabajo', techs: { pua: 'bass6-pua', dedos: 'contrabajo' } },
  { id: 'darkblack', name: 'Dark Black 5 cuerdas (extra)', real: true, nearest: 'Dark Black', techs: { dedos: 'darkblack' } },
];

const FALLBACK = ['dedos', 'pua', 'apagado', 'slap'];

/** Elige el set de muestras para un modelo y una técnica; si esa técnica no existe usa la más parecida. */
export function resolveType(modelId, tech) {
  const model = MODELS.find((m) => m.id === modelId) || MODELS[0];
  const wanted = tech in model.techs ? tech : FALLBACK.find((t) => t in model.techs);
  return { model, tech: wanted, typeId: model.techs[wanted], exact: wanted === tech };
}

// ---------------------------------------------------------------- cuerdas y notas
// MIDI de cada cuerda, de la más grave (arriba, como en un bajo real) a la más aguda.
const STANDARD = { 4: [28, 33, 38, 43], 5: [23, 28, 33, 38, 43], 6: [23, 28, 33, 38, 43, 48] };
export const TUNINGS = [
  ['standard', 'Estándar (E A D G)'],
  ['dropD', 'Drop D (cuerda grave un tono abajo)'],
  ['half', 'Medio tono abajo'],
  ['whole', 'Un tono abajo'],
];

export function stringNotes(count, tuning = 'standard') {
  const base = STANDARD[count] || STANDARD[4];
  const shift = { standard: 0, half: -1, whole: -2, dropD: 0 }[tuning] ?? 0;
  const notes = base.map((n) => n + shift);
  if (tuning === 'dropD') notes[0] -= 2;
  return notes;
}

const NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
export const noteName = (midi) => `${NAMES[((midi % 12) + 12) % 12]}${Math.floor(midi / 12) - 1}`;

// ---------------------------------------------------------------- trastes
/** Posición normalizada (0 = cejuela, 1 = último traste) de cada alambre de traste, con la separación real. */
export function fretWires(frets) {
  const d = 1 - Math.pow(2, -frets / 12);
  return Array.from({ length: frets + 1 }, (_, f) => (1 - Math.pow(2, -f / 12)) / d);
}

/**
 * Traste que se pisa en la posición u del mástil (0 = cejuela, 1 = final).
 * Antes de la cejuela (u < 0) = cuerda al aire (0). Entre el alambre f-1 y el f se pisa el traste f.
 */
export function fretAt(u, frets) {
  if (u < 0) return 0;
  const w = fretWires(frets);
  for (let f = 1; f <= frets; f++) if (u < w[f]) return f;
  return frets;
}

/** Igual que fretAt, pero no cambia de traste hasta pasar `h` (fracción de casilla) del borde: evita saltos por temblor. */
export function fretStable(u, frets, prev, h = 0.18) {
  const f = fretAt(u, frets);
  if (prev == null || f === prev || prev > frets) return f;
  const w = fretWires(frets);
  if (prev === 0) return f; // salir de "al aire" no necesita margen: cruza la cejuela
  const lo = w[prev - 1], hi = w[prev], cell = hi - lo;
  if (u >= lo - h * cell && u < hi + h * cell) return prev;
  return f;
}

// ---------------------------------------------------------------- disposición en pantalla
/**
 * El bajo en diagonal, como se sostiene de verdad: cabeza arriba a la izquierda y cuerpo abajo a la derecha
 * (en el espejo, para un diestro; un zurdo lo ve reflejado). Todo se calcula en un espacio "isótropo"
 * (x·aspecto, y) para que ángulos y distancias sean reales aunque la imagen sea 16:9.
 *
 * Coordenadas locales: s = a lo largo de las cuerdas desde la cejuela (hacia el puente), v = a lo ancho,
 * positivo hacia las cuerdas graves (el lado de arriba en pantalla). Unidades: alto de la imagen.
 *
 * @param {{count:number, gap?:number, size?:number, angle?:number, bx?:number, by?:number, aspect?:number, lefty?:boolean}} o
 *   gap = separación entre cuerdas en la cejuela, size = largo del mástil, angle = inclinación en grados,
 *   (bx, by) = posición del puente en la imagen (0..1).
 */
export function makeLayout({ count, gap = 0.055, size = 0.62, angle = 28, bx = 0.82, by = 0.68, aspect = 16 / 9, lefty = false }) {
  const angleRad = (angle * Math.PI) / 180;
  const a = { x: Math.cos(angleRad), y: Math.sin(angleRad) };   // de la cejuela hacia el puente
  const p = { x: Math.sin(angleRad), y: -Math.cos(angleRad) };  // perpendicular, hacia las cuerdas graves
  const neckLen = size;
  const Lstr = neckLen * 1.5;                                    // largo de cuerda: mástil + zona de pastillas
  const B = { x: bx * aspect, y: by };
  const N = { x: B.x - a.x * Lstr, y: B.y - a.y * Lstr };
  const taper = 0.4;                                             // el mástil se ensancha hacia el puente
  const half = (count - 1) / 2;
  const gapAt = (s) => gap * (1 + taper * Math.min(1, Math.max(0, s / Lstr)));
  return {
    count, aspect, lefty, angle: angleRad, a, p, N, B, neckLen, Lstr, gap, taper, half, gapAt,
    pluck0: neckLen + 0.03, pluck1: Lstr + 0.02,
    /** v de la cuerda i a la altura s (la 0 es la más grave, arriba). */
    laneV: (i, s) => (half - i) * gapAt(s),
    /** punto de la imagen (espejo, 0..1) -> {s, v} */
    toLocal(x, y) {
      const X = (lefty ? 1 - x : x) * aspect;
      const dx = X - N.x, dy = y - N.y;
      return { s: dx * a.x + dy * a.y, v: dx * p.x + dy * p.y };
    },
    /** {s, v} -> punto de la imagen (espejo, 0..1) */
    toScreen(s, v) {
      const X = N.x + a.x * s + p.x * v, Y = N.y + a.y * s + p.y * v;
      return { x: lefty ? 1 - X / aspect : X / aspect, y: Y };
    },
  };
}

/**
 * Qué cuerda y qué traste pisa un dedo cuya punta está en (s, v), o null si no está sobre el mástil.
 * `prevString`/`prevFret` (del frame anterior) dan algo de histéresis para que no salte por temblor.
 */
export function pressAt(layout, s, v, frets, prevString = null, prevFret = null) {
  const u = s / layout.neckLen;
  if (u < 0 || u > 1.04) return null;
  const idx = layout.half - v / layout.gapAt(s);
  if (idx < -0.65 || idx > layout.count - 1 + 0.65) return null;
  let string = Math.min(layout.count - 1, Math.max(0, Math.round(idx)));
  if (prevString != null && Math.abs(idx - prevString) < 0.62) string = prevString;
  return { string, fret: Math.max(1, fretStable(u, frets, prevFret)), u };
}

// ---------------------------------------------------------------- roles de las manos
export const TIP = { thumb: 4, index: 8, middle: 12, ring: 16, pinky: 20 };
const PALM_IDS = [0, 5, 9, 13, 17];
export const palmOf = (pts) => ({
  x: PALM_IDS.reduce((a, i) => a + pts[i].x, 0) / PALM_IDS.length,
  y: PALM_IDS.reduce((a, i) => a + pts[i].y, 0) / PALM_IDS.length,
});

/**
 * Reparte las manos vistas entre "mástil" y "cuerdas". Un diestro frasea con la izquierda (la que
 * queda a la izquierda de la pantalla en el espejo) y puntea con la derecha; un zurdo al revés.
 * Con una sola mano se mantiene el rol anterior (la más cercana a donde estaba) o, si no hay
 * historia, se decide por el lado de la pantalla.
 * @param {{palm:{x:number}}[]} hands  @param {{fretX?:number, pluckX?:number}} prev
 */
export function assignHands(hands, prev = {}, lefty = false) {
  const out = { fret: null, pluck: null };
  if (hands.length === 0) return out;
  const fretOnLeft = !lefty;
  if (hands.length >= 2) {
    const [a, b] = [...hands].sort((p, q) => p.palm.x - q.palm.x).slice(0, 2);
    [out.fret, out.pluck] = fretOnLeft ? [a, b] : [b, a];
    return out;
  }
  const h = hands[0];
  const dF = prev.fretX == null ? Infinity : Math.abs(h.palm.x - prev.fretX);
  const dP = prev.pluckX == null ? Infinity : Math.abs(h.palm.x - prev.pluckX);
  let isFret;
  if (dF === Infinity && dP === Infinity) isFret = fretOnLeft ? h.palm.x < 0.5 : h.palm.x >= 0.5;
  else isFret = dF <= dP;
  out[isFret ? 'fret' : 'pluck'] = h;
  return out;
}

// ---------------------------------------------------------------- pulsación de cuerdas
export const PLUCK_DEFAULTS = { minSpeed: 0.55, maxSpeed: 3.2, refractoryMs: 70, pad: 0.04, floor: 0.25 };

/**
 * Detecta cuándo la punta de un dedo cruza una cuerda (de lado a lado) dentro de la zona de pulsación.
 * No espera a que el dedo frene (como la batería): suena en el mismo frame del cruce.
 */
export class StringPlucker {
  constructor() {
    this.prev = new Map();     // id de punta -> {s,v,pv,t}
    this.lastHit = new Map();  // índice de cuerda -> t del último disparo
  }

  reset() {
    this.prev.clear();
  }

  /**
   * @param {{id:string,s:number,v:number,pv?:number,t:number}[]} tips  puntas ya suavizadas, en coordenadas locales
   *   (pv = v de la palma, solo para "solo cuentan los dedos")
   * @param {ReturnType<typeof makeLayout>} layout
   * @param {{sens?:number,palmComp?:number,fingerOnly?:boolean}&Partial<typeof PLUCK_DEFAULTS>} cfg
   * @returns {{string:number,velocity:number,speed:number,id:string,t:number}[]}
   */
  update(tips, layout, cfg = {}) {
    const c = { ...PLUCK_DEFAULTS, ...cfg };
    const sens = c.sens || 1;
    const minS = c.minSpeed / sens, maxS = c.maxSpeed / sens;
    const events = [];
    const seen = new Set();
    for (const tip of tips) {
      seen.add(tip.id);
      // si el bajo se movió (sigue al cuerpo), la posición previa viene ya recalculada en la disposición actual
      const p = tip.prev ?? this.prev.get(tip.id);
      this.prev.set(tip.id, { s: tip.s, v: tip.v, pv: tip.pv ?? tip.v, t: tip.t });
      if (!p) continue;
      const dt = tip.t - p.t;
      if (dt <= 0 || dt > 120) continue;
      let dv = tip.v - p.v;
      const comp = c.palmComp ?? (c.fingerOnly ? 1 : 0);   // 0..1: cuánto se descuenta lo que se movió toda la mano
      if (comp) dv -= comp * ((tip.pv ?? tip.v) - p.pv);
      const speed = Math.abs(dv) / (dt / 1000);
      if (speed < minS) continue;
      for (let i = 0; i < layout.count; i++) {
        const lp = p.v - layout.laneV(i, p.s), lc = tip.v - layout.laneV(i, tip.s);
        if (lp * lc >= 0) continue; // no cruzó esta cuerda
        const frac = lp / (lp - lc);
        const sc = p.s + (tip.s - p.s) * frac;
        if (sc < layout.pluck0 - c.pad || sc > layout.pluck1 + c.pad) continue;
        const tc = p.t + dt * frac;
        if (tc - (this.lastHit.get(i) ?? -1e9) < c.refractoryMs) continue;
        this.lastHit.set(i, tc);
        const k = Math.min(1, Math.max(0, (speed - minS) / (maxS - minS)));
        events.push({ string: i, velocity: c.floor + (1 - c.floor) * Math.pow(k, 0.8), speed, id: tip.id, t: tc });
      }
    }
    for (const id of [...this.prev.keys()]) if (!seen.has(id)) this.prev.delete(id); // dedo perdido: no medir saltos
    return events;
  }
}
