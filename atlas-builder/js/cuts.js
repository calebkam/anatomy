/* Plane cuts and magnet pockets, done exactly with the Manifold kernel.
   Works on the closed meshes made by "Build solid". No DOM.

   cut    : { n:[x,y,z] unit normal, d } - the plane n.x = d, in model millimetres
   magnet : { kind:'cut'|'joint'|'surface', p:[x,y,z], n:[x,y,z], shape:'round'|'block',
              dia, w, l, depth, clear, turn }
            'cut' pockets go both ways from the plane; 'joint' pockets go both ways across the
            faces of two take-apart pieces; 'surface' pockets go inward from p, where n points
            out of the surface.
   meshes loaded with a `piece` number stay separate objects. */
(function (root) {
  'use strict';
  const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const unit = a => { const l = Math.hypot(...a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
  function basis(n) {
    const u = unit(cross(Math.abs(n[2]) < 0.9 ? [0, 0, 1] : [1, 0, 0], n));
    return [u, cross(n, u)];
  }
  const frame = (u, v, n, p) => [u[0], u[1], u[2], 0, v[0], v[1], v[2], 0, n[0], n[1], n[2], 0, p[0], p[1], p[2], 1];

  /* The solid builder's meshes are far denser than any printer. This tolerance (mm) is
     well under a layer height and roughly halves the work for every cut. */
  const TOLERANCE = 0.08;

  /* Separate lumps of a piece, treating parts that touch (within about 1 mm) as one. Returns the lump of every vertex and each lump's volume. */
  function analyse(meshes) {
    const total = meshes.reduce((s, m) => s + m.v.length / 3, 0);
    const parent = new Int32Array(total).map((x, i) => i);
    const find = i => { while (parent[i] !== i) i = parent[i] = parent[parent[i]]; return i; };
    const join = (a, b) => { parent[find(a)] = find(b); };
    // two grids half a cell apart, so near neighbours share a cell in at least one
    const grids = [new Map(), new Map()], cell = 1;
    let base = 0;
    for (const { v, f } of meshes) {
      for (let t = 0; t < f.length; t += 3) { join(base + f[t], base + f[t + 1]); join(base + f[t], base + f[t + 2]); }
      for (let i = 0; i < v.length; i += 3) grids.forEach((grid, g) => {
        const at = a => Math.floor(v[i + a] / cell + g / 2) + 4096;
        const key = at(0) + 8192 * (at(1) + 8192 * at(2)), other = grid.get(key);
        if (other === undefined) grid.set(key, base + i / 3); else join(base + i / 3, other);
      });
      base += v.length / 3;
    }
    const volume = new Map();
    base = 0;
    for (const { v, f } of meshes) {
      for (let t = 0; t < f.length; t += 3) {
        const a = f[t] * 3, b = f[t + 1] * 3, c = f[t + 2] * 3, root = find(base + f[t]);
        const six = v[a] * (v[b + 1] * v[c + 2] - v[b + 2] * v[c + 1]) - v[a + 1] * (v[b] * v[c + 2] - v[b + 2] * v[c]) + v[a + 2] * (v[b] * v[c + 1] - v[b + 1] * v[c]);
        volume.set(root, (volume.get(root) || 0) + six / 6);
      }
      base += v.length / 3;
    }
    return { find, volume };
  }
  /* Number of separate lumps over 2 mm3. */
  function lumps(meshes) { return [...analyse(meshes).volume.values()].filter(x => x > 2).length; }

  /* Delete the lumps of a piece that are smaller than `frac` of its largest lump: loose bits attached to nothing.
     Returns the remaining parts, how many lumps went and how much volume (mm3) they held. */
  function trim(meshes, frac) {
    const { find, volume } = analyse(meshes);
    const biggest = Math.max(0, ...volume.values());
    const gone = new Set([...volume].filter(([, vol]) => vol < frac * biggest).map(([r]) => r));
    if (!gone.size || !(biggest > 0)) return { parts: meshes, dropped: 0, volume: 0 };
    let base = 0, lost = 0;
    const parts = meshes.map(m => {
      const keep = [], renum = new Int32Array(m.v.length / 3).fill(-1), v = [];
      for (let t = 0; t < m.f.length; t += 3) {
        if (gone.has(find(base + m.f[t]))) continue;
        for (let k = 0; k < 3; k++) {
          const x = m.f[t + k];
          if (renum[x] < 0) { renum[x] = v.length / 3; v.push(m.v[x * 3], m.v[x * 3 + 1], m.v[x * 3 + 2]); }
          keep.push(renum[x]);
        }
      }
      base += m.v.length / 3;
      return Object.assign({}, m, { v: new Float32Array(v), f: new Uint32Array(keep) });
    });
    for (const r of gone) lost += Math.max(0, volume.get(r));
    return { parts: parts.filter(p => p.f.length), dropped: gone.size, volume: lost };
  }


  /* ---------- engraved labels ---------- */
  /* A plain stroke font on a 4 x 6 grid (capitals, digits, a few marks). Strokes are thickened into printable letters. */
  const O_ = [[1, 0], [0, 1], [0, 5], [1, 6], [3, 6], [4, 5], [4, 1], [3, 0], [1, 0]];
  const P_ = [[0, 0], [0, 6], [3, 6], [4, 5], [4, 4], [3, 3], [0, 3]];
  const GLYPHS = {
    A: [[[0, 0], [2, 6], [4, 0]], [[0.8, 2], [3.2, 2]]],
    B: [[[0, 0], [0, 6], [3, 6], [4, 5], [4, 4], [3, 3], [0, 3]], [[3, 3], [4, 2], [4, 1], [3, 0], [0, 0]]],
    C: [[[4, 5], [3, 6], [1, 6], [0, 5], [0, 1], [1, 0], [3, 0], [4, 1]]],
    D: [[[0, 0], [0, 6], [2.5, 6], [4, 4.5], [4, 1.5], [2.5, 0], [0, 0]]],
    E: [[[4, 6], [0, 6], [0, 0], [4, 0]], [[0, 3], [3, 3]]],
    F: [[[4, 6], [0, 6], [0, 0]], [[0, 3], [3, 3]]],
    G: [[[4, 5], [3, 6], [1, 6], [0, 5], [0, 1], [1, 0], [3, 0], [4, 1], [4, 3], [2, 3]]],
    H: [[[0, 0], [0, 6]], [[4, 0], [4, 6]], [[0, 3], [4, 3]]],
    I: [[[1, 6], [3, 6]], [[2, 6], [2, 0]], [[1, 0], [3, 0]]],
    J: [[[4, 6], [4, 1], [3, 0], [1, 0], [0, 1]]],
    K: [[[0, 0], [0, 6]], [[4, 6], [0, 2.5]], [[1.2, 3.6], [4, 0]]],
    L: [[[0, 6], [0, 0], [4, 0]]],
    M: [[[0, 0], [0, 6], [2, 3], [4, 6], [4, 0]]],
    N: [[[0, 0], [0, 6], [4, 0], [4, 6]]],
    O: [O_],
    P: [P_],
    Q: [O_, [[2.5, 2], [4, 0]]],
    R: [P_, [[2, 3], [4, 0]]],
    S: [[[4, 5], [3, 6], [1, 6], [0, 5], [0, 4], [1, 3], [3, 3], [4, 2], [4, 1], [3, 0], [1, 0], [0, 1]]],
    T: [[[0, 6], [4, 6]], [[2, 6], [2, 0]]],
    U: [[[0, 6], [0, 1], [1, 0], [3, 0], [4, 1], [4, 6]]],
    V: [[[0, 6], [2, 0], [4, 6]]],
    W: [[[0, 6], [1, 0], [2, 3], [3, 0], [4, 6]]],
    X: [[[0, 6], [4, 0]], [[4, 6], [0, 0]]],
    Y: [[[0, 6], [2, 3], [4, 6]], [[2, 3], [2, 0]]],
    Z: [[[0, 6], [4, 6], [0, 0], [4, 0]]],
    0: [O_],
    1: [[[1, 5], [2, 6], [2, 0]], [[1, 0], [3, 0]]],
    2: [[[0, 5], [1, 6], [3, 6], [4, 5], [4, 4], [0, 0], [4, 0]]],
    3: [[[0, 5], [1, 6], [3, 6], [4, 5], [4, 4], [3, 3], [1.5, 3]], [[3, 3], [4, 2], [4, 1], [3, 0], [1, 0], [0, 1]]],
    4: [[[3, 0], [3, 6], [0, 2], [4, 2]]],
    5: [[[4, 6], [0, 6], [0, 3], [3, 3], [4, 2], [4, 1], [3, 0], [1, 0], [0, 1]]],
    6: [[[4, 5], [3, 6], [1, 6], [0, 5], [0, 1], [1, 0], [3, 0], [4, 1], [4, 2], [3, 3], [0, 3]]],
    7: [[[0, 6], [4, 6], [1.5, 0]]],
    8: [[[1, 3], [0, 4], [0, 5], [1, 6], [3, 6], [4, 5], [4, 4], [3, 3], [1, 3], [0, 2], [0, 1], [1, 0], [3, 0], [4, 1], [4, 2], [3, 3]]],
    9: [[[0, 1], [1, 0], [3, 0], [4, 1], [4, 5], [3, 6], [1, 6], [0, 5], [0, 4], [1, 3], [4, 3]]],
    '-': [[[0.5, 3], [3.5, 3]]],
    '.': [[[2, 0], [2, 0.5]]],
    '/': [[[0, 0], [4, 6]]]
  };
  const ADVANCE = 5.2;
  /* Text to what the font can draw: capitals, digits, space, - . / */
  const clean = s => String(s || '').toUpperCase().replace(/[^A-Z0-9 .\/-]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 24);

  function create(wasm) {
    const { Manifold, CrossSection, Mesh } = wasm;
    let base = [], plain = [];   // plain: the solid as built; base: the same with labels engraved when asked
    const shapes = new Map();   // text shapes live across cuts; freed when a new solid is loaded

    /* Kernel objects live in WebAssembly memory and must be freed by hand. */
    function scope(fn) {
      const bin = [];
      try { return fn(x => (bin.push(x), x)); }
      finally { bin.forEach(x => x.delete()); }
    }
    const boxed = m => ({ m, box: m.boundingBox() });
    const overlap = (a, b) => [0, 1, 2].every(i => a.min[i] <= b.max[i] && b.min[i] <= a.max[i]);

    const toManifold = m => new Manifold(new Mesh({ numProp: 3, vertProperties: Float32Array.from(m.v), triVerts: Uint32Array.from(m.f) }));
    const toArrays = m => {
      const g = m.getMesh(), n = g.numProp, count = g.vertProperties.length / n;
      const v = new Float32Array(count * 3);
      for (let i = 0; i < count; i++) for (let c = 0; c < 3; c++) v[i * 3 + c] = g.vertProperties[i * n + c];
      return { v, f: Uint32Array.from(g.triVerts) };
    };

    /* The pocket shape, grown sideways by `grow`, spanning z0..z1 along the magnet axis. */
    function prism(t, mag, grow, z0, z1) {
      const c = mag.clear;
      let s = mag.shape === 'block'
        ? t(t(Manifold.cube([mag.w + c + 2 * grow, mag.l + c + 2 * grow, z1 - z0], true)).translate([0, 0, (z0 + z1) / 2]))
        : t(t(Manifold.cylinder(z1 - z0, (mag.dia + c) / 2 + grow, (mag.dia + c) / 2 + grow, 64)).translate([0, 0, z0]));
      if (mag.turn) s = t(s.rotate([0, 0, mag.turn]));
      const n = unit(mag.n), [u, v] = basis(n);
      return t(s.transform(frame(u, v, n, mag.p)));
    }
    const depthOf = mag => mag.depth + mag.clear;
    /* take-apart faces stand JOINT_GAP either side of the joint */
    const JOINT_GAP = 0.1;
    const pocket = (t, mag) => mag.kind === 'cut' ? prism(t, mag, 0, -depthOf(mag), depthOf(mag))
      : mag.kind === 'joint' ? prism(t, mag, 0, -depthOf(mag) - JOINT_GAP, depthOf(mag) + JOINT_GAP)
      : prism(t, mag, 0, -depthOf(mag), 1.5);

    /* True when at least `wall` mm of material surrounds the pocket. `pool` need only
       cover the neighbourhood of the pocket. Colour parts do not overlap, so their
       shares of the required volume add up. */
    function sound(mag, wall, pool) {
      return scope(t => {
        const h = depthOf(mag);
        if (mag.kind === 'joint') {
          // material on both sides, leaving out the seam between the two pieces
          const seam = 0.6;
          let total = 0, inside = 0;
          for (const [z0, z1] of [[seam, h + wall], [-(h + wall), -seam]]) {
            const need = prism(t, mag, wall, z0, z1), box = need.boundingBox();
            total += need.volume();
            for (const part of pool) if (overlap(part.box, box)) inside += t(need.intersect(part.m)).volume();
          }
          return total - inside < total * 0.03;
        }
        const need = mag.kind === 'cut' ? prism(t, mag, wall, -(h + wall), h + wall) : prism(t, mag, wall, -(h + wall), -Math.min(wall, h / 2));
        const total = need.volume(), box = need.boundingBox();
        let inside = 0;
        for (const part of pool) if (overlap(part.box, box)) inside += t(need.intersect(part.m)).volume();
        return total - inside < total * 0.004;
      });
    }
    /* The model within `reach` of a cut plane: much smaller, so checks against it are quick. */
    function slab(t, cut, reach) {
      const n = unit(cut.n), pool = [];
      for (const part of base) {
        const near = t(t(part.m.trimByPlane(n, cut.d - reach)).trimByPlane(n.map(x => -x), -(cut.d + reach)));
        if (!near.isEmpty()) pool.push(boxed(near));
      }
      return pool;
    }
    const radius = m => m.shape === 'block' ? Math.hypot(m.w + m.clear, m.l + m.clear) / 2 : (m.dia + m.clear) / 2;
    const clashes = (a, list, wall) => list.some(b => b !== a &&
      Math.hypot(a.p[0] - b.p[0], a.p[1] - b.p[1], a.p[2] - b.p[2]) < radius(a) + radius(b) + wall / 2);
    const nearOtherCut = (m, cuts, wall) => cuts.some((c, i) => i !== m.cut &&
      Math.abs(dot(unit(c.n), m.p) - c.d) < radius(m) * Math.sqrt(Math.max(0, 1 - dot(unit(c.n), unit(m.n)) ** 2)) + wall / 2);

    function load(meshes) {
      shapes.forEach(s => s.cs.delete());
      shapes.clear();
      unlabel();
      plain.forEach(p => p.m.delete());
      base = plain = [];
      plain = meshes.map(mesh => scope(t => Object.assign(boxed(t(toManifold(mesh)).simplify(TOLERANCE)), { piece: mesh.piece })));
      base = plain;
    }

    function check(magnets, cuts, wall) {
      return scope(t => {
        const slabs = new Map();
        return magnets.map(m => {
          let pool = base;
          if (m.kind === 'cut') {
            const reach = depthOf(m) + wall + 0.5, key = m.cut + ':' + reach;
            if (!slabs.has(key)) slabs.set(key, slab(t, cuts[m.cut], reach));
            pool = slabs.get(key);
          }
          if (!sound(m, wall, pool)) return 'Less than the minimum wall around it, or it breaks through.';
          if (clashes(m, magnets, wall)) return 'Overlaps another pocket.';
          if (m.kind === 'cut' && nearOtherCut(m, cuts, wall)) return 'Too close to another cut.';
          return '';
        });
      });
    }


    /* Letters as a 2D shape centred on the origin, h tall. */
    function textShape(text, h) {
      const key = text + '|' + h;
      if (shapes.has(key)) return shapes.get(key);
      const s = h / 6, r = Math.max(0.7, h * 0.18) / 2;
      const w = (text.length * ADVANCE - (ADVANCE - 4)) * s;
      const cs = scope(t => {
        const bits = [];
        [...text].forEach((ch, k) => {
          for (const line of GLYPHS[ch] || []) {
            const pts = line.map(p => [(p[0] + k * ADVANCE) * s, p[1] * s]);
            pts.forEach(p => bits.push(t(CrossSection.circle(r, 12)).translate(p)));
            for (let i = 0; i + 1 < pts.length; i++) {
              const [a, b] = [pts[i], pts[i + 1]], dx = b[0] - a[0], dy = b[1] - a[1], L = Math.hypot(dx, dy) || 1, nx = -dy / L * r, ny = dx / L * r;
              bits.push(new CrossSection([[[a[0] - nx, a[1] - ny], [b[0] - nx, b[1] - ny], [b[0] + nx, b[1] + ny], [a[0] + nx, a[1] + ny]]]));
            }
          }
        });
        bits.forEach(b => t(b));
        let u = CrossSection.union(bits).translate([-w / 2, -h / 2]);
        return u;
      });
      const out = { cs, w: w + 2 * r, h: h + 2 * r };
      shapes.set(key, out);
      return out;
    }

    /* ---------- numbers sunk into the outside of structures ---------- */
    let labelled = [];   // solids made by label(); freed by unlabel()
    function unlabel() {
      labelled.forEach(m => m.delete());
      labelled = [];
      base = plain;
    }

    /* A grid of the solid's triangles, for short ray tests. */
    function triGrid() {
      const cell = 5;
      let count = 0;
      const mesh = plain.map(p => { const a = toArrays(p.m); count += a.f.length / 3; return a; });
      const T = new Float32Array(count * 9), N = new Float32Array(count * 3), G = new Uint8Array(count), grid = new Map();
      const key = (x, y, z) => ((x + 2048) * 4096 + (y + 2048)) * 4096 + (z + 2048);
      let id = 0;
      mesh.forEach(({ v, f }, g) => {
        for (let k = 0; k < f.length; k += 3, id++) {
          const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
          for (let c = 0; c < 3; c++) for (let a = 0; a < 3; a++) {
            const x = v[f[k + c] * 3 + a];
            T[id * 9 + c * 3 + a] = x;
            if (x < lo[a]) lo[a] = x;
            if (x > hi[a]) hi[a] = x;
          }
          const o = id * 9, e1 = [T[o + 3] - T[o], T[o + 4] - T[o + 1], T[o + 5] - T[o + 2]], e2 = [T[o + 6] - T[o], T[o + 7] - T[o + 1], T[o + 8] - T[o + 2]];
          const nn = unit(cross(e1, e2));
          N[id * 3] = nn[0]; N[id * 3 + 1] = nn[1]; N[id * 3 + 2] = nn[2];
          G[id] = g;
          const a0 = lo.map(x => Math.floor(x / cell)), a1 = hi.map(x => Math.floor(x / cell));
          for (let x = a0[0]; x <= a1[0]; x++) for (let y = a0[1]; y <= a1[1]; y++) for (let z = a0[2]; z <= a1[2]; z++) {
            const kk = key(x, y, z), list = grid.get(kk);
            if (list) list.push(id); else grid.set(kk, [id]);
          }
        }
      });
      const stamp = new Uint32Array(count);
      let round = 0;
      /* nearest triangle along o + t d, t up to tmax: { t, g, n, front } or null */
      function cast(o, d, tmax) {
        round++;
        let best = null;
        for (let s = 0; s <= tmax + 1.25; s += 1.25) {
          const list = grid.get(key(Math.floor((o[0] + d[0] * s) / cell), Math.floor((o[1] + d[1] * s) / cell), Math.floor((o[2] + d[2] * s) / cell)));
          if (list) for (const i of list) {
            if (stamp[i] === round) continue;
            stamp[i] = round;
            const q = i * 9;
            const e1x = T[q + 3] - T[q], e1y = T[q + 4] - T[q + 1], e1z = T[q + 5] - T[q + 2];
            const e2x = T[q + 6] - T[q], e2y = T[q + 7] - T[q + 1], e2z = T[q + 8] - T[q + 2];
            const px = d[1] * e2z - d[2] * e2y, py = d[2] * e2x - d[0] * e2z, pz = d[0] * e2y - d[1] * e2x;
            const det = e1x * px + e1y * py + e1z * pz;
            if (Math.abs(det) < 1e-12) continue;
            const sx = o[0] - T[q], sy = o[1] - T[q + 1], sz = o[2] - T[q + 2];
            const u = (sx * px + sy * py + sz * pz) / det;
            if (u < 0 || u > 1) continue;
            const qx = sy * e1z - sz * e1y, qy = sz * e1x - sx * e1z, qz = sx * e1y - sy * e1x;
            const w = (d[0] * qx + d[1] * qy + d[2] * qz) / det;
            if (w < 0 || u + w > 1) continue;
            const t = (e2x * qx + e2y * qy + e2z * qz) / det;
            if (t > 1e-4 && t <= tmax && (!best || t < best.t)) best = { t, g: G[i], n: [N[i * 3], N[i * 3 + 1], N[i * 3 + 2]], front: N[i * 3] * d[0] + N[i * 3 + 1] * d[1] + N[i * 3 + 2] * d[2] < 0 };
          }
          if (best && best.t <= s) break;
        }
        return best;
      }
      return cast;
    }

    /* Sink a number, h mm tall, into the outer surface of each big structure, wherever the real surface of the
       solid is flat and open to the outside. structs: [{ id, group, v, f }] in solid space (group = index of
       the solid's colour mesh). Returns [{ id, num }]. */
    function label({ structs, h, limit = 60 }) {
      unlabel();
      const out = [];
      if (!plain.length || !structs || !structs.length) return out;
      const cast = triGrid();
      let seed = 12345;
      const rand = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
      const R = 4, DEEP = 0.8, UP = 0.5;
      const ranked = structs.map(s => {
        const tri = [];
        let area = 0;
        for (let k = 0; k < s.f.length; k += 3) {
          const a = [0, 1, 2].map(c => s.v[s.f[k] * 3 + c]), b = [0, 1, 2].map(c => s.v[s.f[k + 1] * 3 + c]), c3 = [0, 1, 2].map(c => s.v[s.f[k + 2] * 3 + c]);
          const cr = cross([b[0] - a[0], b[1] - a[1], b[2] - a[2]], [c3[0] - a[0], c3[1] - a[1], c3[2] - a[2]]), ar = Math.hypot(...cr) / 2;
          if (ar > 0) { area += ar; tri.push({ a, b, c: c3, n: unit(cr), cum: area }); }
        }
        return { s, tri, area };
      }).sort((a, b) => b.area - a.area).slice(0, limit);
      const placed = [];
      const texts = new Map();
      scope(t => {
        for (const { s, tri, area } of ranked) {
          const num = out.length + 1, text = String(num), shape = textShape(text, h);
          if (area < shape.w * shape.h * 3 || !tri.length) continue;
          // candidate spots: area-weighted points that sit among points of about the same direction
          const pts = [];
          for (let i = 0; i < 300; i++) {
            const r = rand() * area;
            let lo = 0, hi = tri.length - 1;
            while (lo < hi) { const mid = (lo + hi) >> 1; if (tri[mid].cum < r) lo = mid + 1; else hi = mid; }
            const T = tri[lo];
            let u = rand(), v = rand();
            if (u + v > 1) { u = 1 - u; v = 1 - v; }
            pts.push({ p: [0, 1, 2].map(c => T.a[c] + (T.b[c] - T.a[c]) * u + (T.c[c] - T.a[c]) * v), n: T.n });
          }
          const reachR = Math.max(shape.w, shape.h) * 0.6;
          pts.forEach(a => { a.flat = pts.reduce((c, b) => c + (dot(a.n, b.n) > 0.95 && Math.abs(dot(a.n, [0, 1, 2].map(k => b.p[k] - a.p[k]))) < 0.4 && Math.hypot(b.p[0] - a.p[0], b.p[1] - a.p[1], b.p[2] - a.p[2]) < reachR ? 1 : 0), 0); });
          pts.sort((a, b) => b.flat - a.flat);
          const failed = [];
          for (const cand of pts.slice(0, 60)) {
            if (failed.some(q => Math.hypot(q[0] - cand.p[0], q[1] - cand.p[1], q[2] - cand.p[2]) < shape.w * 0.6)) continue;
            failed.push(cand.p);
            const first = cast([0, 1, 2].map(k => cand.p[k] + cand.n[k] * R), cand.n.map(x => -x), R + 4);
            if (!first || !first.front || first.g !== s.group || dot(first.n, cand.n) < 0.9) continue;
            const nS = first.n, o0 = [0, 1, 2].map(k => cand.p[k] + cand.n[k] * R - cand.n[k] * first.t);
            let zt = [-nS[0] * nS[2], -nS[1] * nS[2], 1 - nS[2] * nS[2]];
            if (Math.hypot(...zt) < 0.3) zt = [-nS[0] * nS[1], 1 - nS[1] * nS[1], -nS[2] * nS[1]];
            const up = unit(zt), right = cross(up, nS);
            if (placed.some(q => Math.hypot(q[0] - o0[0], q[1] - o0[1], q[2] - o0[2]) < shape.w + shape.h)) continue;
            // the whole number must lie on solid surface of this colour, near-flat, with nothing above it
            let ok = true;
            for (const [dx, dy] of [[0, 0], [-1, -1], [1, -1], [-1, 1], [1, 1], [0, -1], [0, 1], [-1, 0], [1, 0]]) {
              const at = [0, 1, 2].map(k => o0[k] + right[k] * dx * shape.w / 2 + up[k] * dy * shape.h / 2);
              const down = cast([0, 1, 2].map(k => at[k] + nS[k] * R), nS.map(x => -x), R + 3);
              if (!down || !down.front || down.g !== s.group || Math.abs(down.t - R) > 0.5 || dot(down.n, nS) < 0.9) { ok = false; break; }
              if ((!dx && !dy) || Math.abs(dx) + Math.abs(dy) === 2) {
                const above = cast([0, 1, 2].map(k => at[k] + nS[k] * 0.5), nS, 40);
                if (above) { ok = false; break; }
              }
            }
            if (!ok) continue;
            const solid = t(Manifold.extrude(shape.cs, DEEP + UP));
            const moved = t(t(solid.translate([0, 0, -DEEP])).transform(frame(right, up, nS, o0)));
            if (!texts.has(s.group)) texts.set(s.group, []);
            texts.get(s.group).push(moved);
            placed.push(o0);
            out.push({ id: s.id, num });
            break;
          }
        }
        if (!texts.size) return;
        base = plain.map((p, g) => {
          const list = texts.get(g);
          if (!list) return p;
          const result = p.m.subtract(t(Manifold.union(list)));
          labelled.push(result);
          return Object.assign(boxed(result), { piece: p.piece });
        });
      });
      return out;
    }

    function compute({ cuts, magnets, wall, drop }) {
      const warnings = check(magnets, cuts, wall);
      // Big models fill the WASM memory if every in-between solid is kept until the end (the engine then fails with
      // "table index is out of bounds"), so solids made here are freed as soon as they have been used.
      const live = new Set();
      const keep = m => { live.add(m); return m; };
      const free = m => { if (live.delete(m)) m.delete(); };
      return scope(t => { try {
        const holes = magnets.length ? t(Manifold.union(magnets.map(m => pocket(t, m)))) : null;
        const holeBox = holes && holes.boundingBox();
        const groups = new Map();
        base.forEach((p, i) => {
          if (!groups.has(p.piece)) groups.set(p.piece, { key: '', piece: p.piece, parts: [] });
          groups.get(p.piece).parts.push({ i, m: holes && overlap(p.box, holeBox) ? keep(p.m.subtract(holes)) : p.m });
        });
        let pieces = [...groups.values()];
        for (const cut of cuts) {
          const n = unit(cut.n), next = [];
          for (const piece of pieces) {
            const sides = [[], []];
            for (const part of piece.parts) {
              part.m.splitByPlane(n, cut.d).forEach((half, s) => {
                if (!half.isEmpty() && half.volume() > 0.5) sides[s].push({ i: part.i, m: keep(half) });
                else half.delete();
              });
              free(part.m);
            }
            sides.forEach((parts, s) => { if (parts.length) next.push({ key: piece.key + (s ? '-' : '+'), piece: piece.piece, parts }); });
          }
          pieces = next;
        }
        return {
          warnings,
          pieces: pieces.map(piece => {
            let parts = piece.parts.map(p => Object.assign({ i: p.i }, toArrays(p.m)));
            let ml = piece.parts.reduce((s, p) => s + p.m.volume(), 0) / 1000, dropped = 0;
            piece.parts.forEach(p => free(p.m));
            if (drop > 0 && cuts.length) { const r = trim(parts, drop); parts = r.parts; dropped = r.dropped; ml = Math.max(0, ml - r.volume / 1000); }
            return {
              key: piece.key, piece: piece.piece, parts, dropped,
              bodies: lumps(parts),
              ml,
              flat: flatFace(parts, cuts)
            };
          })
        };
      } finally { live.forEach(m => m.delete()); live.clear(); } });
    }

    /* Outward direction of the largest cut face of a piece, so it can be laid on it. */
    function flatFace(parts, cuts) {
      let best = null, most = 1;
      for (const cut of cuts) {
        const n = unit(cut.n), area = [0, 0];
        for (const { v, f } of parts) {
          const on = new Uint8Array(v.length / 3);
          for (let i = 0; i < on.length; i++) on[i] = Math.abs(n[0] * v[i * 3] + n[1] * v[i * 3 + 1] + n[2] * v[i * 3 + 2] - cut.d) <= 0.02;
          for (let t = 0; t < f.length; t += 3) {
            if (!(on[f[t]] && on[f[t + 1]] && on[f[t + 2]])) continue;
            const p = [0, 1, 2].map(k => [v[f[t + k] * 3], v[f[t + k] * 3 + 1], v[f[t + k] * 3 + 2]]);
            const c = cross([0, 1, 2].map(a => p[1][a] - p[0][a]), [0, 1, 2].map(a => p[2][a] - p[0][a]));
            area[dot(c, n) > 0 ? 0 : 1] += Math.hypot(...c) / 2;
          }
        }
        for (const s of [0, 1]) if (area[s] > most) { most = area[s]; best = n.map(x => s ? -x : x); }
      }
      return best;
    }

    /* Pick up to `count` well separated pocket positions on each region of each cut face. */
    function auto({ cuts, spec, count, wall, avoid = [], max = 32 }) {   // max: per cut face, so early cuts cannot use up the rest
      const found = [];
      cuts.forEach((cut, index) => scope(t => {
        const first = found.length;
        const n = unit(cut.n), [u, v] = basis(n), origin = n.map(x => x * cut.d);
        const probe = Object.assign({}, spec, { kind: 'cut', cut: index, n });
        const inset = (probe.shape === 'block' ? Math.min(probe.w, probe.l) : probe.dia) / 2 + probe.clear / 2 + wall;
        const reach = depthOf(probe) + wall;
        const pool = slab(t, cut, reach + 0.5);
        if (!pool.length) return;
        // rotate so the cut plane becomes z = 0
        const toFlat = [u[0], v[0], n[0], 0, u[1], v[1], n[1], 0, u[2], v[2], n[2], 0,
          -dot(u, origin), -dot(v, origin), -dot(n, origin), 1];
        const flat = pool.map(p => t(p.m.transform(toFlat)));
        // only where there is material right through the pocket depth on both sides;
        // growing each slice a little closes the seams between colour parts
        const SEAM = 0.2;
        const solid = [-reach, -reach / 2, -0.001, 0.001, reach / 2, reach]
          .map(z => t(t(CrossSection.union(flat.map(m => t(m.slice(z))))).offset(SEAM)))
          .reduce((a, s) => t(a.intersect(s)));
        const regions = t(solid.offset(-inset - SEAM, 'Round', 2, 32)).decompose().map(t);
        regions.sort((a, b) => b.area() - a.area());
        for (const region of regions) {
          const rings = region.toPolygons();
          const xs = rings.flat().map(p => p[0]), ys = rings.flat().map(p => p[1]);
          if (!xs.length) continue;
          const lo = [Math.min(...xs), Math.min(...ys)], hi = [Math.max(...xs), Math.max(...ys)];
          const step = Math.max(0.5, Math.max(hi[0] - lo[0], hi[1] - lo[1]) / 40);
          const inside = (x, y) => rings.reduce((odd, r) => r.reduce((o, a, i) => {
            const b = r[(i + 1) % r.length];
            return (a[1] > y) !== (b[1] > y) && x < a[0] + (y - a[1]) / (b[1] - a[1]) * (b[0] - a[0]) ? !o : o;
          }, odd), false);
          const candidates = rings.flat().slice();
          for (let x = lo[0] + step / 2; x < hi[0]; x += step) for (let y = lo[1] + step / 2; y < hi[1]; y += step)
            if (inside(x, y)) candidates.push([x, y]);
          const centre = [(lo[0] + hi[0]) / 2, (lo[1] + hi[1]) / 2];
          const chosen = [];
          for (let tries = 0; chosen.length < count && candidates.length && tries < 20 && found.length - first < max; tries++) {
            // one magnet goes near the middle; more go as far apart as possible
            const score = c => count === 1 ? -Math.hypot(c[0] - centre[0], c[1] - centre[1])
              : chosen.length ? Math.min(...chosen.map(q => Math.hypot(c[0] - q[0], c[1] - q[1])))
              : Math.hypot(c[0] - centre[0], c[1] - centre[1]);
            let bi = 0;
            for (let i = 1; i < candidates.length; i++) if (score(candidates[i]) > score(candidates[bi])) bi = i;
            const c = candidates.splice(bi, 1)[0];
            const p = [0, 1, 2].map(a => origin[a] + u[a] * c[0] + v[a] * c[1]);
            const mag = Object.assign({}, probe, { p });
            if (!clashes(mag, found, wall) && !clashes(mag, avoid, wall) && !nearOtherCut(mag, cuts, wall) && sound(mag, wall, pool)) {
              found.push(mag); chosen.push(c);
            }
          }
        }
      }));
      return found;
    }
    return { load, compute, auto, label, unlabel, toManifold };
  }
  root.Cuts = { create, basis, trim, lumps, GLYPHS, clean };
  if (typeof module !== 'undefined') module.exports = root.Cuts;
})(typeof self !== 'undefined' ? self : this);
