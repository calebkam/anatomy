const assert = require('assert'), fs = require('fs'), T = require('../threemf.js'), E = require('../engine.js');
(async () => {
  const ab = f => { const b = fs.readFileSync(__dirname + '/' + f); return b.buffer.slice(b.byteOffset, b.byteOffset + b.length); };
  let r = await T.parse(ab('simple.3mf')); assert.strictEqual(r.length, 1); let b = E.bounds(r[0].tris);
  assert(Math.abs(b[3] - b[0] - 10) < 1e-4, 'simple cube 10 mm');
  r = await T.parse(ab('bambu.3mf')); assert.strictEqual(r.length, 1); b = E.bounds(r[0].tris);
  assert.strictEqual(r[0].name, 'Test & Part'); assert(Math.abs(b[3] - b[0] - 20) < 1e-4, '20 mm cube from component file');
  await assert.rejects(() => T.parse(new ArrayBuffer(100)), /3MF/);
  const t = E.parseOBJ('v 0 0 0\nv 10 0 0\nv 0 10 0\nf 1 2 3\n'); assert.strictEqual(t.length, 9);
  console.log('preview tests passed');
})().catch(e => { console.error(e); process.exit(1); });
