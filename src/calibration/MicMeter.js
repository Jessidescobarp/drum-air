// Mide el volumen del micrófono bloque a bloque (≈2.7 ms) con un AudioWorklet y avisa con la hora
// (performance.now) de cada bloque. Se desactiva todo el procesado de voz del navegador
// (cancelación de eco, supresión de ruido, control de ganancia), que recortaría o retrasaría
// los golpes secos de la baqueta.

const WORKLET = `
class PeakMeter extends AudioWorkletProcessor {
  process(inputs) {
    const ch = inputs[0] && inputs[0][0];
    if (ch) {
      let p = 0;
      for (let i = 0; i < ch.length; i++) { const a = ch[i] < 0 ? -ch[i] : ch[i]; if (a > p) p = a; }
      this.port.postMessage(p);
    }
    return true;
  }
}
registerProcessor('peak-meter', PeakMeter);
`;

export class MicMeter {
  /** @param {AudioContext} ctx */
  constructor(ctx) {
    this.ctx = ctx;
    this.stream = null;
    this.node = null;
    this.inputLatencyMs = 0;
    this.deviceLabel = '';
  }

  /** @param {(tMs:number, peak:number)=>void} onBlock */
  async start(onBlock) {
    this.stream = await navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false, channelCount: 1 },
    });
    const track = this.stream.getAudioTracks()[0];
    const st = track?.getSettings?.() || {};
    this.deviceLabel = track?.label || '';
    this.inputLatencyMs = st.latency ? st.latency * 1000 : 0;

    if (!this.#loaded) {
      const url = URL.createObjectURL(new Blob([WORKLET], { type: 'application/javascript' }));
      try {
        await this.ctx.audioWorklet.addModule(url);
      } finally {
        URL.revokeObjectURL(url);
      }
      this.#loaded = true;
    }
    const src = this.ctx.createMediaStreamSource(this.stream);
    this.node = new AudioWorkletNode(this.ctx, 'peak-meter', { numberOfInputs: 1, numberOfOutputs: 1, outputChannelCount: [1] });
    // event.timeStamp = momento en que llegó el mensaje (más estable que la hora en que corre el manejador)
    this.node.port.onmessage = (e) => onBlock(e.timeStamp - this.inputLatencyMs, e.data);
    const mute = this.ctx.createGain(); // el nodo debe llegar al destino para que el navegador lo procese
    mute.gain.value = 0;
    src.connect(this.node).connect(mute).connect(this.ctx.destination);
    this.nodes = [src, mute];
  }

  #loaded = false;

  stop() {
    this.node?.port && (this.node.port.onmessage = null);
    this.node?.disconnect();
    this.nodes?.forEach((n) => n.disconnect());
    this.stream?.getTracks().forEach((t) => t.stop());
    this.node = this.nodes = this.stream = null;
  }
}
