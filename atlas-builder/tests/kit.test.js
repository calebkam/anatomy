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

test('each organ recognises its own structures', () => {
  const O = require('../js/organs.js');
  const parts = (cat, ...names) => names.map(name => ({ cat, name }));
  assert.strictEqual(O.detect(parts('heart', 'Wall of left atrium', 'Wall of ventricle').concat(parts('artery', 'Ascending aorta'))), 'cardio');
  assert.strictEqual(O.detect(parts('lung', 'Upper lobe of right lung').concat(parts('airway', 'Trachea'))), 'respiratory');
  assert.strictEqual(O.detect(parts('kidney', 'Right kidney').concat(parts('urinary', 'Urinary bladder'))), 'renal');
  assert.strictEqual(O.detect(parts('brain', 'Pons')), 'brain');
  const c = O.organs.cardio, r = O.organs.respiratory, k = O.organs.renal;
  assert.strictEqual(c.classify({ cat: 'heart', name: 'Left cardiac atrium' }).unit, 'la');
  assert.strictEqual(c.classify({ cat: 'vein', name: 'Superior vena cava' }).unit, 'svc');
  assert.strictEqual(c.classify({ cat: 'artery', name: 'Circumflex branch of left coronary artery' }).unit, 'coronary');
  assert.strictEqual(c.classify({ cat: 'artery', name: 'Anterior descending branch of left pulmonary artery' }).unit, 'pulmonary');
  assert.strictEqual(r.classify({ cat: 'lung', name: 'Upper lobe of left lung' }).unit, 'lupper');
  assert.strictEqual(r.classify({ cat: 'lung', name: 'Middle lobe of lung' }).unit, 'rmid');
  assert.strictEqual(r.classify({ cat: 'lung', name: 'Right Medial Basal Bronchopulmonary Segment' }).unit, 'rlower');
  assert.strictEqual(r.classify({ cat: 'lung', name: 'Left Lateral Basal Bronchopulmonary Segment' }).unit, 'llower');
  assert.strictEqual(r.classify({ cat: 'lung', name: 'Inferior lingular bronchopulmonary segment' }).unit, 'lupper');
  assert.strictEqual(r.classify({ cat: 'lung', name: 'Right Lateral Bronchopulmonary Segment' }).unit, 'rmid');
  assert.strictEqual(r.classify({ cat: 'airway', name: 'Left main bronchus' }).unit, 'airway');
  assert.strictEqual(r.classify({ cat: 'airway', name: 'Right apical segmental bronchial tree' }).unit, 'bronchi');
  assert.strictEqual(k.classify({ cat: 'urinary', name: 'Minor calyx' }).paint, 'Renal pelvis');
  assert.strictEqual(k.classify({ cat: 'urinary', name: 'Right ureter' }).unit, 'ureter');
  assert.strictEqual(k.classify({ cat: 'urinary', name: 'Right ureteral orifice' }).unit, 'bladder');
});

test('kidneys come apart front and back, with magnets between the halves', () => {
  // two kidneys either side of the midline and a bladder below; the front of the body is -y
  const items = [
    item([-30, 0, 70], 16, 'kidney', 'Kidney'), item([30, 0, 70], 16, 'kidney', 'Kidney'), item([0, 0, 15], 14, 'bladder', 'Bladder')
  ];
  const r = Kit.build(items, { organ: 'renal', voxel: 1, anterior: [0, -1, 0] });
  assert.deepStrictEqual(r.pieces.map(p => p.name).sort(), ['Bladder and ureters', 'Left kidney, back half', 'Left kidney, front half', 'Right kidney, back half', 'Right kidney, front half']);
  for (const p of r.parts) assert.strictEqual(Core.openEdges(p.f), 0, p.name);
  assert.ok(r.magnets.some(m => m.joint.some(n => /front half/.test(n)) && m.joint.some(n => /back half/.test(n))));
  const whole = Kit.build(items, { organ: 'renal', voxel: 1, split: { kidneyhalves: false } });
  assert.deepStrictEqual(whole.pieces.map(p => p.name).sort(), ['Bladder and ureters', 'Left kidney', 'Right kidney']);
});

test('lobes switch off into whole lungs, and loose bits join the nearest piece', () => {
  const items = [
    item([-40, 0, 60], 20, 'rupper', 'Upper lobe'), item([-40, 0, 20], 20, 'rlower', 'Lower lobe'),
    item([40, 0, 60], 20, 'lupper', 'Upper lobe'), item([40, 0, 20], 20, 'llower', 'Lower lobe'),
    item([0, 0, 50], 9, 'airway', 'Trachea and main bronchi')
  ];
  const lobes = Kit.build(items, { organ: 'respiratory', voxel: 1 });
  assert.ok(['Left lower lobe', 'Left upper lobe', 'Right lower lobe', 'Right upper lobe'].every(n => lobes.pieces.some(p => p.name === n)));
  const whole = Kit.build(items, { organ: 'respiratory', voxel: 1, split: { lobes: false } });
  assert.deepStrictEqual(whole.pieces.map(p => p.name).sort(), ['Left lung', 'Right lung', 'Trachea and main bronchi']);
  // the lung keeps both lobe colours
  assert.strictEqual(whole.pieces.find(p => p.name === 'Right lung').colours.length, 2);
});

