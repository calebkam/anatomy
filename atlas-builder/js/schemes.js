/* Substructure colour schemes. A structure joins the first group whose test matches its
   name. Add a scheme here and it appears whenever the print set spans two of its groups. */
(function (root) {
  'use strict';
  const S = (id, name, cats, groups) => ({ id, name, cats, groups: groups.map(g => ({ name: g[0], colour: g[1], test: g[2] })) });
  const SCHEMES = [
    S('brain', 'Brain by lobe and region', ['brain', 'csf'], [
      ['Ventricles and CSF', '#7ec8e3', /ventricle|aqueduct|central canal|choroid|interventricular/i],
      ['Cerebellum', '#8e6bbf', /^(?!tentorium).*cerebell(um|ar)/i],
      ['Brainstem', '#c9804a', /midbrain|\bpons\b|pontine|medulla\b|collicul|substantia nigra|red nucleus|cerebral peduncle|peduncle of midbrain|olive|hindbrain|pretectal/i],
      ['White matter and tracts', '#f1ead9', /white matter|callosum|commissure|internal capsule|fornix|septum|stria|mammillothalamic|olfactory (tract|bulb)/i],
      ['Insula', '#e6a0c4', /insula|short gyr|long insular|limen/i],
      ['Limbic lobe', '#d9a520', /cingulate|parahippocamp|hippocamp|amygd|central nuclear group|ambiens|piriform|entorhinal|perirhinal|olfactory/i],
      ['Basal ganglia', '#8a5a44', /caudate|putamen|pallid|claustrum|accumbens|basal forebrain|septal nucle/i],
      ['Thalamus and hypothalamus', '#5aa6a0', /thalam|geniculate|habenul|mammillary|pineal|zona incerta|nuclear complex|tuber|HTH|nucleus|interpeduncular|lamina terminalis/i],
      ['Occipital lobe', '#4c9f4c', /occipital|\bcuneus|lingual/i],
      ['Parietal lobe', '#e3c63c', /parietal|postcentral|supramarginal|\bangular|precuneus|supraparietal/i],
      ['Temporal lobe', '#3f77c8', /temporal|fusiform|planum|heschl/i],
      ['Frontal lobe', '#d9534f', /frontal|frontomarginal|precentral|orbital|rectus|straight gyrus|paracentral|rostral gyrus|subcallosal/i]
    ]),
    S('lungs', 'Lungs by lobe', ['lung'], [
      ['Right lower lobe', '#6a9fd0', /lower lobe of right|^right .*(basal|superior bronchopulmonary)/i],
      ['Right middle lobe', '#d6b24c', /middle lobe|^right (medial|lateral) bronchopulmonary/i],
      ['Right upper lobe', '#d9707f', /upper lobe of right|^right (apical|anterior|posterior) bronchopulmonary/i],
      ['Left lower lobe', '#7ab87a', /lower lobe of left|^left .*(basal|superior bronchopulmonary)/i],
      ['Left upper lobe', '#a583c4', /upper lobe of left|^left (apical|anterior|posterior) bronchopulmonary|lingular/i]
    ]),
    S('heart', 'Heart by chamber and vessel', ['heart', 'artery', 'vein', 'valve', 'muscle'], [
      ['Valves', '#f0dcc0', /cusp|leaflet|valve/i],
      ['Papillary muscles', '#e8845a', /papillary/i],
      ['Right coronary arteries', '#e0662f', /(branch|trunk|stem) of (anterior |posterior )?.*right coronary|right (coronary|conus|marginal) (artery|branch)|of right coronary/i],
      ['Left coronary arteries', '#8c0f1d', /left coronary|circumflex|anterior interventricular/i],
      ['Cardiac veins', '#2458b3', /cardiac vein|coronary sinus|marginal vein|(ventricle|atrium) vein/i],
      ['Septum', '#d9b8a0', /interventricular septum/i],
      ['Left atrium', '#c75c8c', /wall of left atrium|left cardiac atrium/i],
      ['Right atrium', '#6f7fc9', /wall of right atrium|right cardiac atrium/i],
      ['Left ventricle', '#b3363c', /left ventricle$/i],
      ['Right ventricle', '#8a6bb0', /right ventricle$/i],
      ['Ventricle wall', '#b3363c', /^wall of ventricle$/i]
    ]),
    S('liver', 'Liver by lobe and segment', ['liver'], [
      ['Caudate lobe', '#d9a520', /caudate/i], ['Quadrate lobe', '#5aa6a0', /quadrate/i],
      ['Right anterior', '#c0504d', /right antero/i], ['Right posterior', '#7b3425', /right postero/i],
      ['Left lateral', '#4f81bd', /left (antero|postero)lateral/i], ['Left medial', '#8064a2', /left (supero|infero)medial/i],
      ['Surfaces and capsule', '#b98a6a', /surface|capsule|impression|bare area|porta/i], ['Liver', '#7b3425', /^liver$/i]
    ]),
    S('kidney', 'Kidney by layer', ['kidney'], [
      ['Capsule', '#d8b9a8', /capsule/i], ['Cortex', '#b0604a', /cortex/i], ['Columns', '#d08a5c', /column/i],
      ['Pyramids', '#7a2f3a', /pyramid/i], ['Papillae', '#e5c04a', /papilla/i], ['Hilum', '#6b8fb5', /hilum/i]
    ]),
    S('gut', 'Intestine by section', ['intestine'], [
      ['Duodenum', '#e5b45c', /duoden/i], ['Jejunum', '#e2837a', /je[jn]un|jejen/i], ['Ileum', '#c76b98', /ile(um|ocecal)/i],
      ['Caecum and appendix', '#8e6bbf', /c(a)?ecum|appendix/i], ['Ascending colon', '#5b8fd0', /ascending colon|hepatic flexure/i],
      ['Transverse colon', '#4faf9f', /transverse colon|splenic flexure/i], ['Descending colon', '#7ab85a', /descending colon/i],
      ['Sigmoid and rectum', '#c9a23c', /sigmoid|rectum/i], ['Taeniae', '#f1e3c4', /taenia/i]
    ]),
    S('skull', 'Skull by bone', ['bone', 'tooth'], [
      ['Teeth', '#f7f5ea', /tooth$/i], ['Mandible', '#d9776a', /mandible/i], ['Maxilla', '#e3a23c', /maxilla/i],
      ['Frontal bone', '#e5cf55', /frontal bone/i], ['Parietal bones', '#7fb56a', /parietal bone/i],
      ['Temporal bones', '#5b8fd0', /temporal bone/i], ['Occipital bone', '#8e6bbf', /occipital bone/i],
      ['Sphenoid', '#4faf9f', /sphenoid/i], ['Ethmoid and conchae', '#c76b98', /ethmoid|concha/i],
      ['Zygomatic bones', '#c9804a', /zygomatic/i], ['Nasal, lacrimal, palatine, vomer', '#9aa4b2', /nasal bone|lacrimal bone|palatine|vomer/i]
    ]),
    S('spine', 'Spine by region', ['bone', 'cartilage'], [
      ['Intervertebral discs', '#6fb7c4', /intervertebral/i],
      ['Cervical', '#d9534f', /cervical vertebra|^atlas$|^axis$/i], ['Thoracic', '#e3a23c', /thoracic vertebra/i],
      ['Lumbar', '#5b8fd0', /lumbar vertebra/i], ['Sacrum and coccyx', '#8e6bbf', /sacrum|coccyx/i]
    ])
  ];
  /* Which group of a scheme a structure belongs to, or null. */
  const groupOf = (scheme, part) => scheme.cats.includes(part.cat) ? scheme.groups.find(g => g.test.test(part.name)) || null : null;
  /* Well spread colours for "every structure different". */
  function distinct(n) {
    const hue = (n * 137.508) % 360, light = [56, 42, 70][n % 3] / 100, a = 0.62 * Math.min(light, 1 - light);
    const channel = k => {
      const t = (k + hue / 30) % 12;
      return Math.round(255 * (light - a * Math.max(-1, Math.min(t - 3, 9 - t, 1)))).toString(16).padStart(2, '0');
    };
    return '#' + channel(0) + channel(8) + channel(4);
  }
  root.Schemes = { list: SCHEMES, groupOf, distinct };
  if (typeof module !== 'undefined') module.exports = root.Schemes;
})(typeof self !== 'undefined' ? self : this);
