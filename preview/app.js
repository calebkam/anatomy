/* ============================ app.js ============================
   3D Model Preview: view STL, OBJ and 3MF models on a plate. Move, rotate, scale, arrange and orbit. No slicing. */
(function () {
'use strict';
var E = window.MeshTools, T = window.THREE;
var $ = function (s, r) { return (r || document).querySelector(s); };
var BED = [300, 300];
var stage = $('#stage'), renderer = new T.WebGLRenderer({ antialias: true, alpha: false, preserveDrawingBuffer: false });
renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1)); stage.append(renderer.domElement);
var scene = new T.Scene(), camera = new T.PerspectiveCamera(35, 1, 5, 6000); camera.up.set(0, 0, 1);
var cam = { az: -Math.PI / 2, el: 0.85, dist: Math.max(BED[0], BED[1]) * 1.9, target: new T.Vector3(BED[0] / 2, BED[1] / 2, 30) };
scene.add(new T.AmbientLight(0xffffff, 0.65)); var dl = new T.DirectionalLight(0xffffff, 0.8); dl.position.set(200, -300, 500); scene.add(dl);
var dl2 = new T.DirectionalLight(0xffffff, 0.25); dl2.position.set(-300, 200, 200); scene.add(dl2);
var dirty = true;
function css(v) { return getComputedStyle(document.documentElement).getPropertyValue(v).trim(); }
var bedGroup = new T.Group(); scene.add(bedGroup);
function buildBed() {
  while (bedGroup.children.length) { var c = bedGroup.children.pop(); if (c.geometry) c.geometry.dispose(); if (c.material) c.material.dispose(); }
  var dark = document.documentElement.dataset.theme !== 'light';
  scene.background = new T.Color(css('--stage') || '#151413');
  var plate = new T.Mesh(new T.PlaneGeometry(BED[0], BED[1]), new T.MeshBasicMaterial({ color: dark ? 0x23211f : 0xd6d1c4 })); plate.position.set(BED[0] / 2, BED[1] / 2, -0.05); bedGroup.add(plate);
  var pts = [], i;
  for (i = 0; i <= BED[0]; i += 10) pts.push(i, 0, 0, i, BED[1], 0);
  for (i = 0; i <= BED[1]; i += 10) pts.push(0, i, 0, BED[0], i, 0);
  var g = new T.BufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute(pts, 3)); bedGroup.add(new T.LineSegments(g, new T.LineBasicMaterial({ color: dark ? 0x35322f : 0xc3bdae })));
  var o = new T.BufferGeometry(); o.setAttribute('position', new T.Float32BufferAttribute([0, 0, 0, BED[0], 0, 0, BED[0], BED[1], 0, 0, BED[1], 0, 0, 0, 0], 3)); bedGroup.add(new T.Line(o, new T.LineBasicMaterial({ color: new T.Color(css('--accent') || '#E5322D') })));
  /* front-left origin marker */
  var ax = new T.BufferGeometry(); ax.setAttribute('position', new T.Float32BufferAttribute([0, 0, 0.1, 30, 0, 0.1, 0, 0, 0.1, 0, 30, 0.1], 3)); ax.setAttribute('color', new T.Float32BufferAttribute([1, .3, .3, 1, .3, .3, .4, .8, .4, .4, .8, .4], 3));
  bedGroup.add(new T.LineSegments(ax, new T.LineBasicMaterial({ vertexColors: true })));
  dirty = true;
}
function placeCam() {
  var c = cam, ce = Math.cos(c.el);
  camera.position.set(c.target.x + c.dist * ce * Math.cos(c.az), c.target.y + c.dist * ce * Math.sin(c.az), c.target.z + c.dist * Math.sin(c.el));
  camera.lookAt(c.target); camera.updateMatrixWorld(); dirty = true;
}
function resize() { var w = stage.clientWidth, h = stage.clientHeight; if (!w || !h) return; renderer.setSize(w, h, false); camera.aspect = w / h; camera.updateProjectionMatrix(); dirty = true; }
new ResizeObserver(resize).observe(stage);
(function loop() { if (dirty) { dirty = false; renderer.render(scene, camera); } requestAnimationFrame(loop); })();
function resetView() { cam.az = -Math.PI / 2; cam.el = 0.85; cam.dist = Math.max(BED[0], BED[1]) * 1.9; cam.target.set(BED[0] / 2, BED[1] / 2, 30); placeCam(); }
$('#resetView').addEventListener('click', resetView);

