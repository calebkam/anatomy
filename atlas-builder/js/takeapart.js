/* "Take apart" panel: splits an organ along its own structures (see kit.js and organs.js). */
(function (root) {
  'use strict';
  const $ = s => document.querySelector(s);
  const ORGANS = Kit.organs;

  const defaults = () => ({ split: Object.assign({}, Kit.DEFAULT_SPLIT), colours: {}, sig: '' });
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
      box.disabled = !!(organ.dependent && organ.dependent[key] && !split[organ.dependent[key]]);
      box.onchange = () => { split[key] = box.checked; root.TakeApart.onChange(); };
      const row = document.createElement('label'), name = document.createElement('span');
      row.className = 'row'; name.className = 'name'; name.textContent = label;
      row.append(box, name);
      return row;
    }));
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

  function restore(state, saved) {
    const out = defaults(), r = saved || {};
    for (const key of Object.keys(out.split)) if (r.split && typeof r.split[key] === 'boolean') out.split[key] = r.split[key];
    for (const [k, v] of Object.entries(r.colours || {})) if (Kit.PAINTS[k] && /^#[0-9a-f]{6}$/i.test(v)) out.colours[k] = v;
    out.sig = typeof r.sig === 'string' ? r.sig : '';
    state.kit = out;
  }

  root.TakeApart = { render, restore, defaults, colourOf, kit: kitFor, classify, onChange: null, onColour: null };
})(this);
