// Motor de audio con Web Audio.
// Usa muestras reales (CC0, ver samples/LICENSE.txt): varias capas de intensidad x 2 variaciones
// por pieza. Se decodifican una sola vez al iniciar para que cada golpe solo cree un
// AudioBufferSourceNode. Si las muestras de una pieza no cargan, esa pieza cae a un sonido
// sintetizado para que siga sonando algo.

// layers = números de capa de los archivos `${pieza}_v${capa}_r${variación}.wav`, de suave a fuerte.
const INSTRUMENTS = {
  snare: { layers: [1, 3, 5, 7, 9, 11], gain: 1 },
  kick:  { layers: [2, 5, 8, 11, 14], gain: 1 },
  hatc:  { layers: [1, 3, 5, 6], gain: 0.9 },
  hato:  { layers: [1, 3, 4], gain: 0.9 },
  chik:  { layers: [1, 3, 5], gain: 0.9 },
  tom1:  { layers: [1, 3, 5, 6], gain: 1 },
  tom2:  { layers: [1, 3, 5, 8], gain: 1 },
  crash: { layers: [1, 3, 5], gain: 0.8 },
  ride:  { layers: [1, 4, 7, 10], gain: 0.8 },
};
const ROUND_ROBINS = [1, 2];

export class AudioEngine {
  constructor() {
    this.ctx = null;
    this.master = null;
    this.noise = null;
    this.samples = {};   // samples[pieza][capa][variación] = AudioBuffer (solo las que cargaron)
    this.missing = [];   // piezas cuyas muestras no cargaron (suenan sintetizadas)
    this.rr = {};        // última variación usada por pieza
    this.openHat = null; // hi-hat abierto sonando (se corta al cerrarlo)
    this.volume = 0.9;   // ganancia general
    this.delayMs = 0;    // retardo opcional del sonido
    this.muted = false;  // true durante la calibración con micrófono (para no oír el propio sonido)
  }

  setVolume(v) {
    this.volume = v;
    if (this.master) this.master.gain.value = v;
  }

  async start() {
    this.ctx = new AudioContext({ latencyHint: 'interactive' });
    await this.ctx.resume();
    this.master = this.ctx.createGain();
    this.master.gain.value = this.volume;
    this.master.connect(this.ctx.destination);
    this.noise = this.#makeNoise(2);
    // La caja primero: con ella ya se puede tocar aunque falle el resto.
    await this.#loadPiece('snare');
    await Promise.all(Object.keys(INSTRUMENTS).filter((k) => k !== 'snare').map((k) => this.#loadPiece(k)));
  }

  /** True si la caja usa muestras reales. */
  get usingSamples() {
    return !!this.samples.snare;
  }

  /** Resumen para mostrar: cuántas piezas usan muestras reales. */
  get samplesSummary() {
    const total = Object.keys(INSTRUMENTS).length;
    const ok = total - this.missing.length;
    if (!ok) return 'sintetizado (no cargaron las muestras)';
    return this.missing.length
      ? `muestras reales (${ok}/${total} piezas; el resto sintetizado)`
      : `muestras reales (${total} piezas)`;
  }

  /** Latencia de salida estimada del navegador, en ms. */
  get latencyMs() {
    if (!this.ctx) return 0;
    return ((this.ctx.baseLatency || 0) + (this.ctx.outputLatency || 0)) * 1000;
  }

  async #loadPiece(name) {
    const { layers } = INSTRUMENTS[name];
    const load = async (layer, rr) => {
      const url = new URL(`./samples/${name}_v${layer}_r${rr}.wav`, import.meta.url);
      const res = await fetch(url);
      if (!res.ok) throw new Error(`${res.status} al cargar ${url.pathname}`);
      return this.ctx.decodeAudioData(await res.arrayBuffer());
    };
    try {
      this.samples[name] = await Promise.all(layers.map((l) => Promise.all(ROUND_ROBINS.map((r) => load(l, r)))));
    } catch (e) {
      console.warn(`No se pudieron cargar las muestras de "${name}", suena sintetizada:`, e);
      delete this.samples[name];
      this.missing.push(name);
    }
  }

  #makeNoise(seconds) {
    const len = Math.floor(this.ctx.sampleRate * seconds);
    const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
    return buf;
  }

