// Cuts and magnet pockets on a built solid. node --test tests/*.test.js
const test = require('node:test'), assert = require('node:assert');
const fs = require('fs'), os = require('os'), path = require('path'), url = require('url');
const root = path.join(__dirname, '..');
const Core = require(path.join(root, 'js/core.js'));
const Cuts = require(path.join(root, 'js/cuts.js'));

async function kernel() {
  // the vendored build is an ES module; copy it so Node treats it as one
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'manifold-'));
  fs.copyFileSync(path.join(root, 'vendor/manifold.js'), path.join(dir, 'manifold.mjs'));
  fs.copyFileSync(path.join(root, 'vendor/manifold.wasm'), path.join(dir, 'manifold.wasm'));
  const wasm = await (await import(url.pathToFileURL(path.join(dir, 'manifold.mjs')))).default();
  wasm.setup();
  return Cuts.create(wasm);
}
function box(sx, sy, sz) {
  const v = [];
  for (const z of [0, sz]) for (const y of [-sy / 2, sy / 2]) for (const x of [-sx / 2, sx / 2]) v.push(x, y, z);
  const f = [0,2,1, 1,2,3, 4,5,6, 5,7,6, 0,1,4, 1,5,4, 2,6,3, 3,6,7, 0,4,2, 2,4,6, 1,3,5, 3,7,5];
  return { v: Float32Array.from(v), f: Uint32Array.from(f) };
}
const closed = p => p.parts.forEach(q => assert.strictEqual(Core.openEdges(q.f), 0));
const spec = { shape: 'round', dia: 6, w: 10, l: 5, depth: 2, clear: 0.2, turn: 0 };

test('a cut splits the volume and a pocket removes the right amount from both sides', async () => {
  const k = await kernel();
  k.load([box(30, 30, 30)]);
  const cuts = [{ n: [0, 0, 1], d: 10 }];
  const plain = k.compute({ cuts, magnets: [], wall: 1.2 });
  assert.deepStrictEqual(plain.pieces.map(p => +p.ml.toFixed(3)).sort((a, b) => a - b), [9, 18]);
  plain.pieces.forEach(closed);
  for (const shape of ['round', 'block']) {
    const mag = Object.assign({}, spec, { shape, kind: 'cut', cut: 0, p: [0, 0, 10], n: [0, 0, 1], turn: 30 });
    const r = k.compute({ cuts, magnets: [mag], wall: 1.2 });
    assert.deepStrictEqual(r.warnings, ['']);
    r.pieces.forEach(closed);
    const hole = (shape === 'round' ? Math.PI * 3.1 ** 2 : 10.2 * 5.2) * 2.2 / 1000;
    r.pieces.forEach((p, i) => assert.ok(Math.abs(plain.pieces[i].ml - p.ml - hole) < hole * 0.01, `${shape} ${plain.pieces[i].ml - p.ml}`));
    // the piece above the cut lies on its cut face
    assert.deepStrictEqual(r.pieces.find(p => p.key === '+').flat.map(Math.round).map(x => x + 0), [0, 0, -1]);
  }
});

test('surface pockets, thin walls, oblique cuts and several cuts', async () => {
  const k = await kernel();
  k.load([box(30, 30, 30)]);
  const surface = Object.assign({}, spec, { kind: 'surface', p: [15, 0, 15], n: [1, 0, 0] });
  const r = k.compute({ cuts: [], magnets: [surface], wall: 1.2 });
  assert.deepStrictEqual(r.warnings, ['']);
  assert.ok(Math.abs(27 - r.pieces[0].ml - Math.PI * 3.1 ** 2 * 2.2 / 1000) < 0.001);
  const edge = Object.assign({}, surface, { p: [15, 13, 15] });
  assert.ok(k.compute({ cuts: [], magnets: [edge], wall: 1.2 }).warnings[0]);
  assert.ok(k.compute({ cuts: [], magnets: [surface, Object.assign({}, surface)], wall: 1.2 }).warnings[1]);
  const n = [1, 1, 1].map(x => x / Math.sqrt(3));
  const cuts = [{ n, d: n[2] * 15 }, { n: [1, 0, 0], d: 0 }];
  const four = k.compute({ cuts, magnets: [], wall: 1.2 });
  assert.strictEqual(four.pieces.length, 4);
  assert.ok(Math.abs(four.pieces.reduce((s, p) => s + p.ml, 0) - 27) < 0.001);
  four.pieces.forEach(closed);
});

test('automatic placement stays on the cut face with the minimum wall', async () => {
  const k = await kernel();
  k.load([box(40, 30, 30)]);
  for (const n of [[0, 0, 1], [1, 0, 0], [0, -1, 0], [0.6, 0, 0.8]]) {
    const d = n[2] * 15, cuts = [{ n, d }];
    for (const count of [1, 2, 4]) {
      const found = k.auto({ cuts, spec, count, wall: 1.2 });
      assert.strictEqual(found.length, count, `${n} x${count}`);
      found.forEach(m => assert.ok(Math.abs(m.p[0] * n[0] + m.p[1] * n[1] + m.p[2] * n[2] - d) < 1e-6));
      assert.ok(k.compute({ cuts, magnets: found, wall: 1.2 }).warnings.every(w => !w));
    }
  }
  assert.strictEqual(k.auto({ cuts: [{ n: [0, 0, 1], d: 15 }], spec: Object.assign({}, spec, { dia: 40 }), count: 2, wall: 1.2 }).length, 0);
});

