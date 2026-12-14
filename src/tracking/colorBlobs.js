// Detección de manchas de color. Funciones puras (sin DOM) para poder probarlas en Node.

/** r,g,b en 0..255 -> {h: 0..360, s: 0..1, v: 0..1} */
export function rgbToHsv(r, g, b) {
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const d = max - min;
  let h = 0;
  if (d > 0) {
    if (max === r) h = ((g - b) / d) % 6;
    else if (max === g) h = (b - r) / d + 2;
    else h = (r - g) / d + 4;
    h *= 60;
    if (h < 0) h += 360;
  }
  return { h, s: max === 0 ? 0 : d / max, v: max / 255 };
}

/**
 * Llena `mask` (1 = pixel del color buscado) a partir de datos RGBA.
 * p: {hue, hueTol, satMin, valMin}. Devuelve cuántos píxeles coinciden.
 */
export function buildMask(rgba, w, h, p, mask) {
  const n = w * h;
  let count = 0;
  for (let j = 0, i = 0; j < n; j++, i += 4) {
    const r = rgba[i], g = rgba[i + 1], b = rgba[i + 2];
    const max = r > g ? (r > b ? r : b) : (g > b ? g : b);
    let m = 0;
    if (max > 0 && max / 255 >= p.valMin) {
      const min = r < g ? (r < b ? r : b) : (g < b ? g : b);
      const d = max - min;
      if (d / max >= p.satMin && d > 0) {
        let hh;
        if (max === r) hh = ((g - b) / d) % 6;
        else if (max === g) hh = (b - r) / d + 2;
        else hh = (r - g) / d + 4;
        hh *= 60;
        if (hh < 0) hh += 360;
        let dh = Math.abs(hh - p.hue);
        if (dh > 180) dh = 360 - dh;
        if (dh <= p.hueTol) { m = 1; count++; }
      }
    }
    mask[j] = m;
  }
  return count;
}

/**
 * Componentes conexas (4 vecinos) de la máscara. Devuelve las `maxBlobs` más grandes con
 * coordenadas normalizadas 0..1 en el mismo sistema de la imagen (sin espejo):
 *   cx, cy = centro; bx, by = extremo inferior (x medio de las 2 últimas filas, y del borde).
 * `scratch` = {visited, stack, order} reutilizables para no crear arreglos por frame.
 */
export function findBlobs(mask, w, h, minArea, maxBlobs = 2, scratch = null) {
  const n = w * h;
  const visited = scratch?.visited ?? new Uint8Array(n);
  const stack = scratch?.stack ?? new Int32Array(n);
  const order = scratch?.order ?? new Int32Array(n);
  visited.fill(0);
  const blobs = [];

  for (let start = 0; start < n; start++) {
    if (!mask[start] || visited[start]) continue;
    let sp = 0, cnt = 0, sx = 0, sy = 0, maxY = -1;
    stack[sp++] = start;
    visited[start] = 1;
    while (sp > 0) {
      const idx = stack[--sp];
      order[cnt++] = idx;
      const x = idx % w;
      const y = (idx / w) | 0;
      sx += x; sy += y;
      if (y > maxY) maxY = y;
      if (x > 0) { const k = idx - 1; if (mask[k] && !visited[k]) { visited[k] = 1; stack[sp++] = k; } }
      if (x < w - 1) { const k = idx + 1; if (mask[k] && !visited[k]) { visited[k] = 1; stack[sp++] = k; } }
      if (y > 0) { const k = idx - w; if (mask[k] && !visited[k]) { visited[k] = 1; stack[sp++] = k; } }
      if (y < h - 1) { const k = idx + w; if (mask[k] && !visited[k]) { visited[k] = 1; stack[sp++] = k; } }
    }
    if (cnt < minArea) continue;

    let bxSum = 0, bn = 0;
    for (let i = 0; i < cnt; i++) {
      const idx = order[i];
      if (((idx / w) | 0) >= maxY - 1) { bxSum += idx % w; bn++; }
    }
    blobs.push({
      ...describeShape(order, cnt, w, h),
      area: cnt,
      cx: (sx / cnt + 0.5) / w,
      cy: (sy / cnt + 0.5) / h,
      bx: (bxSum / bn + 0.5) / w,
      by: (maxY + 0.5) / h,
    });
  }
  blobs.sort((a, b) => b.area - a.area);
  return blobs.slice(0, maxBlobs);
}