/* ---------------------------------------------------------------- objects */
var objs = [], sel = null, nextId = 1, raycaster = new T.Raycaster(), plane = new T.Plane(new T.Vector3(0, 0, 1), 0);
var objGroup = new T.Group(); scene.add(objGroup);
function makeObj(name, base) {
  var o = { id: nextId++, name: name, base: base, t: { x: BED[0] / 2, y: BED[1] / 2, rx: 0, ry: 0, rz: 0, scale: 1 }, mesh: null, dims: [0, 0, 0], area: 0 };
  objs.push(o); rebuild(o); sel = o; refreshUI(); return o;
}
function rebuild(o) { /* geometry at the origin; position comes from the mesh */
  var tris = E.placeTris(o.base, { x: 0, y: 0, rx: o.t.rx, ry: o.t.ry, rz: o.t.rz, scale: o.t.scale }), b = E.bounds(tris);
  o.dims = [b[3] - b[0], b[4] - b[1], b[5] - b[2]]; o.half = [(b[3] - b[0]) / 2, (b[4] - b[1]) / 2];
  var g = new T.BufferGeometry(); g.setAttribute('position', new T.BufferAttribute(tris, 3)); g.computeVertexNormals(); g.computeBoundingSphere();
  if (o.mesh) { o.mesh.geometry.dispose(); o.mesh.geometry = g; } else { o.mesh = new T.Mesh(g, new T.MeshLambertMaterial({ color: 0xc9c3b8 })); o.mesh.userData.obj = o; objGroup.add(o.mesh); }
  o.mesh.position.set(o.t.x, o.t.y, 0); tint(o); dirty = true;
}
function outside() { return false; }
function tint(o) { var bad = outside(o); o.mesh.material.color.set(bad ? 0xd9534f : (o === sel ? 0xe9a07f : 0xc9c3b8)); o.mesh.material.emissive.set(o === sel && !bad ? 0x3a1d10 : 0x000000); dirty = true; }
function removeObj(o) { objs = objs.filter(function (x) { return x !== o; }); objGroup.remove(o.mesh); o.mesh.geometry.dispose(); o.mesh.material.dispose(); if (sel === o) sel = objs[objs.length - 1] || null; refreshUI(); }
function refreshUI() {
  var host = $('#objs'); host.innerHTML = '';
  objs.forEach(function (o) { var d = document.createElement('div'); d.className = 'obj'; if (o === sel) d.setAttribute('aria-current', 'true'); d.innerHTML = '<span></span><small></small>'; d.firstChild.textContent = o.name; d.lastChild.textContent = o.dims.map(function (v) { return v.toFixed(0); }).join('×'); d.addEventListener('click', function () { sel = o; refreshUI(); }); host.append(d); });
  objs.forEach(tint);
  $('#drop').hidden = objs.length > 0; $('#xform').hidden = !sel;
  if (sel) {
    $('#t-x').value = sel.t.x.toFixed(1); $('#t-y').value = sel.t.y.toFixed(1); $('#t-s').value = Math.round(sel.t.scale * 100);
    $('#dims').innerHTML = '<span>Size</span><span>' + sel.dims.map(function (v) { return v.toFixed(1); }).join(' × ') + ' mm</span>';
  }
  dirty = true;
}
function nudge() { if (!sel) return; rebuild(sel); refreshUI(); }
$('#t-x').addEventListener('change', function () { if (sel) { sel.t.x = parseFloat(this.value) || 0; sel.mesh.position.x = sel.t.x; refreshUI(); } });
$('#t-y').addEventListener('change', function () { if (sel) { sel.t.y = parseFloat(this.value) || 0; sel.mesh.position.y = sel.t.y; refreshUI(); } });
$('#t-s').addEventListener('change', function () { if (sel) { sel.t.scale = Math.max(0.01, (parseFloat(this.value) || 100) / 100); nudge(); } });
document.querySelectorAll('[data-rot]').forEach(function (b) { b.addEventListener('click', function () { if (!sel) return; var a = b.dataset.rot[0], s = b.dataset.rot[1] === '+' ? 90 : -90; sel.t['r' + a] = ((sel.t['r' + a] || 0) + s) % 360; nudge(); }); });
$('#flat').addEventListener('click', function () { if (!sel) return; var cur = E.placeTris(sel.base, { rx: 0, ry: 0, rz: 0 }), r = E.layFlat(cur); sel.t.rx = r.rx; sel.t.ry = r.ry; sel.t.rz = 0; nudge(); });
$('#dup').addEventListener('click', function () { if (!sel) return; var o = makeObj(sel.name, sel.base); Object.assign(o.t, sel.t); o.t.x += 15; o.t.y += 15; rebuild(o); refreshUI(); });
$('#del').addEventListener('click', function () { if (sel) removeObj(sel); });
function arrange(subset) {
  var gap = 6, list = (subset || objs).slice().sort(function (a, b) { return b.dims[1] - a.dims[1]; }), x = gap, y = gap, rowH = 0;
  list.forEach(function (o) {
    var w = o.dims[0], h = o.dims[1]; if (x + w + gap > BED[0]) { x = gap; y += rowH + gap; rowH = 0; }
    o.t.x = x + w / 2; o.t.y = y + h / 2; o.mesh.position.set(o.t.x, o.t.y, 0); x += w + gap; rowH = Math.max(rowH, h);
  });
  refreshUI();
}
$('#arrange').addEventListener('click', function () { arrange(); });

