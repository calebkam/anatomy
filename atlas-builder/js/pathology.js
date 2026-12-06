/* Common pathologies for the take-apart kits: tumours, infarcts, cysts, clots and so on.
   Each is a closed lesion mesh built in print space and placed on the organ's own surface, then built into the kit
   as an extra colour (or as a separate piece that comes off). No DOM: runs on the page and in Node.
   The five chosen for each organ system are those most often shown in teaching of that system. */
(function (root) {
  'use strict';
  const Core = root.Core || (typeof require !== 'undefined' ? require('./core.js') : null);

  /* ---------------- small vector helpers ---------------- */
  const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
  const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
  const mul = (a, k) => [a[0] * k, a[1] * k, a[2] * k];
  const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const len = a => Math.hypot(a[0], a[1], a[2]);
  const unit = a => { const l = len(a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
  /* two unit vectors square to n */
  function basis(n) {
    n = unit(n);
    const t = Math.abs(n[2]) < 0.9 ? [0, 0, 1] : [1, 0, 0], u = unit(cross(t, n));
    return [u, cross(n, u), n];
  }
  function rng(seed) {
    let s = (seed >>> 0) || 1;
    return () => { s = (s + 0x6D2B79F5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  }

  /* ---------------- shapes ---------------- */
  let ico = null;
  function icosphere(level) {
    if (ico && ico.level === level) return ico;
    const t = (1 + Math.sqrt(5)) / 2;
    let v = [[-1, t, 0], [1, t, 0], [-1, -t, 0], [1, -t, 0], [0, -1, t], [0, 1, t], [0, -1, -t], [0, 1, -t], [t, 0, -1], [t, 0, 1], [-t, 0, -1], [-t, 0, 1]].map(unit);
    let f = [[0, 11, 5], [0, 5, 1], [0, 1, 7], [0, 7, 10], [0, 10, 11], [1, 5, 9], [5, 11, 4], [11, 10, 2], [10, 7, 6], [7, 1, 8], [3, 9, 4], [3, 4, 2], [3, 2, 6], [3, 6, 8], [3, 8, 9], [4, 9, 5], [2, 4, 11], [6, 2, 10], [8, 6, 7], [9, 8, 1]];
    for (let k = 0; k < level; k++) {
      const cache = new Map(), g = [];
      const mid = (a, b) => {
        const key = a < b ? a * 100000 + b : b * 100000 + a;
        if (!cache.has(key)) { v.push(unit(mul(add(v[a], v[b]), 0.5))); cache.set(key, v.length - 1); }
        return cache.get(key);
      };
      for (const [a, b, c] of f) { const ab = mid(a, b), bc = mid(b, c), ca = mid(c, a); g.push([a, ab, ca], [b, bc, ab], [c, ca, bc], [ab, bc, ca]); }
      f = g;
    }
    return (ico = { level, v, f });
  }
  /* A lumpy ellipsoid. radii are along the three axes of `axes`; `lumps` 0 is smooth, 0.3 is very irregular. */
  function blob(centre, radii, axes, lumps, seed) {
    const g = icosphere(3), rand = rng(seed || 1), waves = [];
    for (let k = 0; k < 7; k++) waves.push({ d: unit([rand() - 0.5, rand() - 0.5, rand() - 0.5]), f: 1.5 + rand() * 3, p: rand() * 6.28, a: rand() });
    const norm = waves.reduce((s, w) => s + w.a, 0) || 1;
    const v = new Float32Array(g.v.length * 3);
    g.v.forEach((d, i) => {
      let r = 1;
      if (lumps) r += lumps * waves.reduce((s, w) => s + w.a * Math.sin(dot(w.d, d) * w.f * 2 + w.p), 0) / norm * 1.6;
      r = Math.max(0.35, r);
      const p = add(centre, add(add(mul(axes[0], d[0] * radii[0] * r), mul(axes[1], d[1] * radii[1] * r)), mul(axes[2], d[2] * radii[2] * r)));
      v[i * 3] = p[0]; v[i * 3 + 1] = p[1]; v[i * 3 + 2] = p[2];
    });
    return { v, f: Uint32Array.from(g.f.flat()) };
  }
  /* A closed tube along a straight axis from `a` to `b`; radius(t) for t in 0..1 (a radius of 0 closes the end to a point). */
  function loft(a, b, radius, ring, steps) {
    ring = ring || 28; steps = steps || 26;
    const ax = unit(sub(b, a)), [u, w] = basis(ax), v = [], f = [], rows = [];
    for (let s = 0; s <= steps; s++) {
      const t = s / steps, r = Math.max(0, radius(t)), c = add(a, mul(sub(b, a), t));
      if (r < 1e-6) { v.push(...c); rows.push(-(v.length / 3)); continue; }
      const start = v.length / 3;
      for (let k = 0; k < ring; k++) { const q = 2 * Math.PI * k / ring; v.push(...add(c, add(mul(u, Math.cos(q) * r), mul(w, Math.sin(q) * r)))); }
      rows.push(start);
    }
    // a negative entry is a single point (pole)
    const idx = (row, k) => row < 0 ? -row - 1 : row + (k % ring);
    for (let s = 0; s < steps; s++) {
      const p = rows[s], q = rows[s + 1];
      for (let k = 0; k < ring; k++) {
        if (p < 0 && q < 0) continue;
        if (p < 0) f.push(idx(p, 0), idx(q, k + 1), idx(q, k));
        else if (q < 0) f.push(idx(p, k), idx(p, k + 1), idx(q, 0));
        else f.push(idx(p, k), idx(p, k + 1), idx(q, k + 1), idx(p, k), idx(q, k + 1), idx(q, k));
      }
    }
    // flat caps where the end has a radius
    const cap = (row, flip) => {
      if (row < 0) return;
      const c = v.length / 3, p = sub([v[row * 3], v[row * 3 + 1], v[row * 3 + 2]], [0, 0, 0]);
      let mid = [0, 0, 0]; for (let k = 0; k < ring; k++) mid = add(mid, [v[(row + k) * 3], v[(row + k) * 3 + 1], v[(row + k) * 3 + 2]]);
      v.push(...mul(mid, 1 / ring));
      for (let k = 0; k < ring; k++) flip ? f.push(c, row + k, row + (k + 1) % ring) : f.push(c, row + (k + 1) % ring, row + k);
      void p;
    };
    cap(rows[0], false); cap(rows[steps], true);
    const mesh = { v: Float32Array.from(v), f: Uint32Array.from(f) };
    return orient(mesh);
  }
  /* make triangles face outwards (flip all if the volume is negative) */
  function orient(m) {
    let vol = 0;
    for (let i = 0; i < m.f.length; i += 3) {
      const a = m.f[i] * 3, b = m.f[i + 1] * 3, c = m.f[i + 2] * 3;
      vol += (m.v[a] * (m.v[b + 1] * m.v[c + 2] - m.v[b + 2] * m.v[c + 1]) - m.v[a + 1] * (m.v[b] * m.v[c + 2] - m.v[b + 2] * m.v[c]) + m.v[a + 2] * (m.v[b] * m.v[c + 1] - m.v[b + 1] * m.v[c])) / 6;
    }
    if (vol < 0) for (let i = 0; i < m.f.length; i += 3) { const t = m.f[i + 1]; m.f[i + 1] = m.f[i + 2]; m.f[i + 2] = t; }
    return m;
  }

  /* ---------------- finding places on the host ---------------- */
  /* first hit of a ray on the triangles of the given hosts; returns {t, p, n, host} */
  function raycast(hosts, o, d) {
    let best = null;
    for (const h of hosts) {
      const v = h.v, f = h.f;
      for (let i = 0; i < f.length; i += 3) {
        const a = f[i] * 3, b = f[i + 1] * 3, c = f[i + 2] * 3;
        const e1 = [v[b] - v[a], v[b + 1] - v[a + 1], v[b + 2] - v[a + 2]], e2 = [v[c] - v[a], v[c + 1] - v[a + 1], v[c + 2] - v[a + 2]];
        const pv = cross(d, e2), det = dot(e1, pv);
        if (Math.abs(det) < 1e-12) continue;
        const tv = [o[0] - v[a], o[1] - v[a + 1], o[2] - v[a + 2]], uu = dot(tv, pv) / det;
        if (uu < 0 || uu > 1) continue;
        const qv = cross(tv, e1), vv = dot(d, qv) / det;
        if (vv < 0 || uu + vv > 1) continue;
        const t = dot(e2, qv) / det;
        if (t > 0 && (!best || t < best.t)) best = { t, p: add(o, mul(d, t)), n: unit(cross(e1, e2)), host: h };
      }
    }
    if (best && dot(best.n, d) > 0) best.n = mul(best.n, -1);   // face the ray
    return best;
  }
  const centroid = h => { let x = 0, y = 0, z = 0, n = h.v.length / 3; for (let i = 0; i < h.v.length; i += 3) { x += h.v[i]; y += h.v[i + 1]; z += h.v[i + 2]; } return [x / n, y / n, z / n]; };
  function box(hosts) {
    const b = Core.bounds(hosts.map(h => h.v));
    return { lo: b.lo, hi: b.hi, c: b.lo.map((x, a) => (x + b.hi[a]) / 2), size: b.size };
  }
  /* local direction and thickness of a vessel near p: the long axis of the nearby surface points */
  function localAxis(hosts, p, reach) {
    const pts = [];
    for (const h of hosts) for (let i = 0; i < h.v.length; i += 3) {
      const q = [h.v[i], h.v[i + 1], h.v[i + 2]];
      if (len(sub(q, p)) < reach) pts.push(q);
    }
    if (pts.length < 12) return null;
    let m = [0, 0, 0]; pts.forEach(q => { m = add(m, q); }); m = mul(m, 1 / pts.length);
    const C = [[0, 0, 0], [0, 0, 0], [0, 0, 0]];
    for (const q of pts) { const d = sub(q, m); for (let a = 0; a < 3; a++) for (let b = 0; b < 3; b++) C[a][b] += d[a] * d[b]; }
    let a = unit([1, 0.7, 0.3]);
    for (let k = 0; k < 40; k++) a = unit([0, 1, 2].map(r => dot(C[r], a)));
    let r2 = 0; for (const q of pts) { const d = sub(q, m), along = dot(d, a); r2 += dot(d, d) - along * along; }
    return { axis: a, centre: m, radius: Math.sqrt(r2 / pts.length) * 1.1 };
  }
  /* random points on the surface of the hosts, weighted by area; each with an outward normal */
  function scatter(hosts, count, rand, around, within) {
    const tris = []; let total = 0;
    for (const h of hosts) for (let i = 0; i < h.f.length; i += 3) {
      const a = h.f[i] * 3, b = h.f[i + 1] * 3, c = h.f[i + 2] * 3;
      const A = [h.v[a], h.v[a + 1], h.v[a + 2]], B = [h.v[b], h.v[b + 1], h.v[b + 2]], Cc = [h.v[c], h.v[c + 1], h.v[c + 2]];
      if (around && len(sub(A, around)) > within) continue;
      const nrm = cross(sub(B, A), sub(Cc, A)), area = len(nrm) / 2;
      if (area <= 0) continue;
      total += area; tris.push({ A, B, C: Cc, n: unit(nrm), cum: total, host: h });
    }
    const out = [];
    if (!tris.length) return out;
    const hc = box(hosts).c;
    for (let k = 0; k < count * 40 && out.length < count; k++) {
      const x = rand() * total; let lo = 0, hi = tris.length - 1;
      while (lo < hi) { const m = (lo + hi) >> 1; if (tris[m].cum < x) lo = m + 1; else hi = m; }
      const t = tris[lo]; let r1 = rand(), r2 = rand(); if (r1 + r2 > 1) { r1 = 1 - r1; r2 = 1 - r2; }
      const p = add(t.A, add(mul(sub(t.B, t.A), r1), mul(sub(t.C, t.A), r2)));
      const n = dot(t.n, sub(p, hc)) < 0 ? mul(t.n, -1) : t.n;
      out.push({ p, n, host: t.host });
    }
    return out;
  }

  /* ---------------- catalogue ---------------- */
  /* where: units the lesion belongs to, side R/L (null for midline or either), dir: lateral, anterior, superior
     (lateral is towards the named side), how: what to build there. Sizes are in millimetres on the real body. */
  const PAINTS = {
    'Malignant tumour': '#e6d93b', 'Benign tumour': '#f08a3c', 'Infarct': '#c8b27a', 'Haemorrhage / clot': '#6e0f14',
    'Thrombus / embolus': '#7a1520', 'Atheroma / plaque': '#f2cc5a', 'Aneurysm': '#b8742a', 'Calcification': '#fffdf0',
    'Consolidation': '#c2785a', 'Caseous lesion': '#ede3b8', 'Cyst / bulla': '#8fd3e8', 'Calculus': '#f4f1e8'
  };
  const C = {
    brain: [
      { id: 'gbm', name: 'Glioblastoma', note: 'Irregular infiltrating mass in the cerebral white matter; the commonest malignant primary brain tumour.', paint: 'Malignant tumour', units: ['frontal', 'temporal', 'parietal', 'white', 'core'], side: 'L', dir: [0.7, 0.4, 0.4], how: 'inside', size: [40, 15, 70], lumps: 0.22, depth: 0.55, removable: false },
      { id: 'meningioma', name: 'Meningioma', note: 'Rounded dural-based mass pressing on the brain surface; the commonest benign brain tumour.', paint: 'Benign tumour', units: ['frontal', 'parietal'], side: 'R', dir: [0.3, 0.3, 1], how: 'surface', size: [35, 15, 60], lumps: 0.06, flat: 0.6, removable: true },
      { id: 'brainmets', name: 'Brain metastases', note: 'Several rounded deposits near the grey-white junction, usually from lung, breast or melanoma.', paint: 'Malignant tumour', units: ['frontal', 'parietal', 'temporal', 'occipital', 'cerebellum'], side: null, dir: [0.5, 0, 0.4], how: 'multi', count: 5, size: [14, 6, 25], lumps: 0.05, depth: 0.35, removable: false },
      { id: 'stroke', name: 'Ischaemic stroke (MCA territory)', note: 'Wedge of infarcted cortex and white matter beneath the lateral surface.', paint: 'Infarct', units: ['temporal', 'parietal', 'frontal'], side: 'L', dir: [1, 0, 0.1], how: 'wedge', size: [55, 25, 90], depth: 0.9, removable: false },
      { id: 'sdh', name: 'Subdural haematoma', note: 'Crescent of blood spread over the surface of one hemisphere.', paint: 'Haemorrhage / clot', units: ['frontal', 'parietal', 'temporal'], side: 'R', dir: [1, 0, 0.35], how: 'crescent', size: [90, 50, 130], removable: true }
    ],
    cardio: [
      { id: 'mi', name: 'Myocardial infarction', note: 'Wedge of dead muscle in the left ventricular wall after a coronary artery blocks.', paint: 'Infarct', units: ['ventricle', 'lv'], side: null, dir: [0.8, 0.6, -0.1], how: 'wedge', size: [40, 20, 70], depth: 0.8, removable: false },
      { id: 'plaque', name: 'Coronary atherosclerosis', note: 'Plaque building up on a coronary artery wall, narrowing the vessel.', paint: 'Atheroma / plaque', units: ['coronary'], side: null, dir: [0.3, 0.7, 0.4], how: 'vessel-bump', size: [7, 4, 14], removable: false },
      { id: 'aaa', name: 'Thoracic aortic aneurysm', note: 'Fusiform widening of the ascending aorta.', paint: 'Aneurysm', units: ['arch'], side: null, dir: [0, 0.2, 0.2], how: 'sleeve', size: [55, 38, 90], removable: false },
      { id: 'pe', name: 'Pulmonary embolism', note: 'Clot lodged in the pulmonary trunk and arteries, often saddling the bifurcation.', paint: 'Thrombus / embolus', units: ['pulmonary'], side: null, dir: [0, 0.3, 0.2], how: 'clot', size: [45, 20, 90], removable: false },
      { id: 'avs', name: 'Aortic valve calcification', note: 'Calcific nodules on the aortic valve cusps, causing aortic stenosis.', paint: 'Calcification', units: ['valve'], nameRe: /aortic/i, side: null, dir: [0, 0, 0], how: 'valve', size: [5, 3, 9], removable: false }
    ],
    respiratory: [
      { id: 'lungca', name: 'Lung carcinoma', note: 'Lobulated mass, here in the right upper lobe; the commonest cause of cancer death.', paint: 'Malignant tumour', units: ['rupper', 'rlung', 'lupper', 'llower', 'rlower'], side: 'R', dir: [0.6, 0.2, 0.5], how: 'inside', size: [35, 10, 70], lumps: 0.2, depth: 0.45, removable: false },
      { id: 'pneumonia', name: 'Lobar pneumonia', note: 'Consolidation filling one lobe, here the right lower lobe.', paint: 'Consolidation', units: ['rlower', 'rlung', 'llower'], side: 'R', dir: [0.7, -0.5, -0.1], how: 'wedge', size: [90, 40, 150], depth: 0.9, removable: false },
      { id: 'tb', name: 'Pulmonary tuberculosis', note: 'Caseating apical lesion with small satellite foci.', paint: 'Caseous lesion', units: ['rupper', 'rlung', 'lupper'], side: 'R', dir: [0.2, -0.2, 1], how: 'inside', size: [30, 12, 55], lumps: 0.18, depth: 0.4, satellites: 2, removable: false },
      { id: 'bullae', name: 'Emphysematous bullae', note: 'Thin-walled air spaces bulging from the lung surface, mostly at the apex.', paint: 'Cyst / bulla', units: ['rupper', 'rlung', 'lupper'], side: 'R', dir: [0.3, 0.3, 1], how: 'multi-surface', count: 3, size: [28, 10, 55], removable: true },
      { id: 'lungmets', name: 'Pulmonary metastases', note: 'Multiple rounded nodules scattered through both lungs.', paint: 'Malignant tumour', units: ['rupper', 'rmid', 'rlower', 'lupper', 'llower', 'rlung', 'llung'], side: null, dir: [0.5, 0, 0], how: 'multi', count: 7, size: [12, 5, 22], lumps: 0.05, depth: 0.4, removable: false }
    ],
    renal: [
      { id: 'rcc', name: 'Renal cell carcinoma', note: 'Solid exophytic mass arising from the renal cortex, usually at a pole.', paint: 'Malignant tumour', units: ['kidney'], side: 'R', dir: [0.3, 0, 0.9], how: 'surface', size: [45, 20, 90], lumps: 0.14, flat: 1, removable: true },
      { id: 'cyst', name: 'Simple renal cyst', note: 'Smooth fluid-filled cyst bulging from the cortex; very common and usually benign.', paint: 'Cyst / bulla', units: ['kidney'], side: 'L', dir: [1, 0.1, 0.2], how: 'surface', size: [35, 15, 70], lumps: 0, flat: 1, removable: true },
      { id: 'stone', name: 'Staghorn calculus', note: 'Branching stone filling the renal pelvis and calyces.', paint: 'Calculus', units: ['kidney'], side: 'R', dir: [0, 0, 0], how: 'staghorn', size: [45, 20, 70], removable: false },
      { id: 'pkd', name: 'Polycystic kidney disease', note: 'Many cysts of different sizes replacing normal kidney tissue.', paint: 'Cyst / bulla', units: ['kidney'], side: null, dir: [0.4, 0, 0], how: 'multi-surface', count: 12, size: [24, 8, 40], removable: false },
      { id: 'bladderca', name: 'Bladder carcinoma', note: 'Papillary urothelial tumour growing from the bladder wall.', paint: 'Malignant tumour', units: ['bladder'], side: null, dir: [0.6, 0.3, 0.6], how: 'surface', size: [30, 10, 50], lumps: 0.3, flat: 1, removable: true }
    ]
  };

  /* ---------------- building one lesion ---------------- */
  /* scale: print size over real size. frame: {left, ant, sup} unit vectors in print space.
     Returns {items, note} where each item is {v, f, unit, paint, over:true, name, piece?}. */
  function build(entry, hostsAll, frame, scale, label) {
    const def = (C[entry.organ] || []).find(d => d.id === entry.id);
    if (!def) return { items: [], note: 'Unknown pathology.' };
    const size = Math.min(def.size[2], Math.max(def.size[1], entry.size || def.size[0])) * scale;
    const side = entry.side || def.side;
    const all = box(hostsAll), mid = all.c;
    let hosts = hostsAll.filter(h => def.units.includes(h.unit) && (!def.nameRe || def.nameRe.test(h.name || '')));
    if (!hosts.length) hosts = hostsAll.filter(h => def.units.includes(h.unit));
    if (!hosts.length) return { items: [], note: `${def.name}: nothing to put it on in this selection (needs ${def.units.join(', ')}).` };
    // paired structures: keep the side asked for, when both sides are present
    if (side) {
      const sgn = side === 'L' ? 1 : -1;
      const mine = hosts.filter(h => sgn * dot(sub(centroid(h), mid), frame.left) > 0);
      if (mine.length) hosts = mine;
    }
    const hb = box(hosts), rand = rng(entry.seed || 7);
    const sgn = side === 'L' ? 1 : side === 'R' ? -1 : 0;
    const dvec = unit(add(add(mul(frame.left, (def.dir[0]) * (side ? sgn : 1)), mul(frame.ant, def.dir[1])), mul(frame.sup, def.dir[2] || 0.0001)));
    const reach = len(hb.size) + 50;
    const lesions = [];
    const push = (mesh, host, extra) => lesions.push(Object.assign({ v: mesh.v, f: mesh.f, host }, extra));
    // the place: clicked, or the usual site
    let spot = entry.at && entry.at.p ? { p: entry.at.p, n: unit(entry.at.n), host: nearestHost(hosts, entry.at.p) } : null;
    if (!spot) spot = raycast(hosts, add(hb.c, mul(dvec, reach)), mul(dvec, -1));
    if (!spot) { const h = hosts[0]; spot = { p: centroid(h), n: dvec, host: h }; }
    const R = size / 2;
    const ax = basis(spot.n);   // [u, w, n]
    const inward = k => sub(spot.p, mul(spot.n, k));
    switch (def.how) {
      case 'inside': {
        const c = inward(R * (def.depth || 0.5) * 1.2);
        push(blob(c, [R, R, R], ax, def.lumps || 0.1, entry.seed || 3), spot.host);
        for (let k = 0; k < (def.satellites || 0); k++) {
          const o = add(mul(ax[0], (rand() - 0.5) * size * 1.3), mul(ax[1], (rand() - 0.5) * size * 1.3));
          push(blob(add(inward(R * 0.5), o), [R * 0.28, R * 0.28, R * 0.28], ax, 0.1, 11 + k), spot.host);
        }
        break;
      }
      case 'surface': {
        const flat = def.flat === 1 ? 1 : (def.flat || 1);
        push(blob(add(spot.p, mul(spot.n, R * 0.25)), [R, R, R * flat], ax, def.lumps || 0, entry.seed || 3), spot.host);
        break;
      }
      case 'multi': case 'multi-surface': {
        const pts = scatter(hosts, entry.count || def.count, rand, entry.at && entry.at.p, size * 3);
        pts.forEach((q, k) => {
          const r = R * (0.45 + 0.55 * rand()), bs = basis(q.n);
          const c = def.how === 'multi' ? sub(q.p, mul(q.n, r * (def.depth || 0.3))) : add(q.p, mul(q.n, r * 0.15));
          push(blob(c, [r, r, r], bs, def.lumps || 0, 20 + k), q.host);
        });
        break;
      }
      case 'wedge': {
        const base = add(spot.p, mul(spot.n, 0.5 * scale)), apex = inward(size * (def.depth || 0.8) * 0.9);
        const m = loft(base, apex, t => R * Math.pow(1 - t, 0.75) * (1 - 0.06 * t), 30, 20);
        push(m, spot.host);
        break;
      }
      case 'crescent': {
        const a = size / 2;
        push(blob(add(spot.p, mul(spot.n, a * 0.05)), [a, a * 0.65, Math.max(2.5 * scale, a * 0.1)], basisFrom(ax[0], ax[1], spot.n), 0.04, 5), spot.host);
        break;
      }
      case 'vessel-bump': {
        push(blob(add(spot.p, mul(spot.n, R * 0.1)), [R * 1.1, R * 0.8, R * 0.7], ax, 0.05, 2), spot.host);
        break;
      }
      case 'sleeve': case 'clot': {
        const la = localAxis(hosts, spot.p, Math.max(40 * scale, size));
        if (!la) { push(blob(spot.p, [R, R, R], ax, 0.03, 2), spot.host); break; }
        const rv = la.radius, length = def.how === 'clot' ? size : size * 1.7;
        const a = sub(la.centre, mul(la.axis, length / 2)), b = add(la.centre, mul(la.axis, length / 2));
        if (def.how === 'clot') {
          const r = rv * 1.06;
          push(loft(a, b, t => r * Math.pow(Math.sin(Math.PI * Math.min(1, Math.max(0, t))), 0.35) * (0.92 + 0.08 * Math.sin(t * 9)), 28, 30), spot.host);
        } else {
          const rmax = Math.max(rv * 1.15, R);
          push(loft(a, b, t => rv * 1.05 + (rmax - rv * 1.05) * Math.pow(Math.sin(Math.PI * t), 1.4), 32, 36), spot.host);
        }
        break;
      }
      case 'valve': {
        const hb2 = box(hosts), c = hb2.c, ring = Math.max(4 * scale, Math.min(hb2.size[0], hb2.size[1], hb2.size[2]) * 0.3);
        const [u, w] = basis(frame.sup);
        for (let k = 0; k < 5; k++) {
          const q = 2 * Math.PI * k / 5 + 0.4, r = R * (0.6 + 0.4 * rand());
          push(blob(add(c, add(mul(u, Math.cos(q) * ring), mul(w, Math.sin(q) * ring))), [r, r, r * 0.8], basis(frame.sup), 0.15, 30 + k), hosts[0]);
        }
        break;
      }
      case 'staghorn': {
        const c = entry.at && entry.at.p ? entry.at.p : add(hb.c, mul(frame.left, (side === 'L' ? -1 : 1) * hb.size[0] * 0.06 * (side ? 1 : 0)));
        const ax2 = [frame.left, frame.ant, frame.sup];
        push(blob(c, [R * 0.28, R * 0.28, R * 0.28], ax2, 0.08, 9), hosts[0]);
        const arms = [[0.1, 0, 1], [-0.3, 0.1, -1], [0.7, 0, 0.6], [0.7, 0, -0.5], [0.2, 0.2, 0.2]];
        arms.forEach((d, k) => {
          const dir = unit(add(add(mul(frame.left, d[0] * (side === 'L' ? -1 : 1)), mul(frame.ant, d[1])), mul(frame.sup, d[2])));
          const L = R * (0.9 - 0.08 * k), r0 = R * 0.17;
          push(loft(c, add(c, mul(dir, L)), t => r0 * (1 - 0.8 * t) * (1 + 0.15 * Math.sin(t * 12)), 18, 14), hosts[0]);
        });
        break;
      }
      default: break;
    }
    // one item per piece of lesion: it takes the unit of the structure it sits on, or its own piece if it can come off
    const items = lesions.map((m, k) => {
      const host = m.host || hosts[0];
      const removable = !!entry.removable && k === 0;
      return {
        v: m.v, f: m.f, over: true, paint: def.paint,
        unit: removable ? 'path:' + entry.key : host.unit,
        name: `${def.name}`, host: host.unit, within: def.how === 'sleeve' || def.how === 'clot' ? [host.unit] : undefined
      };
    });
    // several lumps of a removable lesion come off together as one piece
    if (entry.removable) items.forEach(it => { it.unit = 'path:' + entry.key; });
    return { items, def, note: '' };
  }
  function basisFrom(u, w, n) { return [u, w, n]; }
  function nearestHost(hosts, p) {
    let best = hosts[0], bd = Infinity;
    for (const h of hosts) for (let i = 0; i < h.v.length; i += 3) {
      const d = (h.v[i] - p[0]) ** 2 + (h.v[i + 1] - p[1]) ** 2 + (h.v[i + 2] - p[2]) ** 2;
      if (d < bd) { bd = d; best = h; }
    }
    return best;
  }

  /* All lesions in a list of entries -> items for Kit.build, the extra units for removable ones, and notes. */
  function generate(entries, hosts, frame, scale) {
    const items = [], extraUnits = {}, notes = [];
    (entries || []).forEach((e, i) => {
      const entry = Object.assign({ key: String(i + 1), seed: 3 + i * 17 }, e);
      const r = build(entry, hosts, frame, scale);
      if (r.note) notes.push(r.note);
      if (!r.items.length) return;
      if (entry.removable) extraUnits['path:' + entry.key] = { name: r.def.name, order: 5, minMl: 0.15 };
      items.push(...r.items);
    });
    return { items, extraUnits, notes };
  }

  root.Pathology = { catalogue: C, PAINTS, generate, build, blob, loft, raycast, localAxis };
  if (typeof module !== 'undefined') module.exports = root.Pathology;
})(typeof self !== 'undefined' ? self : this);
