// Sonido del bajo con muestras reales (ver bass/LICENSE.txt). Cada tipo de bajo es un conjunto
// de notas muestreadas cada tercera menor con varias capas de intensidad y 2 variaciones; las
// notas intermedias se obtienen cambiando la velocidad de reproducción (≤ 2 semitonos).
// Una cuerda solo suena una nota a la vez: al pulsarla de nuevo, la anterior se apaga.

const MANIFEST_URL = new URL('./bass/manifest.json', import.meta.url);

export class BassEngine {
  /** @param {import('./AudioEngine.js').AudioEngine} audio */
  constructor(audio) {
    this.audio = audio;
    this.manifest = null;
    this.sets = new Map();   // id de tipo -> {notes:[{midi, layers:[[AudioBuffer]]}], gain}
    this.typeId = null;
    this.voices = new Map(); // índice de cuerda -> {gain}
    this.rr = 0;
    this.loading = null;
  }

  get ready() {
    return !!(this.typeId && this.sets.has(this.typeId));
  }

  /** Carga (una sola vez) y deja activo el tipo. Si falla, el bajo suena sintetizado. */
  async use(typeId, onProgress = () => {}) {
    this.typeId = typeId;
    if (this.sets.has(typeId)) return true;
    const ctx = this.audio.ctx;
    if (!ctx) throw new Error('El audio no está iniciado.');
    try {
      this.manifest ??= await (await fetch(MANIFEST_URL)).json();
      const type = this.manifest.types.find((t) => t.id === typeId);
      if (!type) throw new Error(`No hay muestras para "${typeId}".`);
      const total = type.notes.reduce((a, n) => a + n.layers.reduce((b, l) => b + l.length, 0), 0);
      const res = await fetch(new URL(`./bass/${typeId}.pack`, import.meta.url));
      if (!res.ok) throw new Error(`${res.status} al cargar ${typeId}.pack`);
      const pack = await res.arrayBuffer();
      let done = 0;
      const load = async ({ o, n }) => {
        const buf = await ctx.decodeAudioData(pack.slice(o, o + n)); // slice: decodeAudioData vacía el buffer que recibe
        onProgress(++done / total);
        return buf;
      };
      const notes = await Promise.all(
        type.notes.map(async (n) => ({ midi: n.midi, layers: await Promise.all(n.layers.map((l) => Promise.all(l.map(load)))) })),
      );
      notes.sort((a, b) => a.midi - b.midi);
      this.sets.set(typeId, { notes, gain: 1 });
      return true;
    } catch (e) {
      console.warn(`No se pudieron cargar las muestras del bajo "${typeId}", suena sintetizado:`, e);
      return false;
    }
  }

  #nearest(notes, midi) {
    let best = notes[0];
    for (const n of notes) if (Math.abs(n.midi - midi) < Math.abs(best.midi - midi)) best = n;
    return best;
  }

  /** Apaga lo que suene en una cuerda (o en todas). */
  damp(string = null, when = this.audio.ctx.currentTime, fade = 0.03) {
    const list = string == null ? [...this.voices.keys()] : [string];
    for (const s of list) {
      const v = this.voices.get(s);
      if (!v) continue;
      this.voices.delete(s);
      v.gain.gain.cancelScheduledValues(when);
      v.gain.gain.setValueAtTime(v.gain.gain.value, when);
      v.gain.gain.linearRampToValueAtTime(0, when + fade);
      try { v.src.stop(when + fade + 0.01); } catch { /* ya terminó */ }
    }
  }

  /**
   * @param {{string:number, midi:number, velocity:number}} note
   * @returns {number} MIDI de la muestra usada (para diagnóstico), o -1 si sonó sintetizado
   */
  play({ string, midi, velocity }) {
    const a = this.audio;
    if (!a.ctx || a.muted) return -2;
    const v = Math.min(1, Math.max(0, velocity));
    const when = a.ctx.currentTime + a.delayMs / 1000;
    this.damp(string, when, 0.025);
    const set = this.sets.get(this.typeId);
    if (!set) return this.#synth(string, midi, v, when);

    const n = this.#nearest(set.notes, midi);
    const layer = n.layers[Math.round(v * (n.layers.length - 1))];
    this.rr = (this.rr + 1) % layer.length;
    const src = a.ctx.createBufferSource();
    src.buffer = layer[this.rr];
    src.playbackRate.value = Math.pow(2, (midi - n.midi) / 12);
    const gain = a.ctx.createGain();
    gain.gain.value = 0.35 + 0.65 * Math.pow(v, 0.9);
    src.connect(gain).connect(a.master);
    src.start(when);
    this.voices.set(string, { src, gain });
    src.onended = () => { if (this.voices.get(string)?.src === src) this.voices.delete(string); };
    return n.midi;
  }

  // Respaldo si no cargan las muestras: diente de sierra filtrado con caída de cuerda pulsada.
  #synth(string, midi, v, t) {
    const ctx = this.audio.ctx;
    const f = 440 * Math.pow(2, (midi - 69) / 12);
    const osc = ctx.createOscillator();
    osc.type = 'sawtooth';
    osc.frequency.value = f;
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(900 + 3000 * v, t);
    lp.frequency.exponentialRampToValueAtTime(250, t + 0.5);
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.25 + 0.5 * v, t);
    gain.gain.exponentialRampToValueAtTime(0.001, t + 1.6);
    osc.connect(lp).connect(gain).connect(this.audio.master);
    osc.start(t);
    osc.stop(t + 1.7);
    this.voices.set(string, { src: osc, gain });
    return -1;
  }
}
