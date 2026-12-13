/* UI and state. */
(function () {
  'use strict';
  const $ = s => document.querySelector(s);
  const PRINTERS = [
    ['Bambu Lab H2S', [340, 320, 340]], ['Bambu Lab P2S', [256, 256, 256]],
    ['Elegoo Centauri Carbon', [256, 256, 256]], ['Large format 500', [500, 500, 500]]
  ];
  const store = {
    get() { try { return JSON.parse(localStorage.getItem('anatomy-print')) || null; } catch { return null; } },
    set(v) { try { localStorage.setItem('anatomy-print', JSON.stringify(v)); } catch { /* private window */ } }
  };
  const state = {
    pack: 'male', sets: {}, catColours: {}, partColours: {},
    scale: 100, rot: [0, 0, 0], printer: 0, thicken: 0.4, voxel: 0.4, merge: false,
    schemes: [], groupColours: {}, boneExplode: 0, cuts: [], magnets: [], spec: null, wall: 1.2, layflat: true, kit: null
  };
  let pack, viewer, packList = [], tab = 'organs', picked = null, built = null, size = [0, 0, 0];
  let version = 0, worker = null, downloads = null, hosted = false, tools = null, buildWaiters = [];
  const openSystems = new Set();

  const el = (tag, props = {}, ...kids) => {
    const n = Object.assign(document.createElement(tag), props);
    n.append(...kids.filter(k => k !== null));
    return n;
  };
  const set = () => state.sets[state.pack] || (state.sets[state.pack] = []);
  const partKey = i => state.pack + ':' + pack.parts[i].id;
  const catColour = c => state.catColours[c] || Palette.colour[c] || '#bbbbbb';
  /* colour priority: this structure, then an active colour scheme, then its tissue type */
  const groupKey = (scheme, group) => scheme.id + '/' + group.name;
  function groupFor(i) {
    for (const id of state.schemes) {
      if (id === 'each') return { name: pack.parts[i].name, colour: Schemes.distinct(set().indexOf(pack.parts[i].id)) };
      const scheme = Schemes.list.find(s => s.id === id), group = scheme && Schemes.groupOf(scheme, pack.parts[i]);
      if (group) return { name: group.name, colour: state.groupColours[groupKey(scheme, group)] || group.colour };
    }
    return null;
  }
  const colourOf = i => state.partColours[partKey(i)] || (groupFor(i) || {}).colour || catColour(pack.parts[i].cat);
  const labelOf = i => (groupFor(i) || {}).name || Palette.label[pack.parts[i].cat] || pack.parts[i].cat;
  const save = () => store.set(state);
  const status = (text, tone) => { const s = $('#status'); s.textContent = text; s.className = tone || ''; s.hidden = true; window.APConsole.log(text || 'Ready', tone); };
  const plural = (n, word) => `${n.toLocaleString()} ${word}${n === 1 ? '' : 's'}`;

  /* ---------- library ---------- */
  function addRemove(ids, add) {
    const s = new Set(set());
    ids.forEach(i => add ? s.add(pack.parts[i].id) : s.delete(pack.parts[i].id));
    state.sets[state.pack] = [...s];
    changed();
  }
  const selectedIndices = () => {
    const s = new Set(set());
    return pack.parts.map((p, i) => s.has(p.id) ? i : -1).filter(i => i >= 0);
  };
  function partRow(i, sel) {
    const p = pack.parts[i];
    const box = el('input', { type: 'checkbox', checked: sel.has(i) });
    box.onchange = () => addRemove([i], box.checked);
    const sw = el('span', { className: 'sw' });
    sw.style.background = colourOf(i);
    return el('label', { className: 'row' }, box, sw, el('span', { className: 'name', textContent: p.name }));
  }
  function groupRow(label, ids, sel) {
    const on = ids.filter(i => sel.has(i)).length;
    const box = el('input', { type: 'checkbox', checked: on === ids.length, indeterminate: on > 0 && on < ids.length });
    box.setAttribute('aria-label', 'Select all of ' + label);
    box.onchange = () => addRemove(ids, box.checked);
    return el('div', { className: 'row' }, box, el('span', { className: 'name', textContent: label }), el('span', { className: 'count', textContent: ids.length }));
  }
  function renderList() {
    const list = $('#list'), scroll = list.scrollTop, sel = new Set(selectedIndices());
    list.replaceChildren();
    const q = $('#search').value.trim().toLowerCase();
    if (q) {
      const concepts = pack.concepts.filter(c => c[1].length > 1 && c[0].toLowerCase().includes(q))
        .sort((a, b) => a[0].length - b[0].length).slice(0, 15);
      if (concepts.length) list.append(el('h2', { textContent: 'Groups' }), ...concepts.map(c => groupRow(c[0], c[1], sel)));
      const hits = pack.parts.map((p, i) => p.name.toLowerCase().includes(q) ? i : -1).filter(i => i >= 0);
      if (hits.length) {
        list.append(el('h2', { textContent: `Structures (${hits.length})` }), ...hits.slice(0, 250).map(i => partRow(i, sel)));
        if (hits.length > 250) list.append(el('p', { className: 'note', textContent: 'Showing the first 250. Type more to narrow it.' }));
      }
      if (!concepts.length && !hits.length) list.append(el('p', { className: 'note', textContent: `Nothing in this body matches “${q}”. Try the other body or a shorter word.` }));
    } else if (tab === 'organs') {
      const groups = {};
      for (const preset of PRESETS[state.pack] || []) {
        const ids = resolvePreset(preset, pack);
        if (!ids.length) continue;
        const all = ids.every(i => sel.has(i));
        const b = el('button', { className: all ? 'on' : '' }, el('span', { textContent: preset.name }), el('small', { textContent: plural(ids.length, 'part') }));
        b.setAttribute('aria-pressed', all);
        b.onclick = () => addRemove(ids, !all);
        (groups[preset.group] || (groups[preset.group] = [])).push(b);
      }
      if (!Object.keys(groups).length) list.append(el('p', { className: 'note', textContent: 'This pack has no presets. Use Systems or search.' }));
      for (const [name, buttons] of Object.entries(groups)) list.append(el('h2', { textContent: name }), el('div', { className: 'presets' }, ...buttons));
      if (Object.keys(groups).length) list.append(el('p', { className: 'note', textContent: 'Presets add to the print set. Press again to remove.' }));
    } else {
      for (const [sys, label] of Palette.SYSTEMS) {
        const ids = pack.parts.map((p, i) => p.sys === sys ? i : -1).filter(i => i >= 0)
          .sort((a, b) => pack.parts[a].name.localeCompare(pack.parts[b].name));
        if (!ids.length) continue;
        const head = groupRow(label, ids, sel);
        head.querySelector('.name').prepend(el('span', { className: 'tw' }), ' ');
        head.querySelector('input').onclick = e => e.stopPropagation();
        const kids = el('div', { className: 'kids' });
        const d = el('details', { open: openSystems.has(sys) }, el('summary', {}, head), kids);
        const fill = () => { if (!kids.childElementCount) kids.append(...ids.map(i => partRow(i, new Set(selectedIndices())))); };
        d.ontoggle = () => { if (d.open) { openSystems.add(sys); fill(); } else openSystems.delete(sys); };
        if (d.open) fill();
        list.append(d);
      }
    }
    list.scrollTop = scroll;
  }

  /* ---------- print set ---------- */
  function renderColours() {
    const ids = selectedIndices(), counts = {};
    ids.forEach(i => counts[pack.parts[i].cat] = (counts[pack.parts[i].cat] || 0) + 1);
    $('#setCount').textContent = plural(ids.length, 'structure');
    const rows = Object.keys(counts).sort((a, b) => Palette.priority[a] - Palette.priority[b]).map(cat => {
      const input = el('input', { type: 'color', value: catColour(cat), id: 'c-' + cat });
      input.oninput = () => { state.catColours[cat] = input.value; recolour(); };
      input.onchange = () => { renderList(); renderChecks(); };
      return el('div', { className: 'row' }, input, el('label', { className: 'name', htmlFor: 'c-' + cat, textContent: Palette.label[cat] || cat }), el('span', { className: 'count', textContent: counts[cat] }));
    });
    renderSchemes(ids);
    TakeApart.render(state, pack, ids, built);
    $('#colours').replaceChildren(...(rows.length ? rows : [el('p', { className: 'note', textContent: 'Empty. Pick an organ or structure on the left.' })]));
    renderCredits(ids);
  }
  function renderSchemes(ids) {
    const out = [];
    const toggle = (id, name, kids) => {
      const box = el('input', { type: 'checkbox', checked: state.schemes.includes(id), id: 'scheme-' + id });
      box.onchange = () => {
        // "each structure" replaces the others, and picking another replaces it
        const rest = id === 'each' ? [] : state.schemes.filter(s => s !== id && s !== 'each');
        state.schemes = box.checked ? rest.concat(id) : state.schemes.filter(s => s !== id);
        // single structure overrides would hide the scheme
        if (box.checked) ids.forEach(i => delete state.partColours[partKey(i)]);
        renderList(); renderColours(); recolour();
      };
      out.push(el('label', { className: 'row' }, box, el('span', { className: 'name', textContent: name })), kids || null);
    };
    for (const scheme of Schemes.list) {
      const groups = new Map();
      ids.forEach(i => { const g = Schemes.groupOf(scheme, pack.parts[i]); if (g) { if (!groups.has(g)) groups.set(g, []); groups.get(g).push(i); } });
      if (groups.size < 2) continue;
      let kids = null;
      if (state.schemes.includes(scheme.id)) kids = el('div', { className: 'kids' }, ...scheme.groups.filter(g => groups.has(g)).map(g => {
        const key = groupKey(scheme, g);
        const input = el('input', { type: 'color', value: state.groupColours[key] || g.colour });
        input.setAttribute('aria-label', 'Colour of ' + g.name);
        input.oninput = () => { state.groupColours[key] = input.value; groups.get(g).forEach(i => delete state.partColours[partKey(i)]); recolour(); };
        input.onchange = () => { renderList(); renderChecks(); };
        return el('div', { className: 'row' }, input, el('span', { className: 'name', textContent: g.name }), el('span', { className: 'count', textContent: groups.get(g).length }));
      }));
      toggle(scheme.id, scheme.name, kids);
    }
    if (ids.length > 1 && ids.length <= 60) toggle('each', 'A different colour for every structure');
    $('#schemes').replaceChildren(...(out.length ? [el('h2', { textContent: 'Colour substructures' }), ...out.filter(Boolean), el('h2', { textContent: 'Tissue colours' })] : []));
  }
  function renderCredits(ids) {
    const keys = ids.length ? [...new Set(ids.map(i => pack.parts[i].lic))] : Object.keys(pack.licences);
    $('#credits').replaceChildren(...keys.map(k => {
      const l = pack.licences[k];
      const p = el('p', { textContent: l.text + ' ' });
      if (l.url.startsWith('https://')) p.append(el('a', { href: l.url, target: '_blank', rel: 'noopener', textContent: 'Licence' }));
      return p;
    }));
  }
  function recolour() {
    save();
    if (built) { invalidate(); return; }
    if (tools) tools.render();
    viewer.paint(colourOf, picked);
    renderPicked();
  }
  /* Merge the closest colours inside crowded print objects until each needs at most 4 filaments, then rebuild.
     groups: one list of {colour, v, f} per print object (a slice, or the whole model when uncut). */
  function reduceColours(groups, ids) {
    const weight = {};
    for (const g of groups) for (const q of g) weight[q.colour] = (weight[q.colour] || 0) + Math.abs(Core.volume(q.v, q.f));
    const { map } = Core.mergeColours(groups.map(g => g.map(q => q.colour)), weight, 4);
    const moved = Object.keys(map);
    if (!moved.length) return;
    ids.forEach(i => { const to = map[colourOf(i)]; if (to) state.partColours[partKey(i)] = to; });
    recolour();
    const done = new Promise(resolve => buildWaiters.push(resolve));
    build();
    done.then(() => window.APConsole.log(`Merged ${moved.length} colour${moved.length > 1 ? 's' : ''} so each print object has at most 4. Rebuilt the solid${state.cuts.length ? '; cuts kept' : ''}.`));
  }
  function renderPicked() {
    const box = $('#picked');
    const show = picked !== null && !built && set().includes(pack.parts[picked].id);
    box.hidden = !show;
    if (!show) return;
    box.querySelector('.name').textContent = pack.parts[picked].name;
    box.querySelector('.sw').style.background = colourOf(picked);
    box.querySelector('input').value = colourOf(picked);
  }

  /* ---------- geometry ---------- */
  /* ---------- skull explode ---------- */
  const SKULL_BONE = /^(frontal|occipital|sphenoid|ethmoid) bone$|^(left |right )(parietal|temporal|zygomatic|nasal|palatine|lacrimal) bone$|^(left |right )maxilla$|^mandible$|^vomer$| tooth$/i;
  const isSkullPart = i => ['bone', 'tooth', 'eye'].includes(pack.parts[i].cat) && SKULL_BONE.test(pack.parts[i].name);
  const skullParts = ids => ids.filter(isSkullPart);
  /* Each bone moves straight away from the middle of the skull. Teeth follow the jaw they sit in. */
  function explodeSkull(meshes) {
    const k = state.boneExplode / 100, bones = meshes.filter(m => isSkullPart(m.id));
    if (!k || bones.length < 3) return;
    const centreOf = v => { const b = Core.bounds([v]); return b.lo.map((x, a) => (x + b.hi[a]) / 2); };
    const all = Core.bounds(bones.map(m => m.v)), mid = all.lo.map((x, a) => (x + all.hi[a]) / 2), R = Math.hypot(...all.size) / 2;
    const down = Core.orient(0, -1, 0, state.rot), forward = Core.orient(0, 0, 1, state.rot);
    const byName = new Map(bones.map(m => [pack.parts[m.id].name.toLowerCase(), m]));
    const moves = bones.map(m => {
      const name = pack.parts[m.id].name.toLowerCase(), tooth = /^(left|right) (upper|lower)/.exec(name);
      const jaw = tooth && (tooth[2] === 'lower' ? byName.get('mandible') : byName.get(tooth[1] + ' maxilla'));
      const c = centreOf((jaw || m).v);
      let d = c.map((x, a) => x - mid[a]);
      const len = Math.hypot(...d);
      // bones that sit on the middle (sphenoid, ethmoid, vomer) go down and a little forward
      if (len < 0.12 * R) d = down.map((x, a) => x + forward[a] * 0.4);
      const s = k * R * 1.1 / (Math.hypot(...d) || 1);
      return d.map(x => x * s);
    });
    bones.forEach((m, n) => { for (let i = 0; i < m.v.length; i++) m.v[i] += moves[n][i % 3]; });
  }
  function renderBones() {
    const n = skullParts(selectedIndices()).length;
    $('#boneSection').hidden = n < 3;
  }
  async function printMeshes(ids) {
    const raw = await Promise.all(ids.map(i => Data.mesh(pack, i)));
    const meshes = raw.map((m, k) => ({ id: ids[k], v: Core.toPrint(m.v, state.scale / 100, state.rot), f: m.f }));
    if (!meshes.length) return { meshes, size: [0, 0, 0] };
    explodeSkull(meshes);
    const b = Core.bounds(meshes.map(m => m.v));
    const shift = [-(b.lo[0] + b.hi[0]) / 2, -(b.lo[1] + b.hi[1]) / 2, -b.lo[2]];
    for (const m of meshes) for (let i = 0; i < m.v.length; i++) m.v[i] += shift[i % 3];
    return { meshes, size: b.size };
  }
  function drawBed() {
    const css = getComputedStyle(document.documentElement);
    const bed = PRINTERS[state.printer][1];
    viewer.bed(bed, css.getPropertyValue('--grid').trim(), css.getPropertyValue('--edge').trim(), size.some((s, a) => s > bed[a] + 0.01));
  }
  async function refresh(reframe) {
    const mine = ++version;
    const ids = selectedIndices();
    if (ids.length) status('Loading geometry…');
    try {
      const r = await printMeshes(ids);
      if (mine !== version) return;
      size = r.size;
      viewer.show(r.meshes.map(m => ({ id: m.id, v: m.v, f: m.f, colour: colourOf(m.id) })));
      tools.render();
      viewer.paint(colourOf, picked);
      drawBed();
      if (reframe) viewer.frame(ids.length ? size : [200, 200, 100]);
      status(ids.length ? '' : 'Pick an organ in the library to start');
    } catch (err) {
      if (mine !== version) return;
      status(`${err.message}. Serve this folder over http (see README) and reload.`, 'bad');
    }
    renderSize(); renderChecks(); renderPicked(); renderBones();
  }
  /* the built solid, or its cut pieces */
  function showSolid() {
    const pieces = tools.pieces();
    if (pieces) viewer.show([].concat(...pieces.map(p => p.parts.map(q => ({ id: p.piece === undefined ? null : p.piece, v: q.v, f: q.f, colour: q.colour, flat: true, offset: tools.offsetOf(p.key, p.piece) })))));
    else if (built.kit) viewer.show(built.meshes.map(m => ({ id: m.piece, v: m.v, f: m.f, colour: m.colour })));
    else viewer.show(built.meshes.map(m => ({ id: null, v: m.v, f: m.f, colour: m.colour })));
    drawBed();
  }
  function toolsChanged() {
    if (!built) { renderChecks(); return; }
    showSolid(); renderChecks();
  }
  function renderSize() {
    $('#size').textContent = size[0] ? size.map(s => s.toFixed(0)).join(' × ') + ' mm' : '–';
    if (document.activeElement !== $('#longest')) $('#longest').value = size[0] ? Math.round(Math.max(...size)) : '';
    if (document.activeElement !== $('#scale')) $('#scale').value = +state.scale.toFixed(1);
  }
  function renderChecks() {
    const box = $('#checks'), ids = selectedIndices(), out = [];
    const say = (text, tone) => out.push(el('p', { className: tone || '', textContent: text }));
    const bed = PRINTERS[state.printer][1];
    if (!ids.length) say('Nothing selected yet.', 'note');
    else {
      const pieces = built && tools.pieces();
      if (pieces) {
        const plate = arrange(pieces);
        if (built.kit) say(`${plural(pieces.length, 'piece')} in the kit.`);
        else if (!state.cuts.length && !state.magnets.some(m => m.kind !== 'joint')) say(`${plural(tools.labels.length, 'structure')} numbered on the outside. The key is in the Colour key file.`, tools.labels.length ? 'good' : 'warn');
        else say(`${plural(pieces.length, 'piece')} after cutting, ${pieces.length > 8 ? `totalling ${pieces.reduce((t, p) => t + p.ml, 0).toFixed(0)} mL` : 'about ' + pieces.map(p => `${p.name}: ${p.ml.toFixed(0)} mL`).join(', ')}.`);
        if (plate.tall.length) say(`Piece ${plate.tall.join(', ')} is larger than the ${PRINTERS[state.printer][0]} build volume. Add a cut or reduce the scale.`, 'bad');
        else if (built.kit) say(`Export makes ${plural(plate.plates, 'plate')}, one 3MF each, with at most 4 colours per plate.`, 'good');
        else if (plate.plates > 1) say('The pieces need more than one plate. Move them in your slicer.', 'warn');
        else say(`All pieces fit on one ${PRINTERS[state.printer][0]} plate.`, 'good');
        const loose = pieces.filter(p => p.bodies > 1);
        if (loose.length) say(`Loose bits within ${loose.length > 6 ? `${loose.length} pieces, including ${loose.slice(0, 4).map(p => p.name).join(', ')}` : 'piece ' + loose.map(p => p.name).join(', ')}. Move the cut or add thickening.`, 'warn');
        if (tools.warnings) say(`${plural(tools.warnings, 'magnet pocket')} with a problem, shown in red.`, 'bad');
      } else if (size.some((s, a) => s > bed[a] + 0.01)) say(`Too big for ${PRINTERS[state.printer][0]} (${bed.join(' × ')} mm). Use Fit to printer or turn the model.`, 'bad');
      else say(`Fits ${PRINTERS[state.printer][0]}.`, 'good');
      const colours = new Set((built ? built.meshes.map(m => m.colour) : ids.map(colourOf))).size;
      // each print object (a slice, or the whole model when uncut) loads its own colours into the AMS
      const groups = built && !built.kit ? (pieces && pieces.length > 1 ? pieces.map(p => p.parts) : [built.meshes]).map(g => g.map(q => ({ colour: q.colour, v: q.v, f: q.f }))) : null;
      const perPiece = groups ? groups.map(g => new Set(g.map(q => q.colour)).size) : [];
      const crowdedN = perPiece.filter(n => n > 4).length;
      const fitButton = () => { const b = el('button', { className: 'danger fit', textContent: 'Merge to max 4 colours per print object' }); b.onclick = () => reduceColours(groups, ids); return b; };
      if (groups && groups.length > 1) {
        if (crowdedN) {
          const names = pieces.map((p, i) => perPiece[i] > 4 ? p.name + ': ' + perPiece[i] : '').filter(Boolean);
          say(`${plural(crowdedN, 'piece')} with more than 4 colours (${names.slice(0, 5).join(', ')}${names.length > 5 ? ', …' : ''}). A 4-slot AMS holds 4 at a time.`, 'warn');
        } else say(`${plural(colours, 'filament colour')} across the model, at most ${Math.max(...perPiece)} in any one piece.`, 'good');
      } else
      if (built && built.kit) say(`${plural(colours, 'filament colour')} across the whole kit.`, 'note');
      else say(`${plural(colours, 'filament colour')}${colours > 4 ? ': more than one 4-slot AMS holds. Merge colours below, or fuse into one.' : '.'}`, colours > 4 ? 'warn' : 'note');
      if (crowdedN) out.push(el('p', {}, fitButton()));
      const fit = $('#fitBox');
      if (fit) fit.replaceChildren(...(!groups ? [] : crowdedN
        ? [el('p', { className: 'warn tight', textContent: groups.length > 1 ? `${plural(crowdedN, 'piece')} need more than 4 colours.` : `The model has ${colours} colours.` }), fitButton()]
        : [el('p', { className: 'good tight', textContent: 'Every print object has 4 colours or fewer.' })]));
      if (pieces && pieces.some(p => p.dropped)) say(`Deleted ${plural(pieces.reduce((s, p) => s + p.dropped, 0), 'loose bit')} not attached to anything.`, 'note');
      if (built && built.kit) {
        say(`Surfaces are closed. About ${built.ml.toFixed(0)} mL of solid volume before infill. Detail size ${built.voxel.toFixed(2)} mm.`, 'good');
        const sel = TakeApart.kit(pack, ids), extra = ids.length - sel.ids.length;
        if (extra && sel.organ) say(`${plural(extra, 'structure')} outside the ${sel.organ.label.toLowerCase()} left out of the kit.`, 'warn');
      } else if (built) {
        say('Solid built: surfaces are closed.', 'good');
        if (built.voxel > state.voxel * 1.05) say(`Detail size raised to ${built.voxel.toFixed(2)} mm to fit in memory.`, 'warn');
        say(built.pieces > 1 ? `${plural(built.pieces, 'separate piece')}. Loose pieces need supports or a stand; more thickening joins close ones.` : 'One connected piece.', built.pieces > 1 ? 'warn' : 'good');
        say(`About ${(built.ml).toFixed(0)} mL of solid volume before infill.`, 'note');
      } else {
        const open = ids.filter(i => pack.parts[i].open).length;
        if (open) say(`${plural(open, 'structure')} with holes or bad edges. Build solid to repair.`, 'warn');
        else say('All selected surfaces are closed.', 'good');
        const k = state.scale / 100;
        const thin = ids.filter(i => { const p = pack.parts[i]; return Math.min(...p.max.map((m, a) => m - p.min[a])) * 1000 * k < 1.2 || ['artery', 'vein', 'nerve', 'bileduct'].includes(p.cat); }).length;
        if (thin) say(`${plural(thin, 'thin structure')} (vessels, nerves, very small parts) may not print as is. Thicken them with Build solid.`, 'warn');
        if (ids.length > 1) say('Separate structures may overlap or float. Build solid reports how many loose pieces there are.', 'note');
      }
    }
    box.replaceChildren(...out);
    $('#build').disabled = !ids.length || !!worker;
    // never export an uncut model by accident while cuts or magnets are waiting
    const pending = tools.active() && (!built || tools.busy || !!tools.failed);
    if (pending && !built && ids.length) say('Press Build solid to apply the cuts and magnets before exporting.', 'warn');
    box.replaceChildren(...out);
    for (const id of ['#x3mf', '#xcolour', '#xpart', '#xkey']) $(id).disabled = !ids.length || !!worker || pending;
    $('#xpart').disabled = $('#xpart').disabled || !!built;
    $('#kitBuild').disabled = !!worker;
    $('#unbuild').hidden = !built;
  }

  function stopWorker() {
    if (worker) { worker.terminate(); worker = null; buildWaiters.splice(0).forEach(done => done(false)); }
    $('#progress').hidden = true;
  }
  function invalidate(reframe) {
    stopWorker();
    built = null;
    tools.setBase(null);
    TakeApart.render(state, pack, selectedIndices(), null);
    refresh(reframe);
  }
  function changed(keepCuts) {
    if (!keepCuts) tools.reset();
    save();
    renderList(); renderColours();
    invalidate(true);
  }

  /* ---------- solid ---------- */
  async function build() {
    const ids = selectedIndices();
    if (!ids.length) return;
    stopWorker();
    // magnets placed on a take-apart kit do not carry over to a plain solid
    state.magnets = state.magnets.filter(m => m.kind !== 'joint' && (!state.kit.sig || m.kind === 'cut'));
    state.kit.sig = '';
    const mine = ++version;
    status('Building solid…');
    $('#build').disabled = true;
    try {
      const r = await printMeshes(ids);
      if (mine !== version) return;
      // one group per colour, ordered so thin structures keep priority
      const groups = new Map();
      for (const m of r.meshes) {
        const key = state.merge ? 'all' : colourOf(m.id);
        const cat = pack.parts[m.id].cat;
        if (!groups.has(key)) groups.set(key, { key, rank: Palette.priority[cat], cat, meshes: [] });
        const g = groups.get(key);
        if (Palette.priority[cat] < g.rank) { g.rank = Palette.priority[cat]; g.cat = cat; }
        g.meshes.push({ v: m.v, f: m.f.slice() });
      }
      const ordered = [...groups.values()].sort((a, b) => a.rank - b.rank);
      const info = new Map(ordered.map(g => {
        const names = [...new Set(ids.filter(i => colourOf(i) === g.key).map(labelOf))];
        return [g.key, {
          colour: state.merge ? colourOf(ids[0]) : g.key,
          name: state.merge ? 'Fused model' : names.length > 3 ? `${names.slice(0, 3).join(', ')} and more` : names.join(' and ')
        }];
      }));
      worker = new Worker('js/solid.worker.js?v=0.2.4');
      renderChecks();
      $('#progress').hidden = false; $('#progress').value = 0;
      const memory = navigator.deviceMemory && navigator.deviceMemory < 8 ? 9e6 : 18e6;
      worker.onmessage = e => {
        if (mine !== version) return;
        if (e.data.progress !== undefined) { $('#progress').value = e.data.progress; return; }
        const waiters = buildWaiters.splice(0);
        stopWorker();
        if (e.data.error) { status(`Could not build the solid: ${e.data.error}. Try a larger detail size.`, 'bad'); renderChecks(); return; }
        const res = e.data.result;
        const meshes = res.meshes.map(m => Object.assign({ v: m.v, f: m.f }, info.get(m.key)));
        if (!meshes.length) { status('Nothing left to print at this detail size. Increase thickening.', 'warn'); renderChecks(); return; }
        built = { meshes, voxel: res.voxel, pieces: res.pieces, ml: meshes.reduce((s, m) => s + Math.abs(Core.volume(m.v, m.f)), 0) / 1000 };
        size = Core.bounds(meshes.map(m => m.v)).size;
        const lo = Core.bounds(meshes.map(m => m.v)).lo;
        for (const m of meshes) for (let i = 2; i < m.v.length; i += 3) m.v[i] -= lo[2];
        picked = null;
        status('Showing the printable solid');
        // each structure as it sits in the solid, so numbers can go on its outside
        const slot = new Map(res.meshes.map((m, i) => [m.key, i]));
        const parts = r.meshes.filter(m => slot.has(state.merge ? 'all' : colourOf(m.id))).map(m => {
          const v = m.v.slice();
          for (let i = 2; i < v.length; i += 3) v[i] -= lo[2];
          return { id: m.id, group: slot.get(state.merge ? 'all' : colourOf(m.id)), v, f: m.f };
        });
        tools.setBase(meshes, null, parts);
        showSolid();
        TakeApart.render(state, pack, ids, built);
        renderSize(); renderChecks(); renderPicked();
        waiters.forEach(done => done(true));
      };
      worker.onerror = () => { stopWorker(); status('The solid builder stopped, probably out of memory. Try a larger detail size or fewer structures.', 'bad'); renderChecks(); };
      worker.postMessage({ groups: ordered.map(g => ({ key: g.key, meshes: g.meshes })), opts: { voxel: state.voxel, offset: state.thicken, maxVoxels: memory } });
    } catch (err) {
      stopWorker(); status(err.message, 'bad'); renderChecks();
    }
  }

  /* ---------- take-apart kit ---------- */
  /* lesions for this organ; a clicked spot only counts at the scale and turn it was clicked at */
  const pathSig = () => state.scale + '/' + JSON.stringify(state.rot);
  const pathEntries = organ => !TakeApart.pathology ? [] : state.kit.path.filter(e => e.organ === organ.key).map(e => Object.assign({}, e, { at: e.at && e.at.sig === pathSig() ? e.at : undefined }));
  let placing = null, zshift = 0;
  async function buildKit() {
    const sel = TakeApart.kit(pack, selectedIndices()), ids = sel.ids, organ = sel.organ;
    if (!ids.length) return;
    stopWorker();
    const mine = ++version;
    status('Building the kit…');
    try {
      const r = await printMeshes(ids);
      if (mine !== version) return;
      const spec = state.spec, count = +$('#magCount').value;
      // same inputs as last time: keep the magnets as the user left them
      const sig = JSON.stringify([organ.key, state.pack, set().slice().sort(), state.scale, state.rot, state.thicken, state.kit.split, spec, count, state.wall, pathEntries(organ)]);
      const kept = sig === state.kit.sig && state.magnets.some(m => m.kind === 'joint');
      worker = new Worker('js/kit.worker.js?v=0.2.4');
      renderChecks();
      $('#progress').hidden = false; $('#progress').value = 0;
      const memory = navigator.deviceMemory && navigator.deviceMemory < 8 ? 8e6 : 14e6;
      worker.onmessage = e => {
        if (mine !== version) return;
        if (e.data.progress !== undefined) { $('#progress').value = e.data.progress; status(e.data.text + '…'); return; }
        stopWorker();
        buildWaiters.splice(0).forEach(done => done(false));
        if (e.data.error) { status(`Could not build the kit: ${e.data.error}.`, 'bad'); renderChecks(); return; }
        const res = e.data.result;
        if (!res.parts.length) { status('Nothing left to print at this size.', 'warn'); renderChecks(); return; }
        res.notes.push(...lesions.notes);
        const meshes = res.parts.map(p => ({
          v: p.v, f: p.f, piece: p.piece, paint: p.name, colour: TakeApart.colourOf(state, p.name), name: `${res.pieces[p.piece].name}, ${p.name.toLowerCase()}`
        }));
        const bounds = Core.bounds(meshes.map(m => m.v));
        for (const m of meshes) for (let i = 2; i < m.v.length; i += 3) m.v[i] -= bounds.lo[2];
        zshift = bounds.lo[2];
        if (!kept) {
          for (const m of res.magnets) m.p[2] -= bounds.lo[2];
          state.magnets = state.magnets.filter(m => m.kind === 'surface' && !state.kit.sig).concat(res.magnets);
        }
        state.cuts.splice(0);
        state.kit.sig = sig;
        size = bounds.size;
        built = { meshes, kit: { pieces: res.pieces, notes: res.notes }, voxel: res.voxel, pieces: res.pieces.length, ml: res.pieces.reduce((s, p) => s + p.ml, 0) };
        picked = null;
        status('Showing the take-apart kit');
        $('#explode').value = 0;
        tools.setBase(meshes, built.kit);
        showSolid();
        viewer.frame(size.map(s => s * 1.35));
        TakeApart.render(state, pack, selectedIndices(), built);
        tools.render();
        save(); renderSize(); renderChecks(); renderPicked();
      };
      worker.onerror = () => { stopWorker(); status('The kit builder stopped, probably out of memory. Try a smaller scale.', 'bad'); renderChecks(); };
      const items = r.meshes.map(m => Object.assign({ v: m.v, f: m.f.slice(), name: pack.parts[m.id].name }, TakeApart.classify(pack, m.id, organ)));
      const frame = { left: Core.orient(1, 0, 0, state.rot), ant: Core.orient(0, 0, 1, state.rot), sup: Core.orient(0, 1, 0, state.rot) };
      const lesions = Pathology.generate(pathEntries(organ), items, frame, state.scale / 100);
      worker.postMessage({
        items: items.concat(lesions.items),
        opts: { extraUnits: lesions.extraUnits, organ: organ.key, left: Core.orient(1, 0, 0, state.rot), anterior: Core.orient(0, 0, 1, state.rot), split: state.kit.split, offset: state.thicken, maxVoxels: memory, magnet: spec, count, wall: state.wall }
      });
    } catch (err) {
      stopWorker(); status(err.message, 'bad'); renderChecks();
    }
  }

  /* ---------- export ---------- */
  /* Turn each piece so its biggest cut face is down, then shelve them across plates. */
  function arrange(pieces) {
    const bed = PRINTERS[state.printer][1], gap = 5;
    const laid = pieces.map(p => {
      let parts = p.parts.map(q => Object.assign({}, q, { v: q.v.slice() }));
      if (state.layflat && p.flat) {
        // rotation that sends p.flat to straight down
        const [x, y, z] = p.flat, down = z < -0.99999, up = z > 0.99999;
        const ax = up ? [1, 0, 0] : [-y, x, 0], l = Math.hypot(...ax) || 1;
        const angle = Math.acos(Math.max(-1, Math.min(1, -z)));
        const [a, b] = [ax[0] / l, ax[1] / l], c = Math.cos(angle), s = Math.sin(angle), t = 1 - c;
        if (!down) for (const { v } of parts) for (let i = 0; i < v.length; i += 3) {
          const px = v[i], py = v[i + 1], pz = v[i + 2];
          v[i] = (t * a * a + c) * px + t * a * b * py + s * b * pz;
          v[i + 1] = t * a * b * px + (t * b * b + c) * py - s * a * pz;
          v[i + 2] = -s * b * px + s * a * py + c * pz;
        }
      }
      const bb = Core.bounds(parts.map(q => q.v));
      for (const { v } of parts) for (let i = 0; i < v.length; i++) v[i] -= bb.lo[i % 3];
      return { name: p.name, parts, size: bb.size };
    });
    // a kit is exported plate by plate, so each plate keeps within the colour slots
    const slots = built && built.kit ? 4 : Infinity;
    const tall = laid.filter(p => p.size.some((x, a) => x > bed[a])).map(p => p.name);
    const colourSet = p => [...new Set(p.parts.map(q => q.colour))];
    function shelve(sequence) {
      const plates = [], at = new Map();
      for (const p of sequence) {
        const [w, d] = p.size, colours = colourSet(p);
        const place = (plate, n) => {
          let { x, y, row } = plate;
          if (x + w > bed[0] && x > gap) { x = gap; y += row + gap; row = 0; }
          if (y + d > bed[1] && y > gap) return false;
          const union = new Set([...plate.colours, ...colours]);
          if (union.size > slots && plate.colours.size) return false;
          at.set(p, { at: [x, y], plate: n });
          Object.assign(plate, { x: x + w + gap, y, row: Math.max(row, d), colours: union });
          return true;
        };
        // a kit fills any earlier plate with room; otherwise plates fill in turn
        const open = slots < Infinity ? plates.map((_, n) => n) : plates.length ? [plates.length - 1] : [];
        if (!open.some(n => place(plates[n], n))) {
          plates.push({ x: gap, y: gap, row: 0, colours: new Set() });
          place(plates[plates.length - 1], plates.length - 1);
        }
      }
      return { at, count: plates.length };
    }
    const byDepth = [...laid].sort((a, b) => b.size[1] - a.size[1]);
    let best = shelve(byDepth);
    if (slots < Infinity) {
      // fewer plates often come from keeping like colours together
      for (const sequence of [
        [...byDepth].sort((a, b) => colourSet(b).length - colourSet(a).length),
        [...byDepth].sort((a, b) => colourSet(a).sort().join().localeCompare(colourSet(b).sort().join()))
      ]) {
        const next = shelve(sequence);
        if (next.count < best.count) best = next;
      }
    }
    for (const p of laid) Object.assign(p, best.at.get(p));
    // in a single file, extra plates are set out beside the first
    for (const p of laid) for (const { v } of p.parts) for (let i = 0; i < v.length; i += 3) { v[i] += p.at[0] + (slots < Infinity ? 0 : p.plate * (bed[0] + 20)); v[i + 1] += p.at[1]; }
    return { pieces: laid.sort((a, b) => a.name.localeCompare(b.name)), plates: best.count, tall };
  }
  const slug = s => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60) || 'part';
  async function deliver(name, bytes) {
    if (hosted) {
      if (!downloads) throw new Error('Saving files is not available in this view. Open the page in a desktop browser');
      let data = bytes, filename = name;
      if (!/\.(zip|json|csv)$/.test(name)) { data = await Core.zip([{ name, data: bytes }]); filename = name + '.zip'; }
      await downloads.save({ filename, data: new Blob([data]) });
      return filename;
    }
    const a = el('a', { href: URL.createObjectURL(new Blob([bytes])), download: name });
    document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 30000);
    return name;
  }
  /* A spreadsheet-ready list of which colour is which part. */
  async function exportKey() {
    const note = $('#exportNote'), ids = selectedIndices();
    if (!ids.length) return;
    const by = new Map(), add = (hex, use, item) => {
      const key = hex.toLowerCase();
      if (!by.has(key)) by.set(key, { hex: key, uses: new Set(), items: new Set() });
      const e = by.get(key); e.uses.add(use); e.items.add(item);
    };
    if (built && built.kit) built.meshes.forEach(m => add(m.colour, m.paint, built.kit.pieces[m.piece].name));
    else if (built && state.merge) ids.forEach(i => add(built.meshes[0].colour, 'All structures fused into one', pack.parts[i].name));
    else ids.forEach(i => add(colourOf(i), labelOf(i), pack.parts[i].name));
    const cell = s => '"' + String(s).replace(/"/g, '""') + '"';
    const rows = [['Colour', 'Hex code', 'RGB', 'Used for', built && built.kit ? 'Pieces that use it' : 'Structures', 'Count']];
    [...by.values()].sort((a, b) => b.items.size - a.items.size).forEach(e => rows.push([
      ColourNames.nameOf(e.hex), e.hex.toUpperCase(), [1, 3, 5].map(k => parseInt(e.hex.slice(k, k + 2), 16)).join(' '),
      [...e.uses].join('; '), [...e.items].join('; '), e.items.size]));
    // the numbers sunk into the outside of the structures, and what each one is
    const numbered = built && !built.kit && state.engrave ? tools.labels : [];
    if (numbered.length) {
      rows.push([], ['Engraved number', 'Structure', 'Group', 'Colour', 'Hex code']);
      numbered.forEach(l => {
        const hex = state.merge ? built.meshes[0].colour : colourOf(l.id);
        rows.push([l.num, pack.parts[l.id].name, labelOf(l.id), ColourNames.nameOf(hex), hex.toUpperCase()]);
      });
    }
    const csv = '\ufeff' + rows.map(r => r.map(cell).join(',')).join('\r\n') + '\r\n';
    try {
      const file = await deliver('anatomy-colour-key.csv', new TextEncoder().encode(csv));
      note.className = 'note'; note.textContent = `Saved ${file}. Opens in Excel or any spreadsheet.`;
    } catch (err) {
      note.className = 'bad';
      note.textContent = err.code === 'declined' ? 'Save cancelled.' : `Export failed: ${err.message || err.code}.`;
    }
  }
  async function exportModel(kind) {
    const note = $('#exportNote'), ids = selectedIndices();
    if (!ids.length) return;
    note.className = 'note'; note.textContent = 'Preparing file…';
    try {
      const cut = built && tools.pieces();
      const objects = cut ? null : built ? built.meshes
        : (await printMeshes(ids)).meshes.map(m => ({ v: m.v, f: m.f, name: pack.parts[m.id].name, colour: colourOf(m.id) }));
      // place the model in the middle of the chosen plate, in positive coordinates
      const bed = PRINTERS[state.printer][1];
      const layout = cut && arrange(cut);
      const placed = cut ? [].concat(...layout.pieces.map(p => p.parts.map(q => Object.assign({}, q, { plate: p.plate, group: built.kit ? p.name : 'piece ' + p.name })))) : objects.map(o => {
        const v = o.v.slice();
        for (let i = 0; i < v.length; i += 3) { v[i] += bed[0] / 2; v[i + 1] += bed[1] / 2; }
        return { v, f: o.f, name: o.name, colour: o.colour };
      });
      const lic = [...new Set(ids.map(i => pack.parts[i].lic))].map(k => `${pack.licences[k].text} ${pack.licences[k].url}`.trim());
      const credit = lic.join('\n') + '\nModified: scaled, reoriented' + (built ? ', voxel repaired and thickened' : '') + (cut ? ', cut and pocketed' : '') + '.';
      const base = 'anatomy-' + (ids.length === 1 ? slug(pack.parts[ids[0]].name) : `${state.pack}-${ids.length}-parts`);
      let file;
      if (kind === '3mf' && built && built.kit) {
        const files = [];
        for (let n = 0; n < layout.plates; n++) {
          const list = placed.filter(o => o.plate === n), names = [...new Set(list.map(o => o.group))];
          const name = `plate-${n + 1}-of-${layout.plates}-${slug(names.length > 3 ? names.slice(0, 3).join(' ') : names.join(' '))}`;
          files.push({ name: name + '.3mf', data: await Core.threemf(list, name, credit) });
        }
        files.push({ name: 'ATTRIBUTION.txt', data: credit });
        file = await deliver(base + '-kit-plates.zip', await Core.zip(files));
      } else if (kind === '3mf') file = await deliver(base + '.3mf', await Core.threemf(placed, base, credit));
      else {
        const files = [], rows = ['file,colour,structures'];
        let groups;
        if (kind === 'colour') {
          const by = new Map();
          placed.forEach(o => {
            const key = (o.group || '') + o.colour;
            if (!by.has(key)) by.set(key, []);
            by.get(key).push(o);
          });
          groups = [...by.values()].map((list, n) => ({
            name: `${list[0].group ? slug(list[0].group) + '-' : ''}${String(n + 1).padStart(2, '0')}-${slug(built ? list[0].name : labelOf(ids.find(i => colourOf(i) === list[0].colour)))}`,
            colour: list[0].colour, list
          }));
        } else groups = placed.map((o, n) => ({ name: `${String(n + 1).padStart(4, '0')}-${slug(o.name)}`, colour: o.colour, list: [o] }));
        for (const g of groups) {
          files.push({ name: g.name + '.stl', data: Core.stl(g.list) });
          rows.push(`${g.name}.stl,${g.colour},"${g.list.map(o => o.name).join('; ').replace(/"/g, '""')}"`);
        }
        files.push({ name: 'colours.csv', data: rows.join('\n') }, { name: 'ATTRIBUTION.txt', data: credit });
        file = await deliver(`${base}-stl-by-${kind}.zip`, await Core.zip(files));
      }
      note.textContent = `Saved ${file}.` + (kind === '3mf' && built && built.kit ? ' Unzip it and open one plate file at a time.' : '') + (kind === '3mf' ? ' In Bambu Studio, a notice that the file is not from Bambu Lab is expected; match or add filaments in the colour window and press OK.' : kind === 'colour' ? (cut ? ' Import the STLs of one piece together and answer Yes to load them as one object.' : ' Import all STLs together and answer Yes to load them as one object.') : '');
    } catch (err) {
      note.className = 'bad';
      note.textContent = err.code === 'declined' ? 'Save cancelled.' : `Export failed: ${err.message || err.code}.`;
    }
  }

  /* ---------- recipes ---------- */
  function applyRecipe(r) {
    if (!r || typeof r !== 'object') return;
    const hex = v => typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v);
    const colours = o => Object.fromEntries(Object.entries(o || {}).filter(e => hex(e[1])));
    const num = (v, lo, hi, d) => Number.isFinite(+v) ? Math.min(hi, Math.max(lo, +v)) : d;
    if (typeof r.pack === 'string') state.pack = r.pack;
    for (const [k, v] of Object.entries(r.sets || {})) if (Array.isArray(v)) state.sets[k] = v.filter(x => typeof x === 'string');
    state.catColours = colours(r.catColours);
    state.partColours = colours(r.partColours);
    state.scale = num(r.scale, 1, 1000, 100);
    state.rot = [0, 1, 2].map(a => num((r.rot || [])[a], 0, 3, 0) | 0);
    state.printer = num(r.printer, 0, PRINTERS.length - 1, 0) | 0;
    state.thicken = num(r.thicken, 0, 5, 0.4);
    state.voxel = num(r.voxel, 0.1, 3, 0.4);
    state.merge = !!r.merge;
    state.autoMag = !!r.autoMag;
    state.dropLoose = !!r.dropLoose;
    state.dropPct = num(r.dropPct, 1, 90, 20);
    state.engrave = !!r.engrave;
    state.engraveH = num(r.engraveH, 3, 12, 4);
    state.boneExplode = num(r.boneExplode, 0, 100, 0);
    state.layflat = r.layflat !== false;
    state.schemes = (Array.isArray(r.schemes) ? r.schemes : []).filter(x => x === 'each' || Schemes.list.some(s => s.id === x));
    state.groupColours = colours(r.groupColours);
    const vec = v => Array.isArray(v) && v.length === 3 && v.every(Number.isFinite);
    state.cuts.splice(0, state.cuts.length, ...(Array.isArray(r.cuts) ? r.cuts : []).filter(c => c && vec(c.n) && Number.isFinite(c.d)).slice(0, 80)
      .map(c => Number.isInteger(c.series) && c.series > 0 && c.thick >= 1 ? { n: c.n, d: c.d, series: c.series, thick: +c.thick } : { n: c.n, d: c.d }));
    const spec = m => ({
      shape: m.shape === 'block' ? 'block' : 'round', dia: num(m.dia, 1, 40, 6), w: num(m.w, 1, 60, 10), l: num(m.l, 1, 60, 5),
      depth: num(m.depth, 0.5, 30, 2), clear: num(m.clear, 0, 2, 0.2), turn: num(m.turn, -180, 180, 0)
    });
    state.spec = spec(r.spec || {});
    state.wall = num(r.wall, 0.4, 10, 1.2);
    state.magnets = (Array.isArray(r.magnets) ? r.magnets : []).filter(m => m && vec(m.p) && vec(m.n) && (m.kind !== 'cut' || state.cuts[m.cut])).slice(0, 600)
      .map(m => Object.assign(spec(m), { p: m.p, n: m.n, kind: ['cut', 'joint'].includes(m.kind) ? m.kind : 'surface' },
        m.kind === 'cut' ? { cut: m.cut } : {},
        m.kind === 'joint' && Array.isArray(m.joint) ? { joint: m.joint.slice(0, 2).map(String) } : {}));
    TakeApart.restore(state, r.kit);
  }
  function syncControls() {
    $('#printer').value = state.printer; $('#scale').value = state.scale;
    $('#thicken').value = state.thicken; $('#voxel').value = state.voxel; $('#merge').checked = state.merge; $('#boneExplode').value = state.boneExplode; $('#layflat').checked = state.layflat;
  }

  async function loadPack(id, keepCuts) {
    status('Loading catalogue…');
    stopWorker(); built = null; picked = null; version++;
    tools.setBase(null);
    pack = await Data.pack(id);
    state.pack = id;
    // first visit to a body: show a heart so the tool opens in a working state
    if (!state.sets[id]) {
      const first = (PRESETS[id] || [])[0];
      state.sets[id] = first ? resolvePreset(first, pack).map(i => pack.parts[i].id) : [];
    }
    for (const b of $('#packs').children) b.setAttribute('aria-pressed', b.dataset.id === id);
    $('#packNote').textContent = `${plural(pack.parts.length, 'structure')} · ${pack.name}`;
    changed(keepCuts);
  }

  function wire() {
    for (const b of $('#tabs').children) b.onclick = () => {
      tab = b.dataset.tab; $('#search').value = '';
      for (const o of $('#tabs').children) o.setAttribute('aria-pressed', o === b);
      $('#list').scrollTop = 0; renderList();
    };
    $('#search').oninput = () => { $('#list').scrollTop = 0; renderList(); };
    $('#clear').onclick = () => { state.sets[state.pack] = []; changed(); };
    /* every option back to its default and every optional extra off; the print set stays as it is */
    $('#resetAll').onclick = () => {
      applyRecipe({ pack: state.pack, sets: state.sets });
      syncControls();
      $('#serDir').value = 'flat'; $('#serThick').value = 15; $('#magCount').value = 2;
      for (const [id, v] of [['#explode', 0], ['#kitExplode', 35], ['#opacity', 100]]) { const x = $(id); x.value = v; x.dispatchEvent(new Event('input', { bubbles: true })); }
      tools.reset();
      changed();
      status('All options are back to their defaults.');
    };
    $('#resetColours').onclick = () => { state.catColours = {}; state.partColours = {}; state.groupColours = {}; state.schemes = []; state.kit.colours = {}; renderList(); renderColours(); recolour(); };
    PRINTERS.forEach((p, i) => $('#printer').append(el('option', { value: i, textContent: p[0] })));
    $('#printer').onchange = e => { state.printer = +e.target.value; save(); drawBed(); renderChecks(); };
    const rescale = s => {
      if (!(s > 0)) return;
      const next = Math.min(1000, Math.max(1, s));
      tools.scale(next / state.scale);
      state.scale = next; save(); invalidate(true);
    };
    $('#scale').onchange = e => rescale(+e.target.value);
    $('#longest').onchange = e => { if (size[0]) rescale(state.scale * +e.target.value / Math.max(...size)); };
    $('#fit').onclick = () => {
      if (!size[0]) return;
      const bed = PRINTERS[state.printer][1];
      rescale(Math.floor(state.scale * Math.min(...size.map((s, a) => (bed[a] - 6) / s)) * 10) / 10);
    };
    document.querySelectorAll('[data-rot]').forEach(b => b.onclick = () => {
      const a = +b.dataset.rot; state.rot[a] = (state.rot[a] + 1) % 4; tools.reset(); save(); invalidate(true);
    });
    for (const [id, key, lo, hi] of [['#thicken', 'thicken', 0, 5], ['#voxel', 'voxel', 0.1, 3]]) $(id).onchange = e => {
      const v = parseFloat(e.target.value);
      state[key] = Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : state[key];
      e.target.value = state[key]; save();
      if (built || worker) invalidate();
    };
    let boneTimer = null;
    $('#boneExplode').oninput = e => {
      state.boneExplode = +e.target.value; save();
      clearTimeout(boneTimer);
      boneTimer = setTimeout(() => { tools.reset(); invalidate(false); }, 120);
    };
    $('#merge').onchange = e => { state.merge = e.target.checked; save(); if (built || worker) invalidate(); };
    $('#build').onclick = build;
    $('#unbuild').onclick = () => { tools.reset(); save(); invalidate(); };
    $('#x3mf').onclick = () => exportModel('3mf');
    $('#xcolour').onclick = () => exportModel('colour');
    $('#xpart').onclick = () => exportModel('structure');
    $('#xkey').onclick = exportKey;
    $('#opacity').oninput = e => { viewer.opacity(e.target.value / 100); $('#opacityOut').textContent = e.target.value + '%'; };
    $('#refit').onclick = () => viewer.frame(size[0] ? size : [200, 200, 100]);
    const box = $('#picked');
    box.querySelector('input').oninput = e => { state.partColours[partKey(picked)] = e.target.value; recolour(); };
    box.querySelector('input').onchange = () => { renderList(); renderChecks(); };
    box.querySelector('[data-act=reset]').onclick = () => { delete state.partColours[partKey(picked)]; recolour(); renderList(); };
    box.querySelector('[data-act=remove]').onclick = () => { const i = picked; picked = null; addRemove([i], false); };
    $('#saveRecipe').onclick = () => deliver('anatomy-recipe.json', new TextEncoder().encode(JSON.stringify(state, null, 1)))
      .catch(err => status(err.code === 'declined' ? 'Save cancelled.' : err.message, 'warn'));
    $('#loadRecipe').onclick = () => $('#recipeFile').click();
    $('#recipeFile').onchange = async e => {
      const f = e.target.files[0];
      e.target.value = '';
      if (!f) return;
      try {
        applyRecipe(JSON.parse(await f.text()));
        if (!packList.some(p => p.id === state.pack)) state.pack = packList[0].id;
        syncControls(); await loadPack(state.pack, true);
      } catch { status('That file is not a recipe saved by this tool.', 'bad'); }
    };
    $('#b-theme').onclick = () => {
      if (window.CPTheme) { window.CPTheme.toggle(); return; }
      const root = document.documentElement;
      const dark = root.dataset.theme ? root.dataset.theme === 'dark' : !matchMedia('(prefers-color-scheme: light)').matches;
      root.dataset.theme = dark ? 'light' : 'dark';
      try { localStorage.setItem('cp-theme', root.dataset.theme); } catch { /* ignore */ }
    };
    new MutationObserver(drawBed).observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
  }

  async function start() {
    try { const t = localStorage.getItem('cp-theme'); if (t === 'light' || t === 'dark') document.documentElement.dataset.theme = t; } catch { /* ignore */ }
    if (window.claude && window.claude.use) {
      hosted = true; // inside a claude.ai artifact, files are saved through the viewer
      window.claude.use('downloads').then(d => { downloads = d; });
    }
    try {
      viewer = Viewer.create($('#view'), (id, hit) => {
        if (placing !== null && hit) {
          const e = state.kit.path[placing]; placing = null;
          if (e) { e.at = { p: [hit.p[0], hit.p[1], hit.p[2] + (built ? zshift : 0)], n: hit.n, sig: pathSig() }; status('Placed. Build the kit again to see it.'); save(); TakeApart.render(state, pack, selectedIndices(), built); }
          return;
        }
        if (tools.pick(hit, id)) return;
        if (built) return; // on a built model the ids are kit pieces, not structures
        picked = id; viewer.paint(colourOf, picked); renderPicked();
      });
    } catch {
      status('This browser could not start 3D graphics (WebGL).', 'bad');
      return;
    }
    applyRecipe(store.get() || {});
    tools = Tools.create({
      state, viewer,
      app: {
        save, changed: toolsChanged,
        /* a cut needs a closed model: build it first */
        needSolid: ask => {
          if (!ask || built) return Promise.resolve(!!built);
          const done = new Promise(resolve => buildWaiters.push(resolve));
          if (!worker) build();
          return done;
        }
      }
    });
    wire();
    $('#kitBuild').onclick = buildKit;
    TakeApart.onPlace = n => { placing = n; status('Click the organ where the lesion should go.'); };
    TakeApart.onChange = () => { save(); TakeApart.render(state, pack, selectedIndices(), built); };
    TakeApart.onColour = () => {
      save();
      if (!built || !built.kit) return;
      for (const m of built.meshes) m.colour = TakeApart.colourOf(state, m.paint);
      showSolid(); renderChecks();
    };
    $('#layflat').onchange = e => { state.layflat = e.target.checked; save(); renderChecks(); };
    syncControls();
    try {
      packList = await Data.packs();
      $('#packs').append(...packList.map(p => {
        const b = el('button', { textContent: p.name });
        b.dataset.id = p.id;
        b.onclick = () => p.id !== state.pack && loadPack(p.id).catch(err => status(err.message, 'bad'));
        return b;
      }));
      await loadPack(packList.some(p => p.id === state.pack) ? state.pack : packList[0].id, true);
    } catch (err) {
      status(`${err.message}. Serve this folder over http (see README) and reload.`, 'bad');
    }
  }
  start();
})();
