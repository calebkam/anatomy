/* One place for every version number. "site" is the platform version: it is the number on the zip and the home page chip and is shown inside every tool. The per-tool numbers are kept for the changelog and the VERSION.txt files.
   Keys match the folder names. Everything was at 0.1.2a on 24 Nov 2026; Atlas Builder and the home page were added in December 2026. */
window.CP_VERSIONS = {
  site: '0.5.0',
  'positioning-kit': '0.1.4',
  'brain-matrix': '0.1.4',
  'slicer': '0.1.4',
  'atlas-builder': '0.6.0'
};
/* Status chip on the home page: 'stable', 'beta' or 'dev' (in development). Keys match the folder names. */
window.CP_STATUS = {
  'positioning-kit': 'stable',
  'brain-matrix': 'stable',
  'slicer': 'beta',
  'atlas-builder': 'beta'
};
/* Display text: a number such as "0.1.2a" is shown as "v0.1.2a". */
window.cpVer = function (v) { return /^\d/.test(v) ? 'v' + v : v; };
