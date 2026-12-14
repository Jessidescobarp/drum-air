// Prueba que se elija la punta fina de una baqueta cónica, en cualquier orientación y color.
import assert from 'node:assert/strict';
import { buildMask, findBlobs, pickTip } from '../src/tracking/colorBlobs.js';

const W = 120, H = 90;

/** Dibuja una baqueta cónica de (x0,y0) [extremo fino] a (x1,y1) [extremo grueso]. */
function taperedStick(x0, y0, x1, y1, thin = 1, thick = 4, rgb = [250, 220, 20]) {
  const img = new Uint8ClampedArray(W * H * 4);
  for (let i = 0; i < W * H; i++) { img[i * 4] = 20; img[i * 4 + 1] = 20; img[i * 4 + 2] = 25; img[i * 4 + 3] = 255; }
  const len = Math.hypot(x1 - x0, y1 - y0);
  const dx = (x1 - x0) / len, dy = (y1 - y0) / len;
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const along = (x - x0) * dx + (y - y0) * dy;
      const perp = Math.abs(-(x - x0) * dy + (y - y0) * dx);
      if (along >= 0 && along <= len && perp <= thin + ((thick - thin) * along) / len) {
        const i = (y * W + x) * 4;
        img[i] = rgb[0]; img[i + 1] = rgb[1]; img[i + 2] = rgb[2];
      }
    }
  }
  return img;
}

function detect(img, hue) {
  const mask = new Uint8Array(W * H);
  buildMask(img, W, H, { hue, hueTol: 25, satMin: 0.5, valMin: 0.4 }, mask);
  return findBlobs(mask, W, H, 3, 2);
}

// Amarillo (tono ~52) y otro color cualquiera (azul, tono ~220): el método no depende del color
const cases = [
  { name: 'amarillo, punta arriba-izquierda', rgb: [250, 220, 20], hue: 52, thin: [20, 15], thick: [95, 55] },
  { name: 'amarillo, punta abajo-izquierda', rgb: [250, 220, 20], hue: 52, thin: [20, 75], thick: [95, 35] },
  { name: 'azul, punta abajo-derecha', rgb: [30, 80, 240], hue: 222, thin: [100, 80], thick: [30, 25] },
  { name: 'azul, punta arriba', rgb: [30, 80, 240], hue: 222, thin: [60, 10], thick: [60, 80] },
];
for (const c of cases) {
  const blobs = detect(taperedStick(...c.thin, ...c.thick, 1, 4, c.rgb), c.hue);
  assert.equal(blobs.length, 1, `${c.name}: una sola baqueta`);
  const tip = pickTip(blobs[0]);
  const dThin = Math.hypot(tip.x * W - c.thin[0], tip.y * H - c.thin[1]);
  const dThick = Math.hypot(tip.x * W - c.thick[0], tip.y * H - c.thick[1]);
  assert.ok(dThin < 5, `${c.name}: la punta debe estar en el extremo fino (a ${dThin.toFixed(1)} px)`);
  assert.ok(dThick > 40, `${c.name}: no en el extremo grueso`);
}

// Baqueta pareja (sin afinado): usa la punta anterior para no saltar de un extremo a otro
const even = detect(taperedStick(20, 40, 95, 40, 3, 3), 52)[0];
const prevRight = { x: 95 / W, y: 40 / H };
assert.ok(pickTip(even, prevRight).x > 0.6, 'pareja: sigue la punta anterior (derecha)');
const prevLeft = { x: 20 / W, y: 40 / H };
assert.ok(pickTip(even, prevLeft).x < 0.4, 'pareja: sigue la punta anterior (izquierda)');

// Mancha pequeña y redonda (cinta en la punta): usa el centro
const dot = detect(taperedStick(50, 40, 56, 40, 3, 3), 52)[0];
const c = pickTip(dot);
assert.ok(Math.abs(c.x * W - 53) < 2 && Math.abs(c.y * H - 40) < 2, 'redonda: el centro');

console.log('OK · punta fina detectada en', cases.length, 'orientaciones/colores; pareja y redonda cubiertas');
