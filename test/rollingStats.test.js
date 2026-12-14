import assert from 'node:assert/strict';
import { RollingStats } from '../src/ui/RollingStats.js';

const s = new RollingStats(5);
for (let i = 1; i <= 3; i++) s.push(i);
assert.deepEqual(s.values(), [1, 2, 3]);
assert.equal(s.mean(), 2);
for (let i = 4; i <= 8; i++) s.push(i);           // desborda la ventana de 5
assert.deepEqual(s.values(), [4, 5, 6, 7, 8], 'orden cronológico tras dar la vuelta');
assert.equal(s.mean(2), 7.5, 'promedio de las 2 últimas');
assert.equal(s.percentile(0.5), 6);
assert.equal(new RollingStats(3).mean(), 0, 'vacía: 0');

// fps en vivo a partir de intervalos de 16.67 ms
const f = new RollingStats(10);
for (let i = 0; i < 10; i++) f.push(1000 / 60);
assert.ok(Math.abs(1000 / f.mean(10) - 60) < 0.01);

console.log('OK · estadísticas deslizantes');
