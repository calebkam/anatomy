// Fitting every piece into 4 filaments. node --test tests/*.test.js
const test = require('node:test'), assert = require('node:assert');
const Core = require('../js/core.js');
const W = { '#aa0000': 50, '#bb1111': 10, '#0000cc': 30, '#00cc00': 20, '#cccc00': 15, '#ffffff': 5 };
test('pieces that already fit are left alone', () => {
  const r = Core.mergeColours([['#aa0000', '#0000cc'], ['#00cc00']], W, 4);
  assert.deepStrictEqual(r.map, {});
});
test('the two closest colours merge and the bigger one is kept', () => {
  const r = Core.mergeColours([['#aa0000', '#bb1111', '#0000cc', '#00cc00', '#cccc00']], W, 4);
  assert.deepStrictEqual(r.map, { '#bb1111': '#aa0000' });
  assert.strictEqual(r.sets[0].length, 4);
});
test('every piece ends with at most max colours, merges apply to all pieces', () => {
  const sets = [['#aa0000', '#bb1111', '#0000cc', '#00cc00', '#cccc00', '#ffffff'], ['#bb1111', '#0000cc'], ['#cccc00', '#ffffff', '#00cc00']];
  const r = Core.mergeColours(sets, W, 4);
  assert(r.sets.every(s => s.length <= 4));
  for (const [from, to] of Object.entries(r.map)) assert(!r.sets.flat().includes(from) && to);
});
