// Codificador WAV (PCM 16 bits, estéreo) a partir de bloques Float32. Sin dependencias.

/**
 * @param {Float32Array[]} left  bloques del canal izquierdo
 * @param {Float32Array[]} right bloques del canal derecho (misma longitud total)
 * @param {number} sampleRate
 * @returns {Uint8Array} archivo .wav completo
 */
export function encodeWav(left, right, sampleRate) {
  const frames = left.reduce((n, b) => n + b.length, 0);
  const dataBytes = frames * 4; // 2 canales x 2 bytes
  const out = new Uint8Array(44 + dataBytes);
  const dv = new DataView(out.buffer);
  const str = (o, s) => { for (let i = 0; i < s.length; i++) out[o + i] = s.charCodeAt(i); };
  str(0, 'RIFF'); dv.setUint32(4, 36 + dataBytes, true); str(8, 'WAVE');
  str(12, 'fmt '); dv.setUint32(16, 16, true); dv.setUint16(20, 1, true); dv.setUint16(22, 2, true);
  dv.setUint32(24, sampleRate, true); dv.setUint32(28, sampleRate * 4, true);
  dv.setUint16(32, 4, true); dv.setUint16(34, 16, true);
  str(36, 'data'); dv.setUint32(40, dataBytes, true);

  const s16 = (v) => {
    const c = v > 1 ? 1 : v < -1 ? -1 : v;
    return c < 0 ? Math.round(c * 32768) : Math.round(c * 32767);
  };
  let o = 44;
  for (let b = 0; b < left.length; b++) {
    const l = left[b], r = right[b] || left[b];
    for (let i = 0; i < l.length; i++) {
      dv.setInt16(o, s16(l[i]), true);
      dv.setInt16(o + 2, s16(r[i]), true);
      o += 4;
    }
  }
  return out;
}

/** Pico absoluto de una lista de bloques (0..1+), para avisar de saturación. */
export function peakOf(chunks) {
  let p = 0;
  for (const c of chunks) for (let i = 0; i < c.length; i++) { const a = Math.abs(c[i]); if (a > p) p = a; }
  return p;
}
