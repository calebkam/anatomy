const test = require('node:test');
const assert = require('node:assert');
const Core = require('../js/core.js');
const Kit = require('../js/kit.js');

function sphere(c, r, n = 24) {
  const v = [], f = [];
  for (let i = 0; i <= n; i++) for (let j = 0; j < 2 * n; j++) {
    const a = Math.PI * i / n, b = Math.PI * j / n;
    v.push(c[0] + r * Math.sin(a) * Math.cos(b), c[1] + r * Math.sin(a) * Math.sin(b), c[2] + r * Math.cos(a));
  }
  for (let i = 0; i < n; i++) for (let j = 0; j < 2 * n; j++) {
    const p = i * 2 * n + j, q = i * 2 * n + (j + 1) % (2 * n);
    f.push(p, p + 2 * n, q + 2 * n, p, q + 2 * n, q);
  }
  return { v: Float32Array.from(v), f: Uint32Array.from(f) };
}
const item = (c, r, unit, paint) => Object.assign(sphere(c, r), { unit, paint });
/* a core with a lobe on each side of the midline and a cerebellum behind */
const model = () => [
  item([0, 0, 40], 26, 'core', 'White matter'),
  item([-26, 0, 45], 18, 'frontal', 'Frontal lobe'),
  item([26, 0, 45], 18, 'frontal', 'Frontal lobe'),
  item([0, 34, 30], 17, 'cerebellum', 'Cerebellum')
];

test('kit splits into closed pieces with magnets on the joints', () => {
  const r = Kit.build(model(), { voxel: 1 });
  const names = r.pieces.map(p => p.name).sort();
  assert.deepStrictEqual(names, ['Cerebellum', 'Left frontal lobe', 'Left hemisphere core', 'Right frontal lobe', 'Right hemisphere core']);
  for (const p of r.parts) assert.strictEqual(Core.openEdges(p.f), 0, p.name);
  for (const p of r.pieces) assert.ok(p.colours.length >= 1 && p.colours.length <= 4);
  assert.ok(r.magnets.length >= 4);
  assert.ok(r.magnets.every(m => m.kind === 'joint'));
});

test('unticked splits merge, and a small part is not split off', () => {
  const merged = Kit.build(model(), { voxel: 1, split: { halves: false, cerebellum: false, brainstem: false } });
  assert.deepStrictEqual(merged.pieces.map(p => p.name).sort(), ['Cerebrum core', 'Left frontal lobe', 'Right frontal lobe']);
  const tiny = Kit.build(model().concat(item([0, 0, 8], 6, 'pons', 'Pons')), { voxel: 1 });
  assert.ok(!tiny.pieces.some(p => p.name === 'Pons'));
  assert.ok(tiny.notes.some(n => /Pons is too small/.test(n)));
});

test('no piece uses more than the colour limit', () => {
  const paints = ['White matter', 'Deep grey matter', 'Limbic lobe and insula', 'Ventricles', 'Frontal lobe', 'Pons'];
  const items = paints.map((paint, i) => item([i * 9, 0, 20], 12, 'core', paint));
  const r = Kit.build(items, { voxel: 1, split: { halves: false } });
  assert.strictEqual(r.pieces.length, 1);
  assert.strictEqual(r.pieces[0].colours.length, 4);
});

test('structure names are sorted into kit units', () => {
  assert.strictEqual(Kit.classify('Pons', 'Brainstem').unit, 'pons');
  assert.strictEqual(Kit.classify('Medulla oblongata', 'Brainstem').unit, 'medulla');
  assert.strictEqual(Kit.classify('Cerebral peduncle', 'Brainstem').unit, 'midbrain');
  assert.strictEqual(Kit.classify('Corpus callosum', 'White matter and tracts').unit, 'core');
  assert.strictEqual(Kit.classify('White matter of cerebral hemisphere', 'White matter and tracts').unit, 'white');
});
