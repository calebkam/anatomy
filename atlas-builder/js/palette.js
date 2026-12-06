/* Default colours. Edit here to change them for everyone.
   Order matters: it is also the trim priority in solid mode, so thin structures
   (vessels, nerves, ducts) keep their volume where they overlap an organ. */
(function (root) {
  'use strict';
  const CATEGORIES = [
    ['artery', 'Artery', '#8c0f1d'], ['vein', 'Vein', '#2458b3'], ['nerve', 'Nerve', '#f4c430'],
    ['lymph', 'Lymphatic', '#6f9e4c'], ['bileduct', 'Bile duct', '#7cb342'], ['airway', 'Airway', '#8fd0dc'],
    ['valve', 'Heart valve', '#f0dcc0'], ['csf', 'Brain ventricle (CSF)', '#7ec8e3'], ['cavity', 'Chamber cast', '#5e2a3a'],
    ['tooth', 'Tooth', '#f7f5ea'], ['cartilage', 'Cartilage', '#a8c8cc'], ['tendon', 'Tendon / fascia', '#e9dfc8'],
    ['ligament', 'Ligament / membrane', '#d6ccb0'], ['gallbladder', 'Gallbladder', '#3f7d3a'], ['pancreas', 'Pancreas', '#e5b45c'],
    ['gland', 'Endocrine gland', '#d1843f'], ['salivary', 'Salivary gland', '#dcb680'], ['kidney', 'Kidney', '#8e4a3a'],
    ['urinary', 'Urinary tract', '#d8b13c'], ['spleen', 'Spleen', '#6d3560'], ['thymus', 'Thymus', '#b9a27c'],
    ['stomach', 'Stomach', '#d9876a'], ['oesophagus', 'Oesophagus', '#c47260'], ['intestine', 'Intestine', '#e2a384'],
    ['liver', 'Liver', '#7b3425'], ['lung', 'Lung', '#e59aa8'], ['heart', 'Heart muscle', '#b3363c'],
    ['brain', 'Brain', '#dba8a2'], ['eye', 'Eye', '#dce8ee'], ['gum', 'Gum', '#d57b80'], ['tongue', 'Tongue / tonsil', '#c4606b'],
    ['reproductive', 'Reproductive', '#c4809a'], ['placenta', 'Placenta / cord', '#9c4a58'], ['bone', 'Bone', '#e8ddc0'],
    ['muscle', 'Muscle', '#c8423a'], ['breast', 'Breast tissue', '#e3a79a'], ['fat', 'Fat', '#efd374'],
    ['hair', 'Hair', '#4b3627'], ['skin', 'Skin', '#d8a888']
  ];
  const SYSTEMS = [
    ['skeletal', 'Skeleton'], ['muscular', 'Muscles'], ['cardiac', 'Heart'], ['arterial', 'Arteries'], ['venous', 'Veins'],
    ['nervous', 'Nervous system'], ['respiratory', 'Respiratory'], ['digestive', 'Digestive'], ['urinary', 'Urinary'],
    ['lymphatic', 'Lymphatic'], ['endocrine', 'Endocrine'], ['reproductive', 'Reproductive'], ['sensory', 'Senses'],
    ['connective', 'Connective tissue'], ['integumentary', 'Skin and surface'], ['pregnancy', 'Pregnancy']
  ];
  root.Palette = {
    CATEGORIES, SYSTEMS,
    label: Object.fromEntries(CATEGORIES.map(c => [c[0], c[1]])),
    colour: Object.fromEntries(CATEGORIES.map(c => [c[0], c[2]])),
    priority: Object.fromEntries(CATEGORIES.map((c, i) => [c[0], i]))
  };
})(this);
