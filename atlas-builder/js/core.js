/* Geometry and file writers. No DOM, so it runs in the page, the worker and Node. */
(function (root) {
  'use strict';

  /* ---------- pack decoding (see tools/packlib.py) ---------- */
  function decodePart(p, buf) {
    const dq = new Uint16Array(buf, p.vo, p.vc * 3);
    const v = new Float32Array(p.vc * 3);
    for (let a = 0; a < 3; a++) {
      let acc = 0;
      const span = p.max[a] > p.min[a] ? p.max[a] - p.min[a] : 1;
      for (let i = 0; i < p.vc; i++) {
        acc = (acc + dq[i * 3 + a]) & 0xffff;
        v[i * 3 + a] = p.min[a] + acc / 65535 * span;
      }
    }
    const di = p.w ? new Uint32Array(buf, p.io, p.ic) : new Uint16Array(buf, p.io, p.ic);
    const f = new Uint32Array(p.ic);
    const mod = p.w ? 4294967296 : 65536;
    let acc = 0;
    for (let i = 0; i < p.ic; i++) { acc = (acc + di[i]) % mod; f[i] = acc; }
    return { v, f };
  }

  /* ---------- print transform ----------
     Pack space is metres, Y up. Print space is millimetres, Z up.
     rot = [rx, ry, rz] quarter turns, applied in that order after the Y-up to Z-up swap. */
  function orient(x, y, z, rot) {
    let a = x, b = -z, c = y, t;
    for (let i = 0; i < rot[0]; i++) { t = b; b = -c; c = t; }
    for (let i = 0; i < rot[1]; i++) { t = c; c = -a; a = t; }
    for (let i = 0; i < rot[2]; i++) { t = a; a = -b; b = t; }
    return [a, b, c];
  }
  function toPrint(v, scale, rot) {
    const out = new Float32Array(v.length), k = 1000 * scale;
    for (let i = 0; i < v.length; i += 3) {
      const q = orient(v[i], v[i + 1], v[i + 2], rot);
      out[i] = q[0] * k; out[i + 1] = q[1] * k; out[i + 2] = q[2] * k;
    }
    return out;
  }
  function bounds(list) {
    const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
    for (const v of list) for (let i = 0; i < v.length; i++) {
      const a = i % 3;
      if (v[i] < lo[a]) lo[a] = v[i];
      if (v[i] > hi[a]) hi[a] = v[i];
    }
    return { lo, hi, size: [hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2]] };
  }
  function volume(v, f) {
    let s = 0;
    for (let i = 0; i < f.length; i += 3) {
      const a = f[i] * 3, b = f[i + 1] * 3, c = f[i + 2] * 3;
      s += v[a] * (v[b + 1] * v[c + 2] - v[b + 2] * v[c + 1])
         - v[a + 1] * (v[b] * v[c + 2] - v[b + 2] * v[c])
         + v[a + 2] * (v[b] * v[c + 1] - v[b + 1] * v[c]);
    }
    return s / 6;
  }
  function openEdges(f) {
    const m = new Map();
    for (let i = 0; i < f.length; i += 3) for (let e = 0; e < 3; e++) {
      const a = f[i + e], b = f[i + (e + 1) % 3];
      const k = a < b ? a + ':' + b : b + ':' + a;
      m.set(k, (m.get(k) || 0) + 1);
    }
    let n = 0;
    for (const c of m.values()) if (c !== 2) n++;
    return n;
  }

  /* ---------- solid builder ----------
     Voxelises each colour group to a signed distance field, grows it by `offset` mm,
     trims it against higher priority groups, then re-meshes with marching tetrahedra.
     The result is closed even where the source mesh had holes. */
  function dist2(px, py, pz, t) {
    const ax = t[0], ay = t[1], az = t[2];
    const abx = t[3] - ax, aby = t[4] - ay, abz = t[5] - az;
    const acx = t[6] - ax, acy = t[7] - ay, acz = t[8] - az;
    const apx = px - ax, apy = py - ay, apz = pz - az;
    const d1 = abx * apx + aby * apy + abz * apz, d2 = acx * apx + acy * apy + acz * apz;
    let u = 0, w = 0;
    if (d1 <= 0 && d2 <= 0) { u = 0; w = 0; }
    else {
      const bx = apx - abx, by = apy - aby, bz = apz - abz;
      const d3 = abx * bx + aby * by + abz * bz, d4 = acx * bx + acy * by + acz * bz;
      const cx = apx - acx, cy = apy - acy, cz = apz - acz;
      const d5 = abx * cx + aby * cy + abz * cz, d6 = acx * cx + acy * cy + acz * cz;
      const vc = d1 * d4 - d3 * d2, vb = d5 * d2 - d1 * d6, va = d3 * d6 - d5 * d4;
      if (d3 >= 0 && d4 <= d3) u = 1;
      else if (d6 >= 0 && d5 <= d6) w = 1;
      else if (vc <= 0 && d1 >= 0 && d3 <= 0) u = d1 / (d1 - d3);
      else if (vb <= 0 && d2 >= 0 && d6 <= 0) w = d2 / (d2 - d6);
      else if (va <= 0 && d4 - d3 >= 0 && d5 - d6 >= 0) { w = (d4 - d3) / ((d4 - d3) + (d5 - d6)); u = 1 - w; }
      else { const s = 1 / (va + vb + vc); u = vb * s; w = vc * s; }
    }
    const dx = apx - u * abx - w * acx, dy = apy - u * aby - w * acy, dz = apz - u * abz - w * acz;
    return dx * dx + dy * dy + dz * dz;
  }

  const CORNER = [[0,0,0],[1,0,0],[1,1,0],[0,1,0],[0,0,1],[1,0,1],[1,1,1],[0,1,1]];
  const TETS = [[0,5,1,6],[0,1,2,6],[0,2,3,6],[0,3,7,6],[0,7,4,6],[0,4,5,6]];

  function polygonise(g, nx, ny, nz, h, origin, from, to) {
    const verts = [], faces = [], cache = new Map();
    const total = nx * ny * nz;
    const off = CORNER.map(c => c[0] + c[1] * nx + c[2] * nx * ny);
    const pos = n => [origin[0] + (n % nx) * h, origin[1] + (Math.floor(n / nx) % ny) * h, origin[2] + Math.floor(n / (nx * ny)) * h];
    function edge(a, b) {
      if (a > b) { const t = a; a = b; b = t; }
      const key = a * total + b;
      let id = cache.get(key);
      if (id === undefined) {
        const s = Math.min(0.999, Math.max(0.001, g[a] / (g[a] - g[b])));
        const p = pos(a), q = pos(b);
        id = verts.length / 3;
        verts.push(p[0] + s * (q[0] - p[0]), p[1] + s * (q[1] - p[1]), p[2] + s * (q[2] - p[2]));
        cache.set(key, id);
      }
      return id;
    }
    const n = [0,0,0,0,0,0,0,0];
    const lo = from || [0, 0, 0], hi = to || [nx - 1, ny - 1, nz - 1];
    for (let k = lo[2]; k < hi[2]; k++) for (let j = lo[1]; j < hi[1]; j++) for (let i = lo[0]; i < hi[0]; i++) {
      const base = i + j * nx + k * nx * ny;
      let inside = 0;
      for (let c = 0; c < 8; c++) { n[c] = base + off[c]; if (g[n[c]] < 0) inside++; }
      if (inside === 0 || inside === 8) continue;
      for (const tet of TETS) {
        const inn = [], out = [];
        for (const c of tet) (g[n[c]] < 0 ? inn : out).push(c);
        if (!inn.length || !out.length) continue;
        // direction from inside corners to outside corners, used to orient each triangle
        const dir = [0, 0, 0];
        for (let a = 0; a < 3; a++) {
          for (const c of out) dir[a] += CORNER[c][a] / out.length;
          for (const c of inn) dir[a] -= CORNER[c][a] / inn.length;
        }
        const tri = (a, b, c) => {
          const ux = verts[b*3] - verts[a*3], uy = verts[b*3+1] - verts[a*3+1], uz = verts[b*3+2] - verts[a*3+2];
          const vx = verts[c*3] - verts[a*3], vy = verts[c*3+1] - verts[a*3+1], vz = verts[c*3+2] - verts[a*3+2];
          const dot = (uy*vz - uz*vy) * dir[0] + (uz*vx - ux*vz) * dir[1] + (ux*vy - uy*vx) * dir[2];
          if (dot >= 0) faces.push(a, b, c); else faces.push(a, c, b);
        };
        const E = (x, y) => edge(n[x], n[y]);
        if (inn.length === 1) tri(E(inn[0], out[0]), E(inn[0], out[1]), E(inn[0], out[2]));
        else if (out.length === 1) tri(E(out[0], inn[0]), E(out[0], inn[1]), E(out[0], inn[2]));
        else {
          const a = E(inn[0], out[0]), b = E(inn[0], out[1]), c = E(inn[1], out[1]), d = E(inn[1], out[0]);
          tri(a, b, c); tri(a, c, d);
        }
      }
    }
    return { v: Float32Array.from(verts), f: Uint32Array.from(faces) };
  }

  function smooth(mesh, rounds) {
    const { v, f } = mesh, n = v.length / 3;
    const sum = new Float64Array(n * 3), cnt = new Uint32Array(n);
    for (let r = 0; r < rounds * 2; r++) {
      const k = r % 2 ? -0.53 : 0.5;
      sum.fill(0); cnt.fill(0);
      for (let i = 0; i < f.length; i += 3) for (let e = 0; e < 3; e++) {
        const a = f[i + e], b = f[i + (e + 1) % 3];
        for (let c = 0; c < 3; c++) { sum[a*3+c] += v[b*3+c]; sum[b*3+c] += v[a*3+c]; }
        cnt[a]++; cnt[b]++;
      }
      for (let i = 0; i < n; i++) if (cnt[i]) for (let c = 0; c < 3; c++) v[i*3+c] += k * (sum[i*3+c] / cnt[i] - v[i*3+c]);
    }
  }

  /* Triangle reduction that cannot break a closed surface: an edge is collapsed only
     if its two ends share exactly two neighbours (link condition), no face flips, and
     the surface stays within about `tol` mm (quadric error). */
  function decimate(mesh, tol) {
    const v = mesh.v, nv = v.length / 3;
    let f = Uint32Array.from(mesh.f);
    const Q = new Float64Array(nv * 10);
    const normal = (a, b, c) => {
      const ux = b[0]-a[0], uy = b[1]-a[1], uz = b[2]-a[2], wx = c[0]-a[0], wy = c[1]-a[1], wz = c[2]-a[2];
      return [uy*wz-uz*wy, uz*wx-ux*wz, ux*wy-uy*wx];
    };
    const point = i => [v[i*3], v[i*3+1], v[i*3+2]];
    for (let t = 0; t < f.length; t += 3) {
      const a = point(f[t]), n = normal(a, point(f[t+1]), point(f[t+2]));
      const l = Math.hypot(...n);
      if (!l) continue;
      const p = [n[0]/l, n[1]/l, n[2]/l, 0];
      p[3] = -(p[0]*a[0] + p[1]*a[1] + p[2]*a[2]);
      const q = [p[0]*p[0], p[0]*p[1], p[0]*p[2], p[0]*p[3], p[1]*p[1], p[1]*p[2], p[1]*p[3], p[2]*p[2], p[2]*p[3], p[3]*p[3]];
      for (let c = 0; c < 3; c++) for (let k = 0; k < 10; k++) Q[f[t+c]*10+k] += q[k];
    }
    const error = (q, p) => {
      const [x, y, z] = p;
      return q[0]*x*x + 2*q[1]*x*y + 2*q[2]*x*z + 2*q[3]*x + q[4]*y*y + 2*q[5]*y*z + 2*q[6]*y + q[7]*z*z + 2*q[8]*z + q[9];
    };
    const start = new Uint32Array(nv + 1), fill = new Uint32Array(nv), locked = new Uint8Array(nv), q = new Float64Array(10);
    for (let round = 0; round < 24; round++) {
      const nt = f.length / 3;
      start.fill(0); fill.fill(0); locked.fill(0);
      for (let i = 0; i < f.length; i++) start[f[i] + 1]++;
      for (let i = 0; i < nv; i++) start[i + 1] += start[i];
      const adj = new Uint32Array(f.length);
      for (let i = 0; i < f.length; i++) { const x = f[i]; adj[start[x] + fill[x]++] = (i / 3) | 0; }
      const dead = new Uint8Array(nt);
      const ring = x => {
        const out = [];
        for (let k = start[x]; k < start[x+1]; k++) for (let c = 0; c < 3; c++) {
          const y = f[adj[k]*3+c];
          if (y !== x && !out.includes(y)) out.push(y);
        }
        return out;
      };
      let collapsed = 0;
      for (let i = 0; i < f.length; i++) {
        const a = f[i], b = f[i % 3 === 2 ? i - 2 : i + 1];
        if (a > b || dead[(i / 3) | 0] || locked[a] || locked[b]) continue;
        for (let k = 0; k < 10; k++) q[k] = Q[a*10+k] + Q[b*10+k];
        const pa = point(a), pb = point(b);
        let best = null, cost = tol * tol;
        for (const p of [[(pa[0]+pb[0])/2, (pa[1]+pb[1])/2, (pa[2]+pb[2])/2], pa, pb]) {
          const e = error(q, p);
          if (e <= cost) { cost = e; best = p; }
        }
        if (!best) continue;
        const ra = ring(a), rb = ring(b);
        const shared = ra.filter(x => rb.includes(x));
        if (shared.length !== 2 || shared.some(x => ring(x).length <= 3) || ra.length + rb.length - 4 > 14) continue;
        let flips = false;
        for (const end of [a, b]) {
          for (let k = start[end]; k < start[end+1] && !flips; k++) {
            const t = adj[k]*3, ids = [f[t], f[t+1], f[t+2]];
            if (ids.includes(a) && ids.includes(b)) continue; // this face disappears
            const before = normal(...ids.map(point));
            const after = normal(...ids.map(x => x === end ? best : point(x)));
            const d = before[0]*after[0] + before[1]*after[1] + before[2]*after[2];
            if (d <= 0.3 * Math.hypot(...before) * Math.hypot(...after)) flips = true;
          }
        }
        if (flips) continue;
        v[a*3] = best[0]; v[a*3+1] = best[1]; v[a*3+2] = best[2];
        Q.set(q, a * 10);
        for (let k = start[b]; k < start[b+1]; k++) {
          const t = adj[k]*3;
          if (f[t] === a || f[t+1] === a || f[t+2] === a) dead[t/3] = 1;
          else for (let c = 0; c < 3; c++) if (f[t+c] === b) f[t+c] = a;
        }
        locked[a] = locked[b] = 1;
        for (const x of ra) locked[x] = 1;
        for (const x of rb) locked[x] = 1;
        collapsed++;
      }
      let n = 0;
      for (let t = 0; t < nt; t++) if (!dead[t]) { f.copyWithin(n, t*3, t*3+3); n += 3; }
      f = f.slice(0, n);
      if (collapsed < nt * 0.004) break;
    }
    const map = new Int32Array(nv).fill(-1), out = [];
    for (let i = 0; i < f.length; i++) {
      let m = map[f[i]];
      if (m < 0) { m = map[f[i]] = out.length / 3; out.push(v[f[i]*3], v[f[i]*3+1], v[f[i]*3+2]); }
      f[i] = m;
    }
    return { v: Float32Array.from(out), f };
  }

  function countPieces(solid, nx, ny, nz) {
    const seen = new Uint8Array(solid.length), stack = [];
    const steps = [[1,0,0],[0,1,0],[0,0,1],[1,1,0],[1,0,1],[0,1,1],[1,1,1]];
    let pieces = 0;
    for (let s = 0; s < solid.length; s++) {
      if (seen[s] || solid[s] >= 0) continue;
      seen[s] = 1; stack.push(s);
      let size = 0;
      while (stack.length) {
        const c = stack.pop(); size++;
        const i = c % nx, j = Math.floor(c / nx) % ny, k = Math.floor(c / (nx * ny));
        for (const d of steps) for (const sign of [1, -1]) {
          const a = i + sign * d[0], b = j + sign * d[1], e = k + sign * d[2];
          if (a < 0 || b < 0 || e < 0 || a >= nx || b >= ny || e >= nz) continue;
          const m = a + b * nx + e * nx * ny;
          if (!seen[m] && solid[m] < 0) { seen[m] = 1; stack.push(m); }
        }
      }
      if (size > 3) pieces++;
    }
    return pieces;
  }

  /* Squared distance to the surfaces (within `band`) and inside/outside flags on a grid. */
  function rasterise(meshes, nx, ny, nz, h, origin, band, D, inside, tick) {
    const t = new Float64Array(9);
    for (const mesh of meshes) {
        const { v, f } = mesh;
        const hits = new Map();
        for (let i = 0; i < f.length; i += 3) {
          for (let c = 0; c < 3; c++) for (let a = 0; a < 3; a++) t[c*3+a] = v[f[i+c]*3+a];
          const lo = [0,0,0], hi = [0,0,0];
          for (let a = 0; a < 3; a++) {
            const mn = Math.min(t[a], t[3+a], t[6+a]), mx = Math.max(t[a], t[3+a], t[6+a]);
            lo[a] = Math.max(0, Math.floor((mn - band - origin[a]) / h));
            hi[a] = Math.min([nx,ny,nz][a] - 1, Math.ceil((mx + band - origin[a]) / h));
          }
          for (let z = lo[2]; z <= hi[2]; z++) for (let y = lo[1]; y <= hi[1]; y++) for (let x = lo[0]; x <= hi[0]; x++) {
            const idx = x + y * nx + z * nx * ny;
            const d = dist2(origin[0] + x*h, origin[1] + y*h, origin[2] + z*h, t);
            if (d < D[idx]) D[idx] = d;
          }
          // crossings of vertical rays, for inside/outside
          const area = (t[3]-t[0]) * (t[7]-t[1]) - (t[6]-t[0]) * (t[4]-t[1]);
          if (area !== 0) {
            const x0 = Math.ceil((Math.min(t[0],t[3],t[6]) - origin[0]) / h), x1 = Math.floor((Math.max(t[0],t[3],t[6]) - origin[0]) / h);
            const y0 = Math.ceil((Math.min(t[1],t[4],t[7]) - origin[1]) / h), y1 = Math.floor((Math.max(t[1],t[4],t[7]) - origin[1]) / h);
            for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
              const px = origin[0] + x*h, py = origin[1] + y*h;
              const w1 = ((px-t[0]) * (t[7]-t[1]) - (t[6]-t[0]) * (py-t[1])) / area;
              const w2 = ((t[3]-t[0]) * (py-t[1]) - (px-t[0]) * (t[4]-t[1])) / area;
              if (w1 < 0 || w2 < 0 || w1 + w2 > 1) continue;
              const z = t[2] + w1 * (t[5]-t[2]) + w2 * (t[8]-t[2]);
              const key = x + y * nx;
              let list = hits.get(key);
              if (!list) hits.set(key, list = []);
              list.push([z, area > 0 ? 1 : -1]);
            }
          }
          if (tick) tick();
        }
        for (const [key, list] of hits) {
          list.sort((p, q) => p[0] - q[0]);
          let total = 0;
          for (const e of list) total += e[1];
          if (total !== 0) continue; // ray passed through a hole: leave this column to the shell
          let wind = 0;
          for (let e = 0; e < list.length - 1; e++) {
            wind += list[e][1];
            if (!wind) continue;
            const z0 = Math.max(0, Math.ceil((list[e][0] - origin[2]) / h));
            const z1 = Math.min(nz - 1, Math.floor((list[e+1][0] - origin[2]) / h));
            for (let z = z0; z <= z1; z++) inside[key + z * nx * ny] = 1;
          }
        }
    }
  }

  /* groups: [{key, meshes:[{v (mm), f}]}] in priority order */
  function solidify(groups, opts, progress) {
    const offset = Math.max(0, opts.offset);
    const maxVoxels = opts.maxVoxels || 16e6;
    const b = bounds([].concat(...groups.map(g => g.meshes.map(m => m.v))));
    let h = Math.max(0.1, opts.voxel);
    let nx, ny, nz;
    for (;;) {
      const pad = 2 * (offset + 3 * h);
      nx = Math.ceil((b.size[0] + pad) / h) + 1;
      ny = Math.ceil((b.size[1] + pad) / h) + 1;
      nz = Math.ceil((b.size[2] + pad) / h) + 1;
      if (nx * ny * nz <= maxVoxels) break;
      h *= 1.08;
    }
    // slightly irrational shift so rays do not run exactly along mesh edges
    const origin = b.lo.map((x, a) => x - offset - 3 * h + h * [0.01371, 0.00917, 0.00533][a]);
    const N = nx * ny * nz, band = offset + 1.8 * h;
    const claimed = new Float32Array(N).fill(band);
    const D = new Float32Array(N), inside = new Uint8Array(N), g = new Float32Array(N);
    const out = [];
    const totalTris = groups.reduce((s, gr) => s + gr.meshes.reduce((t, m) => t + m.f.length / 3, 0), 0);
    let done = 0;
    const tick = () => { if (progress && (++done % 4000) === 0) progress(0.85 * done / totalTris); };

    for (const group of groups) {
      D.fill(band * band); inside.fill(0);
      rasterise(group.meshes, nx, ny, nz, h, origin, band, D, inside, tick);
      for (let i = 0; i < N; i++) {
        const d = Math.sqrt(D[i]);
        let F = (inside[i] ? -d : d) - offset;
        if (F === 0) F = 1e-5;
        let trimmed = Math.max(F, -claimed[i]);
        if (trimmed === 0) trimmed = 1e-5;
        g[i] = trimmed;
        if (F < claimed[i]) claimed[i] = F;
      }
      // keep the outer layer empty so every surface closes
      for (let z = 0; z < nz; z++) for (let y = 0; y < ny; y++) for (let x = 0; x < nx; x++)
        if (!x || !y || !z || x === nx-1 || y === ny-1 || z === nz-1) g[x + y*nx + z*nx*ny] = band;
      const gb = bounds(group.meshes.map(m => m.v)), size = [nx, ny, nz];
      const from = gb.lo.map((x, a) => Math.max(0, Math.floor((x - band - origin[a]) / h) - 2));
      const to = gb.hi.map((x, a) => Math.min(size[a] - 1, Math.ceil((x + band - origin[a]) / h) + 2));
      const mesh = polygonise(g, nx, ny, nz, h, origin, from, to);
      if (mesh.f.length) {
        smooth(mesh, 6);
        const lean = decimate(mesh, 0.15 * h);
        out.push({ key: group.key, v: lean.v, f: lean.f });
      }
    }
    if (progress) progress(0.95);
    return { meshes: out, voxel: h, pieces: countPieces(claimed, nx, ny, nz) };
  }

  /* ---------- files ---------- */
  const CRC = new Uint32Array(256).map((_, n) => {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    return c >>> 0;
  });
  function crc32(d) {
    let c = 0xffffffff;
    for (let i = 0; i < d.length; i++) c = CRC[(c ^ d[i]) & 255] ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
  }
  async function pipe(data, stream) {
    return new Uint8Array(await new Response(new Blob([data]).stream().pipeThrough(stream)).arrayBuffer());
  }
  async function zip(files) {
    const enc = new TextEncoder(), parts = [], central = [];
    let offset = 0;
    for (const file of files) {
      const name = enc.encode(file.name);
      const data = typeof file.data === 'string' ? enc.encode(file.data) : file.data;
      const comp = await pipe(data, new CompressionStream('deflate-raw'));
      const crc = crc32(data);
      const head = new DataView(new ArrayBuffer(30));
      head.setUint32(0, 0x04034b50, true); head.setUint16(4, 20, true); head.setUint16(6, 0x800, true);
      head.setUint16(8, 8, true); head.setUint16(12, 0x21, true); head.setUint32(14, crc, true);
      head.setUint32(18, comp.length, true); head.setUint32(22, data.length, true); head.setUint16(26, name.length, true);
      const cd = new DataView(new ArrayBuffer(46));
      cd.setUint32(0, 0x02014b50, true); cd.setUint16(4, 20, true); cd.setUint16(6, 20, true); cd.setUint16(8, 0x800, true);
      cd.setUint16(10, 8, true); cd.setUint16(14, 0x21, true); cd.setUint32(16, crc, true);
      cd.setUint32(20, comp.length, true); cd.setUint32(24, data.length, true); cd.setUint16(28, name.length, true);
      cd.setUint32(42, offset, true);
      parts.push(new Uint8Array(head.buffer), name, comp);
      central.push(new Uint8Array(cd.buffer), name);
      offset += 30 + name.length + comp.length;
    }
    const cdSize = central.reduce((s, c) => s + c.length, 0);
    const end = new DataView(new ArrayBuffer(22));
    end.setUint32(0, 0x06054b50, true); end.setUint16(8, files.length, true); end.setUint16(10, files.length, true);
    end.setUint32(12, cdSize, true); end.setUint32(16, offset, true);
    const all = [...parts, ...central, new Uint8Array(end.buffer)];
    const out = new Uint8Array(all.reduce((s, c) => s + c.length, 0));
    let p = 0;
    for (const c of all) { out.set(c, p); p += c.length; }
    return out;
  }

  function stl(meshes) {
    const tris = meshes.reduce((s, m) => s + m.f.length / 3, 0);
    const buf = new ArrayBuffer(84 + tris * 50), dv = new DataView(buf);
    new Uint8Array(buf).set(new TextEncoder().encode('Anatomy Print binary STL, units mm'));
    dv.setUint32(80, tris, true);
    let o = 84;
    for (const { v, f } of meshes) for (let i = 0; i < f.length; i += 3) {
      const a = f[i]*3, b = f[i+1]*3, c = f[i+2]*3;
      const ux = v[b]-v[a], uy = v[b+1]-v[a+1], uz = v[b+2]-v[a+2];
      const wx = v[c]-v[a], wy = v[c+1]-v[a+1], wz = v[c+2]-v[a+2];
      let nx = uy*wz-uz*wy, ny = uz*wx-ux*wz, nz = ux*wy-uy*wx;
      const l = Math.hypot(nx, ny, nz) || 1;
      dv.setFloat32(o, nx/l, true); dv.setFloat32(o+4, ny/l, true); dv.setFloat32(o+8, nz/l, true); o += 12;
      for (const p of [a, b, c]) for (let k = 0; k < 3; k++) { dv.setFloat32(o, v[p+k], true); o += 4; }
      o += 2;
    }
    return new Uint8Array(buf);
  }

  const xml = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' }[c]));

  /* objects: [{name, colour:'#rrggbb', v, f}] already positioned in mm.
     One assembled object with a part per structure. Core 3MF materials carry the
     colour; Metadata/model_settings.config adds filament slots for Bambu Studio / Orca. */
  /* Bambu Studio reads colour only from m:colorgroup (releases before 2.9 ignore the core
     spec's basematerials), matched on the literal "m:" prefix. One group per colour, because
     older releases keep a single colour for each group. Ids: colour groups 1..C, then
     meshes, then one assembly per piece. model_settings.config carries part names and
     filament slots for slicers that read it. */
  async function threemf(objects, title, credit) {
    const colours = [...new Set(objects.map(o => o.colour))];
    const m = ['<?xml version="1.0" encoding="UTF-8"?>\n<model unit="millimeter" xml:lang="en-US" xmlns="http://schemas.microsoft.com/3dmanufacturing/core/2015/02" xmlns:m="http://schemas.microsoft.com/3dmanufacturing/material/2015/02">',
      `<metadata name="Title">${xml(title)}</metadata><metadata name="LicenseTerms">${xml(credit)}</metadata><resources>`];
    colours.forEach((c, i) => m.push(`<m:colorgroup id="${i + 1}"><m:color color="${c.toUpperCase()}FF"/></m:colorgroup>`));
    const first = colours.length + 1; // id of the first mesh
    objects.forEach((o, n) => {
      m.push(`<object id="${first + n}" type="model" name="${xml(o.name)}" pid="${colours.indexOf(o.colour) + 1}" pindex="0"><mesh><vertices>`);
      const vs = [];
      for (let i = 0; i < o.v.length; i += 3) vs.push(`<vertex x="${o.v[i].toFixed(4)}" y="${o.v[i+1].toFixed(4)}" z="${o.v[i+2].toFixed(4)}"/>`);
      m.push(vs.join(''), '</vertices><triangles>');
      const ts = [];
      for (let i = 0; i < o.f.length; i += 3) ts.push(`<triangle v1="${o.f[i]}" v2="${o.f[i+1]}" v3="${o.f[i+2]}"/>`);
      m.push(ts.join(''), '</triangles></mesh></object>');
    });
    const groups = [...new Set(objects.map(o => o.group || ''))];
    const cfg = ['<?xml version="1.0" encoding="UTF-8"?>\n<config>'];
    groups.forEach((group, g) => {
      const top = first + objects.length + g, name = group ? `${title} ${group}` : title;
      const mine = objects.map((o, n) => ({ o, id: first + n })).filter(x => (x.o.group || '') === group);
      m.push(`<object id="${top}" type="model" name="${xml(name)}"><components>`);
      mine.forEach(x => m.push(`<component objectid="${x.id}"/>`));
      m.push('</components></object>');
      cfg.push(`<object id="${top}"><metadata key="name" value="${xml(name)}"/><metadata key="extruder" value="1"/>`);
      mine.forEach(x => cfg.push(`<part id="${x.id}" subtype="normal_part"><metadata key="name" value="${xml(x.o.name)}"/><metadata key="extruder" value="${colours.indexOf(x.o.colour) + 1}"/></part>`));
      cfg.push('</object>');
    });
    m.push('</resources><build>');
    groups.forEach((group, g) => m.push(`<item objectid="${first + objects.length + g}"/>`));
    m.push('</build></model>');
    cfg.push('</config>');
    return zip([
      { name: '[Content_Types].xml', data: '<?xml version="1.0" encoding="UTF-8"?>\n<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="model" ContentType="application/vnd.ms-package.3dmanufacturing-3dmodel+xml"/><Default Extension="config" ContentType="text/xml"/></Types>' },
      { name: '_rels/.rels', data: '<?xml version="1.0" encoding="UTF-8"?>\n<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Target="/3D/3dmodel.model" Id="rel0" Type="http://schemas.microsoft.com/3dmanufacturing/2013/01/3dmodel"/></Relationships>' },
      { name: '3D/3dmodel.model', data: m.join('') },
      { name: 'Metadata/model_settings.config', data: cfg.join('') }
    ]);
  }


  /* ---------- colours: fit every piece in `max` filaments ---------- */
  /* sets: one array of hex colours per piece. weight: hex -> volume. While some piece has more than `max` colours,
     the two closest colours inside such a piece are merged, the one with less volume taking the other's colour.
     Returns {map: hex -> final hex (only colours that changed), sets: the pieces after merging}. */
  function mergeColours(sets, weight, max) {
    const rgb = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16));
    const dist = (a, b) => { // "redmean" colour distance, close to what the eye sees
      const p = rgb(a), q = rgb(b), r = (p[0] + q[0]) / 2, d = p.map((x, i) => x - q[i]);
      return (2 + r / 256) * d[0] * d[0] + 4 * d[1] * d[1] + (2 + (255 - r) / 256) * d[2] * d[2];
    };
    const w = Object.assign({}, weight), map = {};
    let cur = sets.map(s => [...new Set(s)]);
    for (let guard = 0; guard < 500; guard++) {
      let best = null;
      for (const s of cur) {
        if (s.length <= max) continue;
        for (let i = 0; i < s.length; i++) for (let j = i + 1; j < s.length; j++) {
          const d = dist(s[i], s[j]);
          if (!best || d < best.d - 1e-9 || (Math.abs(d - best.d) <= 1e-9 && (w[s[i]] || 0) + (w[s[j]] || 0) < best.w)) best = { d, w: (w[s[i]] || 0) + (w[s[j]] || 0), a: s[i], b: s[j] };
        }
      }
      if (!best) break;
      const keep = (w[best.a] || 0) >= (w[best.b] || 0) ? best.a : best.b, drop = keep === best.a ? best.b : best.a;
      w[keep] = (w[keep] || 0) + (w[drop] || 0);
      for (const k of Object.keys(map)) if (map[k] === drop) map[k] = keep;
      map[drop] = keep;
      cur = cur.map(s => [...new Set(s.map(h => h === drop ? keep : h))]);
    }
    return { map, sets: cur };
  }

  root.Core = { mergeColours, rasterise, polygonise, smooth, decimate, decodePart, orient, toPrint, bounds, volume, openEdges, solidify, zip, stl, threemf };
  if (typeof module !== 'undefined') module.exports = root.Core;
})(typeof self !== 'undefined' ? self : this);
