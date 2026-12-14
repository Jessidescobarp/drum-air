// Cola de frames para mostrar la imagen con retardo. Sin DOM, para poder probarla en Node.
// Cada elemento lleva `t` (ms, creciente). `pick(timeMs)` devuelve el más reciente con t <= timeMs.

export class FrameQueue {
  constructor(maxItems = 360) {
    this.items = [];
    this.maxItems = maxItems;
  }

  /** Añade un elemento; devuelve los que se descartaron por exceso (para reciclar sus recursos). */
  push(item) {
    this.items.push(item);
    const dropped = [];
    while (this.items.length > this.maxItems) dropped.push(this.items.shift());
    return dropped;
  }

  /**
   * Elige el elemento a mostrar. Descarta los anteriores (devueltos en `dropped`); el elegido se
   * conserva por si hay que volver a dibujarlo. Devuelve null si todavía no hay ninguno tan viejo.
   */
  pick(timeMs) {
    let idx = -1;
    for (let i = this.items.length - 1; i >= 0; i--) {
      if (this.items[i].t <= timeMs) { idx = i; break; }
    }
    if (idx < 0) return null;
    const dropped = this.items.splice(0, idx);
    return { item: this.items[0], dropped };
  }

  clear() {
    const all = this.items;
    this.items = [];
    return all;
  }
}
