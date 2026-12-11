(function () {
  'use strict';
  var $ = function (id) { return document.getElementById(id); };
  var vol = null, parts = [], partNo = 0, preset = null, cross = [0, 0, 0], crop = [0, 0, 0, 0, 0, 0], busy = false;
  var COLOURS = { bone: '#e8dcc0', skin: '#d9a48c', muscle: '#b3202c', artery: '#7a0c14', vein: '#1d4ed8', airway: '#7fb4e8', brain: '#d98a9a', other: '#9aa1b1' };

  /* ---------- engine: web worker, or on the page if workers are blocked ---------- */
  var worker = null, pending = {}, seq = 0;
  try {
    worker = new Worker('engine.js?v=0.2.0');
    worker.onmessage = function (e) {
      var m = e.data, p = pending[m.id]; if (!p) return;
      if (m.progress) return showProgress(m.progress, m.f);
      delete pending[m.id];
      if (m.error) p.no(new Error(m.error)); else p.ok(m.result);
    };
    worker.onerror = function (e) { Object.keys(pending).forEach(function (k) { pending[k].no(new Error(e.message || 'The processing thread stopped. The scan may be too large; try Fast detail.')); delete pending[k]; }); };
  } catch (e) { worker = null; }
  var inline = null;
  function call(cmd, args) {
    if (worker) return new Promise(function (ok, no) { var id = ++seq; pending[id] = { ok: ok, no: no }; worker.postMessage({ id: id, cmd: cmd, args: args || [] }); });
    /* no worker (a file opened straight from disk, or workers blocked): run the engine on the page */
    if (!inline) inline = new Promise(function (ok, no) { var s = document.createElement('script'); s.src = 'engine.js'; s.onload = function () { ok(window.Engine); }; s.onerror = function () { no(new Error('The scan engine could not load.')); }; document.head.appendChild(s); });
    return inline.then(function (E) { return new Promise(function (r) { setTimeout(r, 30); }).then(function () { return E[cmd].apply(null, (args || []).concat([showProgress])); }); });
  }

  function showProgress(text, f) { $('busy').hidden = false; $('busyText').textContent = text + '…'; $('busyBar').style.width = Math.round((f || 0) * 100) + '%'; }
  function say(text) { $('msg').hidden = !text; $('msg').textContent = text || ''; }
  async function run(label, fn) {
    if (busy) return;
    busy = true; say(''); showProgress(label, 0.02);
    document.body.style.cursor = 'progress';
    try { await fn(); } catch (e) { console.error(e); say(e.message || String(e)); }
    busy = false; $('busy').hidden = true; document.body.style.cursor = '';
  }

  /* ---------- opening files ---------- */
  $('pickFolder').onclick = function () { $('inFolder').click(); };
  $('pickFiles').onclick = function () { $('inFiles').click(); };
  $('inFolder').onchange = $('inFiles').onchange = function () { var f = Array.from(this.files); this.value = ''; if (f.length) openFiles(f); };
  var drop = $('drop');
  document.addEventListener('dragover', function (e) { e.preventDefault(); drop.classList.add('over'); });
  document.addEventListener('dragleave', function (e) { if (!e.relatedTarget) drop.classList.remove('over'); });
  document.addEventListener('drop', async function (e) {
    e.preventDefault(); drop.classList.remove('over');
    var entries = Array.from(e.dataTransfer.items || []).map(function (i) { return i.webkitGetAsEntry && i.webkitGetAsEntry(); }).filter(Boolean);
    var files = Array.from(e.dataTransfer.files);
    if (entries.length) {
      files = [];
      var walk = async function (en) {
        if (en.isFile) { files.push(await new Promise(function (ok, no) { en.file(ok, no); })); return; }
        var reader = en.createReader(), batch;
        do { batch = await new Promise(function (ok, no) { reader.readEntries(ok, no); }); for (var i = 0; i < batch.length; i++) await walk(batch[i]); } while (batch.length);
      };
      for (var i = 0; i < entries.length; i++) await walk(entries[i]);
    }
    if (files.length) openFiles(files);
  });

  function openFiles(files) {
    run('Reading files', async function () {
      resetScan();
      var r = await call('load', [files]);
      if (!r.series.length) throw new Error('No DICOM images found in those files. Choose the folder that holds the scan, or its zip.');
      for (var i = 0; i < r.series.length; i++) {
        var s = r.series[i], b = document.createElement('button');
        b.className = 'ser'; b.setAttribute('aria-pressed', 'false'); b.dataset.id = s.id;
        var c = document.createElement('canvas'); c.width = c.height = 72;
        var t = document.createElement('span');
        t.textContent = s.modality + ' · ' + s.desc;
        var sm = document.createElement('small'); sm.textContent = s.count + ' images, ' + s.cols + ' × ' + s.rows + (s.usable ? '' : ' (too few for a model)');
        t.appendChild(sm); b.appendChild(c); b.appendChild(t);
        b.disabled = s.count < 2;
        b.onclick = (function (id) { return function () { run('Building the volume', function () { return openSeries(id); }); }; })(s.id);
        $('series').appendChild(b);
        if (i < 24) try {
          var th = await call('thumbnail', [s.id]), img = new ImageData(72, 72);
          for (var p = 0; p < th.data.length; p++) { img.data[p * 4] = img.data[p * 4 + 1] = img.data[p * 4 + 2] = th.data[p]; img.data[p * 4 + 3] = 255; }
          c.getContext('2d').putImageData(img, 0, 0);
        } catch (e) { sm.textContent += ' — cannot read images'; }
      }
      if (r.skipped) $('scanInfo').textContent = r.skipped + ' files were not DICOM images and were skipped.';
      await openSeries(r.series[0].id);
    });
  }

  async function openSeries(id) {
    Array.from($('series').children).forEach(function (b) { b.setAttribute('aria-pressed', String(b.dataset.id === id)); });
    clearParts();
    useVolume(await call('build', [id, +$('detail').value]));
  }

  $('practice').onclick = function () {
    run('Making the practice scan', async function () { resetScan(); useVolume(await call('practice')); $('scanInfo').textContent = 'Practice scan: a made-up CT head, not a real person.'; });
  };

  function resetScan() {
    clearParts(); vol = null; $('dlNote').textContent = ''; $('series').textContent = ''; $('scanInfo').textContent = ''; $('scanWarn').textContent = '';
    ['s2', 's3', 's4'].forEach(function (s) { $(s).classList.add('off'); });
    planes.forEach(function (p) { p.canvas.width = p.canvas.width; p.slider.max = 0; });
  }

  function useVolume(v) {
    vol = v;
    var d = v.dims;
    cross = [d[0] >> 1, d[1] >> 1, d[2] >> 1];
    crop = [0, d[0] - 1, 0, d[1] - 1, 0, d[2] - 1];
    var sample = [];
    for (var i = 0; i < v.data.length; i += Math.max(1, Math.floor(v.data.length / 60000))) sample.push(v.data[i]);
    sample.sort(function (a, b) { return a - b; });
    vol.sample = sample;
    $('s2').classList.remove('off'); $('s3').classList.remove('off');
    $('scanWarn').textContent = v.warnings.join(' ');
    var mm = [0, 1, 2].map(function (a) { return Math.round(d[a] * v.spacing[a]); });
    if (!$('scanInfo').textContent) $('scanInfo').textContent = v.modality + ' volume, ' + mm.join(' × ') + ' mm, voxel ' + v.spacing.map(function (s) { return s.toFixed(2); }).join(' × ') + ' mm.';
    ['lo', 'hi'].forEach(function (k) { $(k).min = Math.floor(v.min); $(k).max = Math.ceil(v.max); $(k).step = (v.max - v.min) < 10 ? 0.01 : 1; });
    planes.forEach(function (p) { p.slider.max = d[p.k] - 1; p.slider.value = cross[p.k]; });
    $('level').min = Math.floor(v.min); $('level').max = Math.ceil(v.max);
    $('window').max = Math.ceil(v.max - v.min);
    var ct = v.modality === 'CT';
    if (ct) { $('level').value = 60; $('window').value = 400; }
    else { var lo = pct(0.01), hi = pct(0.995); $('level').value = (lo + hi) / 2; $('window').value = Math.max(1, hi - lo); }
    buildCrop(); buildPresets();
  }
  function pct(q) { return vol.sample[Math.min(vol.sample.length - 1, Math.floor(q * vol.sample.length))]; }

  /* split intensities into classes (Otsu) for scans without fixed units, such as MRI */
  function otsu(values) {
    var lo = values[0], hi = values[Math.floor(values.length * 0.995)], h = new Float64Array(256), span = (hi - lo) || 1;
    values.forEach(function (v) { h[Math.max(0, Math.min(255, ((v - lo) / span * 255) | 0))]++; });
    var total = values.length, sum = 0; for (var i = 0; i < 256; i++) sum += i * h[i];
    var w = 0, s = 0, best = 0, at = 0;
    for (var t = 0; t < 256; t++) { w += h[t]; if (!w || w === total) continue; s += t * h[t]; var d = s / w - (sum - s) / (total - w), q = w * (total - w) * d * d; if (q > best) { best = q; at = t; } }
    return lo + (at + 1) / 255 * span;
  }

  function presets() {
    var P = function (name, colour, lo, hi, o, note) { return Object.assign({ name: name, colour: colour, lo: lo, hi: hi, keep: 'largest', separate: 0, fill: 'none', insideOnly: false, smooth: 6, wl: null, note: note }, o); };
    var max = vol.max;
    if (vol.modality === 'CT') return [
      P('Bone', 'bone', 200, max, { keep: 'all', wl: [400, 1800] }, 'Bone and other calcium. Raise "From" if soft tissue appears; lower it if thin bone has holes.'),
      P('Skin', 'skin', -300, max, { fill: 'slice', wl: [40, 400] }, 'The outer surface of the body, solid. Trim away the table if it shows.'),
      P('Muscle and organs', 'muscle', -20, 150, { separate: 2, keep: 'seed', wl: [50, 350] }, 'Soft tissues have similar values. Trim closely, click the organ, then adjust "Separate".'),
      P('Contrast vessels', 'artery', 170, 600, { separate: 1, keep: 'seed', wl: [100, 600] }, 'Only for contrast scans. Click inside a vessel first. Bone it touches may come along; trim or raise "Separate".'),
      P('Lungs and airway', 'airway', -1024, -350, { insideOnly: true, wl: [-500, 1500] }, 'Air spaces inside the body.'),
      P('Teeth and metal', 'other', 1200, max, { keep: 'all', wl: [600, 3000] }, 'Very dense material. Metal causes streaks.')
    ];
    var fg = otsu(vol.sample), upper = otsu(vol.sample.filter(function (v) { return v > fg; }).concat()) || fg;
    return [
      P('Skin', 'skin', fg * 0.7, max, { fill: 'slice' }, 'The outer surface, solid. MRI has no fixed units, so nudge "From" until the outline fits.'),
      P('Brain (rough)', 'brain', upper * 0.8, pct(0.998), { separate: 3, keep: 'seed' }, 'A starting point for T1 head scans. Click in white matter, trim the neck, and adjust the range. Skull-stripped scans give far better results.'),
      P('Bright structures', 'artery', pct(0.97), max, { keep: 'all' }, 'The brightest voxels: fluid on T2, vessels on angiography, contrast uptake.'),
      P('One structure', 'other', upper * 0.8, max, { keep: 'seed', separate: 1 }, 'Click the structure, then set the range so only it is highlighted.')
    ];
  }

  function buildPresets() {
    var box = $('presets'); box.textContent = '';
    presets().forEach(function (p, i) {
      var b = document.createElement('button'); b.className = 'chip'; b.textContent = p.name;
      b.onclick = function () { applyPreset(p, b); };
      box.appendChild(b);
      if (i === 0) applyPreset(p, b);
    });
  }
  function applyPreset(p, b) {
    preset = p;
    Array.from($('presets').children).forEach(function (c) { c.setAttribute('aria-pressed', String(c === b)); });
    $('presetNote').textContent = p.note;
    $('lo').value = p.lo; $('hi').value = p.hi;
    ['keep', 'separate', 'fill', 'smooth'].forEach(function (k) { $(k).value = p[k]; });
    $('insideOnly').checked = p.insideOnly;
    if (p.wl) { $('level').value = p.wl[0]; $('window').value = p.wl[1]; }
    outputs(); draw();
  }

  function buildCrop() {
    var box = $('cropRows'); box.textContent = '';
    ['Patient right', 'Patient left', 'Front', 'Back', 'Bottom', 'Top'].forEach(function (name, i) {
      var l = document.createElement('label'); l.className = 'f'; l.textContent = name;
      var r = document.createElement('input'); r.type = 'range'; r.min = 0; r.max = vol.dims[i >> 1] - 1; r.id = 'crop' + i;
      r.value = i % 2 ? r.max - crop[i] : crop[i];
      var o = document.createElement('output'); o.id = 'crop' + i + 'o'; o.textContent = '0 mm';
      r.oninput = function () {
        var a = i >> 1, max = vol.dims[a] - 1, v = +r.value;
        if (i % 2) crop[i] = Math.max(crop[i - 1] + 2, max - v); else crop[i] = Math.min(crop[i + 1] - 2, v);
        var cut = i % 2 ? max - crop[i] : crop[i]; r.value = cut; o.textContent = Math.round(cut * vol.spacing[a]) + ' mm';
        var k = planes.filter(function (p) { return p.k === a; })[0];
        cross[a] = crop[i]; k.slider.value = crop[i];
        draw();
      };
      l.appendChild(r); l.appendChild(o); box.appendChild(l);
    });
  }
  $('cropReset').onclick = function () { var d = vol.dims; crop = [0, d[0] - 1, 0, d[1] - 1, 0, d[2] - 1]; buildCrop(); draw(); };

  function outputs() {
    var u = vol && vol.modality === 'CT' ? ' HU' : '';
    $('loOut').textContent = Math.round(+$('lo').value) + u; $('hiOut').textContent = Math.round(+$('hi').value) + u;
    $('separateOut').textContent = +$('separate').value ? $('separate').value : 'off';
    $('smoothOut').textContent = $('smooth').value;
    $('minPieceOut').textContent = $('minPiece').value + ' mm³';
    $('scaleOut').textContent = $('scale').value + '%';
  }
  $('lo').oninput = function () { if (+this.value > +$('hi').value) $('hi').value = this.value; outputs(); draw(); };
  $('hi').oninput = function () { if (+this.value < +$('lo').value) $('lo').value = this.value; outputs(); draw(); };
  ['separate', 'smooth', 'minPiece'].forEach(function (k) { $(k).oninput = outputs; });
  ['level', 'window', 'overlay', 'keep'].forEach(function (k) { $(k).oninput = function () { draw(); }; });

  /* ---------- slice views ---------- */
  /* axes: 0 = toward patient left, 1 = toward back, 2 = toward head */
  var planes = [
    { name: 'Axial', k: 2, u: 0, v: 1, flip: false, sides: ['R', 'L', 'A', 'P'] },
    { name: 'Coronal', k: 1, u: 0, v: 2, flip: true, sides: ['R', 'L', 'S', 'I'] },
    { name: 'Sagittal', k: 0, u: 1, v: 2, flip: true, sides: ['A', 'P', 'S', 'I'] }
  ];
  planes.forEach(function (p) {
    var wrap = document.createElement('div'); wrap.className = 'plane';
    var screen = document.createElement('div'); screen.className = 'screen';
    var tag = document.createElement('div'); tag.className = 'tag'; tag.textContent = p.name;
    p.canvas = document.createElement('canvas');
    screen.appendChild(p.canvas); screen.appendChild(tag);
    ['left:6px;top:48%', 'right:6px;top:48%', 'left:50%;top:6px', 'left:50%;bottom:4px'].forEach(function (css, i) { var s = document.createElement('span'); s.className = 'side'; s.style.cssText = css; s.textContent = p.sides[i]; screen.appendChild(s); });
    p.slider = document.createElement('input'); p.slider.type = 'range'; p.slider.min = 0; p.slider.max = 0; p.slider.setAttribute('aria-label', p.name + ' slice');
    p.slider.oninput = function () { cross[p.k] = +this.value; draw(); };
    wrap.appendChild(screen); wrap.appendChild(p.slider); $('planes').appendChild(wrap);
    p.canvas.addEventListener('wheel', function (e) { if (!vol) return; e.preventDefault(); cross[p.k] = Math.max(0, Math.min(vol.dims[p.k] - 1, cross[p.k] + Math.sign(e.deltaY))); p.slider.value = cross[p.k]; draw(); }, { passive: false });
    var place = function (e) {
      if (!vol) return;
      var r = p.canvas.getBoundingClientRect(), fx = (e.clientX - r.left) / r.width, fy = (e.clientY - r.top) / r.height;
      cross[p.u] = Math.max(0, Math.min(vol.dims[p.u] - 1, Math.floor(fx * vol.dims[p.u])));
      var j = Math.max(0, Math.min(vol.dims[p.v] - 1, Math.floor(fy * vol.dims[p.v])));
      cross[p.v] = p.flip ? vol.dims[p.v] - 1 - j : j;
      planes.forEach(function (q) { q.slider.value = cross[q.k]; });
      var val = vol.data[cross[2] * vol.dims[0] * vol.dims[1] + cross[1] * vol.dims[0] + cross[0]];
      $('probe').textContent = 'Value at crosshair: ' + Math.round(val) + (vol.modality === 'CT' ? ' HU' : '');
      draw();
    };
    p.canvas.addEventListener('pointerdown', function (e) { p.canvas.setPointerCapture(e.pointerId); place(e); });
    p.canvas.addEventListener('pointermove', function (e) { if (e.buttons) place(e); });
  });

  var drawQueued = false;
  function draw() { if (!drawQueued) { drawQueued = true; requestAnimationFrame(function () { drawQueued = false; drawNow(); }); } }
  function drawNow() {
    if (!vol) return;
    var d = vol.dims, stride = [1, d[0], d[0] * d[1]], data = vol.data;
    var lo = +$('lo').value, hi = +$('hi').value, W = +$('window').value, L = +$('level').value, base = L - W / 2, over = $('overlay').checked;
    planes.forEach(function (p) {
      var w = d[p.u], h = d[p.v];
      var off = document.createElement('canvas'); off.width = w; off.height = h;
      var img = off.getContext('2d').createImageData(w, h), q = 0, k = cross[p.k];
      var inK = k >= crop[p.k * 2] && k <= crop[p.k * 2 + 1];
      for (var y = 0; y < h; y++) {
        var v = p.flip ? h - 1 - y : y, inV = v >= crop[p.v * 2] && v <= crop[p.v * 2 + 1];
        var at = k * stride[p.k] + v * stride[p.v];
        for (var u = 0; u < w; u++, at += stride[p.u], q += 4) {
          var val = data[at], g = (val - base) / W * 255; g = g < 0 ? 0 : g > 255 ? 255 : g;
          var kept = inK && inV && u >= crop[p.u * 2] && u <= crop[p.u * 2 + 1];
          if (!kept) g *= 0.28;
          if (over && kept && val >= lo && val <= hi) { img.data[q] = g * 0.35 + 150; img.data[q + 1] = g * 0.35 + 15; img.data[q + 2] = g * 0.35 + 30; }
          else img.data[q] = img.data[q + 1] = img.data[q + 2] = g;
          img.data[q + 3] = 255;
        }
      }
      off.getContext('2d').putImageData(img, 0, 0);
      /* draw at true proportions */
      var mw = w * vol.spacing[p.u], mh = h * vol.spacing[p.v], s = 600 / Math.max(mw, mh);
      var c = p.canvas; c.width = Math.round(mw * s); c.height = Math.round(mh * s);
      var g2 = c.getContext('2d'); g2.imageSmoothingEnabled = true; g2.drawImage(off, 0, 0, c.width, c.height);
      var cx = (cross[p.u] + 0.5) / w * c.width, cy = ((p.flip ? h - 1 - cross[p.v] : cross[p.v]) + 0.5) / h * c.height;
      g2.strokeStyle = '#5b8cff'; g2.lineWidth = 1.5; g2.beginPath();
      g2.moveTo(cx, 0); g2.lineTo(cx, cy - 9); g2.moveTo(cx, cy + 9); g2.lineTo(cx, c.height);
      g2.moveTo(0, cy); g2.lineTo(cx - 9, cy); g2.moveTo(cx + 9, cy); g2.lineTo(c.width, cy); g2.stroke();
    });
    drawHist(lo, hi);
  }
  function drawHist(lo, hi) {
    var c = $('hist'), g = c.getContext('2d'), h = vol.hist, n = h.length, span = vol.max - vol.min || 1;
    var max = 0; for (var i = 4; i < n; i++) max = Math.max(max, Math.log(1 + h[i]));
    g.clearRect(0, 0, c.width, c.height);
    for (var j = 0; j < n; j++) {
      var v = vol.min + (j + 0.5) / n * span, bh = Math.min(1, Math.log(1 + h[j]) / max) * c.height;
      g.fillStyle = v >= lo && v <= hi ? '#e5334d' : '#8a91a1';
      g.fillRect(j / n * c.width, c.height - bh, c.width / n + 0.5, bh);
    }
  }

  /* ---------- 3D view ---------- */
  var renderer, scene, camera, group, view = { theta: 0, phi: Math.PI / 2, dist: 500, target: [0, 0, 0] };
  try {
    renderer = new THREE.WebGLRenderer({ antialias: true });
    renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
    $('three').insertBefore(renderer.domElement, $('three').firstChild);
    scene = new THREE.Scene(); scene.background = new THREE.Color(0x07080b);
    camera = new THREE.PerspectiveCamera(35, 1, 1, 20000); camera.up.set(0, 0, 1);
    group = new THREE.Group(); scene.add(group);
    scene.add(new THREE.HemisphereLight(0xffffff, 0x30303a, 0.65));
    var key = new THREE.DirectionalLight(0xffffff, 0.6); key.position.set(0.5, 0.8, 1); camera.add(key); scene.add(camera);
    new ResizeObserver(render).observe($('three'));
  } catch (e) { say('This browser cannot show 3D (WebGL is off). Models can still be made and downloaded.'); }

  function render() {
    if (!renderer) return;
    var el = $('three'), w = el.clientWidth, h = el.clientHeight;
    renderer.setSize(w, h, false); camera.aspect = w / h; camera.updateProjectionMatrix();
    var t = view.target, s = Math.sin(view.phi);
    /* theta 0 looks from the patient's front (-y) */
    camera.position.set(t[0] + view.dist * s * Math.sin(view.theta), t[1] - view.dist * s * Math.cos(view.theta), t[2] + view.dist * Math.cos(view.phi));
    camera.lookAt(t[0], t[1], t[2]);
    renderer.render(scene, camera);
  }
  function frame() {
    if (!renderer || !parts.length) return render();
    var box = new THREE.Box3().setFromObject(group), c = box.getCenter(new THREE.Vector3()), size = box.getSize(new THREE.Vector3());
    view.target = [c.x, c.y, c.z]; view.dist = Math.max(size.x, size.y, size.z) * 2.1 * Math.max(1, 1.2 / camera.aspect); render();
  }
  Array.from(document.querySelectorAll('[data-view]')).forEach(function (b) {
    b.onclick = function () { var a = { front: [0, 1.5708], back: [Math.PI, 1.5708], left: [Math.PI / 2, 1.5708], top: [0, 0.001] }[b.dataset.view]; view.theta = a[0]; view.phi = a[1]; frame(); };
  });
  (function controls() {
    var el = renderer && renderer.domElement; if (!el) return;
    var ptrs = new Map(), spread = 0;
    el.addEventListener('contextmenu', function (e) { e.preventDefault(); });
    el.addEventListener('pointerdown', function (e) { el.setPointerCapture(e.pointerId); ptrs.set(e.pointerId, [e.clientX, e.clientY]); spread = 0; });
    var up = function (e) { ptrs.delete(e.pointerId); spread = 0; };
    el.addEventListener('pointerup', up); el.addEventListener('pointercancel', up);
    el.addEventListener('pointermove', function (e) {
      var p = ptrs.get(e.pointerId); if (!p) return;
      var dx = e.clientX - p[0], dy = e.clientY - p[1]; ptrs.set(e.pointerId, [e.clientX, e.clientY]);
      if (ptrs.size === 2) {
        var a = Array.from(ptrs.values()), s = Math.hypot(a[0][0] - a[1][0], a[0][1] - a[1][1]);
        if (spread) view.dist *= spread / s; spread = s;
      } else if (e.buttons === 2 || e.shiftKey) {
        var m = camera.matrixWorld.elements, k = view.dist / 900;
        for (var i = 0; i < 3; i++) view.target[i] += (-dx * m[i] + dy * m[4 + i]) * k;
      } else { view.theta -= dx * 0.01; view.phi = Math.max(0.001, Math.min(3.14, view.phi - dy * 0.01)); }
      render();
    });
    el.addEventListener('wheel', function (e) { e.preventDefault(); view.dist *= Math.exp(e.deltaY * 0.001); render(); }, { passive: false });
  })();

  /* ---------- parts ---------- */
  $('make').onclick = function () {
    run('Making the model', async function () {
      var o = {
        partId: 'p' + (++partNo), lo: +$('lo').value, hi: +$('hi').value, crop: crop.slice(), keep: $('keep').value, seed: cross.slice(),
        separate: +$('separate').value, smooth: +$('smooth').value, minPiece: +$('minPiece').value, fill: $('fill').value,
        insideOnly: $('insideOnly').checked, noOverlap: $('noOverlap').checked && parts.length > 0, denoise: vol.modality !== 'CT', maxTris: +$('maxTris').value
      };
      o.band = Math.max(1e-6, vol.modality === 'CT' ? Math.min(250, Math.max(60, Math.abs(o.lo) * 0.8)) : (vol.max - vol.min) * 0.08);
      var r = await call('mesh', [o]);
      addPart({ id: o.partId, name: preset.name, colour: COLOURS[preset.colour], pos: r.pos, idx: r.idx, volume: r.volume, open: r.openEdges });
    });
  };

  function addPart(p) {
    if (renderer) {
      var g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(p.pos, 3)); g.setIndex(new THREE.BufferAttribute(p.idx, 1)); g.computeVertexNormals();
      p.object = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ color: p.colour, roughness: 0.65, metalness: 0.05 }));
      group.add(p.object);
    }
    parts.push(p); listParts(); frame();
  }
  function removePart(p) {
    if (p.object) { group.remove(p.object); p.object.geometry.dispose(); p.object.material.dispose(); }
    parts.splice(parts.indexOf(p), 1); call('removePart', [p.id]); listParts(); render();
  }
  function clearParts() { parts.slice().forEach(removePart); }

  function listParts() {
    var box = $('parts'); box.textContent = '';
    parts.forEach(function (p) {
      var row = document.createElement('div'); row.className = 'part';
      var show = document.createElement('input'); show.type = 'checkbox'; show.checked = !p.hidden; show.title = 'Show and include in downloads';
      show.onchange = function () { p.hidden = !show.checked; if (p.object) p.object.visible = show.checked; sizes(); render(); };
      var col = document.createElement('input'); col.type = 'color'; col.value = p.colour; col.setAttribute('aria-label', 'Colour of ' + p.name);
      col.oninput = function () { p.colour = col.value; if (p.object) p.object.material.color.set(col.value); listColours(); render(); };
      var t = document.createElement('span'); t.textContent = p.name;
      var s = document.createElement('small');
      s.textContent = (p.volume / 1000).toFixed(1) + ' cm³ · ' + Math.round(p.idx.length / 3000) + 'k triangles · ' + (p.open === 0 ? 'watertight' : p.open < 0 ? 'not checked' : p.open + ' edges to repair in slicer');
      t.appendChild(s);
      var x = document.createElement('button'); x.textContent = 'Remove'; x.onclick = function () { if (!busy) removePart(p); };
      row.append(show, col, t, x); box.appendChild(row);
    });
    $('s4').classList.toggle('off', !parts.length);
    $('empty').hidden = !!parts.length;
    listColours(); sizes();
  }
  function listColours() { $('amsWarn').hidden = new Set(parts.map(function (p) { return p.colour; })).size <= 4; }

  /* ---------- export ---------- */
  function shown() { return parts.filter(function (p) { return !p.hidden; }); }
  function bounds(list) {
    var lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9];
    list.forEach(function (p) { for (var i = 0; i < p.pos.length; i += 3) for (var a = 0; a < 3; a++) { var v = p.pos[i + a]; if (v < lo[a]) lo[a] = v; if (v > hi[a]) hi[a] = v; } });
    return { lo: lo, hi: hi };
  }
  function sizes() {
    var list = shown(), k = $('scale').value / 100;
    $('dlStl').disabled = $('dl3mf').disabled = !list.length;
    if (!list.length) { $('sizeInfo').textContent = ''; return; }
    var b = bounds(list), s = [0, 1, 2].map(function (a) { return (b.hi[a] - b.lo[a]) * k; });
    var fits = function (bed) { var m = s.slice().sort(function (a, b2) { return a - b2; }), n = bed.slice().sort(function (a, b2) { return a - b2; }); return m.every(function (v, i) { return v <= n[i]; }); };
    $('sizeInfo').textContent = 'Printed size ' + s.map(function (v) { return Math.round(v); }).join(' × ') + ' mm. ' + (fits([256, 256, 256]) ? 'Fits a 256 mm bed.' : fits([340, 320, 340]) ? 'Fits the H2S, not a 256 mm bed.' : 'Too big for the H2S: lower the scale or cut it in your slicer.');
  }
  $('scale').oninput = function () { outputs(); sizes(); };

  function placed(list) {
    var b = bounds(list), k = $('scale').value / 100, off = [(b.lo[0] + b.hi[0]) / 2, (b.lo[1] + b.hi[1]) / 2, b.lo[2]];
    return list.map(function (p) {
      var q = new Float32Array(p.pos.length);
      for (var i = 0; i < q.length; i++) q[i] = (p.pos[i] - off[i % 3]) * k;
      return { name: p.name, colour: p.colour, pos: q, idx: p.idx };
    });
  }
  function stl(p) {
    var n = p.idx.length / 3, buf = new ArrayBuffer(84 + n * 50), dv = new DataView(buf), o = 84, v = p.pos;
    dv.setUint32(80, n, true);
    for (var t = 0; t < n; t++) {
      var a = p.idx[t * 3] * 3, b = p.idx[t * 3 + 1] * 3, c = p.idx[t * 3 + 2] * 3;
      var ux = v[b] - v[a], uy = v[b + 1] - v[a + 1], uz = v[b + 2] - v[a + 2], wx = v[c] - v[a], wy = v[c + 1] - v[a + 1], wz = v[c + 2] - v[a + 2];
      var nx = uy * wz - uz * wy, ny = uz * wx - ux * wz, nz = ux * wy - uy * wx, l = Math.hypot(nx, ny, nz) || 1;
      var f = [nx / l, ny / l, nz / l, v[a], v[a + 1], v[a + 2], v[b], v[b + 1], v[b + 2], v[c], v[c + 1], v[c + 2]];
      for (var i = 0; i < 12; i++, o += 4) dv.setFloat32(o, f[i], true);
      o += 2;
    }
    return new Uint8Array(buf);
  }
  function threemf(list) {
    var esc = function (s) { return String(s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); };
    var chunks = [], enc = new TextEncoder(), text = '';
    var put = function (s) { text += s; if (text.length > 1e6) { chunks.push(enc.encode(text)); text = ''; } };
    put('<?xml version="1.0" encoding="UTF-8"?>\n<model unit="millimeter" xml:lang="en-US" xmlns="http://schemas.microsoft.com/3dmanufacturing/core/2015/02" xmlns:m="http://schemas.microsoft.com/3dmanufacturing/material/2015/02"><resources><m:colorgroup id="1">');
    list.forEach(function (p) { put('<m:color color="' + p.colour.toUpperCase() + 'FF"/>'); });
    put('</m:colorgroup>');
    list.forEach(function (p, n) {
      put('<object id="' + (n + 2) + '" type="model" name="' + esc(p.name) + '" pid="1" pindex="' + n + '"><mesh><vertices>');
      for (var i = 0; i < p.pos.length; i += 3) put('<vertex x="' + p.pos[i].toFixed(4) + '" y="' + p.pos[i + 1].toFixed(4) + '" z="' + p.pos[i + 2].toFixed(4) + '"/>');
      put('</vertices><triangles>');
      for (var t = 0; t < p.idx.length; t += 3) put('<triangle v1="' + p.idx[t] + '" v2="' + p.idx[t + 1] + '" v3="' + p.idx[t + 2] + '"/>');
      put('</triangles></mesh></object>');
    });
    var all = list.length + 2;
    put('<object id="' + all + '" type="model" name="Scan model"><components>');
    list.forEach(function (_, n) { put('<component objectid="' + (n + 2) + '"/>'); });
    put('</components></object></resources><build><item objectid="' + all + '"/></build></model>');
    chunks.push(enc.encode(text));
    var model = new Uint8Array(chunks.reduce(function (s, c) { return s + c.length; }, 0)), at = 0;
    chunks.forEach(function (c) { model.set(c, at); at += c.length; });
    return fflate.zipSync({
      '[Content_Types].xml': enc.encode('<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="model" ContentType="application/vnd.ms-package.3dmanufacturing-3dmodel+xml"/></Types>'),
      '_rels/.rels': enc.encode('<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Target="/3D/3dmodel.model" Id="rel0" Type="http://schemas.microsoft.com/3dmanufacturing/2013/01/3dmodel"/></Relationships>'),
      '3D/3dmodel.model': model
    }, { level: 6 });
  }

  /* inside claude.ai the page must ask the viewer to save; opened as a file it saves directly */
  var claudeSave = null, inClaude = !!(window.claude && window.claude.use);
  if (inClaude) window.claude.use('downloads').then(function (d) { claudeSave = d; if (!d) $('dlNote').textContent = 'Downloads are not available in this view. Use the HTML file copy of this tool.'; });
  async function save(name, bytes) {
    if (!inClaude) {
      var a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([bytes])); a.download = name; document.body.appendChild(a); a.click(); a.remove();
      setTimeout(function () { URL.revokeObjectURL(a.href); }, 30000);
      $('dlNote').textContent = 'Saved ' + name + '.'; return;
    }
    if (!claudeSave) throw new Error('Downloads are not available in this view. Use the HTML file copy of this tool.');
    if (/\.3mf$/.test(name)) { var o = {}; o[name] = [bytes, { level: 0 }]; bytes = fflate.zipSync(o); name = name.replace('.3mf', '-3mf.zip'); }
    try { await claudeSave.save({ filename: name, data: new Blob([bytes]) }); $('dlNote').textContent = 'Saved ' + name + (/-3mf/.test(name) ? '. Unzip it to get the .3mf.' : '.'); }
    catch (e) { if (e.code !== 'declined') throw new Error('The file could not be saved: ' + e.message); }
  }
  function slug(s) { return s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, ''); }
  /* file names carry the scan type and tissue only, never patient details */
  function stem() { return slug((vol.modality || 'scan') + ' model'); }
  $('dlStl').onclick = function () {
    run('Writing STL', async function () {
      var list = placed(shown());
      if (list.length === 1) return save(stem() + '-' + slug(list[0].name) + '.stl', stl(list[0]));
      var files = {}; list.forEach(function (p, i) { files[(i + 1) + '-' + slug(p.name) + '.stl'] = stl(p); });
      await save(stem() + '-stl.zip', fflate.zipSync(files, { level: 6 }));
    });
  };
  $('dl3mf').onclick = function () { run('Writing 3MF', function () { return save(stem() + '.3mf', threemf(placed(shown()))); }); };

  outputs();
  window.__app = { parts: parts, stl: stl, threemf: threemf, placed: placed };
})();
