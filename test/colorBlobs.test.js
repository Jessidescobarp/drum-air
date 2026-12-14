// Prueba la detección de color con imágenes sintéticas (sin cámara ni navegador).
import assert from 'node:assert/strict';
import { buildMask, findBlobs, rgbToHsv } from '../src/tracking/colorBlobs.js';

const W = 64, H = 48;
const img = new Uint8ClampedArray(W * H * 4);
const put = (x, y, r, g, b) => { const i = (y * W + x) * 4; img[i] = r; img[i + 1] = g; img[i + 2] = b; img[i + 3] = 255; };
const rect = (x0, y0, w, h, rgb) => { for (let y = y0; y < y0 + h; y++) for (let x = x0; x < x0 + w; x++) put(x, y, ...rgb); };

// Fondo gris-beige (piel/pared) para comprobar que no se confunde
rect(0, 0, W, H, [180, 160, 140]);
// Dos puntas verdes: izquierda (x 10-13, y 20-23) y derecha (x 48-51, y 30-33)
rect(10, 20, 4, 4, [30, 220, 40]);
rect(48, 30, 4, 4, [40, 200, 50]);
// Una mancha minúscula de 1 px (debe ignorarse con minArea 4)
put(30, 5, 30, 220, 40);

const hsv = rgbToHsv(30, 220, 40);
assert.ok(hsv.h > 110 && hsv.h < 130, `tono verde esperado ~120, fue ${hsv.h}`);

const mask = new Uint8Array(W * H);
const params = { hue: hsv.h, hueTol: 20, satMin: 0.4, valMin: 0.3 };
const count = buildMask(img, W, H, params, mask);
assert.equal(count, 4 * 4 * 2 + 1, 'solo los píxeles verdes');

const blobs = findBlobs(mask, W, H, 4, 2);
assert.equal(blobs.length, 2, 'dos baquetas, la mancha de 1 px se ignora');
const [a, b] = blobs.sort((p, q) => p.cx - q.cx);
assert.ok(Math.abs(a.cx - 12 / W) < 0.02 && Math.abs(a.cy - 22 / H) < 0.02, 'centro de la punta izquierda');
assert.ok(Math.abs(b.cx - 50 / W) < 0.02 && Math.abs(b.cy - 32 / H) < 0.02, 'centro de la punta derecha');
assert.ok(a.by > a.cy && Math.abs(a.by - 23.5 / H) < 0.02, 'extremo inferior de la punta izquierda');

// El tono rojo cruza el 0°: debe coincidir tanto 355° como 5°
const red = new Uint8ClampedArray(2 * 1 * 4);
red.set([255, 20, 40, 255, 255, 40, 20, 255]); // un rojo hacia magenta y otro hacia naranja
const m2 = new Uint8Array(2);
assert.equal(buildMask(red, 2, 1, { hue: 0, hueTol: 15, satMin: 0.4, valMin: 0.3 }, m2), 2, 'tono rojo con vuelta en 0°');

// Sin coincidencias: ninguna mancha
assert.equal(findBlobs(new Uint8Array(W * H), W, H, 4, 2).length, 0);

console.log('OK · detección de color: 2 baquetas, ruido ignorado, tono rojo con vuelta');
