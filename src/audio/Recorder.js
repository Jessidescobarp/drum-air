// Graba lo que suena (la salida de la batería, no el micrófono) como PCM exacto y lo entrega en WAV.
// Un AudioWorklet copia cada bloque (128 muestras) de la mezcla final; no hay compresión ni recodificado.

import { encodeWav, peakOf } from './wav.js';

const WORKLET = `
class RecTap extends AudioWorkletProcessor {
  constructor() { super(); this.on = false; this.port.onmessage = (e) => { this.on = e.data; }; }
  process(inputs) {
    const inp = inputs[0];
    if (this.on && inp && inp.length) {
      const l = inp[0].slice();
      const r = (inp[1] || inp[0]).slice();
      this.port.postMessage([l, r], [l.buffer, r.buffer]);
    }
    return true;
  }
}
registerProcessor('rec-tap', RecTap);
`;

const MAX_SECONDS = 15 * 60; // tope de seguridad (≈ 160 MB de PCM)

export class Recorder {
  /** @param {AudioContext} ctx @param {AudioNode} source nodo cuya salida se graba (el volumen general) */
  constructor(ctx, source) {
    this.ctx = ctx;
    this.source = source;
    this.node = null;
    this.left = [];
    this.right = [];
    this.frames = 0;
    this.active = false;
    this.onLimit = null;
  }

  get seconds() {
    return this.frames / this.ctx.sampleRate;
  }

  async start() {
    if (this.active) return;
    if (!this.node) {
      const url = URL.createObjectURL(new Blob([WORKLET], { type: 'application/javascript' }));
      try {
        await this.ctx.audioWorklet.addModule(url);
      } finally {
        URL.revokeObjectURL(url);
      }
      this.node = new AudioWorkletNode(this.ctx, 'rec-tap', {
        numberOfInputs: 1, numberOfOutputs: 1, outputChannelCount: [1],
        channelCount: 2, channelCountMode: 'explicit',
      });
      this.node.port.onmessage = (e) => {
        if (!this.active) return;
        const [l, r] = e.data;
        this.left.push(l);
        this.right.push(r);
        this.frames += l.length;
        if (this.seconds >= MAX_SECONDS) this.onLimit?.();
      };
      const mute = this.ctx.createGain(); // el nodo debe llegar al destino para que el navegador lo procese
      mute.gain.value = 0;
      this.source.connect(this.node);
      this.node.connect(mute).connect(this.ctx.destination);
    }
    this.left = [];
    this.right = [];
    this.frames = 0;
    this.active = true;
    this.node.port.postMessage(true);
  }

  /** @returns {{blob: Blob, seconds: number, peak: number}|null} null si no se grabó nada */
  stop() {
    if (!this.active) return null;
    this.active = false;
    this.node.port.postMessage(false);
    if (!this.frames) return null;
    const wav = encodeWav(this.left, this.right, this.ctx.sampleRate);
    const peak = Math.max(peakOf(this.left), peakOf(this.right));
    const seconds = this.seconds;
    this.left = [];
    this.right = [];
    this.frames = 0;
    return { blob: new Blob([wav], { type: 'audio/wav' }), seconds, peak };
  }
}
