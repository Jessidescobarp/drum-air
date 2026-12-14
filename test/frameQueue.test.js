import assert from 'node:assert/strict';
import { FrameQueue } from '../src/ui/FrameQueue.js';

const q = new FrameQueue();
for (let t = 0; t <= 100; t += 20) q.push({ t });

// Sin retardo se muestra el más reciente; con 50 ms de retardo, el último con t <= now-50
assert.equal(q.pick(100).item.t, 100);
const q2 = new FrameQueue();
for (let t = 0; t <= 100; t += 20) q2.push({ t });
let r = q2.pick(100 - 50);
assert.equal(r.item.t, 40, 'con 50 ms de retardo a las 100: frame de 40');
assert.deepEqual(r.dropped.map((x) => x.t), [0, 20], 'descarta los anteriores');
// Repetir la misma hora no pierde el frame elegido
assert.equal(q2.pick(50).item.t, 40);
// Aún no hay frame tan viejo: null
assert.equal(new FrameQueue().pick(10), null);
const q3 = new FrameQueue(); q3.push({ t: 500 });
assert.equal(q3.pick(100), null, 'aún no toca mostrar nada');
// Tope de tamaño
const q4 = new FrameQueue(3);
let overflow = [];
for (let t = 0; t < 6; t++) overflow = overflow.concat(q4.push({ t }));
assert.equal(q4.items.length, 3);
assert.deepEqual(overflow.map((x) => x.t), [0, 1, 2]);

console.log('OK · cola de frames con retardo');