/* loading */
function loadFile(f) {
  var rd = new FileReader(), name = f.name.replace(/\.[^.]+$/, '');
  if (/\.3mf$/i.test(f.name)) {
    rd.onload = function () {
      window.ThreeMF.parse(rd.result).then(function (parts) {
        var made = parts.map(function (pt) { var o = makeObj(parts.length > 1 ? pt.name : (pt.name === 'Object 1' || /^Object \d+$/.test(pt.name) ? name : pt.name), pt.tris); o.t.x = pt.cx; o.t.y = pt.cy; rebuild(o); return o; });
        if (made.length > 1) arrange(made); else { made[0].t.x = BED[0] / 2; made[0].t.y = BED[1] / 2; made[0].mesh.position.set(BED[0] / 2, BED[1] / 2, 0); }
        refreshUI(); note(parts.length + (parts.length === 1 ? ' object' : ' objects') + ' loaded from the 3MF. Only the shapes are used; the file\'s own print settings are ignored.');
      }).catch(function (e) { note(e.message || 'Could not read that 3MF file.', true); });
    };
    rd.readAsArrayBuffer(f); return;
  }
  rd.onload = function () {
    try {
      var tris = /\.obj$/i.test(f.name) ? E.parseOBJ(new TextDecoder().decode(rd.result)) : E.parseSTL(rd.result);
      var o = makeObj(name, tris); var b = E.bounds(tris);
      if (b[3] - b[0] < 0.5 && b[4] - b[1] < 0.5 && b[5] - b[2] < 0.5) { o.t.scale = 1000; rebuild(o); note('That model is tiny, so it was scaled up 1000× (it looks like it was in metres). Change Scale if that is wrong.'); }
      refreshUI();
    } catch (e) { note(e.message || 'Could not read that file.', true); }
  };
  rd.readAsArrayBuffer(f);
}
function note(t, warn) { var m = $('#msg'); m.hidden = false; m.className = 'msg' + (warn ? ' warn' : ''); m.textContent = t; setTimeout(function () { if (m.textContent === t) refreshUI(); }, 6000); }
$('#file').addEventListener('change', function () { Array.prototype.forEach.call(this.files, loadFile); this.value = ''; });
['dragover', 'drop'].forEach(function (ev) { document.addEventListener(ev, function (e) { e.preventDefault(); if (ev === 'drop' && e.dataTransfer) Array.prototype.forEach.call(e.dataTransfer.files, function (f) { if (/\.(stl|obj|3mf)$/i.test(f.name)) loadFile(f); }); }); });
$('#addCube').addEventListener('click', function () {
  var v = [[0,0,0],[1,0,0],[1,1,0],[0,1,0],[0,0,1],[1,0,1],[1,1,1],[0,1,1]].map(function (p) { return [p[0] * 20, p[1] * 20, p[2] * 20]; }), f = [[0,2,1],[0,3,2],[4,5,6],[4,6,7],[0,1,5],[0,5,4],[1,2,6],[1,6,5],[2,3,7],[2,7,6],[3,0,4],[3,4,7]], a = [];
  f.forEach(function (t) { t.forEach(function (i) { a.push(v[i][0], v[i][1], v[i][2]); }); }); makeObj('Cube 20 mm', Float32Array.from(a));
});

