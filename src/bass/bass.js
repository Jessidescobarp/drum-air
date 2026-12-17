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
 * Mástil y cuerdas en coordenadas de espejo para un diestro (cabeza a la izquierda de la pantalla).
 * Para un zurdo se refleja todo con mx().
 */
export function makeLayout({ count, y = 0.55, spread = 0.3, neck = 0.55, nut = 0.06 }) {
  const strings = Array.from({ length: count }, (_, i) => (count === 1 ? y : y - spread / 2 + (spread * i) / (count - 1)));
  const neckEnd = nut + neck;
  return { count, nut, neckEnd, pluck0: neckEnd + 0.02, pluck1: 0.9, strings, y, spread };
}
export const mx = (x, lefty) => (lefty ? 1 - x : x);

/** x (espejo) -> posición normalizada sobre el mástil. */
export const neckU = (x, layout, lefty) => (mx(x, lefty) - layout.nut) / (layout.neckEnd - layout.nut);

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
 * Detecta cuándo la punta de un dedo cruza la línea de una cuerda dentro de la zona de pulsación.
 * No espera a que el dedo frene (como la batería): suena en el mismo frame del cruce.
 */
export class StringPlucker {
  constructor() {
    this.prev = new Map();     // id de punta -> {x,y,py,t}
    this.lastHit = new Map();  // índice de cuerda -> t del último disparo
  }

  reset() {
    this.prev.clear();
  }

  /**
   * @param {{id:string,x:number,y:number,py?:number,t:number}[]} tips  puntas ya suavizadas (espejo)
   * @param {{strings:number[],pluck0:number,pluck1:number}} layout  coordenadas del diestro
   * @param {{lefty?:boolean,sens?:number,fingerOnly?:boolean}&Partial<typeof PLUCK_DEFAULTS>} cfg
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
      const p = this.prev.get(tip.id);
      this.prev.set(tip.id, { x: tip.x, y: tip.y, py: tip.py ?? tip.y, t: tip.t });
      if (!p) continue;
      const dt = tip.t - p.t;
      if (dt <= 0 || dt > 120) continue;
      let dy = tip.y - p.y;
      if (c.fingerOnly) dy -= (tip.py ?? tip.y) - p.py; // quita lo que se movió toda la mano
      const speed = Math.abs(dy) / (dt / 1000);
      if (speed < minS) continue;
      for (let i = 0; i < layout.strings.length; i++) {
        const ys = layout.strings[i];
        if ((p.y - ys) * (tip.y - ys) >= 0) continue; // no cruzó esta cuerda
        const frac = (ys - p.y) / (tip.y - p.y);
        const xc = mx(p.x + (tip.x - p.x) * frac, c.lefty);
        if (xc < layout.pluck0 - c.pad || xc > layout.pluck1 + c.pad) continue;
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
