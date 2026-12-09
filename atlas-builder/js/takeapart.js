/* "Take apart" panel: splits an organ along its own structures (see kit.js and organs.js). */
(function (root) {
  'use strict';
  const $ = s => document.querySelector(s);
  const ORGANS = Kit.organs;

  const defaults = () => ({ split: Object.assign({}, Kit.DEFAULT_SPLIT), colours: {}, path: [], sig: '' });
  const colourOf = (state, name) => {
    const scheme = Schemes.list.find(s => s.id === 'brain'), brain = ORGANS.brain.schemeName;
    const group = scheme.groups.find(g => g.name === (brain[name] || name));
    return state.kit.colours[name] || (group && state.groupColours['brain/' + group.name]) || Kit.PAINTS[name];
  };
  const partOf = (pack, i) => ({ name: pack.parts[i].name, cat: pack.parts[i].cat });
  /* Which organ the selection is, and which of its structures go into the kit. */
  function kitFor(pack, ids) {
    const key = Kit.detect(ids.map(i => partOf(pack, i)));
    return key ? { organ: ORGANS[key], ids: ids.filter(i => ORGANS[key].accepts(partOf(pack, i))) } : { organ: null, ids: [] };
  }
  const classify = (pack, i, organ) => {
    const part = partOf(pack, i);
    if (organ.key !== 'brain') return organ.classify(part);
    const group = Schemes.groupOf(Schemes.list.find(s => s.id === 'brain'), pack.parts[i]);
    return organ.classify(part, group && group.name);
  };

  /* Show the section only when the selection has something to take apart. */
  function render(state, pack, ids, built) {
    const sel = kitFor(pack, ids), organ = sel.organ;
    let show = false;
    if (organ) {
      const units = new Set(sel.ids.map(i => classify(pack, i, organ).unit));
      show = units.size >= 2 || [...units].some(u => organ.units && organ.units[u] && (organ.units[u].bisect || organ.units[u].sided));
    }
    $('#kitSection').hidden = !show;
    if (!show) return;
    $('#kitTitle').textContent = 'Take apart (' + organ.label.toLowerCase() + ')';
    $('#kitNote').textContent = organ.key === 'brain'
      ? "Splits along the brain's own structures, with magnet pockets at the joints. Four colours at most on each piece. Set the magnet size under Magnet pockets, then build; build again after changing it so the flat seats match."
      : `Splits the ${organ.label.toLowerCase()} along its own structures, with magnet pockets at the joints. Four colours at most on each piece. Set the magnet size under Magnet pockets, then build; build again after changing it so the flat seats match.`;
    const split = state.kit.split;
    $('#kitSplits').replaceChildren(...organ.toggles.map(([key, label]) => {
      const box = document.createElement('input');
      box.type = 'checkbox'; box.checked = split[key]; box.id = 'split-' + key;
      const dep = organ.dependent && organ.dependent[key];
      box.disabled = !!dep && (dep[0] === '!' ? !!split[dep.slice(1)] : !split[dep]);
      box.onchange = () => { split[key] = box.checked; root.TakeApart.onChange(); };
      const row = document.createElement('label'), name = document.createElement('span');
      row.className = 'row'; name.className = 'name'; name.textContent = label;
      row.append(box, name);
      return row;
    }));
    renderPathology(state, organ);
    const kit = built && built.kit;
    $('#kitResult').hidden = !kit;
    $('#kitExplodeRow').hidden = !kit;
    if (kit) {
      const used = [...new Set(built.meshes.map(m => m.paint))].filter(Boolean);
      $('#kitColours').replaceChildren(...used.map(paint => {
        const input = document.createElement('input');
        input.type = 'color'; input.value = colourOf(state, paint); input.setAttribute('aria-label', 'Colour of ' + paint);
        input.oninput = () => { state.kit.colours[paint] = input.value; root.TakeApart.onColour(); };
        const row = document.createElement('div'), name = document.createElement('span');
        row.className = 'row'; name.className = 'name'; name.textContent = paint;
        row.append(input, name);
        return row;
      }));
      const lines = kit.pieces.map(p => `${p.name}: ${p.ml.toFixed(0)} mL, ${p.colours.length} colour${p.colours.length > 1 ? 's' : ''}`);
      $('#kitPieces').replaceChildren(...lines.map(text => Object.assign(document.createElement('li'), { textContent: text })));
      $('#kitNotes').replaceChildren(...kit.notes.map(text => Object.assign(document.createElement('p'), { className: 'warn tight', textContent: text })));
    }
  }

  /* Pathology: pick a condition, then size it, say whether it comes off, or click the organ to place it. */
  function renderPathology(state, organ) {
    const cat = Pathology.catalogue[organ.key] || [];
    const show = PATHOLOGY_UI && cat.length > 0;
    $('#pathTitle').hidden = $('#pathNote').hidden = $('#pathList').hidden = $('#pathSelect').parentElement.hidden = !show;
    if (!show) return;
    $('#pathNote').textContent = 'The five conditions most often taught for this system. Sizes are real-life millimetres and follow the print scale. A lesion either shares the organ piece as its own colour, or comes off as a piece with a magnet. Pick one, add it, and click the organ to move it, then build.';
    const sel = $('#pathSelect');
    sel.replaceChildren(...cat.map(d => Object.assign(document.createElement('option'), { value: d.id, textContent: d.name, title: d.note })));
    $('#pathAdd').onclick = () => {
      const d = cat.find(x => x.id === sel.value) || cat[0];
      state.kit.path.push({ organ: organ.key, id: d.id, size: d.size[0], removable: d.removable, side: d.side || null });
      root.TakeApart.onChange();
    };
    const mine = state.kit.path.map((e, n) => [e, n]).filter(([e]) => e.organ === organ.key);
    $('#pathList').replaceChildren(...mine.map(([e, n]) => {
      const d = cat.find(x => x.id === e.id);
      if (!d) return document.createElement('div');
      const box = document.createElement('div'); box.className = 'path';
      const title = document.createElement('div'); title.className = 'name'; title.textContent = d.name; title.title = d.note;
      const size = document.createElement('input');
      size.type = 'range'; size.min = d.size[1]; size.max = d.size[2]; size.value = e.size; size.setAttribute('aria-label', d.name + ' size');
      const out = document.createElement('span'); out.className = 'note tight'; out.textContent = `${e.size} mm`;
      size.oninput = () => { e.size = +size.value; out.textContent = `${e.size} mm`; };
      size.onchange = () => root.TakeApart.onChange();
      const off = document.createElement('input'); off.type = 'checkbox'; off.checked = !!e.removable;
      off.onchange = () => { e.removable = off.checked; root.TakeApart.onChange(); };
      const offRow = document.createElement('label'); offRow.className = 'row';
      offRow.append(off, Object.assign(document.createElement('span'), { className: 'name', textContent: 'Comes off as its own piece' }));
      const place = Object.assign(document.createElement('button'), { textContent: e.at ? 'Move…' : 'Place…' });
      place.onclick = () => root.TakeApart.onPlace(n);
      const reset = Object.assign(document.createElement('button'), { textContent: 'Usual site' });
      reset.hidden = !e.at; reset.onclick = () => { delete e.at; root.TakeApart.onChange(); };
      const del = Object.assign(document.createElement('button'), { textContent: 'Remove' });
      del.onclick = () => { state.kit.path.splice(n, 1); root.TakeApart.onChange(); };
      const buttons = document.createElement('div'); buttons.className = 'buttons'; buttons.append(place, reset, del);
      box.append(title, size, out, offRow, buttons);
      return box;
    }));
  }

  /* Pathology is kept in the code and in saved recipes but not offered in the interface for now. */
  const PATHOLOGY_UI = false;
  function restore(state, saved) {
    const out = defaults(), r = saved || {};
    for (const key of Object.keys(out.split)) if (r.split && typeof r.split[key] === 'boolean') out.split[key] = r.split[key];
    for (const [k, v] of Object.entries(r.colours || {})) if (Kit.PAINTS[k] && /^#[0-9a-f]{6}$/i.test(v)) out.colours[k] = v;
    for (const e of Array.isArray(r.path) ? r.path.slice(0, 24) : []) {
      const d = e && (Pathology.catalogue[e.organ] || []).find(x => x.id === e.id);
      if (!d) continue;
      const at = e.at && Array.isArray(e.at.p) && e.at.p.length === 3 && Array.isArray(e.at.n) && e.at.n.length === 3 && [].concat(e.at.p, e.at.n).every(Number.isFinite) && typeof e.at.sig === 'string' ? { p: e.at.p, n: e.at.n, sig: e.at.sig } : undefined;
      out.path.push({ organ: e.organ, id: e.id, size: Math.min(d.size[2], Math.max(d.size[1], +e.size || d.size[0])), removable: !!e.removable, side: e.side === 'L' || e.side === 'R' ? e.side : null, at });
    }
    out.sig = typeof r.sig === 'string' ? r.sig : '';
    state.kit = out;
  }

  root.TakeApart = { pathology: PATHOLOGY_UI, render, restore, defaults, colourOf, kit: kitFor, classify, onChange: null, onColour: null, onPlace: null };
})(this);
