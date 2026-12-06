/* "Take apart" panel: splits a brain along its own structures (see kit.js). */
(function (root) {
  'use strict';
  const $ = s => document.querySelector(s);
  const CATS = ['brain', 'csf'];
  const TOGGLES = [
    ['halves', 'Left and right halves'], ['frontal', 'Frontal lobes'], ['parietal', 'Parietal lobes'], ['temporal', 'Temporal lobes'],
    ['occipital', 'Occipital lobes'], ['cerebellum', 'Cerebellum'], ['brainstem', 'Brainstem from cerebrum'], ['pons', 'Pons from midbrain'], ['medulla', 'Medulla from pons']
  ];
  const SCHEME_NAME = { 'White matter': 'White matter and tracts', 'Deep grey matter': 'Basal ganglia', 'Limbic lobe and insula': 'Limbic lobe', 'Ventricles': 'Ventricles and CSF' };

  const defaults = () => ({ split: Object.assign({}, Kit.DEFAULT_SPLIT), colours: {}, sig: '' });
  const colourOf = (state, name) => {
    const scheme = Schemes.list.find(s => s.id === 'brain'), group = scheme.groups.find(g => g.name === (SCHEME_NAME[name] || name));
    return state.kit.colours[name] || (group && state.groupColours['brain/' + group.name]) || Kit.PAINTS[name];
  };
  const brainIds = (pack, ids) => ids.filter(i => CATS.includes(pack.parts[i].cat) && !/^(tentorium|central canal of spinal)/i.test(pack.parts[i].name));
  const classify = (pack, i) => {
    const part = pack.parts[i], group = Schemes.groupOf(Schemes.list.find(s => s.id === 'brain'), part);
    return Kit.classify(part.name, group && group.name);
  };

  /* Show the section only when the selection has something to take apart. */
  function render(state, pack, ids, built) {
    const brain = brainIds(pack, ids), units = new Set(brain.map(i => classify(pack, i).unit));
    $('#kitSection').hidden = units.size < 2;
    if (units.size < 2) return;
    const split = state.kit.split;
    $('#kitSplits').replaceChildren(...TOGGLES.map(([key, label]) => {
      const box = document.createElement('input');
      box.type = 'checkbox'; box.checked = split[key]; box.id = 'split-' + key;
      box.disabled = (key === 'pons' || key === 'medulla') && !split.brainstem;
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

  root.TakeApart = { render, restore, defaults, colourOf, brainIds, classify, onChange: null, onColour: null };
})(this);
