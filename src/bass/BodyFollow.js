// Hace que el bajo siga el cuerpo: a partir de los hombros (MediaPipe Pose) calcula dónde poner el puente,
// qué tamaño darle y cuánto inclinarlo. Sin DOM: recibe los landmarks y devuelve ajustes de disposición.
// Va suavizado a propósito: el cuerpo se mueve despacio y el bajo no debe temblar.

const TAU_MS = 220;          // constante de tiempo del suavizado
const MIN_VIS = 0.5;
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

export class BodyFollow {
  constructor() { this.reset(); }

  reset() {
    this.st = null;   // {cx, cy, sw, tilt, t}  centro de hombros (espejo, 0..1), ancho (alturas), inclinación (rad)
    this.seenAt = -1e9;
  }

  get locked() { return !!this.st; }

  /** @param {{x:number,y:number,visibility?:number}[]|null} lms  landmarks crudos de Pose (x sin espejo) */
  update(lms, t, aspect) {
    const a = lms?.[11], b = lms?.[12];
    if (!a || !b || (a.visibility ?? 1) < MIN_VIS || (b.visibility ?? 1) < MIN_VIS) return false;
    // espejo: de izquierda a derecha de la pantalla
    const [p, q] = 1 - a.x < 1 - b.x ? [a, b] : [b, a];
    const px = 1 - p.x, qx = 1 - q.x;
    const sw = Math.hypot((qx - px) * aspect, q.y - p.y);
    if (sw < 0.05) return false;
    const m = { cx: (px + qx) / 2, cy: (p.y + q.y) / 2, sw, tilt: Math.atan2(q.y - p.y, (qx - px) * aspect) };
    if (!this.st) this.st = { ...m, t };
    else {
      const k = 1 - Math.exp(-Math.max(1, t - this.st.t) / TAU_MS);
      for (const key of ['cx', 'cy', 'sw', 'tilt']) this.st[key] += (m[key] - this.st[key]) * k;
      this.st.t = t;
    }
    this.seenAt = t;
    return true;
  }

  /**
   * Disposición del bajo ligada al cuerpo. `base` trae lo que el usuario ajusta en el panel:
   * bx/by/size/angle (los valores de fábrica no mueven nada: solo los cambios se suman).
   * @returns {{bx:number,by:number,size:number,angle:number}|null}  null si aún no se ha visto el cuerpo
   */
  layout(base, aspect, lefty, defaults = { bx: 0.82, by: 0.68, size: 0.62 }) {
    if (!this.st) return null;
    const { cx, cy, sw, tilt } = this.st;
    const r = { x: Math.cos(tilt), y: Math.sin(tilt) };         // a lo largo de los hombros
    const d = { x: -Math.sin(tilt), y: Math.cos(tilt) };        // hacia abajo del cuerpo
    // el puente cae hacia la barriga, hacia el lado de la mano que puntea
    const side = lefty ? -0.3 : 0.3;
    const X = cx * aspect + d.x * sw + r.x * side * sw, Y = cy + d.y * sw + r.y * side * sw;
    const sx = X / aspect;                                       // 0..1 en la pantalla
    const bxLayout = lefty ? 1 - sx : sx;                        // el diseño del zurdo está reflejado
    const angle = base.angle + clamp(((lefty ? -1 : 1) * tilt * 180) / Math.PI, -15, 15);
    const ar = (angle * Math.PI) / 180;
    // el bajo entero (cabeza incluida) tiene que caber en el ancho de la imagen
    const fit = (0.88 * aspect) / (1.77 * Math.cos(ar));
    const size = clamp(sw * (base.size / defaults.size), 0.3, Math.min(1.3, fit));
    // que la cabeza y las notas de la cejuela no se salgan de la imagen (≈ 1.77 × el largo del mástil desde el puente)
    const minBx = 0.05 + (Math.cos(ar) * 1.77 * size) / aspect, minBy = 0.06 + Math.sin(ar) * 1.77 * size;
    return {
      bx: clamp(bxLayout + (base.bx - defaults.bx), Math.min(minBx, 0.97), 0.97),
      by: clamp(Y + (base.by - defaults.by), Math.min(Math.max(0.45, minBy), 0.95), 0.95),
      size,
      angle,
    };
  }
}
