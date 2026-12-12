/* One place for every version number. "site" is the platform version: it is the number on the zip and the home page chip and is shown inside every tool. The per-tool numbers are kept for the changelog and the VERSION.txt files.
   Keys match the folder names. Format major.feature.minor plus an optional letter from a for trivial fixes (see the changelog page). Counting restarted at 0.1.0 on 7 Dec 2026. */
window.CP_VERSIONS = {
  site: '0.2.1',
  'positioning-kit': '0.1.3',
  'brain-matrix': '0.1.3',
  'preview': '0.1.0',
  'atlas-builder': '0.1.4b',
  'dicom': '0.1.0'
};
/* Status chip on the home page: 'stable', 'beta' or 'dev' (in development). Keys match the folder names. */
window.CP_STATUS = {
  'positioning-kit': 'stable',
  'brain-matrix': 'stable',
  'preview': 'stable',
  'atlas-builder': 'beta',
  'dicom': 'dev'
};
/* Display text: a number such as "0.1.2a" is shown as "v0.1.2a". */
window.cpVer = function (v) { return /^\d/.test(v) ? 'v' + v : v; };
