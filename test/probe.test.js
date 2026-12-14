import assert from 'node:assert/strict';
import { pickBestMode } from '../src/camera/camera.js';

const m = (w, h, fps) => ({ width: w, height: h, fps });
assert.equal(pickBestMode([]), null);
assert.equal(pickBestMode([m(640, 480, null)]), null, 'sin medidas válidas');
// gana el que más fps da
assert.deepEqual(pickBestMode([m(640, 480, 30), m(320, 240, 60), m(1280, 720, 30)]), m(320, 240, 60));
// a igualdad (≤10 %), el más cercano a 640×480
assert.deepEqual(pickBestMode([m(320, 240, 60), m(640, 480, 58), m(1280, 720, 55)]), m(640, 480, 58));
assert.deepEqual(pickBestMode([m(1280, 720, 30), m(640, 480, 29.6), m(320, 240, 30)]), m(640, 480, 29.6));
// una diferencia real de fps no se pierde por preferir resolución
assert.deepEqual(pickBestMode([m(640, 480, 30), m(320, 240, 90)]), m(320, 240, 90));
console.log('OK · buscador de modo de cámara: elección del mejor modo');