  /** Caja: atajo para las pruebas de sonido. */
  snare(velocity = 0.7) {
    this.play('snare', velocity);
  }

  /**
   * @param {string} piece snare | kick | hatc | hato | chik | tom1 | tom2 | crash | ride
   * @param {number} velocity 0..1
   */
  play(piece, velocity = 0.7) {
    if (!this.ctx || this.muted || !INSTRUMENTS[piece]) return;
    const v = Math.min(1, Math.max(0, velocity));
    const when = this.ctx.currentTime + this.delayMs / 1000;
    this.#chokeHats(piece, when);

    const set = this.samples[piece];
    if (!set) return this.#synth(piece, v, when);

    // Capa según la intensidad; alterna la variación para que no suene a ametralladora.
    const layer = Math.round(v * (set.length - 1));
    this.rr[piece] = ((this.rr[piece] ?? -1) + 1) % ROUND_ROBINS.length;
    const src = this.ctx.createBufferSource();
    src.buffer = set[layer][this.rr[piece]];
    src.playbackRate.value = 1 + (Math.random() - 0.5) * 0.02;

    // Las muestras están normalizadas al mismo pico; el volumen lo da esta curva.
    const gain = this.ctx.createGain();
    gain.gain.value = (0.3 + 0.7 * Math.pow(v, 0.8)) * INSTRUMENTS[piece].gain;
    src.connect(gain).connect(this.master);
    src.start(when);
    if (piece === 'hato') this.openHat = { gain, until: when + src.buffer.duration };
  }

  /** Cerrar el hi-hat (golpe cerrado, pedal o otro abierto) corta el abierto que esté sonando. */
  #chokeHats(piece, when) {
    if (!['hatc', 'chik', 'hato'].includes(piece) || !this.openHat) return;
    const { gain, until } = this.openHat;
    this.openHat = null;
    if (when >= until) return;
    gain.gain.cancelScheduledValues(when);
    gain.gain.setValueAtTime(gain.gain.value, when);
    gain.gain.linearRampToValueAtTime(0, when + 0.04);
  }

  // ---- sonidos sintetizados de respaldo (solo si no cargan las muestras de esa pieza)
  #synth(piece, v, t) {
    const g = 0.15 + 0.85 * Math.pow(v, 0.7);
    if (piece === 'snare') return this.#synthSnare(g, t);
    if (piece === 'kick') return this.#tone(t, g, 130, 45, 0.45, 0.12);
    if (piece === 'tom1') return this.#tone(t, g * 0.9, 220, 120, 0.5, 0.15);
    if (piece === 'tom2') return this.#tone(t, g * 0.9, 150, 80, 0.7, 0.2);
    const cym = { hatc: [8000, 0.07], hato: [7000, 0.6], chik: [6000, 0.05], crash: [4500, 1.8], ride: [5500, 1.2] }[piece];
    return this.#hiss(t, g * 0.6, cym[0], cym[1]);
  }

  #tone(t, g, f0, f1, dur, sweep) {
    const ctx = this.ctx;
    const osc = ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(f0, t);
    osc.frequency.exponentialRampToValueAtTime(f1, t + sweep);
    const og = ctx.createGain();
    og.gain.setValueAtTime(g, t);
    og.gain.exponentialRampToValueAtTime(0.001, t + dur);
    osc.connect(og).connect(this.master);
    osc.start(t);
    osc.stop(t + dur + 0.02);
  }

  #hiss(t, g, hp, dur) {
    const ctx = this.ctx;
    const src = ctx.createBufferSource();
    src.buffer = this.noise;
    const f = ctx.createBiquadFilter();
    f.type = 'highpass';
    f.frequency.value = hp;
    const ng = ctx.createGain();
    ng.gain.setValueAtTime(g, t);
    ng.gain.exponentialRampToValueAtTime(0.001, t + dur);
    src.connect(f).connect(ng).connect(this.master);
    src.start(t);
    src.stop(t + dur + 0.02);
  }

  #synthSnare(g, t) {
    const jitter = 1 + (Math.random() - 0.5) * 0.06;
    this.#tone(t, g * 0.7, 230 * jitter, 120, 0.13, 0.09);
    this.#hiss(t, g * 0.9, 1600 * jitter, 0.2);
  }
}