/* pointer: pick and drag models, orbit, pan, zoom */
var ptrs = new Map(), drag = null;
var el = renderer.domElement;
function ndc(e) { var r = el.getBoundingClientRect(); return new T.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1); }
function groundPoint(e) { raycaster.setFromCamera(ndc(e), camera); var p = new T.Vector3(); return raycaster.ray.intersectPlane(plane, p) ? p : null; }
el.addEventListener('pointerdown', function (e) {
  el.setPointerCapture(e.pointerId); ptrs.set(e.pointerId, { x: e.clientX, y: e.clientY, b: e.button, s: e.shiftKey });
  if (ptrs.size === 1 && e.button === 0 && !e.shiftKey) {
    raycaster.setFromCamera(ndc(e), camera); var hit = raycaster.intersectObjects(objs.map(function (o) { return o.mesh; }))[0];
    if (hit) { var o = hit.object.userData.obj, g = groundPoint(e); sel = o; refreshUI(); if (g) drag = { o: o, dx: o.t.x - g.x, dy: o.t.y - g.y }; }
  }
});
el.addEventListener('pointermove', function (e) {
  var p = ptrs.get(e.pointerId); if (!p) return; var dx = e.clientX - p.x, dy = e.clientY - p.y;
  if (ptrs.size === 2) {
    var other = Array.from(ptrs.entries()).filter(function (k) { return k[0] !== e.pointerId; })[0][1], d0 = Math.hypot(p.x - other.x, p.y - other.y), d1 = Math.hypot(e.clientX - other.x, e.clientY - other.y);
    cam.dist = Math.min(1800, Math.max(80, cam.dist * d0 / Math.max(1, d1))); drag = null; placeCam();
  } else if (drag) {
    var g = groundPoint(e); if (g) { var o = drag.o; o.t.x = Math.min(BED[0], Math.max(0, g.x + drag.dx)); o.t.y = Math.min(BED[1], Math.max(0, g.y + drag.dy)); o.mesh.position.set(o.t.x, o.t.y, 0); $('#t-x').value = o.t.x.toFixed(1); $('#t-y').value = o.t.y.toFixed(1); tint(o); dirty = true; }
  } else if (p.b === 2 || p.b === 1 || p.s) {
    var k = cam.dist * Math.tan(17.5 * Math.PI / 180) * 2 / stage.clientHeight, right = new T.Vector3().setFromMatrixColumn(camera.matrixWorld, 0), up = new T.Vector3().setFromMatrixColumn(camera.matrixWorld, 1);
    cam.target.addScaledVector(right, -dx * k).addScaledVector(up, dy * k); placeCam();
  } else { cam.az -= dx * 0.006; cam.el = Math.min(1.55, Math.max(0.03, cam.el + dy * 0.006)); placeCam(); }
  p.x = e.clientX; p.y = e.clientY;
});
function up(e) { ptrs.delete(e.pointerId); if (drag) { drag = null; refreshUI(); } }
el.addEventListener('pointerup', up); el.addEventListener('pointercancel', up); el.addEventListener('contextmenu', function (e) { e.preventDefault(); });
el.addEventListener('wheel', function (e) { e.preventDefault(); cam.dist = Math.min(1800, Math.max(80, cam.dist * Math.exp(e.deltaY * 0.0012))); placeCam(); }, { passive: false });


/* ---------------------------------------------------------------- start */
window.addEventListener('cp-theme', buildBed);
window.addEventListener('storage', function () { setTimeout(buildBed, 0); });
buildBed(); placeCam(); resize(); refreshUI();
window.__preview = { objs: function () { return objs; } };
})();
