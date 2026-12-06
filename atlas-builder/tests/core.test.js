// node --test tests/
const test = require('node:test'), assert = require('node:assert');
const fs = require('fs'), zlib = require('zlib'), path = require('path');
const root = path.join(__dirname, '..');
const Core = require(path.join(root, 'js/core.js'));
const { PRESETS, resolvePreset } = require(path.join(root, 'js/presets.js'));

const packs = JSON.parse(fs.readFileSync(path.join(root, 'data/packs.json')));
const load = id => JSON.parse(fs.readFileSync(path.join(root, 'data', id, 'pack.json')));
const chunks = new Map();
function mesh(pack, i) {
  const p = pack.parts[i], file = path.join(root, 'data', pack.id, pack.chunks[p.c].file);
  if (!chunks.has(file)) chunks.set(file, zlib.gunzipSync(fs.readFileSync(file)));
  const b = chunks.get(file);
  return Core.decodePart(p, b.buffer.slice(b.byteOffset, b.byteOffset + b.length));
}

test('every structure decodes with valid indices', () => {
  for (const { id } of packs) {
    const pack = load(id);
    pack.parts.forEach((p, i) => {
      const m = mesh(pack, i);
      assert.strictEqual(m.v.length, p.vc * 3);
      assert.ok(m.f.every(x => x < p.vc), `${id} ${p.name}`);
      assert.ok(pack.licences[p.lic]);
    });
  }
});

test('every preset matches something', () => {
  for (const { id } of packs) for (const preset of PRESETS[id] || [])
    assert.ok(resolvePreset(preset, load(id)).length, `${id} ${preset.name}`);
});

test('solid builder returns closed, manifold meshes', () => {
  for (const { id } of packs) {
    const pack = load(id);
    const heart = resolvePreset(PRESETS[id][0], pack)
      .map(i => { const m = mesh(pack, i); return { v: Core.toPrint(m.v, 0.5, [0, 0, 0]), f: m.f }; });
    const half = heart.length >> 1;
    const r = Core.solidify([{ key: 'a', meshes: heart.slice(0, half) }, { key: 'b', meshes: heart.slice(half) }],
      { voxel: 0.8, offset: 0.4 });
    assert.ok(r.meshes.length);
    for (const m of r.meshes) {
      assert.strictEqual(Core.openEdges(m.f), 0, `${id} ${m.key}`);
      assert.ok(Core.volume(m.v, m.f) > 0);
    }
  }
});

test('3MF carries colour the way Bambu Studio reads it', async () => {
  const tetra = () => ({ v: Float32Array.from([0,0,0, 10,0,0, 0,10,0, 0,0,10]), f: Uint32Array.from([0,2,1, 0,1,3, 0,3,2, 1,2,3]) });
  const red = '#aa0000', blue = '#0000aa';
  const file = await Core.threemf([
    Object.assign(tetra(), { name: 'a', colour: red, group: 'piece A' }),
    Object.assign(tetra(), { name: 'b', colour: blue, group: 'piece A' }),
    Object.assign(tetra(), { name: 'c', colour: red, group: 'piece B' })
  ], 'test', 'credit');
  const buf = Buffer.from(file.arrayBuffer ? await file.arrayBuffer() : file);
  const entries = {};
  for (let at = 0; buf.readUInt32LE(at) === 0x04034b50;) {
    const method = buf.readUInt16LE(at + 8), size = buf.readUInt32LE(at + 18), n = buf.readUInt16LE(at + 26), extra = buf.readUInt16LE(at + 28);
    const start = at + 30 + n + extra, data = buf.subarray(start, start + size);
    entries[buf.toString('utf8', at + 30, at + 30 + n)] = (method ? zlib.inflateRawSync(data) : data).toString();
    at = start + size;
  }
  const model = entries['3D/3dmodel.model'], config = entries['Metadata/model_settings.config'];
  assert.ok(model.includes('xmlns:m="http://schemas.microsoft.com/3dmanufacturing/material/2015/02"'));
  assert.deepStrictEqual([...model.matchAll(/<m:colorgroup id="(\d+)"><m:color color="(#\w+)"\/><\/m:colorgroup>/g)].map(x => x[1] + x[2]), ['1#AA0000FF', '2#0000AAFF']);
  assert.deepStrictEqual([...model.matchAll(/<object id="(\d+)"[^>]*? pid="(\d+)" pindex="0"/g)].map(x => x[1] + ':' + x[2]), ['3:1', '4:2', '5:1']);
  const ids = [...model.matchAll(/ id="(\d+)"/g)].map(x => x[1]);
  assert.strictEqual(new Set(ids).size, ids.length, 'resource ids are unique');
  assert.deepStrictEqual([...model.matchAll(/<item objectid="(\d+)"/g)].map(x => x[1]), ['6', '7']);
  assert.deepStrictEqual([...config.matchAll(/<part id="(\d+)"/g)].map(x => x[1]), ['3', '4', '5']);
});
