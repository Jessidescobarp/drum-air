// Ventana deslizante de las últimas N muestras (intervalos entre frames, tiempo de proceso...).
// Sin DOM, para poder probarla en Node.

export class RollingStats {
  constructor(n = 120) {
    this.n = n;
    this.buf = new Float64Array(n);
    this.count = 0;
    this.head = 0;
  }

  push(v) {
    this.buf[this.head] = v;
    this.head = (this.head + 1) % this.n;
    if (this.count < this.n) this.count++;
  }

  /** Valores en orden cronológico (del más viejo al más nuevo). */
  values() {
    const out = [];
    const start = (this.head - this.count + this.n) % this.n;
    for (let i = 0; i < this.count; i++) out.push(this.buf[(start + i) % this.n]);
    return out;
  }

  /** Promedio de las últimas k muestras. */
  mean(k = this.count) {
    const m = Math.min(k, this.count);
    if (!m) return 0;
    let s = 0;
    for (let i = 1; i <= m; i++) s += this.buf[(this.head - i + this.n) % this.n];
    return s / m;
  }

  /** Percentil p (0..1) de todas las muestras de la ventana. */
  percentile(p) {
    const v = this.values().sort((a, b) => a - b);
    if (!v.length) return 0;
    return v[Math.min(v.length - 1, Math.floor(p * v.length))];
  }
}