test('heart chambers, vessels and join-only structures', () => {
  const items = [
    item([0, 0, 40], 24, 'ventricle', 'Ventricular wall'), item([-20, 0, 70], 14, 'ra', 'Right atrium'), item([20, 0, 70], 14, 'la', 'Left atrium'),
    item([0, 0, 92], 10, 'arch', 'Aorta'), Object.assign(item([0, 0, 40], 5, 'valve', 'Valves'), { over: true }), item([300, 300, 300], 4, 'coronary', 'Coronary arteries')
  ];
  const r = Kit.build(items, { organ: 'cardio', voxel: 1 });
  assert.deepStrictEqual(r.pieces.map(p => p.name).sort(), ['Aortic arch and ascending aorta', 'Left atrium', 'Right atrium', 'Ventricles']);
  // the leaflets are coloured inside the ventricle piece; a coronary branch touching nothing is dropped
  assert.ok(r.parts.some(p => p.name === 'Valves'));
  assert.ok(!r.parts.some(p => p.name === 'Coronary arteries'));
  const merged = Kit.build(items, { organ: 'cardio', voxel: 1, split: { vessels: false, atria: false } });
  assert.deepStrictEqual(merged.pieces.map(p => p.name), ['Ventricles']);
});

test('heart: right heart and left heart as two pieces', () => {
  const items = [
    item([0, 0, 40], 24, 'ventricle', 'Ventricular wall'), item([-20, 0, 70], 14, 'ra', 'Right atrium'), item([20, 0, 70], 14, 'la', 'Left atrium'),
    item([0, 0, 96], 10, 'arch', 'Aorta')
  ];
  const r = Kit.build(items, { organ: 'cardio', voxel: 1, split: { sides: true } });
  const names = r.pieces.map(p => p.name).sort();
  assert.deepStrictEqual(names, ['Aortic arch and ascending aorta', 'Left heart (atrium and ventricle)', 'Right heart (atrium and ventricle)']);
  const right = r.pieces.find(p => p.name.startsWith('Right heart')), left = r.pieces.find(p => p.name.startsWith('Left heart'));
  // the ventricles are shared between them, so each side is bigger than its atrium alone
  assert.ok(right.ml > 4 / 3 * Math.PI * 14 ** 3 / 1000 * 1.5 && left.ml > 4 / 3 * Math.PI * 14 ** 3 / 1000 * 1.5);
  assert.ok(r.magnets.some(m => m.joint.some(j => j.startsWith('Right heart')) && m.joint.some(j => j.startsWith('Left heart'))));
});

test('pathology: five conditions per organ system, each builds a closed lesion', () => {
  const Pathology = require('../js/pathology.js');
  for (const key of ['brain', 'cardio', 'respiratory', 'renal']) {
    assert.strictEqual(Pathology.catalogue[key].length, 5, key);
    for (const d of Pathology.catalogue[key]) assert.ok(Pathology.PAINTS[d.paint], d.id);
  }
  // a kidney stand-in with a pelvis, and a tumour that comes off
  const kid = (c) => Object.assign(sphere(c, 24), { unit: 'kidney', paint: 'Kidney', name: 'Kidney' });
  const hosts = [kid([-40, 0, 40]), kid([40, 0, 40])];
  const frame = { left: [1, 0, 0], ant: [0, -1, 0], sup: [0, 0, 1] };
  const g = Pathology.generate([{ organ: 'renal', id: 'rcc', removable: true, size: 30 }, { organ: 'renal', id: 'cyst' }], hosts, frame, 1);
  assert.ok(g.items.length >= 2 && g.notes.length === 0);
  for (const it of g.items) assert.strictEqual(Core.openEdges(it.f), 0);
  assert.ok(Object.keys(g.extraUnits).length === 1);
  const r = Kit.build(hosts.concat(g.items), { organ: 'renal', voxel: 1, extraUnits: g.extraUnits });
  // the removable tumour is its own piece in its own colour; the cyst is a colour inside the kidney
  assert.ok(r.pieces.some(p => p.name === 'Renal cell carcinoma'));
  assert.ok(r.parts.some(p => p.name === 'Malignant tumour'));
  assert.ok(r.parts.some(p => p.name === 'Cyst / bulla'));
  assert.ok(r.magnets.some(m => m.joint.includes('Renal cell carcinoma')));
  // the size is real life, so it follows the print scale
  const small = Pathology.generate([{ organ: 'renal', id: 'cyst', size: 30 }], hosts, frame, 0.5).items[0];
  const big = Pathology.generate([{ organ: 'renal', id: 'cyst', size: 30 }], hosts, frame, 1).items[0];
  assert.ok(Core.bounds([big.v]).size[0] > Core.bounds([small.v]).size[0] * 1.5);
  // nothing to sit on: a note, not a crash
  assert.ok(Pathology.generate([{ organ: 'renal', id: 'bladderca' }], hosts, frame, 1).notes[0].includes('nothing to put it on'));
});
