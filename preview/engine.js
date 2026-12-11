/* ============================ engine.js ============================
   Mesh helpers for the 3D Model Preview: STL and OBJ parsing, bounds, placement and lay-flat. No DOM. */
(function (root) {
'use strict';
function parseSTL(buf) {
  var dv = new DataView(buf), n = dv.byteLength >= 84 ? dv.getUint32(80, true) : 0;
  if (dv.byteLength === 84 + 50 * n && n > 0) { /* binary */
    var out = new Float32Array(n * 9);
    for (var i = 0, o = 84; i < n; i++, o += 50) for (var k = 0; k < 9; k++) out[i * 9 + k] = dv.getFloat32(o + 12 + k * 4, true);
    return out;
  }
  var txt = new TextDecoder().decode(new Uint8Array(buf)), re = /vertex\s+([-+0-9.eE]+)\s+([-+0-9.eE]+)\s+([-+0-9.eE]+)/g, m, arr = [];
  while ((m = re.exec(txt))) arr.push(+m[1], +m[2], +m[3]);
  if (arr.length < 9 || arr.length % 9) throw new Error('Could not read this STL file.');
  return Float32Array.from(arr);
}
function parseOBJ(text) {
  var v = [], t = [], lines = text.split(/\r?\n/);
  for (var i = 0; i < lines.length; i++) {
    var l = lines[i];
    if (l.charCodeAt(0) === 118 && l.charCodeAt(1) === 32) { var p = l.trim().split(/\s+/); v.push([+p[1], +p[2], +p[3]]); }
    else if (l.charCodeAt(0) === 102 && l.charCodeAt(1) === 32) {
      var q = l.trim().split(/\s+/).slice(1).map(function (s) { var j = parseInt(s, 10); return j < 0 ? v.length + j : j - 1; });
      for (var k = 1; k + 1 < q.length; k++) t.push(v[q[0]], v[q[k]], v[q[k + 1]]);
    }
  }
  if (!t.length) throw new Error('Could not read this OBJ file.');
  var out = new Float32Array(t.length * 3); t.forEach(function (a, i) { out[i * 3] = a[0]; out[i * 3 + 1] = a[1]; out[i * 3 + 2] = a[2]; });
  return out;
}

/* ---------------------------------------------------------------- mesh helpers */
function bounds(tris) {
  var b = [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity];
  for (var i = 0; i < tris.length; i += 3) for (var k = 0; k < 3; k++) { var v = tris[i + k]; if (v < b[k]) b[k] = v; if (v > b[k + 3]) b[k + 3] = v; }
  return b;
}
/* scale, rotate (degrees, X then Y then Z), then sit on z = 0 and centre on (x, y) */
function placeTris(tris, t) {
  t = t || {};
  var sx = t.sx || t.scale || 1, sy = t.sy || t.scale || 1, sz = t.sz || t.scale || 1, rx = (t.rx || 0) * Math.PI / 180, ry = (t.ry || 0) * Math.PI / 180, rz = (t.rz || 0) * Math.PI / 180;
  var cx = Math.cos(rx), sxr = Math.sin(rx), cy = Math.cos(ry), syr = Math.sin(ry), cz = Math.cos(rz), szr = Math.sin(rz);
  var out = new Float32Array(tris.length), b0 = bounds(tris), ox = (b0[0] + b0[3]) / 2, oy = (b0[1] + b0[4]) / 2, oz = (b0[2] + b0[5]) / 2;
  for (var i = 0; i < tris.length; i += 3) {
    var x = (tris[i] - ox) * sx, y = (tris[i + 1] - oy) * sy, z = (tris[i + 2] - oz) * sz, y1 = y * cx - z * sxr, z1 = y * sxr + z * cx; y = y1; z = z1;
    var x2 = x * cy + z * syr, z2 = -x * syr + z * cy; x = x2; z = z2;
    var x3 = x * cz - y * szr, y3 = x * szr + y * cz; out[i] = x3; out[i + 1] = y3; out[i + 2] = z;
  }
  var b = bounds(out), dx = (t.x != null ? t.x : 0) - (b[0] + b[3]) / 2, dy = (t.y != null ? t.y : 0) - (b[1] + b[4]) / 2, dz = -b[2];
  for (var j = 0; j < out.length; j += 3) { out[j] += dx; out[j + 1] += dy; out[j + 2] += dz; }
  return out;
}
/* orientation that puts the largest flat face on the bed; returns {rx, ry} in degrees for placeTris */
function layFlat(tris) {
  var buckets = new Map();
  for (var i = 0; i < tris.length; i += 9) {
    var ax = tris[i + 3] - tris[i], ay = tris[i + 4] - tris[i + 1], az = tris[i + 5] - tris[i + 2], bx = tris[i + 6] - tris[i], by = tris[i + 7] - tris[i + 1], bz = tris[i + 8] - tris[i + 2];
    var nx = ay * bz - az * by, ny = az * bx - ax * bz, nz = ax * by - ay * bx, a = Math.hypot(nx, ny, nz); if (a < 1e-9) continue;
    nx /= a; ny /= a; nz /= a; var key = Math.round(nx * 20) + ',' + Math.round(ny * 20) + ',' + Math.round(nz * 20), e = buckets.get(key);
    if (!e) buckets.set(key, e = { n: [0, 0, 0], area: 0 }); e.area += a / 2; e.n[0] += nx * a / 2; e.n[1] += ny * a / 2; e.n[2] += nz * a / 2;
  }
  var best = null; buckets.forEach(function (e) { if (!best || e.area > best.area) best = e; });
  if (!best) return { rx: 0, ry: 0 };
  var n = best.n, l = Math.hypot(n[0], n[1], n[2]); n = [n[0] / l, n[1] / l, n[2] / l];
  /* placeTris applies Rx then Ry. Choose rx to clear n.y, then ry to send what is left of n to straight down. */
  var rx = Math.atan2(n[1], n[2]), rr = Math.hypot(n[1], n[2]), ry = Math.atan2(n[0], -rr);
  return { rx: rx * 180 / Math.PI, ry: ry * 180 / Math.PI };
}

/* ---------------------------------------------------------------- slicing */

var API = { parseSTL: parseSTL, parseOBJ: parseOBJ, bounds: bounds, placeTris: placeTris, layFlat: layFlat };
if (typeof module !== 'undefined' && module.exports) module.exports = API; else root.MeshTools = API;
})(typeof self !== 'undefined' ? self : this);