/**
 * Forma de una mancha: eje principal (PCA), cuán alargada es (`elong`: 1 = redonda) y, para cada
 * extremo del eje, su posición y su ancho medio (área / largo en el 30 % exterior).
 * Sirve para encontrar la punta fina de una baqueta cónica.
 * `order` contiene los índices de los `cnt` píxeles de la mancha.
 */
function describeShape(order, cnt, w, h) {
  let mx = 0, my = 0;
  for (let i = 0; i < cnt; i++) { const idx = order[i]; mx += idx % w; my += (idx / w) | 0; }
  mx /= cnt; my /= cnt;

  let sxx = 0, syy = 0, sxy = 0;
  for (let i = 0; i < cnt; i++) {
    const idx = order[i];
    const dx = (idx % w) - mx, dy = ((idx / w) | 0) - my;
    sxx += dx * dx; syy += dy * dy; sxy += dx * dy;
  }
  sxx /= cnt; syy /= cnt; sxy /= cnt;

  const disc = Math.sqrt(Math.max(0, ((sxx - syy) * (sxx - syy)) / 4 + sxy * sxy));
  const l1 = (sxx + syy) / 2 + disc;
  const l2 = Math.max((sxx + syy) / 2 - disc, 1e-6);
  const elong = Math.sqrt(l1 / l2);

  let ux, uy;
  if (Math.abs(sxy) < 1e-9) {
    ux = sxx >= syy ? 1 : 0;
    uy = sxx >= syy ? 0 : 1;
  } else {
    ux = l1 - syy; uy = sxy;
    const n = Math.hypot(ux, uy);
    ux /= n; uy /= n;
  }

  let tMin = Infinity, tMax = -Infinity;
  for (let i = 0; i < cnt; i++) {
    const idx = order[i];
    const t = ((idx % w) - mx) * ux + (((idx / w) | 0) - my) * uy;
    if (t < tMin) tMin = t;
    if (t > tMax) tMax = t;
  }
  const L = tMax - tMin + 1;
  const outer = Math.max(0.3 * L, 1);

  const lo = { n: 0, tipN: 0, tx: 0, ty: 0 };
  const hi = { n: 0, tipN: 0, tx: 0, ty: 0 };
  for (let i = 0; i < cnt; i++) {
    const idx = order[i];
    const x = idx % w, y = (idx / w) | 0;
    const t = (x - mx) * ux + (y - my) * uy;
    if (t < tMin + outer) {
      lo.n++;
      if (t <= tMin + 1.5) { lo.tipN++; lo.tx += x; lo.ty += y; }
    }
    if (t > tMax - outer) {
      hi.n++;
      if (t >= tMax - 1.5) { hi.tipN++; hi.tx += x; hi.ty += y; }
    }
  }
  const end = (g) => ({
    x: ((g.tipN ? g.tx / g.tipN : mx) + 0.5) / w,
    y: ((g.tipN ? g.ty / g.tipN : my) + 0.5) / h,
    w: g.n / outer,
  });
  return { elong, ends: [end(lo), end(hi)] };
}

/**
 * Punto de golpe de una mancha, en coordenadas de imagen 0..1 (sin espejo):
 *  - casi redonda (cinta o pegatina en la punta): el centro;
 *  - alargada y claramente cónica: el extremo más fino (la punta de la baqueta);
 *  - alargada y pareja: el extremo más cercano a la punta anterior (`prev`) o, sin pista, el más bajo.
 */
export function pickTip(blob, prev = null) {
  if (blob.elong < 1.8) return { x: blob.cx, y: blob.cy };
  const [a, c] = blob.ends;
  const wMin = Math.min(a.w, c.w);
  const wMax = Math.max(a.w, c.w);
  if (wMax > 0 && wMin / wMax < 0.8) return a.w < c.w ? a : c;
  if (prev) {
    return Math.hypot(a.x - prev.x, a.y - prev.y) <= Math.hypot(c.x - prev.x, c.y - prev.y) ? a : c;
  }
  return a.y >= c.y ? a : c;
}