test('a series of parallel cuts makes one more slice than there are cuts, each the right thickness', async () => {
  const k = await kernel();
  k.load([box(30, 30, 30)]);
  const cuts = [5, 10, 15, 20, 25].map(d => ({ n: [0, 0, 1], d, series: 1, thick: 5 }));
  const r = k.compute({ cuts, magnets: [], wall: 1.2 });
  assert.strictEqual(r.pieces.length, 6);
  r.pieces.forEach(closed);
  r.pieces.forEach(p => assert.ok(Math.abs(p.ml - 4.5) < 0.01, String(p.ml)));
  // slice number = how many planes lie below it, which is the count of '+' in its key
  assert.deepStrictEqual(r.pieces.map(p => [...p.key].filter(c => c === '+').length).sort(), [0, 1, 2, 3, 4, 5]);
});

test('automatic pockets reach every cut of a series, not just the first ones', async () => {
  const k = await kernel();
  k.load([box(60, 60, 60)]);
  const cuts = [10, 20, 30, 40, 50].map(d => ({ n: [0, 0, 1], d, series: 1, thick: 10 }));
  const spec = { shape: 'round', dia: 6, w: 10, l: 5, depth: 2, clear: 0.2, turn: 0 };
  // the limit applies to each cut face on its own
  const found = k.auto({ cuts, spec, count: 2, wall: 1.2, max: 2 });
  const per = cuts.map((c, i) => found.filter(m => m.cut === i).length);
  assert.ok(per.every(n => n >= 1), JSON.stringify(per));
  assert.ok(per.every(n => n <= 2), JSON.stringify(per));
});

/* loose bits */
function cube(x, s) { // closed cube of side s at x, as {v, f}
  const v = [], f = [];
  for (const z of [0, s]) for (const y of [0, s]) for (const xx of [0, s]) v.push(x + xx, y, z);
  [[0,2,1],[1,2,3],[4,5,6],[5,7,6],[0,1,4],[1,5,4],[2,6,3],[3,6,7],[0,4,2],[2,4,6],[1,3,5],[3,7,5]].forEach(t => f.push(...t));
  return { v: new Float32Array(v), f: new Uint32Array(f) };
}
test('trim deletes lumps that are small next to the largest and keeps the rest', () => {
  const Cuts = require('../js/cuts.js');
  const parts = [Object.assign({ i: 1 }, cube(0, 20)), Object.assign({ i: 2 }, cube(100, 6)), Object.assign({ i: 3 }, cube(200, 18))];
  assert.strictEqual(Cuts.lumps(parts), 3);
  const r = Cuts.trim(parts, 0.2);
  assert.strictEqual(r.dropped, 1);
  assert.deepStrictEqual(r.parts.map(p => p.i), [1, 3]);
  assert(Math.abs(r.volume - 216) < 1e-3);
  assert.strictEqual(Cuts.lumps(r.parts), 2);
  assert.strictEqual(Cuts.trim(parts, 0).dropped, 0);
  assert.strictEqual(Cuts.trim([parts[0]], 0.9).dropped, 0, 'the only lump is never deleted');
});

test('engraved labels are cut into the cut faces, open to outside, and skipped when the part is too small', async () => {
  const k = await kernel();
  k.load([box(60, 60, 40), box(4, 4, 40)]);
  const cuts = [{ n: [0, 0, 1], d: 20 }];
  const plain = k.compute({ cuts, magnets: [], wall: 1.2 });
  const labels = [{ name: 'Heart muscle', num: 1 }, { name: 'Tiny', num: 2 }];
  const r = k.compute({ cuts, magnets: [], wall: 1.2, engrave: { h: 4, labels } });
  assert.strictEqual(r.pieces.length, 2);
  r.pieces.forEach(closed);
  plain.pieces.forEach((p, i) => {
    const lost = p.ml - r.pieces[i].ml;
    assert.ok(lost > 0.02 && lost < 0.4, `each face loses a little: ${lost} mL`);
  });
  // the small part (4 x 4 mm) is below the size limit: its volume is untouched
  const vol = (piece, idx) => piece.parts.filter(q => q.i === idx).reduce((s, q) => s + Math.abs(Core.volume(q.v, q.f)), 0);
  r.pieces.forEach((p, i) => assert.ok(Math.abs(vol(p, 1) - vol(plain.pieces[i], 1)) < 1e-3));
  // engraving sinks 0.6 mm: nothing of the big part is cut deeper than that below the face
  const top = r.pieces.find(p => p.key === '+'), bottom = r.pieces.find(p => p.key === '-');
  const zs = piece => piece.parts.filter(q => q.i === 0).flatMap(q => Array.from({ length: q.v.length / 3 }, (_, n) => q.v[n * 3 + 2]));
  assert.ok(Math.min(...zs(top)) > 19.99 && Math.max(...zs(bottom)) < 20.01, 'faces stay at the plane');
  // a name that is too long falls back to the number
  const long = k.compute({ cuts, magnets: [], wall: 1.2, engrave: { h: 4, labels: [{ name: 'A very long structure name indeed', num: 7 }, null] } });
  assert.ok(plain.pieces[0].ml - long.pieces[0].ml > 0.002 && plain.pieces[0].ml - long.pieces[0].ml < 0.02, "falls back to the short number");
});
test('the stroke font covers capitals, digits and cleans other characters', () => {
  const Cuts = require('../js/cuts.js');
  assert.strictEqual(Cuts.clean('Left ventricle (LV) #2'), 'LEFT VENTRICLE LV 2');
  for (const ch of 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789-./') assert.ok(Cuts.GLYPHS[ch], ch);
});
