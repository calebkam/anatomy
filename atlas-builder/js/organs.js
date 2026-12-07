/* Organ definitions for the take-apart kits (see kit.js).
   Each organ says which structures belong to it, which printable unit and which colour each
   structure gets, how the units become pieces, and the order they come off.
     accepts(part)          does this structure belong to the organ? part = {name, cat}
     classify(part, group)  -> {unit, paint, over?}   `over`: wins where it lies inside another structure
     units                  unit -> {name, order, toggle, into, join, core, side, sided, bisect}
        order    pieces come off lowest first (tens digit = tier); cores come off last
        toggle   the switch that keeps this unit as its own piece; off -> `into` (a unit, a list to try, or '*' = nearest)
        join     no piece of its own: the voxels go to whichever unit is nearest
        side     'L' or 'R' when the name says which side; sided: decided from where it lies
        bisect   switch that cuts it in two on a flat plane, front and back
     toggles, defaults      the switches shown in the panel
   No DOM: used by the worker, the page and the Node tests. */
(function (root) {
  'use strict';
  const organs = {};
  const has = (re, s) => re.test(s);

  /* ---------------- brain ---------------- */
  const LOBES = { 'Frontal lobe': 'frontal', 'Parietal lobe': 'parietal', 'Temporal lobe': 'temporal', 'Occipital lobe': 'occipital' };
  const CORE_PAINT = {
    'White matter and tracts': 'White matter', 'Basal ganglia': 'Deep grey matter', 'Thalamus and hypothalamus': 'Deep grey matter',
    'Limbic lobe': 'Limbic lobe and insula', 'Insula': 'Limbic lobe and insula', 'Ventricles and CSF': 'Ventricles'
  };
  organs.brain = {
    key: 'brain', label: 'Brain', scheme: 'brain',
    paints: {
      'Frontal lobe': '#d9534f', 'Parietal lobe': '#e8c14a', 'Temporal lobe': '#4d9de0', 'Occipital lobe': '#5cb85c',
      'Cerebellum': '#8e6bbf', 'Midbrain': '#e3a96b', 'Pons': '#c9804a', 'Medulla': '#8f4f2c',
      'White matter': '#f1ead9', 'Deep grey matter': '#8a5a44', 'Limbic lobe and insula': '#d9a520', 'Ventricles': '#7ec8e3'
    },
    schemeName: { 'White matter': 'White matter and tracts', 'Deep grey matter': 'Basal ganglia', 'Limbic lobe and insula': 'Limbic lobe', 'Ventricles': 'Ventricles and CSF' },
    wanted: { medulla: 'pons', pons: 'midbrain' },
    toggles: [
      ['halves', 'Left and right halves'], ['frontal', 'Frontal lobes'], ['parietal', 'Parietal lobes'], ['temporal', 'Temporal lobes'],
      ['occipital', 'Occipital lobes'], ['cerebellum', 'Cerebellum'], ['brainstem', 'Brainstem from cerebrum'], ['pons', 'Pons from midbrain'], ['medulla', 'Medulla from pons']
    ],
    defaults: { halves: true, frontal: true, parietal: true, temporal: true, occipital: true, cerebellum: true, brainstem: true, pons: true, medulla: true },
    dependent: { pons: 'brainstem', medulla: 'brainstem' },
    accepts: p => ['brain', 'csf'].includes(p.cat) && !/^(tentorium|central canal of spinal)/i.test(p.name),
    /* `group` is the structure's name in the brain colour scheme. */
    classify(part, group) {
      const name = part.name;
      if (LOBES[group]) return { unit: LOBES[group], paint: group };
      if (group === 'Cerebellum') return { unit: 'cerebellum', paint: 'Cerebellum' };
      if (group === 'Brainstem') {
        // some sources only give "hindbrain": those voxels join whichever of pons or medulla is nearest
        if (/hindbrain/i.test(name)) return { unit: 'hindbrain', paint: null };
        if (/pon(s|tine)\b/i.test(name)) return { unit: 'pons', paint: 'Pons' };
        if (/medulla|olive|pyramidal/i.test(name)) return { unit: 'medulla', paint: 'Medulla' };
        return { unit: 'midbrain', paint: 'Midbrain' };
      }
      const paint = CORE_PAINT[group] || 'White matter';
      // channels running through the brainstem belong to whatever surrounds them
      if (/aqueduct|fourth ventricle|central canal/i.test(name)) return { unit: 'channel', paint };
      // in the BodyParts3D set this gyrus reaches the outer surface, so it travels with the frontal lobe
      if (/accessory short gyr/i.test(name)) return { unit: 'frontal', paint };
      // the white matter under a lobe goes with that lobe; the great tracts stay in the core
      if (paint === 'White matter' && !/callos|commissur|capsule|fornix|septum|stria|mammillothalamic|olfactory/i.test(name)) return { unit: 'white', paint };
      return { unit: 'core', paint };
    }
  };
  organs.brain.lobes = LOBES;

  /* ---------------- heart and great vessels ---------------- */
  organs.cardio = {
    key: 'cardio', label: 'Heart and great vessels',
    paints: {
      'Aorta': '#b3262b', 'Pulmonary arteries': '#5b7fd1', 'Venae cavae': '#2f5fb3', 'Pulmonary veins': '#e0605a',
      'Right atrium': '#8fa8e0', 'Left atrium': '#e89a95', 'Right ventricle': '#5a74c0', 'Left ventricle': '#a8323a', 'Ventricular wall': '#b5494b',
      'Valves': '#f3ead2', 'Papillary muscles': '#e7b15f', 'Coronary arteries': '#e8342e', 'Cardiac veins': '#3d6fd8'
    },
    minPaint: 150,
    toggles: [['vessels', 'Great vessels from the heart'], ['sides', 'Right heart and left heart (atrium and ventricle together)'], ['atria', 'Atria from the ventricles'], ['ventricles', 'Right ventricle from left (where the model has both)']],
    defaults: { vessels: true, sides: false, atria: true, ventricles: true },
    dependent: { atria: '!sides', ventricles: '!sides' },
    lr: { toggle: 'sides', right: ['ra', 'rv'], left: ['la', 'lv'], split: ['ventricle'], names: { R: 'Right heart (atrium and ventricle)', L: 'Left heart (atrium and ventricle)' } },
    accepts(p) {
      const n = p.name.toLowerCase();
      if (/pericard|cavity/.test(n)) return false;
      if (p.cat === 'heart' || p.cat === 'valve') return true;
      if (p.cat === 'muscle') return /papillary/.test(n);
      if (p.cat === 'artery' || p.cat === 'vein') return /aort|coronary|cardiac vein|pulmonary|vena cava|brachiocephalic|carotid|subclavian|marginal|interventricular|circumflex|oblique vein/.test(n);
      return false;
    },
    classify(part) {
      const n = part.name.toLowerCase(), cat = part.cat;
      if (cat === 'valve' || /valve|leaflet|cusp|chordae|annulus/.test(n)) return { unit: 'valve', paint: 'Valves' };
      if (/papillary/.test(n)) return { unit: 'papillary', paint: 'Papillary muscles' };
      if (/superior vena cava|brachiocephalic vein|azygos/.test(n)) return { unit: 'svc', paint: 'Venae cavae' };
      if (/inferior vena cava/.test(n)) return { unit: 'ivc', paint: 'Venae cavae' };
      if (/pulmonary vein/.test(n)) return { unit: 'pvein', paint: 'Pulmonary veins' };
      if (/pulmonary (trunk|artery)|trunk of .*pulmonary/.test(n)) return { unit: 'pulmonary', paint: 'Pulmonary arteries' };
      if (/coronary sinus|cardiac vein|oblique vein|posterior vein of left ventricle/.test(n) || (cat === 'vein' && /coronary|cardiac/.test(n))) return { unit: 'cvein', paint: 'Cardiac veins' };
      if (/coronary|interventricular branch|circumflex|marginal/.test(n)) return { unit: 'coronary', paint: 'Coronary arteries' };
      if (/ascending aorta|arch of aorta|aortic arch|aortic bulb|brachiocephalic|carotid|subclavian/.test(n)) return { unit: 'arch', paint: 'Aorta' };
      if (/aort/.test(n)) return { unit: 'descending', paint: 'Aorta' };
      if (/left\b.*atri/.test(n)) return { unit: 'la', paint: 'Left atrium' };
      if (/right\b.*atri/.test(n)) return { unit: 'ra', paint: 'Right atrium' };
      if (/left ventric|septum/.test(n)) return { unit: 'lv', paint: 'Left ventricle' };
      if (/right ventric/.test(n)) return { unit: 'rv', paint: 'Right ventricle' };
      return { unit: 'ventricle', paint: 'Ventricular wall' };
    },
    units: {
      arch: { name: 'Aortic arch and ascending aorta', order: 10, toggle: 'vessels', into: '*' },
      descending: { name: 'Descending aorta', order: 11, toggle: 'vessels', into: '*' },
      pulmonary: { name: 'Pulmonary trunk and arteries', order: 12, toggle: 'vessels', into: '*' },
      svc: { name: 'Superior vena cava', order: 13, toggle: 'vessels', into: '*' },
      ivc: { name: 'Inferior vena cava', order: 14, toggle: 'vessels', into: '*' },
      ra: { name: 'Right atrium', order: 20, toggle: 'atria', into: ['ventricle', 'lv'] },
      la: { name: 'Left atrium', order: 21, toggle: 'atria', into: ['ventricle', 'lv'] },
      rv: { name: 'Right ventricle', order: 30, toggle: 'ventricles', into: ['lv'] },
      ventricle: { name: 'Ventricles', order: 90, core: true },
      lv: { name: 'Left ventricle and septum', order: 91, core: true },
      valve: { join: true }, papillary: { join: true }, coronary: { join: true }, cvein: { join: true }, pvein: { join: true }
    }
  };

  /* ---------------- upper and lower airway, lungs ---------------- */
  function lobeOf(name) {
    const n = name.toLowerCase();
    const left = /\bleft\b|lingul/.test(n), right = /\bright\b/.test(n);
    if (/middle lobe/.test(n)) return 'rmid';
    if (/upper lobe/.test(n)) return left ? 'lupper' : 'rupper';
    if (/lower lobe/.test(n)) return left ? 'llower' : 'rlower';
    if (!left && !right) return null;
    // bronchopulmonary segments
    const basal = /basal/.test(n), top = /\b(left|right) superior\b/.test(n);
    if (left) return basal || top ? 'llower' : 'lupper';
    if (basal || top) return 'rlower';
    return /lateral|medial/.test(n) ? 'rmid' : 'rupper';
  }
  organs.respiratory = {
    key: 'respiratory', label: 'Airway and lungs',
    paints: {
      'Larynx': '#e9e4d3', 'Trachea and main bronchi': '#7fb8d4', 'Segmental bronchi': '#4f8fb0',
      'Upper lobe': '#e9a1a8', 'Middle lobe': '#f2cb85', 'Lower lobe': '#9fc5e8'
    },
    toggles: [['larynx', 'Larynx from trachea'], ['lobes', 'Lung lobes (otherwise one piece per lung)']],
    defaults: { larynx: true, lobes: true },
    accepts(p) {
      const n = p.name.toLowerCase();
      if (p.cat === 'lung' || p.cat === 'airway') return true;
      if (p.cat === 'cartilage') return /trachea|carina|bronchus|thyroid|cricoid|arytenoid|corniculate|cuneiform|epiglott/.test(n);
      return false;
    },
    classify(part) {
      const n = part.name.toLowerCase();
      if (part.cat === 'lung') {
        const unit = lobeOf(part.name);
        if (!unit) return { unit: 'bronchi', paint: 'Segmental bronchi' };   // hilum
        return { unit, paint: { rupper: 'Upper lobe', lupper: 'Upper lobe', rmid: 'Middle lobe', rlower: 'Lower lobe', llower: 'Lower lobe' }[unit] };
      }
      if (/thyroid|cricoid|arytenoid|corniculate|cuneiform|epiglott/.test(n)) return { unit: 'larynx', paint: 'Larynx' };
      if (/main bronchus|^trachea|trachea |carina/.test(n)) return { unit: 'airway', paint: 'Trachea and main bronchi' };
      if (/bronch/.test(n)) return { unit: 'bronchi', paint: 'Segmental bronchi' };
      return { unit: 'airway', paint: 'Trachea and main bronchi' };
    },
    units: {
      rupper: { name: 'Right upper lobe', order: 10, side: 'R', toggle: 'lobes', into: ['rlung'] },
      rmid: { name: 'Right middle lobe', order: 11, side: 'R', toggle: 'lobes', into: ['rlung'] },
      rlower: { name: 'Right lower lobe', order: 12, side: 'R', toggle: 'lobes', into: ['rlung'] },
      lupper: { name: 'Left upper lobe', order: 13, side: 'L', toggle: 'lobes', into: ['llung'] },
      llower: { name: 'Left lower lobe', order: 14, side: 'L', toggle: 'lobes', into: ['llung'] },
      rlung: { name: 'Right lung', order: 10, side: 'R' },
      llung: { name: 'Left lung', order: 13, side: 'L' },
      larynx: { name: 'Larynx', order: 20, toggle: 'larynx', into: ['airway'] },
      airway: { name: 'Trachea and main bronchi', order: 90, core: true },
      bronchi: { join: true }
    }
  };

  /* ---------------- kidneys and bladder ---------------- */
  organs.renal = {
    key: 'renal', label: 'Kidneys and bladder',
    paints: {
      'Kidney': '#a8473a', 'Renal cortex': '#c0614a', 'Renal medulla': '#7a2f2a', 'Renal pelvis': '#e8c14a',
      'Ureters': '#e0c36a', 'Bladder': '#d9a441'
    },
    toggles: [['kidneyhalves', 'Kidneys in front and back halves'], ['ureters', 'Ureters as separate pieces']],
    defaults: { kidneyhalves: true, ureters: false },
    accepts: p => p.cat === 'kidney' || p.cat === 'urinary',
    classify(part) {
      const n = part.name.toLowerCase();
      if (/ureter(?!al)/.test(n)) return { unit: 'ureter', paint: 'Ureters', grow: 1.2 };
      if (/bladder|trigone|ureteral|urethra|detrusor/.test(n)) return { unit: 'bladder', paint: 'Bladder' };
      if (/pelvis|calyx|calyces/.test(n)) return { unit: 'kidney', paint: 'Renal pelvis', over: true };
      if (/pyramid|medulla|papilla|column/.test(n)) return { unit: 'kidney', paint: 'Renal medulla', over: true };
      if (/cortex|capsule/.test(n)) return { unit: 'kidney', paint: 'Renal cortex' };
      return { unit: 'kidney', paint: 'Kidney' };
    },
    units: {
      kidney: { name: 'kidney', order: 10, sided: true, bisect: 'kidneyhalves' },
      ureter: { name: 'ureter', order: 20, sided: true, toggle: 'ureters', into: ['bladder'] },
      bladder: { name: (split) => split.ureters ? 'Bladder' : 'Bladder and ureters', order: 90, core: true }
    }
  };

  /* Which organ a selection is: the one that accepts most of it (ties go to the first listed). */
  const order = ['brain', 'cardio', 'respiratory', 'renal'];
  function detect(parts) {
    let best = null;
    for (const key of order) {
      const n = parts.filter(p => organs[key].accepts(p)).length;
      if (n && (!best || n > best.n)) best = { key, n };
    }
    return best && best.key;
  }
  /* every switch of every organ, and every paint name, in one place for saved state */
  const defaults = Object.assign({}, ...order.map(k => organs[k].defaults));
  const PP = (root.Pathology || (typeof require !== 'undefined' ? require('./pathology.js') : { PAINTS: {} })).PAINTS;
  order.forEach(k => Object.assign(organs[k].paints, PP));
  const paints = Object.assign({}, ...order.map(k => organs[k].paints));

  root.Organs = { organs, order, detect, defaults, paints };
  if (typeof module !== 'undefined') module.exports = root.Organs;
})(typeof self !== 'undefined' ? self : this);
