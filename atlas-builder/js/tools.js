/* Cut and magnet panel. Works on the built solid and hands pieces back to the app.
   Coordinates are the model's: millimetres, centred on X/Y, base at Z = 0. */
(function (root) {
  'use strict';
  const $ = s => document.querySelector(s);
  const DIRECTIONS = { flat: [0, 0], front: [90, 90], side: [90, 0] };
  const DIRECTION_NAMES = [[0, 0, 'horizontal'], [90, 90, 'front to back'], [90, 0, 'left to right']];
  const MAX_CUTS = 80, MAX_SERIES = 60;
  const DEFAULT_SPEC = { shape: 'round', dia: 6, w: 10, l: 5, depth: 2, clear: 0.2, turn: 0 };

  function create({ state, viewer, app }) {
    let base = null, structs = null, labels = [], result = null, worker = null, nextId = 0, activeCut = -1, activeMag = -1;
    let mode = 'translate', placing = false, busy = false, timer = null, generation = 0, failed = '';
    const waiting = new Map();
    if (!state.cuts) state.cuts = [];
    if (!state.magnets) state.magnets = [];
    if (!state.spec) state.spec = Object.assign({}, DEFAULT_SPEC);
    if (state.wall === undefined) state.wall = 1.2;
    if (state.autoMag === undefined) state.autoMag = false;
    if (state.dropLoose === undefined) state.dropLoose = false;
    if (!(state.dropPct >= 1)) state.dropPct = 20;
    if (state.engrave === undefined) state.engrave = false;
    if (!(state.engraveH >= 3)) state.engraveH = 4;
    let autoSig = '';

    const isKit = () => !!(base && base.kit);
    /* joint magnets belong to a take-apart kit and mean nothing without one */
    const numbering = () => !!(state.engrave && structs && !isKit());
    const active = () => isKit() || state.cuts.length > 0 || state.magnets.some(m => m.kind !== 'joint') || numbering();
    const box = () => base ? Core.bounds(base.map(m => m.v)) : null;
    const centre = b => b.lo.map((x, a) => (x + b.hi[a]) / 2);
    const normalOf = (tilt, heading) => {
      const t = tilt * Math.PI / 180, h = heading * Math.PI / 180;
      return [Math.sin(t) * Math.cos(h), Math.sin(t) * Math.sin(h), Math.cos(t)].map(x => Math.abs(x) < 1e-9 ? 0 : x);
    };
    const anglesOf = n => [Math.acos(Math.max(-1, Math.min(1, n[2]))) * 180 / Math.PI, Math.abs(n[0]) + Math.abs(n[1]) < 1e-6 ? 0 : Math.atan2(n[1], n[0]) * 180 / Math.PI];
    const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
    /* how far the model reaches along n */
    function reach(n) {
      let lo = Infinity, hi = -Infinity;
      for (const { v } of base) for (let i = 0; i < v.length; i += 3) {
        const x = v[i] * n[0] + v[i + 1] * n[1] + v[i + 2] * n[2];
        if (x < lo) lo = x;
        if (x > hi) hi = x;
      }
      return [lo, hi];
    }

    function call(op, args) {
      if (!worker) {
        worker = new Worker('js/cut.worker.js?v=0.2.4', { type: 'module' });
        worker.onmessage = e => {
          const w = waiting.get(e.data.id);
          if (!w) return;
          waiting.delete(e.data.id);
          if (e.data.error) w.reject(new Error(e.data.error)); else w.resolve(e.data.result);
        };
        worker.onerror = () => { waiting.forEach(w => w.reject(new Error('The cutting kernel could not start'))); waiting.clear(); kill(); };
        // a fresh engine after a failure: give it the solid (and its numbers) again before the real request
        if (base && op !== 'load') {
          const quiet = (o, a) => { const id = ++nextId; waiting.set(id, { resolve() {}, reject() {} }); worker.postMessage({ id, op: o, args: a }); };
          quiet('load', base.map(m => ({ v: m.v, f: m.f, piece: m.piece })));
          if (numbering() && op !== 'label' && op !== 'unlabel') quiet('label', { structs, h: state.engraveH });
        }
      }
      return new Promise((resolve, reject) => {
        const id = ++nextId;
        waiting.set(id, { resolve, reject });
        worker.postMessage({ id, op, args });
      });
    }
    function kill() { if (worker) worker.terminate(); worker = null; waiting.clear(); }

    /* A new solid (or none). Cuts and magnets are kept and applied to it. */
    function setBase(meshes, kit, parts) {
      generation++;
      clearTimeout(timer);
      kill();
      base = meshes; structs = meshes && !kit ? parts || null : null; labels = []; result = null; failed = ''; busy = false; placing = false; activeMag = -1;
      if (base) {
        base.kit = kit || null;
        call('load', base.map(m => ({ v: m.v, f: m.f, piece: m.piece }))).catch(fail);
        if (numbering()) number().catch(fail);
        if (active()) recompute(true);
      }
      render();
    }
    /* numbers go on the outside of the structures; the key to them goes in the colour key file */
    function number() {
      return call('label', { structs, h: state.engraveH }).then(r => { labels = r; return r; });
    }
    /* switch numbering on or off, or change its size, on the solid already built */
    function renumber() {
      app.save();
      if (!base) { render(); return; }
      const mine = ++generation;
      clearTimeout(timer);
      busy = true; failed = ''; render(); app.changed();
      (numbering() ? number() : (labels = [], call('unlabel')))
        .then(() => { if (mine === generation) recompute(true); })
        .catch(err => { if (mine === generation) fail(err); });
    }
    function fail(err) {
      busy = false;
      // after a memory failure the engine is unusable, so drop it; the next request starts a fresh one
      const low = /table index|out of bounds|memory|abort|unreachable|allocation/i.test(err.message);
      if (low) kill();
      failed = low
        ? 'Could not cut: the cutting engine ran out of memory on this model. Cut fewer pieces at once, raise Detail size, scale the model down, or switch off Engraved numbers or magnet holes, then try again.'
        : `Could not cut: ${err.message}.`;
      render(); app.changed();
    }

    function recompute(now) {
      clearTimeout(timer);
      app.save();
      if (!base) { render(); app.needSolid(); return; }
      const mine = ++generation;
      if (!active()) { result = null; busy = false; failed = ''; render(); app.changed(); return; }
      busy = true; failed = '';
      render(); app.changed();
      timer = setTimeout(() => call('compute', { cuts: state.cuts, magnets: state.magnets, wall: state.wall, drop: state.dropLoose ? state.dropPct / 100 : 0 })
        .then(r => { if (mine !== generation) return; result = r; busy = false; render(); app.changed(); maybeAuto(); })
        .catch(err => { if (mine === generation) fail(err); }), now ? 0 : 250);
    }

    /* ---------- pieces for display and export ---------- */
    const letter = i => i < 26 ? String.fromCharCode(65 + i) : 'P' + (i + 1);
    function pieces() {
      if (!result || busy) return null;
      const seen = {};
      // one series of parallel cuts and nothing else: pieces are numbered along it
      const sliced = !isKit() && state.cuts.length > 0 && state.cuts.every(c => c.series && c.series === state.cuts[0].series);
      return result.pieces.map((p, i) => {
        const own = isKit() && base.kit.pieces[p.piece];
        // a kit piece that has also been cut gets a letter after its name
        const nth = own ? (seen[p.piece] = (seen[p.piece] || 0) + 1) : 0;
        return {
          name: own ? own.name + (p.key ? ' ' + letter(nth - 1) : '') : sliced ? 'Slice ' + ([...p.key].filter(c => c === '+').length + 1) : !state.cuts.length ? 'Model' : letter(i),
          key: p.key, piece: p.piece, flat: p.flat || (own && !p.key ? own.flat : null), bodies: p.bodies, dropped: p.dropped || 0, ml: p.ml,
          parts: p.parts.map(q => ({ v: q.v, f: q.f, colour: base[q.i].colour, name: base[q.i].name }))
        };
      });
    }
    /* spread pieces away from their cuts so the faces can be seen */
    const spreading = () => +$('#explode').value > 0 || (isKit() && +$('#kitExplode').value > 0);
    function offsetOf(key, piece) {
      const o = [0, 0, 0], gap = +$('#explode').value;
      if (isKit()) {
        const out = base.kit.pieces[piece].centre, k = +$('#kitExplode').value / 60;
        for (let a = 0; a < 3; a++) o[a] += out[a] * k;
      }
      [...key].forEach((side, i) => {
        if (!state.cuts[i]) return;
        const n = state.cuts[i].n;
        for (let a = 0; a < 3; a++) o[a] += n[a] * (side === '+' ? 0.5 : -0.5) * gap;
      });
      return o;
    }

    /* ---------- panel ---------- */
    function showPlane() {
      const cut = state.cuts[activeCut];
      if (!cut || !base || +$('#explode').value > 0) { viewer.cutPlane(null); return; }
      const b = box();
      viewer.cutPlane({ n: cut.n, d: cut.d, centre: centre(b), size: Math.hypot(...b.size) * 0.85, mode }, (n, d) => {
        state.cuts[activeCut] = Object.assign({}, state.cuts[activeCut], { n, d: +d.toFixed(2) });
        dropCutMagnets(activeCut);
        recompute();
      });
    }
    function showMarks() {
      const spread = spreading();
      viewer.marks(!base || spread ? [] : state.magnets.map((m, i) => {
        const depth = m.depth + m.clear, surface = m.kind === 'surface';
        return {
          shape: m.shape, turn: m.turn, dia: m.dia + m.clear, w: m.w + m.clear, l: m.l + m.clear,
          height: surface ? depth : 2 * depth, n: m.n, u: Cuts.basis(m.n)[0],
          p: surface ? m.p.map((x, a) => x - m.n[a] * depth / 2) : m.p,
          colour: i === activeMag ? '#ffffff' : result && result.warnings[i] ? '#ff4d3d' : '#3b82ff'
        };
      }));
    }
    function dropCutMagnets(index) {
      state.magnets = state.magnets.filter(m => !(m.kind === 'cut' && m.cut === index));
      activeMag = -1;
    }

    const el = (tag, props, ...kids) => { const n = Object.assign(document.createElement(tag), props); n.append(...kids); return n; };
    function item(label, selected, choose, remove, note) {
      const pick = el('button', { className: 'mini grow' + (selected ? ' on' : ''), textContent: label });
      pick.setAttribute('aria-pressed', selected);
      pick.onclick = choose;
      const del = el('button', { className: 'mini', textContent: 'Delete' });
      del.setAttribute('aria-label', 'Delete ' + label);
      del.onclick = remove;
      const row = el('div', {}, el('div', { className: 'row' }, pick, del));
      if (note) row.append(el('p', { className: 'warn tight', textContent: note }));
      return row;
    }
    const set = (id, value) => { const e = $(id); if (document.activeElement !== e) e.value = value; };

    /* Remove cuts by index, together with their magnets, and renumber what is left. */
    function removeCuts(gone) {
      const drop = new Set(gone);
      state.magnets = state.magnets.filter(m => !(m.kind === 'cut' && drop.has(m.cut)));
      state.magnets.forEach(m => { if (m.kind === 'cut') m.cut -= gone.filter(g => g < m.cut).length; });
      state.cuts = state.cuts.filter((c, i) => !drop.has(i));
      activeCut = -1; activeMag = -1;
      recompute();
    }
    /* The planes of a series: every `thick` mm from the low end, as far as the model reaches. */
    function seriesPlanes(n, thick) {
      const [lo, hi] = reach(n), out = [];
      for (let d = lo + thick; d < hi - 0.3 && out.length < MAX_SERIES; d += thick) out.push(+d.toFixed(2));
      return out;
    }
    function seriesNormal() {
      const way = $('#serDir').value;
      return way === 'cut' ? (state.cuts[activeCut] && !state.cuts[activeCut].series ? state.cuts[activeCut].n.slice() : null) : normalOf(...DIRECTIONS[way]);
    }
    function renderSeries() {
      const cutOption = $('#serDir').querySelector('[value=cut]');
      cutOption.disabled = !(state.cuts[activeCut] && !state.cuts[activeCut].series);
      if (cutOption.disabled && $('#serDir').value === 'cut') $('#serDir').value = 'flat';
      const n = base && seriesNormal(), thick = parseFloat($('#serThick').value);
      const planes = n && thick >= 10 ? seriesPlanes(n, thick) : [];
      $('#serNote').textContent = !base ? 'Press Build solid first, or Add slice series and it will build.' : planes.length ? `${planes.length + 1} slices of ${thick} mm, the last one holds what is left over.` : 'The model is thinner than one slice.';
      $('#serAdd').disabled = !!base && !planes.length;
    }
    function addSeries() {
      if (!base) { app.needSolid(true).then(ok => { if (ok) addSeries(); }); return; }
      const n = seriesNormal(), thick = parseFloat($('#serThick').value);
      if (!n || !(thick >= 10)) { failed = 'Pick a direction and a thickness of at least 10 mm.'; render(); return; }
      const planes = seriesPlanes(n, thick);
      if (!planes.length) { failed = 'The model is thinner than one slice.'; render(); return; }
      if (state.cuts.length + planes.length > MAX_CUTS) { failed = `That would make more than ${MAX_CUTS} cuts in total. Use thicker slices or delete some cuts.`; render(); return; }
      const id = 1 + Math.max(0, ...state.cuts.map(c => c.series || 0));
      planes.forEach(d => state.cuts.push({ n: n.slice(), d, series: id, thick }));
      activeCut = -1;
      // slices sit flush until spread apart, which looks like nothing happened, so start them slightly apart
      $('#explode').value = Math.max(12, Math.min(40, Math.round(thick * 2)));
      recompute();
    }

    function render() {
      if (activeCut >= state.cuts.length) activeCut = state.cuts.length - 1;
      if (activeMag >= state.magnets.length) activeMag = -1;
      const rows = [], seenSeries = new Set();
      let manual = 0;
      state.cuts.forEach((c, i) => {
        if (c.series) {
          if (seenSeries.has(c.series)) return;
          seenSeries.add(c.series);
          const mine = state.cuts.filter(x => x.series === c.series), [t, h] = anglesOf(c.n);
          const way = DIRECTION_NAMES.find(([a, b]) => a === 0 ? t < 0.5 : Math.abs(a - t) < 0.5 && Math.abs(b - h) < 0.5);
          rows.push(item(`Series: ${mine.length + 1} slices of ${c.thick} mm, ${way ? way[2] : `tilt ${Math.round(t)}°, heading ${Math.round(h)}°`}`, false, () => {}, () => removeCuts(state.cuts.map((x, k) => x.series === c.series ? k : -1).filter(k => k >= 0))));
          rows[rows.length - 1].querySelector('button.grow').disabled = true;
          return;
        }
        const [t, h] = anglesOf(c.n);
        rows.push(item(`Cut ${++manual}: tilt ${Math.round(t)}°, heading ${Math.round(h)}°`, i === activeCut,
          () => { activeCut = i === activeCut ? -1 : i; render(); },
          () => removeCuts([i])));
      });
      $('#cutList').replaceChildren(...rows);
      renderSeries();
      const cut = state.cuts[activeCut];
      $('#cutEdit').hidden = !cut;
      if (cut && base) {
        const [t, h] = anglesOf(cut.n), [lo, hi] = reach(cut.n);
        set('#cutTilt', Math.round(t * 10) / 10); set('#cutHeading', Math.round(h * 10) / 10);
        const slider = $('#cutPos');
        slider.min = lo.toFixed(1); slider.max = hi.toFixed(1);
        set('#cutPos', cut.d); set('#cutPosMm', (cut.d - lo).toFixed(1));
        for (const b of $('#gizmo').children) b.setAttribute('aria-pressed', b.dataset.mode === mode);
      }
      $('#explodeRow').hidden = !state.cuts.length;

      $('#magList').replaceChildren(...state.magnets.map((m, i) => item(
        `${i + 1}: ${m.shape === 'block' ? `${m.w} × ${m.l}` : `⌀${m.dia}`} × ${m.depth} mm ${m.kind === 'cut' ? `on cut ${m.cut + 1}` : m.kind === 'joint' ? (m.joint ? `${m.joint[0]} to ${m.joint[1]}` : 'on a joint') : 'on surface'}`,
        i === activeMag, () => { activeMag = i === activeMag ? -1 : i; render(); },
        () => { state.magnets.splice(i, 1); activeMag = -1; recompute(); },
        result && !busy ? result.warnings[i] : '')));
      const spec = state.magnets[activeMag] || state.spec;
      $('#magScope').textContent = activeMag >= 0 ? `Editing magnet ${activeMag + 1}` : 'Size of new magnets';
      set('#magShape', spec.shape); set('#magDia', spec.dia); set('#magW', spec.w); set('#magL', spec.l);
      set('#magDepth', spec.depth); set('#magClear', spec.clear); set('#magTurn', spec.turn); set('#magWall', state.wall);
      $('#roundRow').hidden = spec.shape !== 'round';
      $('#blockRows').hidden = spec.shape !== 'block';
      $('#magAll').hidden = !state.magnets.length;
      $('#magPlace').setAttribute('aria-pressed', placing);
      $('#magPlace').textContent = placing ? 'Stop placing' : 'Click to place';
      $('#magPlace').disabled = !base;
      // stays enabled while cutting: leaving a number box re-cuts, and must not swallow the click
      $('#magAuto').disabled = !base || !state.cuts.length;
      $('#magAutoOn').checked = !!state.autoMag;
      $('#engOn').checked = !!state.engrave; $('#engH').value = state.engraveH; $('#engH').disabled = !state.engrave;
      $('#dropOn').checked = !!state.dropLoose; $('#dropPct').value = state.dropPct; $('#dropPct').disabled = !state.dropLoose;
      $('#magClearAll').hidden = !state.magnets.length;
      $('#toolStatus').textContent = failed || (busy ? 'Cutting…' : placing ? 'Click a cut face or any surface. Spread the pieces to reach cut faces.' : !base && active() ? 'Press Build solid to apply these.' : state.cuts.some(c => c.series) && +$('#explode').value === 0 ? 'Slices sit flush together. Drag Spread pieces to separate them.' : '');
      $('#toolStatus').className = failed ? 'bad' : 'note';
      if ($('#toolStatus').textContent) window.APConsole.log($('#toolStatus').textContent, failed ? 'bad' : '');
      showPlane(); showMarks();
    }

    function addCut() {
      if (!base) { app.needSolid(true).then(ok => { if (ok) addCut(); }); return; }
      if (state.cuts.filter(c => !c.series).length >= 6 || state.cuts.length >= MAX_CUTS) { failed = 'Six single cuts is the most; use a slice series for more.'; render(); return; }
      const n = normalOf(...DIRECTIONS.flat);
      state.cuts.push({ n, d: +dot(n, centre(box())).toFixed(2) });
      activeCut = state.cuts.length - 1;
      $('#explode').value = 0;
      recompute();
    }
    function turnCut(n) {
      // keep the plane passing through the same part of the model
      const cut = state.cuts[activeCut], c = centre(box());
      if (n.every((x, a) => Math.abs(x - cut.n[a]) < 1e-6)) return;
      const shift = cut.d - dot(cut.n, c);
      state.cuts[activeCut] = { n, d: +(dot(n, c) + shift).toFixed(2) };
      const [lo, hi] = reach(n);
      if (state.cuts[activeCut].d <= lo || state.cuts[activeCut].d >= hi) state.cuts[activeCut].d = +((lo + hi) / 2).toFixed(2);
      dropCutMagnets(activeCut);
      recompute();
    }
    function moveCut(d) {
      state.cuts[activeCut].d = +d.toFixed(2);
      dropCutMagnets(activeCut);
      recompute();
    }

    /* Pockets on every cut face that has room. */
    function runAuto() {
      const mine = generation, count = +$('#magCount').value || 2;
      busy = true; render(); app.changed();
      call('auto', { cuts: state.cuts, spec: state.spec, count, wall: state.wall, avoid: state.magnets.filter(m => m.kind !== 'cut') }).then(found => {
        if (mine !== generation) return;
        state.magnets = state.magnets.filter(m => m.kind !== 'cut').concat(found);
        activeMag = -1;
        recompute(true);
        if (!found.length) { failed = 'No cut face has room for that size with the minimum wall. Try a smaller magnet or thicker pieces.'; render(); }
      }).catch(fail);
    }
    /* With "automatic" on, new or moved cuts get their pockets once the cut is done. */
    function maybeAuto() {
      if (!state.autoMag || !base || !state.cuts.length || busy) return;
      const sig = JSON.stringify([state.cuts, state.spec, $('#magCount').value, state.wall]);
      if (sig === autoSig) return;
      autoSig = sig;
      runAuto();
    }

    /* A click on the model while placing. */
    function pick(hit, id) {
      if (!placing || !hit) return false;
      const n = hit.n;
      let magnet = Object.assign({}, state.spec, { kind: 'surface', p: hit.p, n });
      // on a face where two kit pieces meet, the pocket goes into both
      if (isKit() && id !== null && id !== undefined) {
        const other = base.find(m => m.piece !== id && near(m.v, hit.p, 1.2));
        if (other) magnet = Object.assign({}, state.spec, {
          kind: 'joint', n, p: hit.p.map((x, a) => x + n[a] * 0.1), joint: [base.kit.pieces[id].name, base.kit.pieces[other.piece].name]
        });
      }
      state.cuts.forEach((c, i) => {
        if (Math.abs(dot(c.n, hit.p) - c.d) < 0.15 && Math.abs(dot(c.n, n)) > 0.98) {
          const off = dot(c.n, hit.p) - c.d;
          magnet = Object.assign({}, state.spec, { kind: 'cut', cut: i, n: c.n.slice(), p: hit.p.map((x, a) => x - c.n[a] * off) });
        }
      });
      state.magnets.push(magnet);
      activeMag = state.magnets.length - 1;
      recompute(true);
      return true;
    }

    function near(v, p, reach) {
      for (let i = 0; i < v.length; i += 3) if (Math.abs(v[i] - p[0]) < reach && Math.abs(v[i + 1] - p[1]) < reach && Math.abs(v[i + 2] - p[2]) < reach) return true;
      return false;
    }

    function wire() {
      $('#cutAdd').onclick = addCut;
      $('#serAdd').onclick = addSeries;
      $('#serDir').onchange = renderSeries; $('#serThick').oninput = renderSeries;
      document.querySelectorAll('[data-dir]').forEach(b => b.onclick = () => turnCut(normalOf(...DIRECTIONS[b.dataset.dir])));
      const angle = () => {
        const t = parseFloat($('#cutTilt').value), h = parseFloat($('#cutHeading').value);
        if (Number.isFinite(t) && Number.isFinite(h)) turnCut(normalOf(t, h));
      };
      $('#cutTilt').onchange = angle; $('#cutHeading').onchange = angle;
      $('#cutPos').oninput = e => moveCut(+e.target.value);
      $('#cutPosMm').onchange = e => { const v = parseFloat(e.target.value); if (Number.isFinite(v)) moveCut(reach(state.cuts[activeCut].n)[0] + v); };
      for (const b of $('#gizmo').children) b.onclick = () => { mode = b.dataset.mode; render(); };
      $('#explode').oninput = () => { showPlane(); showMarks(); app.changed(); };
      $('#kitExplode').oninput = $('#explode').oninput;

      const fields = [['#magShape', 'shape'], ['#magDia', 'dia', 1, 40], ['#magW', 'w', 1, 60], ['#magL', 'l', 1, 60],
        ['#magDepth', 'depth', 0.5, 30], ['#magClear', 'clear', 0, 2], ['#magTurn', 'turn', -180, 180]];
      for (const [id, key, lo, hi] of fields) $(id).onchange = e => {
        let value = e.target.value;
        if (key !== 'shape') {
          value = parseFloat(value);
          if (!Number.isFinite(value)) return;
          value = Math.min(hi, Math.max(lo, value));
          e.target.value = value;
        }
        const target = state.magnets[activeMag];
        if (target) target[key] = value; else state.spec[key] = value;
        if (target) recompute(); else { app.save(); render(); }
      };
      $('#magWall').onchange = e => {
        const v = parseFloat(e.target.value);
        if (Number.isFinite(v)) { state.wall = Math.min(10, Math.max(0.4, v)); recompute(); }
      };
      $('#magAll').onclick = () => {
        const s = state.magnets[activeMag] || state.spec;
        const size = Object.fromEntries(Object.keys(DEFAULT_SPEC).map(k => [k, s[k]]));
        Object.assign(state.spec, size);
        state.magnets.forEach(m => Object.assign(m, size));
        recompute();
      };
      $('#magPlace').onclick = () => { placing = !placing; activeMag = -1; activeCut = -1; render(); };
      $('#magClearAll').onclick = () => { state.magnets = []; activeMag = -1; recompute(); };
      $('#magAuto').onclick = () => runAuto();
      $('#engOn').onchange = e => { state.engrave = e.target.checked; $('#engH').disabled = !state.engrave; renumber(); };
      $('#engH').onchange = e => { const v = parseFloat(e.target.value); if (Number.isFinite(v)) state.engraveH = Math.min(12, Math.max(3, v)); e.target.value = state.engraveH; if (state.engrave) renumber(); else app.save(); };
      $('#dropOn').onchange = e => { state.dropLoose = e.target.checked; $('#dropPct').disabled = !state.dropLoose; app.save(); if (state.cuts.length) recompute(); };
      $('#dropPct').onchange = e => { const v = parseFloat(e.target.value); if (Number.isFinite(v)) { state.dropPct = Math.min(90, Math.max(1, v)); } e.target.value = state.dropPct; app.save(); if (state.dropLoose && state.cuts.length) recompute(); };
      $('#magAutoOn').onchange = e => { state.autoMag = e.target.checked; autoSig = ''; app.save(); if (state.autoMag) { if (result && !busy) maybeAuto(); else if (state.cuts.length && base) recompute(true); } };
    }

    /* Selection, size or orientation changed, so positions no longer mean anything. */
    function reset() { state.cuts = []; state.magnets = []; if (state.kit) state.kit.sig = ''; activeCut = activeMag = -1; placing = false; render(); }
    function scale(factor) {
      state.cuts.forEach(c => c.d = +(c.d * factor).toFixed(2));
      state.magnets.forEach(m => m.p = m.p.map(x => x * factor));
    }

    wire();
    return { setBase, get labels() { return labels; }, pieces, offsetOf, pick, render, reset, scale, active, get busy() { return busy; }, get placing() { return placing; }, get failed() { return failed; }, get warnings() { return result ? result.warnings.filter(Boolean).length : 0; } };
  }
  root.Tools = { create };
})(this);
