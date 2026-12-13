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
    let base = [];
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
      base.forEach(p => p.m.delete());
      base = [];
      base = meshes.map(mesh => scope(t => Object.assign(boxed(t(toManifold(mesh)).simplify(TOLERANCE)), { piece: mesh.piece })));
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


    /* Letters as a 2D shape, x from 0 to its width, y from 0 to h; mirrored when read from the other side of the plane. */
    function textShape(text, h, mirror, turn) {
      const key = text + '|' + h + '|' + mirror + '|' + turn;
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
        if (mirror) { const m = u.mirror([1, 0]); u.delete(); u = m; }
        if (turn) { const m = u.rotate(90); u.delete(); u = m; }
        return u;
      });
      const out = turn ? { cs, w: h + 2 * r, h: w + 2 * r } : { cs, w: w + 2 * r, h: h + 2 * r };
      shapes.set(key, out);
      return out;
    }

    /* Debossed labels on the cut faces: each major part gets its name (or its number when the name does not fit)
       sunk into its own cut face, readable when you look at the face from outside the piece. */
    function engraveAll(t, pieces, cuts, opt, magnets) {
      const h = opt.h, depth = 0.6, margin = 1.2, up = 0.3;
      for (const piece of pieces) cuts.forEach((cut, j) => {
        const side = piece.key[j] === '+' ? 1 : -1;
        const n = unit(cut.n), [u, v] = basis(n), origin = n.map(x => x * cut.d);
        const toFlat = [u[0], v[0], n[0], 0, u[1], v[1], n[1], 0, u[2], v[2], n[2], 0, -dot(u, origin), -dot(v, origin), -dot(n, origin), 1];
        const fromFlat = frame(u, v, n, origin);
        const pockets = magnets.filter(m => m.kind === 'cut' && m.cut === j).map(m => [dot(u, m.p) - dot(u, origin), dot(v, m.p) - dot(v, origin), radius(m)]);
        const used = [];
        for (const part of piece.parts) {
          const lab = opt.labels[part.i];
          if (!lab) continue;
          const flat = t(part.m.transform(toFlat)), sec = t(flat.slice(side * 0.02));
          if (sec.isEmpty() || sec.area() < 9 * h * h) continue;
          const regions = t(sec.offset(-margin, 'Round', 2, 16)).decompose().map(t).sort((a, b) => b.area() - a.area());
          let hit = null;
          for (const text of [clean(lab.name), String(lab.num)]) {
            if (!text || hit) continue;
            for (const region of regions) {
              if (hit) continue;
              const rings = region.toPolygons(), all = rings.flat();
              const xs = all.map(p => p[0]), ys = all.map(p => p[1]);
              const lo = [Math.min(...xs), Math.min(...ys)], hi = [Math.max(...xs), Math.max(...ys)];
              // run the text along the longer side of the region
              const turns = hi[1] - lo[1] > hi[0] - lo[0] ? [1, 0] : [0, 1];
              const inside = (x, y) => rings.reduce((odd, r) => r.reduce((o, a, i) => {
                const b = r[(i + 1) % r.length];
                return (a[1] > y) !== (b[1] > y) && x < a[0] + (y - a[1]) / (b[1] - a[1]) * (b[0] - a[0]) ? !o : o;
              }, odd), false);
              const step = Math.max(0.75, Math.max(hi[0] - lo[0], hi[1] - lo[1]) / 36), mid = [(lo[0] + hi[0]) / 2, (lo[1] + hi[1]) / 2], cands = [];
              for (let x = lo[0]; x <= hi[0]; x += step) for (let y = lo[1]; y <= hi[1]; y += step) cands.push([x, y]);
              cands.sort((a, b) => Math.hypot(a[0] - mid[0], a[1] - mid[1]) - Math.hypot(b[0] - mid[0], b[1] - mid[1]));
              for (const turn of turns) {
                const shape = textShape(text, h, side > 0, turn);
                if (hit || region.area() < shape.w * shape.h * 0.6 || shape.w > hi[0] - lo[0] + 0.01 || shape.h > hi[1] - lo[1] + 0.01) continue;
                let tries = 0;
                for (const c of cands) {
                  const x0 = c[0] - shape.w / 2, x1 = c[0] + shape.w / 2, y0 = c[1] - shape.h / 2, y1 = c[1] + shape.h / 2;
                  const rim = [c];   // the whole outline of the text box has to be inside, not just its corners
                  for (let s = 0; s <= 1.0001; s += 1 / Math.max(2, Math.ceil(Math.max(shape.w, shape.h) / 2))) rim.push([x0 + s * (x1 - x0), y0], [x0 + s * (x1 - x0), y1], [x0, y0 + s * (y1 - y0)], [x1, y0 + s * (y1 - y0)]);
                  if (!rim.every(p => inside(p[0], p[1]))) continue;
                  if (used.some(r => x0 < r[2] && x1 > r[0] && y0 < r[3] && y1 > r[1])) continue;
                  if (pockets.some(p => Math.max(x0 - p[0], 0, p[0] - x1) ** 2 + Math.max(y0 - p[1], 0, p[1] - y1) ** 2 < (p[2] + 1) ** 2)) continue;
                  if (++tries > 8) break;
                  const rect = t(t(CrossSection.square([x1 - x0, y1 - y0], false)).translate([x0, y0]));
                  if (t(rect.subtract(region)).area() > 0.01) continue;
                  hit = { shape, c, box: [x0, y0, x1, y1] };
                  break;
                }
              }
            }
          }
          if (!hit) continue;
          used.push(hit.box);
          let solid = t(hit.shape.cs.translate(hit.c)).extrude(depth + up);
          solid = t(solid).translate([0, 0, side > 0 ? -up : -depth]);
          part.m = t(part.m.subtract(t(t(solid).transform(fromFlat))));
        }
      });
    }

    function compute({ cuts, magnets, wall, drop, engrave }) {
      const warnings = check(magnets, cuts, wall);
      return scope(t => {
        const holes = magnets.length ? t(Manifold.union(magnets.map(m => pocket(t, m)))) : null;
        const holeBox = holes && holes.boundingBox();
        const groups = new Map();
        base.forEach((p, i) => {
          if (!groups.has(p.piece)) groups.set(p.piece, { key: '', piece: p.piece, parts: [] });
          groups.get(p.piece).parts.push({ i, m: holes && overlap(p.box, holeBox) ? t(p.m.subtract(holes)) : p.m });
        });
        let pieces = [...groups.values()];
        for (const cut of cuts) {
          const n = unit(cut.n), next = [];
          for (const piece of pieces) {
            const sides = [[], []];
            for (const part of piece.parts) part.m.splitByPlane(n, cut.d).forEach((half, s) => {
              t(half);
              if (!half.isEmpty() && half.volume() > 0.5) sides[s].push({ i: part.i, m: half });
            });
            sides.forEach((parts, s) => { if (parts.length) next.push({ key: piece.key + (s ? '-' : '+'), piece: piece.piece, parts }); });
          }
          pieces = next;
        }
        if (engrave && cuts.length) engraveAll(t, pieces, cuts, engrave, magnets);
        return {
          warnings,
          pieces: pieces.map(piece => {
            let parts = piece.parts.map(p => Object.assign({ i: p.i }, toArrays(p.m)));
            let ml = piece.parts.reduce((s, p) => s + p.m.volume(), 0) / 1000, dropped = 0;
            if (drop > 0 && cuts.length) { const r = trim(parts, drop); parts = r.parts; dropped = r.dropped; ml = Math.max(0, ml - r.volume / 1000); }
            return {
              key: piece.key, piece: piece.piece, parts, dropped,
              bodies: lumps(parts),
              ml,
              flat: flatFace(parts, cuts)
            };
          })
        };
      });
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
    return { load, compute, auto, toManifold };
  }
  root.Cuts = { create, basis, trim, lumps, GLYPHS, clean };
  if (typeof module !== 'undefined') module.exports = root.Cuts;
})(typeof self !== 'undefined' ? self : this);
