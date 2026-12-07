/* Take-apart kit for the brain.
   Every structure is voxelised into one solid, each voxel is given to a printable piece,
   pieces are trimmed so each can be pulled off without catching on the ones still in
   place, magnet positions are found on the joints, and each piece is meshed with no more
   than `maxColours` colours. No DOM: runs in a worker and in Node. */
(function (root) {
  'use strict';
  const Core = root.Core || require('./core.js');
  const Organs = root.Organs || require('./organs.js');

  const LOBES = Organs.organs.brain.lobes, PAINTS = Organs.paints;
  /* Which part of the kit a structure belongs to (brain: `group` is its name in the brain colour scheme). */
  function classify(name, group, organ, cat) {
    const o = Organs.organs[organ || 'brain'];
    return o.classify({ name, cat }, group);
  }
  const DEFAULT_SPLIT = Organs.defaults;
  const MIN_PIECE = 1500;   // mm3: smaller than this is not worth splitting off
  const MIN_BIT = 10;       // mm3: stray shells below this are dropped

  const DIRECTIONS = [];
  for (let x = -1; x <= 1; x++) for (let y = -1; y <= 1; y++) for (let z = -1; z <= 1; z++) if (x || y || z) DIRECTIONS.push([x, y, z]);
  const unit = a => { const l = Math.hypot(...a) || 1; return a.map(x => x / l); };

  /* items: [{v (mm), f, unit, paint}]
     opts: {split, voxel, offset, gap, maxColours, colours:{paint:hex}, magnet:{shape,dia,w,l,depth,clear,turn}, count, wall} */
  function buildOne(items, opts, progress) {
    const split = Object.assign({}, DEFAULT_SPLIT, opts.split);
    const organ = Organs.organs[opts.organ || 'brain'], isBrain = organ.key === 'brain';
    // which way is the subject's left, and which way is front, in print space
    const axisOf = (v, dflt) => { const w = v || dflt, a = [0, 1, 2].reduce((m, k) => Math.abs(w[k]) > Math.abs(w[m]) ? k : m, 0); return { a, sign: w[a] < 0 ? -1 : 1 }; };
    const leftAx = axisOf(opts.left, [1, 0, 0]), frontAx = axisOf(opts.anterior, [0, -1, 0]);
    let clock = Date.now(), stage = '';
    const timings = [];
    const say = (x, text) => {
      const label = text.startsWith('Meshing') ? 'Meshing' : text;
      if (label !== stage) { if (stage) timings.push([stage, Date.now() - clock]); stage = label; clock = Date.now(); }
      if (progress) progress(x, text);
    };
    const maxColours = opts.maxColours || 4, offset = Math.max(0, opts.offset === undefined ? 0.4 : opts.offset);
    const gap = opts.gap === undefined ? 0.2 : opts.gap;
    const notes = [];

    /* ---------- grid ---------- */
    const all = Core.bounds(items.map(m => m.v));
    let h = Math.max(0.3, opts.voxel || 0.7), nx, ny, nz;
    for (;;) {
      const pad = 2 * (offset + 4 * h + Math.max(0, ...items.map(m => m.grow || 0)));
      [nx, ny, nz] = all.size.map(s => Math.ceil((s + pad) / h) + 1);
      if (nx * ny * nz <= (opts.maxVoxels || 10e6)) break;
      h *= 1.08;
    }
    const origin = all.lo.map((x, a) => x - offset - 4 * h + h * [0.01371, 0.00917, 0.00533][a]);
    const N = nx * ny * nz, dims = [nx, ny, nz], step = [1, nx, nx * ny];
    const grow = Math.max(0, ...items.map(m => m.grow || 0)), band = offset + grow + 1.8 * h;
    const midLeft = opts.midLeft !== undefined ? opts.midLeft : (all.lo[leftAx.a] + all.hi[leftAx.a]) / 2;
    const F = new Float32Array(N).fill(band);          // signed distance to the whole model
    const unitNames = ['', ...new Set(items.map(m => m.unit))], paintNames = ['', ...Object.keys(organ.paints)];
    const U = new Uint8Array(N), C = new Uint8Array(N); // anatomical unit and paint of each voxel

    items = items.slice().sort((p, q) => !!p.over - !!q.over);
    items.forEach((m, n) => {
      const b = Core.bounds([m.v]);
      const from = b.lo.map((x, a) => Math.max(0, Math.floor((x - band - origin[a]) / h) - 1));
      const to = b.hi.map((x, a) => Math.min(dims[a] - 1, Math.ceil((x + band - origin[a]) / h) + 1));
      const [sx, sy, sz] = from.map((x, a) => to[a] - x + 1);
      const D = new Float32Array(sx * sy * sz).fill(band * band), inside = new Uint8Array(D.length);
      Core.rasterise([m], sx, sy, sz, h, from.map((x, a) => origin[a] + x * h), band, D, inside);
      const u = unitNames.indexOf(m.unit), c = Math.max(0, paintNames.indexOf(m.paint));
      // `within`: a lesion that swells beside other structures takes voxels only from its own unit(s)
      const within = m.within ? new Set(m.within.map(n => unitNames.indexOf(n))) : null;
      for (let z = 0; z < sz; z++) for (let y = 0; y < sy; y++) {
        let g = from[0] + (from[1] + y) * nx + (from[2] + z) * nx * ny, s = y * sx + z * sx * sy;
        for (let x = 0; x < sx; x++, g++, s++) {
          const d = (inside[s] ? -1 : 1) * Math.sqrt(D[s]) - offset - (m.grow || 0);
          // a structure marked `over` takes every voxel inside it, even where another is deeper
          if (m.over ? d < 0 && (!within || !U[g] || within.has(U[g])) : d < F[g]) { U[g] = u; C[g] = c; }
          if (d < F[g]) F[g] = d;
        }
      }
      say(0.45 * (n + 1) / items.length, 'Reading structures');
    });

    const solid = new Uint8Array(N);
    for (let i = 0; i < N; i++) solid[i] = F[i] < 0 ? 1 : 0;

    /* fill enclosed voids so no piece is hollow */
    {
      const outside = new Uint8Array(N), queue = new Int32Array(N);
      let head = 0, tail = 0;
      outside[0] = 1; queue[tail++] = 0;
      while (head < tail) {
        const i = queue[head++], x = i % nx, y = Math.floor(i / nx) % ny, z = Math.floor(i / (nx * ny));
        const visit = j => { if (!outside[j] && !solid[j]) { outside[j] = 1; queue[tail++] = j; } };
        if (x > 0) visit(i - 1); if (x < nx - 1) visit(i + 1);
        if (y > 0) visit(i - nx); if (y < ny - 1) visit(i + nx);
        if (z > 0) visit(i - nx * ny); if (z < nz - 1) visit(i + nx * ny);
      }
      const voids = [];
      for (let i = 0; i < N; i++) if (!solid[i] && !outside[i]) { voids.push(i); U[i] = 0; }
      if (voids.length) {
        for (const i of voids) { solid[i] = 1; F[i] = -h; }
        spread(U, voids, i => { C[i] = C[nearestOf[i]]; });
      }
    }
    var nearestOf; // filled by spread()
    /* give every listed voxel (label 0) the label of the nearest labelled solid voxel */
    function spread(label, list, after) {
      nearestOf = nearestOf || new Int32Array(N);
      let todo = list;
      while (todo.length) {
        const found = [], next = [];
        for (const i of todo) {
          let from = -1;
          for (const s of step) {
            if (solid[i - s] && label[i - s]) from = i - s; else if (solid[i + s] && label[i + s]) from = i + s;
            if (from >= 0) break;
          }
          if (from >= 0) found.push(i, from); else next.push(i);
        }
        if (!found.length) break;
        for (let k = 0; k < found.length; k += 2) {
          label[found[k]] = label[found[k + 1]];
          nearestOf[found[k]] = found[k + 1];
          if (after) after(found[k]);
        }
        todo = next;
      }
    }

    /* "hindbrain" voxels join whichever of pons, medulla or cerebellum is nearest */
    {
      const hind = unitNames.indexOf('hindbrain');
      if (hind > 0) {
        for (const name of ['pons', 'medulla']) if (!unitNames.includes(name)) unitNames.push(name);
        const pons = unitNames.indexOf('pons'), medulla = unitNames.indexOf('medulla'), cerebellum = unitNames.indexOf('cerebellum');
        const label = new Uint8Array(N), list = [];
        let lowest = Infinity, highest = -Infinity, named = 0;
        for (let i = 0; i < N; i++) if (solid[i]) {
          if (U[i] === pons || U[i] === medulla) { label[i] = U[i]; named |= U[i] === pons ? 1 : 2; }
          else if (U[i] === cerebellum) label[i] = U[i];
          else if (U[i] === hind) { list.push(i); const z = Math.floor(i / (nx * ny)); lowest = Math.min(lowest, z); highest = Math.max(highest, z); }
        }
        // the named stem structures show where the brainstem runs; the front of it is away from the cerebellum
        const lo = [Infinity, Infinity], hi = [-Infinity, -Infinity];
        let stemY = 0, stemN = 0, backY = 0, backN = 0;
        for (let i = 0; i < N; i++) if (label[i]) {
          const x = i % nx, y = Math.floor(i / nx) % ny;
          if (label[i] === cerebellum) { backY += y; backN++; continue; }
          stemY += y; stemN++;
          lo[0] = Math.min(lo[0], x); hi[0] = Math.max(hi[0], x); lo[1] = Math.min(lo[1], y); hi[1] = Math.max(hi[1], y);
        }
        if (named === 3 && backN) {
          const front = Math.sign(stemY / stemN - backY / backN) || 1, mid = (lo[0] + hi[0]) / 2, half = 0.65 * (hi[0] - lo[0]);
          const limit = stemY / stemN - front * 0.2 * (hi[1] - lo[1]);
          const column = [], rest = [];
          for (const i of list) {
            const x = i % nx, y = Math.floor(i / nx) % ny;
            (Math.abs(x - mid) <= half && (y - limit) * front > 0 ? column : rest).push(i);
          }
          const stem = Uint8Array.from(label, l => l === cerebellum ? 0 : l);
          spread(stem, column.slice());
          for (const i of column) label[i] = stem[i] || pons;
          for (const i of rest) label[i] = cerebellum > 0 ? cerebellum : pons;
        } else for (const i of list) label[i] = Math.floor(i / (nx * ny)) > (lowest + highest) / 2 ? pons : medulla;
        for (const i of list) {
          U[i] = label[i] || pons;
          C[i] = paintNames.indexOf(U[i] === medulla ? 'Medulla' : U[i] === cerebellum ? 'Cerebellum' : 'Pons');
        }
      }
    }

    /* channels through the brainstem join whatever surrounds them */
    {
      const channel = unitNames.indexOf('channel');
      if (channel > 0) {
        const label = new Uint8Array(N), list = [];
        for (let i = 0; i < N; i++) if (solid[i]) { if (U[i] === channel) list.push(i); else label[i] = U[i]; }
        spread(label, list.slice());
        for (const i of list) U[i] = label[i];
      }
    }

    /* white matter joins whichever lobe or deep structure it is nearest */
    {
      const white = unitNames.indexOf('white');
      if (white > 0) {
        if (!unitNames.includes('core')) unitNames.push('core');
        const core = unitNames.indexOf('core');
        const isLobe = unitNames.map(n => Object.values(LOBES).includes(n));
        const label = new Uint8Array(N), list = [];
        for (let i = 0; i < N; i++) if (solid[i]) {
          if (U[i] === white) list.push(i);
          else label[i] = isLobe[U[i]] ? U[i] : core;
        }
        spread(label, list.slice());
        for (const i of list) U[i] = label[i] || core;
      }
    }

    /* units that have no piece of their own join whichever unit is nearest */
    const unitTable = Object.assign({}, organ.units, opts.extraUnits);
    const unitDef = u => unitTable[u];
    {
      const joins = unitNames.map(n => { const d = unitDef(n); return !!d && !!(d.join || (d.toggle && !split[d.toggle] && d.into === '*')); });
      if (joins.some(Boolean)) {
        const label = new Uint8Array(N), list = [], count = new Map();
        for (let i = 0; i < N; i++) if (solid[i]) {
          if (joins[U[i]]) list.push(i); else { label[i] = U[i]; count.set(U[i], (count.get(U[i]) || 0) + 1); }
        }
        spread(label, list.slice());
        // anything that touches nothing (a coronary branch away from the wall, a loose leaflet) is not worth printing
        for (const i of list) {
          if (label[i]) U[i] = label[i];
          else { U[i] = 0; solid[i] = 0; F[i] = h; }
        }
      }
    }
    const present = new Set();
    for (let i = 0; i < N; i++) if (solid[i]) present.add(unitNames[U[i]]);

    /* ---------- pieces ---------- */
    const pieces = [null];                       // {key, name, order}
    const keyIndex = new Map();
    function pieceFor(key, name, order, extra) {
      if (!keyIndex.has(key)) { keyIndex.set(key, pieces.length); pieces.push(Object.assign({ key, name, order }, extra)); }
      return keyIndex.get(key);
    }
    const sideName = s => split.halves ? (s ? 'left' : 'right') : '';
    const coreFor = s => pieceFor('core' + sideName(s), split.halves ? `${s ? 'Left' : 'Right'} hemisphere core` : 'Cerebrum core', s ? 91 : 90);
    const stemName = split.pons || split.medulla ? 'Midbrain' : 'Brainstem';
    function assign(unitName, left) {
      if (unitName.startsWith('path:')) { const d = unitTable[unitName] || {}; return pieceFor(unitName, d.name || 'Lesion', d.order || 5, { keep: true }); }
      if (['frontal', 'parietal', 'temporal', 'occipital'].includes(unitName)) {
        if (!split[unitName]) return coreFor(left);
        const order = 40 + ['frontal', 'parietal', 'temporal', 'occipital'].indexOf(unitName) * 2 + (left ? 1 : 0);
        return pieceFor(unitName + (left ? 'L' : 'R'), `${left ? 'Left' : 'Right'} ${unitName} lobe`, order);
      }
      if (unitName === 'medulla' && split.brainstem && split.medulla) return pieceFor('medulla', 'Medulla', 20);
      if (unitName === 'medulla') unitName = 'pons';
      if (unitName === 'pons' && split.brainstem && split.pons) return pieceFor('pons', 'Pons', 22);
      if (unitName === 'pons') unitName = 'midbrain';
      if (unitName === 'midbrain' && split.brainstem) return pieceFor('midbrain', stemName, 30);
      if (unitName === 'cerebellum') {
        if (split.cerebellum) return pieceFor('cerebellum', 'Cerebellum', 10);
        if (split.brainstem) return pieceFor('midbrain', stemName, 30);
      }
      return coreFor(left);
    }
    /* every other organ: pieces come straight from the unit table */
    const sideWord = { L: 'Left', R: 'Right' };
    const coord = (i, a) => a === 0 ? i % nx : a === 1 ? Math.floor(i / nx) % ny : Math.floor(i / (nx * ny));
    const flats = new Map(), flatSeen = new Set();   // flat faces where halves meet: piece id -> [plane, ...]
    const LR = organ.lr && split[organ.lr.toggle] ? organ.lr : null;
    function assignOrgan(unitName, left, back) {
      if (LR) {
        // right heart and left heart: whole sides in one piece each (`back` carries the side for units that straddle the septum)
        const side = LR.right.includes(unitName) ? 'R' : LR.left.includes(unitName) ? 'L' : LR.split.includes(unitName) ? (back ? 'L' : 'R') : '';
        if (side) return pieceFor('lr' + side, LR.names[side], side === 'L' ? 21 : 20, { side, core: true });
      }
      let def = unitTable[unitName];
      for (let guard = 0; def && def.toggle && !split[def.toggle] && guard < 4; guard++) {
        const to = [].concat(def.into || []).filter(u => u !== '*' && unitTable[u]);
        if (!to.length) break;
        unitName = to.find(u => present.has(u)) || to[0];
        def = unitTable[unitName];
      }
      if (!def) def = { name: unitName, order: 95, core: true };
      const side = def.side || (def.sided ? (left ? 'L' : 'R') : '');
      const cut = def.bisect && split[def.bisect];
      let name = typeof def.name === 'function' ? def.name(split) : def.name;
      if (def.sided) name = `${sideWord[side]} ${name}`;
      if (cut) name += back ? ', back half' : ', front half';
      const bump = (def.sided && left ? 1 : 0) + (cut && back ? 2 : 0);
      return pieceFor(unitName + (def.sided ? side : '') + (cut ? (back ? 'B' : 'F') : ''), name, (def.order || 50) + bump, { side, core: !!def.core, keep: !!def.keep, prefer: cut ? frontDir(back ? -1 : 1) : undefined });
    }
    // a flat cut is pulled apart square to its face
    const frontDir = k => { const d = [0, 0, 0]; d[frontAx.a] = frontAx.sign * k; return d; };
    const P = new Uint8Array(N);
    {
      const cache = unitNames.map(() => [0, 0, 0, 0]);
      // flat cuts go through the middle of each structure, front to back
      const cutAt = new Map();
      if (!isBrain) {
        const sum = new Map();
        for (let i = 0; i < N; i++) if (solid[i]) {
          const d = unitDef(unitNames[U[i]]);
          if (!d || !d.bisect || !split[d.bisect]) continue;
          const left = coord(i, leftAx.a) * h + origin[leftAx.a] > midLeft === (leftAx.sign > 0) ? 1 : 0, k = U[i] * 2 + left;
          const r = sum.get(k) || (sum.set(k, [0, 0]), sum.get(k));
          r[0] += coord(i, frontAx.a); r[1]++;
        }
        for (const [k, r] of sum) cutAt.set(k, r[0] / r[1]);
      }
      // the septum: a plane upright between the right-sided and left-sided structures
      let septum = null;
      if (LR) {
        const sums = { R: [0, 0, 0, 0], L: [0, 0, 0, 0], S: [0, 0, 0, 0] };
        for (let i = 0; i < N; i++) if (solid[i]) {
          const nm = unitNames[U[i]], k = LR.right.includes(nm) ? 'R' : LR.left.includes(nm) ? 'L' : LR.split.includes(nm) ? 'S' : '';
          if (!k) continue;
          for (let a = 0; a < 3; a++) sums[k][a] += coord(i, a) * h + origin[a];
          sums[k][3]++;
        }
        const mean = r => r[3] ? [r[0] / r[3], r[1] / r[3], r[2] / r[3]] : null;
        const cR = mean(sums.R), cL = mean(sums.L), cS = mean(sums.S);
        if (cS) {
          const n = cR && cL ? [cL[0] - cR[0], cL[1] - cR[1], cL[2] - cR[2]] : [0, 0, 0];
          if (!(cR && cL)) n[leftAx.a] = leftAx.sign;
          n[3 - leftAx.a - frontAx.a] = 0;   // upright: ignore height
          const l = Math.hypot(n[0], n[1], n[2]) || 1;
          const nn = n.map(x => x / l);
          // the septum sits about 42% of the way across the ventricles from the right (the left ventricle is the larger)
          let lo = Infinity, hi = -Infinity;
          for (let i = 0; i < N; i++) if (solid[i] && LR.split.includes(unitNames[U[i]])) {
            let t = 0; for (let a = 0; a < 3; a++) t += (coord(i, a) * h + origin[a]) * nn[a];
            if (t < lo) lo = t; if (t > hi) hi = t;
          }
          const t0 = lo + 0.42 * (hi - lo), tc = cS[0] * nn[0] + cS[1] * nn[1] + cS[2] * nn[2];
          septum = { n: nn, c: cS.map((x, a) => x + nn[a] * (t0 - tc)) };
        }
      }
      for (let i = 0; i < N; i++) if (solid[i]) {
        const left = coord(i, leftAx.a) * h + origin[leftAx.a] > midLeft === (leftAx.sign > 0) ? 1 : 0;
        let back = 0;
        if (septum && LR.split.includes(unitNames[U[i]])) {
          let t = 0; for (let a = 0; a < 3; a++) t += (coord(i, a) * h + origin[a] - septum.c[a]) * septum.n[a];
          back = t > 0 ? 1 : 0;
        }
        if (cutAt.size) { const at = cutAt.get(U[i] * 2 + left); if (at !== undefined) back = (coord(i, frontAx.a) - at) * frontAx.sign < 0 ? 1 : 0; }
        const slot = left * 2 + back;
        let plane = null;
        if (septum && LR.split.includes(unitNames[U[i]])) plane = { n: septum.n, d: septum.n[0] * septum.c[0] + septum.n[1] * septum.c[1] + septum.n[2] * septum.c[2] };
        else if (cutAt.size && cutAt.has(U[i] * 2 + left)) { const n = [0, 0, 0]; n[frontAx.a] = 1; plane = { n, d: origin[frontAx.a] + cutAt.get(U[i] * 2 + left) * h }; }
        P[i] = cache[U[i]][slot] || (cache[U[i]][slot] = isBrain ? assign(unitNames[U[i]], left) : assignOrgan(unitNames[U[i]], left, back));
        if (plane && !flatSeen.has(P[i] + ':' + U[i])) { flatSeen.add(P[i] + ':' + U[i]); if (!flats.has(P[i])) flats.set(P[i], []); flats.get(P[i]).push(plane); }
      }
    }

    /* ---------- tidying: connected pieces, nothing too small ---------- */
    const voxelMl = h * h * h;
    const seen = new Int32Array(N);
    let stamp = 0;
    function components(id) {
      stamp++;
      const out = [];
      for (let s = 0; s < N; s++) {
        if (P[s] !== id || seen[s] === stamp) continue;
        seen[s] = stamp;
        const cells = [s], touch = new Map();
        for (let k = 0; k < cells.length; k++) for (const d of step) for (const j of [cells[k] - d, cells[k] + d]) {
          const q = P[j];
          if (q === id) { if (seen[j] !== stamp) { seen[j] = stamp; cells.push(j); } }
          else if (q) touch.set(q, (touch.get(q) || 0) + 1);
        }
        out.push({ cells, touch });
      }
      return out.sort((a, b) => b.cells.length - a.cells.length);
    }
    const biggest = touch => [...touch].sort((a, b) => b[1] - a[1]).map(x => x[0])[0];
    function tidy() {
      for (let id = 1; id < pieces.length; id++) {
        if (pieces[id].keep) continue;      // a lesion that comes off stays however small
        components(id).forEach((c, n) => {
          const to = biggest(c.touch);
          if (n === 0) {
            if (c.cells.length * voxelMl >= MIN_PIECE || !to) return;
            notes.push(`${pieces[id].name} is too small to split off, so it stays with the ${pieces[to].name.toLowerCase()}.`);
          }
          if (to) for (const i of c.cells) P[i] = to;
          else if (c.cells.length * voxelMl < MIN_PIECE / 3) for (const i of c.cells) { P[i] = 0; solid[i] = 0; F[i] = h; }
        });
      }
    }
    say(0.5, 'Dividing into pieces');
    tidy();

    /* ---------- make each piece removable ---------- */
    const counts = () => {
      const n = pieces.map(() => ({ size: 0, sum: [0, 0, 0], lo: dims.slice(), hi: [0, 0, 0] }));
      for (let i = 0; i < N; i++) if (P[i]) {
        const r = n[P[i]], c = [i % nx, Math.floor(i / nx) % ny, Math.floor(i / (nx * ny))];
        r.size++;
        for (let a = 0; a < 3; a++) { r.sum[a] += c[a]; if (c[a] < r.lo[a]) r.lo[a] = c[a]; if (c[a] > r.hi[a]) r.hi[a] = c[a]; }
      }
      return n;
    };
    const order = pieces.map((p, i) => i).slice(1).sort((a, b) => pieces[a].order - pieces[b].order);
    const removed = new Uint8Array(pieces.length);
    const blocker = new Uint8Array(N);
    /* For direction d, mark which remaining piece lies somewhere ahead of each voxel. */
    function sweep(id, d, lo, hi, apply) {
      const from = lo.slice(), to = hi.slice();
      const from_ = a => (d[a] < 0 ? 1 : from[a]), to_ = a => (d[a] > 0 ? dims[a] - 2 : to[a]);
      const x0 = from_(0), x1 = to_(0), y0 = from_(1), y1 = to_(1), z0 = from_(2), z1 = to_(2);
      const off = d[0] + d[1] * nx + d[2] * nx * ny;
      let blocked = 0;
      // visit voxels from the far end, so the one ahead is already known
      for (let kz = 0; kz <= z1 - z0; kz++) {
        const z = d[2] > 0 ? z1 - kz : z0 + kz;
        for (let ky = 0; ky <= y1 - y0; ky++) {
          const y = d[1] > 0 ? y1 - ky : y0 + ky;
          for (let kx = 0; kx <= x1 - x0; kx++) {
            const x = d[0] > 0 ? x1 - kx : x0 + kx;
            const i = x + y * nx + z * nx * ny, j = i + off;
            const ahead = x + d[0] >= x0 && x + d[0] <= x1 && y + d[1] >= y0 && y + d[1] <= y1 && z + d[2] >= z0 && z + d[2] <= z1;
            const q = P[i];
            let b = ahead ? blocker[j] : 0;
            // the halves come apart first, so nothing on the other side is in the way
            if (ahead && P[j] && P[j] !== id && !removed[P[j]] && !(sideOf[id] && sideOf[P[j]] && sideOf[id] !== sideOf[P[j]])) b = P[j];
            blocker[i] = b;
            if (q === id && b) {
              blocked++;
              if (apply) P[i] = b;   // the overhanging voxel stays behind, and blocks those behind it
            }
          }
        }
      }
      return blocked;
    }
    const sideOf = pieces.map(p => !p ? '' : p.side !== undefined ? p.side : !split.halves ? '' : (/^Left /.test(p.name) ? 'L' : /^Right /.test(p.name) ? 'R' : ''));
    function isCore(id) { const p = pieces[id]; return p.core !== undefined ? p.core : p.key.startsWith('core'); }
    const direction = new Map();
    const tier = id => Math.floor(pieces[id].order / 10);
    /* cheapest way to pull piece `id` off what is left */
    function bestPull(id, me, info) {
      const rest = [0, 0, 0];
      let weight = 0;
      info.forEach((r, q) => { if (q && q !== id && !removed[q] && !(sideOf[id] && sideOf[q] && sideOf[q] !== sideOf[id])) { weight += r.size; r.sum.forEach((x, a) => rest[a] += x); } });
      if (!weight || !me.size) return null;
      const away = unit(me.sum.map((x, a) => x / me.size - rest[a] / weight));
      const tries = [];
      for (const d of DIRECTIONS) {
        const u = unit(d), align = u[0] * away[0] + u[1] * away[1] + u[2] * away[2];
        if (align > -0.3) tries.push({ d, u, align });
      }
      let best = null;
      removed[id] = 1;
      const wantDir = pieces[id].prefer;
      for (const t of tries.sort((p, q) => q.align - p.align).filter((t, n) => n < 14 || (wantDir && t.d.every((x, k) => x === wantDir[k])))) {
        t.blocked = sweep(id, t.d, me.lo, me.hi, false);
        t.score = t.blocked / me.size + 0.04 * (1 - t.align);
        if (pieces[id].prefer && t.d.every((x, k) => x === pieces[id].prefer[k])) t.score -= 0.3;
        if (!best || t.score < best.score) best = t;
      }
      removed[id] = 0;
      return best;
    }
    // the two cores come last and part along the flat midline, so they are never trimmed
    let waiting = order.filter(id => !isCore(id));
    const sequence = [];
    const toDo = waiting.length;
    while (waiting.length) {
      say(0.55 + 0.25 * (1 - waiting.length / toDo), 'Checking that pieces pull apart');
      const info = counts();
      const level = Math.min(...waiting.map(tier));
      let pick = null;
      for (const id of waiting.filter(q => tier(q) === level)) {
        const best = bestPull(id, info[id], info);
        const score = best ? best.score : 0;
        if (!pick || score < pick.score) pick = { id, best, score };
      }
      const { id, best } = pick, me = info[id];
      waiting = waiting.filter(q => q !== id);
      sequence.push(id);
      removed[id] = 1;
      if (!best) continue;
      if (best.blocked > 0.45 * me.size) {
        // too wrapped around its neighbours to come off in one piece
        const touch = new Map();
        for (let i = 0; i < N; i++) if (P[i] === id) for (const s of step) for (const j of [i - s, i + s]) if (P[j] && P[j] !== id) touch.set(P[j], (touch.get(P[j]) || 0) + 1);
        const to = biggest(touch);
        if (to) {
          notes.push(`${pieces[id].name} wraps around its neighbours and cannot be pulled off, so it stays with the ${pieces[to].name.toLowerCase()}.`);
          for (let i = 0; i < N; i++) if (P[i] === id) P[i] = to;
          continue;
        }
      }
      sweep(id, best.d, me.lo, me.hi, true);
      direction.set(id, best.u);
      pieces[id].trimmed = best.blocked / me.size;
    }
    // from here on, "order" is the order the pieces come off
    order.splice(0, order.length, ...sequence, ...order.filter(id => !sequence.includes(id)));
    tidy();

    /* ---------- joints and magnets ---------- */
    say(0.82, 'Finding magnet positions');
    const joints = new Map();   // "a:b" (a removed before b) -> interface points with directions a to b
    const rank = new Map(order.map((id, n) => [id, n]));
    for (let i = 0; i < N; i++) {
      if (!P[i]) continue;
      for (let a = 0; a < 3; a++) {
        const j = i + step[a], p = P[i], q = P[j];
        if (!q || q === p) continue;
        // only the two cores hold the halves together
        if (sideOf[p] && sideOf[q] && sideOf[p] !== sideOf[q] && !(isCore(p) && isCore(q))) continue;
        const first = rank.get(p) < rank.get(q), key = first ? p + ':' + q : q + ':' + p;
        let list = joints.get(key);
        if (!list) joints.set(key, list = []);
        const c = [i % nx, Math.floor(i / nx) % ny, Math.floor(i / (nx * ny))].map((x, k) => origin[k] + (x + (k === a ? 0.5 : 0)) * h);
        const dir = [0, 0, 0];
        dir[a] = first ? 1 : -1;
        list.push([c[0], c[1], c[2], dir[0], dir[1], dir[2]]);
      }
    }
    const spec = Object.assign({ shape: 'round', dia: 6, w: 10, l: 5, depth: 2, clear: 0.2, turn: 0 }, opts.magnet);
    const wall = opts.wall === undefined ? 1.2 : opts.wall, count = opts.count === undefined ? 2 : opts.count;
    const radius = spec.shape === 'block' ? Math.hypot(spec.w + spec.clear, spec.l + spec.clear) / 2 : (spec.dia + spec.clear) / 2;
    const depth = spec.depth + spec.clear;
    const pieceAt = p => {
      const c = p.map((x, a) => Math.round((x - origin[a]) / h));
      return c.every((x, a) => x >= 0 && x < dims[a]) ? P[c[0] + c[1] * nx + c[2] * nx * ny] : 0;
    };
    function magnetsOn(list, A, B, strict) {
      // bucket the interface so neighbourhoods are quick to gather
      const reach = radius + wall, size = Math.max(reach, 2), grid = new Map();
      const keyOf = (x, y, z) => Math.floor(x / size) + ',' + Math.floor(y / size) + ',' + Math.floor(z / size);
      for (const q of list) { const k = keyOf(q[0], q[1], q[2]); if (!grid.has(k)) grid.set(k, []); grid.get(k).push(q); }
      const stride = Math.max(1, Math.floor(list.length / 2500));
      const candidates = [];
      for (let s = 0; s < list.length; s += stride) {
        const p = list[s], near = [];
        for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) for (let dz = -1; dz <= 1; dz++)
          for (const q of grid.get(keyOf(p[0] + dx * size, p[1] + dy * size, p[2] + dz * size)) || [])
            if (Math.hypot(q[0] - p[0], q[1] - p[1], q[2] - p[2]) <= reach) near.push(q);
        const sum = [0, 0, 0], mid = [0, 0, 0];
        for (const q of near) for (let a = 0; a < 3; a++) { sum[a] += q[3 + a]; mid[a] += q[a] / near.length; }
        const n = unit(sum);
        let rough = 0;
        for (const q of near) rough += ((q[0] - mid[0]) * n[0] + (q[1] - mid[1]) * n[1] + (q[2] - mid[2]) * n[2]) ** 2;
        rough = Math.sqrt(rough / near.length);
        if (rough > 1.2 + 0.5 * h) continue;
        const pull = direction.get(A);
        if (strict && pull && pull[0] * n[0] + pull[1] * n[1] + pull[2] * n[2] > -0.6) continue;
        const shift = (mid[0] - p[0]) * n[0] + (mid[1] - p[1]) * n[1] + (mid[2] - p[2]) * n[2];
        candidates.push({ p: [0, 1, 2].map(a => p[a] + n[a] * shift), n, rough });
      }
      candidates.sort((a, b) => a.rough - b.rough);
      /* material from the two pieces all round the pocket */
      function roomy(c) {
        const u = unit(Math.abs(c.n[2]) < 0.9 ? [-c.n[1], c.n[0], 0] : [0, -c.n[2], c.n[1]]);
        const v = [c.n[1] * u[2] - c.n[2] * u[1], c.n[2] * u[0] - c.n[0] * u[2], c.n[0] * u[1] - c.n[1] * u[0]];
        const reachT = depth + wall;
        let total = 0, bad = 0;
        for (const r of [0, radius / 2, radius, radius + wall]) {
          const around = r ? 14 : 1;
          for (let k = 0; k < around; k++) {
            const angle = k / around * 2 * Math.PI, cx = Math.cos(angle) * r, cy = Math.sin(angle) * r;
            for (let t = -reachT; t <= reachT + 1e-6; t += reachT / 4) {
              const q = pieceAt([0, 1, 2].map(a => c.p[a] + u[a] * cx + v[a] * cy + c.n[a] * t));
              total++;
              if (q !== A && q !== B) bad++;
              else if ((t < -1.2 - h && q !== A) || (t > 1.2 + h && q !== B)) bad++;
            }
          }
        }
        return bad <= total * 0.015;
      }
      const chosen = [], good = [];
      for (const c of candidates) {
        if (good.length >= 250) break;
        if (roomy(c)) good.push(c);
      }
      while (chosen.length < count && good.length) {
        const apart = c => Math.min(...chosen.map(q => Math.hypot(c.p[0] - q.p[0], c.p[1] - q.p[1], c.p[2] - q.p[2])));
        let best = 0;
        if (chosen.length) for (let k = 1; k < good.length; k++) if (apart(good[k]) - 2 * good[k].rough > apart(good[best]) - 2 * good[best].rough) best = k;
        const c = good.splice(best, 1)[0];
        if (!chosen.length || apart(c) > 2 * radius + wall + 1) chosen.push(c);
      }
      return chosen;
    }
    /* make the two faces flat and square to the magnet where a pocket goes */
    function flatten(c, A, B) {
      const reach = radius + wall, tall = 2.5, extent = Math.ceil((reach + tall) / h);
      const at = c.p.map((x, a) => Math.round((x - origin[a]) / h));
      for (let dz = -extent; dz <= extent; dz++) for (let dy = -extent; dy <= extent; dy++) for (let dx = -extent; dx <= extent; dx++) {
        const v = [at[0] + dx, at[1] + dy, at[2] + dz];
        if (v.some((x, a) => x < 0 || x >= dims[a])) continue;
        const i = v[0] + v[1] * nx + v[2] * nx * ny;
        if (P[i] !== A && P[i] !== B) continue;
        const r = v.map((x, a) => origin[a] + x * h - c.p[a]), t = r[0] * c.n[0] + r[1] * c.n[1] + r[2] * c.n[2];
        if (Math.abs(t) > tall || Math.hypot(r[0] - t * c.n[0], r[1] - t * c.n[1], r[2] - t * c.n[2]) > reach) continue;
        P[i] = t < 0 ? A : B;
      }
    }
    const magnets = [], mates = new Map();
    for (const id of order) {
      const options = [];
      for (const [key, list] of joints) {
        const [a, b] = key.split(':').map(Number);
        if (a === id) options.push({ b, list });
      }
      // the brainstem holds together as a column; otherwise the largest joint first
      const wanted = (organ.wanted || {})[pieces[id].key];
      options.sort((p, q) => (pieces[q.b].key === wanted) - (pieces[p.b].key === wanted) || q.list.length - p.list.length);
      if (!options.length) continue;
      let placed = [], partner = options[0];
      for (const strict of [true, false]) {
        for (const o of options.slice(0, 3)) {
          const found = magnetsOn(o.list, id, o.b, strict);
          if (found.length > placed.length) { placed = found; partner = o; }
          if (placed.length >= count || (found.length && pieces[o.b].key === wanted)) break;
        }
        if (placed.length) break;
      }
      if (count) for (const c of placed) flatten(c, id, partner.b);
      mates.set(id, partner);
      if (!placed.length) notes.push(`No spot for this magnet size between the ${pieces[id].name.toLowerCase()} and the ${pieces[partner.b].name.toLowerCase()}. Try a smaller magnet.`);
      for (const c of placed) magnets.push(Object.assign({}, spec, { kind: 'joint', p: c.p.map(x => +x.toFixed(3)), n: c.n, joint: [pieces[id].name, pieces[partner.b].name] }));
    }

    /* ---------- colours: at most maxColours in each piece ---------- */
    say(0.86, 'Limiting colours');
    const sizes = pieces.map(() => new Map());
    for (let i = 0; i < N; i++) if (P[i] && C[i]) sizes[P[i]].set(C[i], (sizes[P[i]].get(C[i]) || 0) + 1);
    // a colour has to cover a worthwhile amount of the piece to be worth a filament slot
    // a pathology colour always keeps a slot (down to a few mm3), the rest compete on size
    const isPath = c => !!(root.Pathology && root.Pathology.PAINTS[paintNames[c]]);
    const allowed = sizes.map(m => {
      const paths = [...m].filter(x => isPath(x[0]) && x[1] * voxelMl >= 8).sort((a, b) => b[1] - a[1]).slice(0, 2);
      const others = [...m].filter(x => !paths.includes(x)).sort((a, b) => b[1] - a[1]);
      const room = maxColours - paths.length, first = !paths.length;
      return new Set([...paths, ...others.slice(0, room).filter((x, n) => (first && !n) || x[1] * voxelMl >= (organ.minPaint || 500))].map(x => x[0]));
    });
    {
      const keep = new Uint8Array(N), list = [];
      for (let i = 0; i < N; i++) if (P[i]) { if (allowed[P[i]].has(C[i])) keep[i] = C[i]; else list.push(i); }
      // recolour from neighbours within the same piece
      let todo = list;
      while (todo.length) {
        const found = [], next = [];
        for (const i of todo) {
          let c = 0;
          for (const s of step) { for (const j of [i - s, i + s]) if (!c && P[j] === P[i] && keep[j]) c = keep[j]; }
          if (c) found.push(i, c); else next.push(i);
        }
        if (!found.length) break;
        for (let k = 0; k < found.length; k += 2) keep[found[k]] = found[k + 1];
        todo = next;
      }
      for (let i = 0; i < N; i++) if (P[i]) C[i] = keep[i] || allowed[P[i]].values().next().value;
    }

    /* ---------- meshing ---------- */
    const parts = [], list = [];
    const info = counts();
    const total = info.reduce((s, r) => s + r.size, 0);
    const centre = [0, 1, 2].map(a => origin[a] + h * info.reduce((s, r) => s + r.sum[a], 0) / total);
    const colourOf = name => (opts.colours && opts.colours[name]) || organ.paints[name];
    const shift = 0.4 * (gap / 2) / h;    // iso offset that leaves `gap` mm between mating faces
    const g = new Float32Array(N);

    const Q = Object.assign({ blur: 3, smooth: 8, tol: 0.15 }, opts.quality);
    function blur(box, size, inSet) {
      const [sx, sy, sz] = size, n = sx * sy * sz;
      let a = new Float32Array(n), b = new Float32Array(n);
      for (let z = 0; z < sz; z++) for (let y = 0; y < sy; y++) for (let x = 0; x < sx; x++)
        a[x + y * sx + z * sx * sy] = inSet(box[0] + x + (box[1] + y) * nx + (box[2] + z) * nx * ny) ? 1 : 0;
      const strides = [1, sx, sx * sy];
      for (let pass = 0; pass < Q.blur; pass++) for (let axis = 0; axis < 3; axis++) {
        const s = strides[axis];
        for (let i = 0; i < n; i++) b[i] = 0.5 * a[i] + 0.25 * ((i >= s ? a[i - s] : a[i]) + (i + s < n ? a[i + s] : a[i]));
        [a, b] = [b, a];
      }
      return a;
    }

    let done = 0;
    const live = order.filter(id => info[id].size);
    for (const id of live) {
      say(0.87 + 0.12 * done++ / live.length, 'Meshing ' + pieces[id].name.toLowerCase());
      const r = info[id];
      const box = r.lo.map(x => Math.max(0, x - 4)), end = r.hi.map((x, a) => Math.min(dims[a] - 1, x + 4));
      const size = box.map((x, a) => end[a] - x + 1);
      const others = blur(box, size, i => P[i] && P[i] !== id);
      const own = [...new Set(allowed[id])].filter(c => sizes[id].has(c));
      const index = list.length;
      const colours = [];
      for (const c of own) {
        const rival = own.length > 1 ? blur(box, size, i => P[i] === id && C[i] !== c) : null;
        g.fill(band);
        for (let z = 1; z < size[2] - 1; z++) for (let y = 1; y < size[1] - 1; y++) for (let x = 1; x < size[0] - 1; x++) {
          const s = x + y * size[0] + z * size[0] * size[1];
          const i = box[0] + x + (box[1] + y) * nx + (box[2] + z) * nx * ny;
          let value = Math.max(F[i], (others[s] - (0.5 - shift)) * 2 * h);
          if (rival) value = Math.max(value, (rival[s] - 0.5) * 2 * h);
          g[i] = value === 0 ? 1e-5 : value;
        }
        let mesh = Core.polygonise(g, nx, ny, nz, h, origin, box, end);
        if (!mesh.f.length) continue;
        Core.smooth(mesh, Q.smooth);
        mesh = dropSpecks(Core.decimate(mesh, Q.tol * h));
        if (!mesh.f.length) continue;
        for (const pl of flats.get(id) || []) flattenFace(mesh, pl, h);
        colours.push(colourOf(paintNames[c]));
        parts.push({ piece: index, name: paintNames[c], colour: colourOf(paintNames[c]), v: mesh.v, f: mesh.f });
      }
      if (!colours.length) continue;
      const mate = mates.get(id);
      let flat = null;
      // lay the piece on the joint it shares with its largest neighbour
      let largest = 0;
      for (const [key, pts] of joints) {
        const [a, b] = key.split(':').map(Number);
        if ((a !== id && b !== id) || pts.length <= largest) continue;
        largest = pts.length;
        const sum = [0, 0, 0];
        for (const q of pts) for (let k = 0; k < 3; k++) sum[k] += q[3 + k] * (a === id ? 1 : -1);
        flat = unit(sum);
      }
      list.push({
        name: pieces[id].name, colours, flat,
        centre: [0, 1, 2].map(a => origin[a] + h * r.sum[a] / r.size - centre[a]),
        pull: direction.get(id) || null, trimmed: pieces[id].trimmed || 0,
        mate: mate ? pieces[mate.b].name : null, ml: r.size * voxelMl / 1000
      });
    }
    say(1, 'Done');
    return { organ: organ.key, parts, pieces: list, magnets, notes: [...new Set(notes)], voxel: h, timings, centre };
  }

  /* Voxel steps leave the face where two halves meet slightly rippled. Vertices that lie on that face
     (close to the plane and with a normal square to it) are put exactly on one plane. */
  function flattenFace({ v, f }, { n, d }, h) {
    const nv = v.length / 3, nrm = new Float64Array(nv * 3);
    for (let i = 0; i < f.length; i += 3) {
      const a = f[i] * 3, b = f[i + 1] * 3, c = f[i + 2] * 3;
      const ux = v[b] - v[a], uy = v[b + 1] - v[a + 1], uz = v[b + 2] - v[a + 2], wx = v[c] - v[a], wy = v[c + 1] - v[a + 1], wz = v[c + 2] - v[a + 2];
      const x = uy * wz - uz * wy, y = uz * wx - ux * wz, z = ux * wy - uy * wx;
      for (const k of [a, b, c]) { nrm[k] += x; nrm[k + 1] += y; nrm[k + 2] += z; }
    }
    const dist = i => n[0] * v[i * 3] + n[1] * v[i * 3 + 1] + n[2] * v[i * 3 + 2];
    const on = [];
    for (let i = 0; i < nv; i++) {
      const l = Math.hypot(nrm[i * 3], nrm[i * 3 + 1], nrm[i * 3 + 2]) || 1;
      if (Math.abs((nrm[i * 3] * n[0] + nrm[i * 3 + 1] * n[1] + nrm[i * 3 + 2] * n[2]) / l) > 0.9 && Math.abs(dist(i) - d) < 1.5 * h) on.push(i);
    }
    if (on.length < 20) return;
    // the face may sit a little either side of the plane (the gap between mates): two groups, by which side of it they are on
    for (const sign of [-1, 1]) {
      const group = on.filter(i => (dist(i) - d) * sign > 0);
      if (group.length < 20) continue;
      const ds = group.map(dist).sort((a, b) => a - b), at = ds[ds.length >> 1];
      for (const i of group) if (Math.abs(dist(i) - at) < 0.8 * h) { const m = at - dist(i); v[i * 3] += n[0] * m; v[i * 3 + 1] += n[1] * m; v[i * 3 + 2] += n[2] * m; }
    }
  }

  /* Remove tiny separate shells left over at colour and piece boundaries. */
  function dropSpecks({ v, f }) {
    const parent = new Int32Array(v.length / 3).map((x, i) => i);
    const find = i => { while (parent[i] !== i) i = parent[i] = parent[parent[i]]; return i; };
    for (let t = 0; t < f.length; t += 3) { parent[find(f[t])] = find(f[t + 1]); parent[find(f[t + 1])] = find(f[t + 2]); }
    const volume = new Map();
    for (let t = 0; t < f.length; t += 3) {
      const a = f[t] * 3, b = f[t + 1] * 3, c = f[t + 2] * 3, root_ = find(f[t]);
      const six = v[a] * (v[b + 1] * v[c + 2] - v[b + 2] * v[c + 1]) - v[a + 1] * (v[b] * v[c + 2] - v[b + 2] * v[c]) + v[a + 2] * (v[b] * v[c + 1] - v[b + 1] * v[c]);
      volume.set(root_, (volume.get(root_) || 0) + six / 6);
    }
    const map = new Int32Array(v.length / 3).fill(-1), verts = [], faces = [];
    for (let t = 0; t < f.length; t += 3) {
      if (Math.abs(volume.get(find(f[t]))) < MIN_BIT) continue;
      for (let k = 0; k < 3; k++) {
        let m = map[f[t + k]];
        if (m < 0) { m = map[f[t + k]] = verts.length / 3; verts.push(v[f[t + k] * 3], v[f[t + k] * 3 + 1], v[f[t + k] * 3 + 2]); }
        faces.push(m);
      }
    }
    return { v: Float32Array.from(verts), f: Uint32Array.from(faces) };
  }

  /* Structures that do not touch (the two kidneys, say) are built on grids of their own, so the voxels go to the
     structures and not to the empty space between them. The detail size then stays as fine as asked. */
  function clusters(items, margin) {
    const box = items.map(m => Core.bounds([m.v]));
    const parent = items.map((_, i) => i), find = i => { while (parent[i] !== i) i = parent[i] = parent[parent[i]]; return i; };
    const near = (a, b) => [0, 1, 2].every(k => a.lo[k] - margin <= b.hi[k] && b.lo[k] - margin <= a.hi[k]);
    for (let i = 0; i < items.length; i++) for (let j = i + 1; j < items.length; j++) if (find(i) !== find(j) && near(box[i], box[j])) parent[find(i)] = find(j);
    const groups = new Map();
    items.forEach((m, i) => { const r = find(i); if (!groups.has(r)) groups.set(r, []); groups.get(r).push(m); });
    return [...groups.values()];
  }
  function build(items, opts, progress) {
    const organ = Organs.organs[opts.organ || 'brain'];
    let groups = items.length > 1 ? clusters(items, 2 + (opts.offset === undefined ? 0.4 : opts.offset) * 2) : [items];
    // a group with no structure of its own to make a piece of (only things that join their neighbours) goes with the nearest group
    const solo = g => g.every(m => { const d = (organ.units && organ.units[m.unit]) || (opts.extraUnits && opts.extraUnits[m.unit]); return d && d.join; });
    const centreOf = g => { const b = Core.bounds(g.map(m => m.v)); return b.lo.map((x, a) => (x + b.hi[a]) / 2); };
    for (const g of groups.filter(solo)) {
      const rest = groups.filter(x => x !== g && !solo(x));
      if (!rest.length) { groups = [items]; break; }
      const c = centreOf(g);
      rest.sort((p, q) => Math.hypot(...centreOf(p).map((x, a) => x - c[a])) - Math.hypot(...centreOf(q).map((x, a) => x - c[a])));
      rest[0].push(...g); groups = groups.filter(x => x !== g);
    }
    if (groups.length < 2) return buildOne(items, opts, progress);
    const all = Core.bounds(items.map(m => m.v));
    const lax = [0, 1, 2].reduce((m, k) => Math.abs((opts.left || [1, 0, 0])[k]) > Math.abs((opts.left || [1, 0, 0])[m]) ? k : m, 0);
    const sub = Object.assign({}, opts, { midLeft: (all.lo[lax] + all.hi[lax]) / 2 });
    const results = groups.map((g, k) => buildOne(g, sub, progress && ((x, t) => progress((k + x) / groups.length, t))));
    const out = { organ: organ.key, parts: [], pieces: [], magnets: [], notes: [], voxel: 0, timings: [] };
    let ml = 0; const com = [0, 0, 0];
    for (const r of results) {
      const offset = out.pieces.length;
      for (const p of r.parts) out.parts.push(Object.assign(p, { piece: p.piece + offset }));
      for (const p of r.pieces) { p.centre = p.centre.map((x, a) => x + r.centre[a]); out.pieces.push(p); ml += p.ml; for (let a = 0; a < 3; a++) com[a] += p.centre[a] * p.ml; }
      out.magnets.push(...r.magnets); out.notes.push(...r.notes); out.timings.push(...r.timings);
      out.voxel = Math.max(out.voxel, r.voxel);
    }
    const centre = com.map(x => x / (ml || 1));
    for (const p of out.pieces) p.centre = p.centre.map((x, a) => x - centre[a]);
    out.notes = [...new Set(out.notes)];
    return out;
  }

  root.Kit = { build, classify, PAINTS, DEFAULT_SPLIT, organs: Organs.organs, detect: Organs.detect };
  if (typeof module !== 'undefined') module.exports = root.Kit;
})(typeof self !== 'undefined' ? self : this);
