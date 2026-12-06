/* Plain-English name for a hex colour: the nearest of a list of common colours (CIE Lab distance). */
(function (root) {
  'use strict';
  const NAMED = {
    'Black': '000000', 'Charcoal': '36393f', 'Dark grey': '595959', 'Grey': '808080', 'Light grey': 'c0c0c0', 'Silver': 'd9d9d9', 'White': 'ffffff',
    'Cream': 'f1ead9', 'Ivory': 'f7f5ea', 'Beige': 'd9c7a6', 'Tan': 'c9a67a', 'Light brown': 'a9784f', 'Brown': '8a5a44', 'Dark brown': '5a3a2a', 'Chocolate': '7b3f1d',
    'Copper': 'c9804a', 'Orange': 'f08a24', 'Light orange': 'f5b06b', 'Peach': 'f3c4a2', 'Burnt orange': 'c25f0a',
    'Yellow': 'f2d52e', 'Light yellow': 'f6e98a', 'Gold': 'd9a520', 'Mustard': 'c9a227', 'Olive': '808020',
    'Lime': 'a6d93a', 'Light green': '9bd68a', 'Green': '4c9f4c', 'Dark green': '1f6b35', 'Forest green': '2e5e3a', 'Mint': 'a8e0c8',
    'Teal': '2a9d9a', 'Turquoise': '40c4c0', 'Aqua': '7ec8e3', 'Sky blue': '87ceeb', 'Light blue': 'a9c8ee', 'Blue': '3f77c8', 'Royal blue': '2458b3', 'Dark blue': '1a2f6e', 'Navy': '101a4a',
    'Lavender': 'c4b5e0', 'Light purple': 'a98bd0', 'Purple': '8e6bbf', 'Dark purple': '5a3a8a', 'Violet': '7a3fb0', 'Magenta': 'c0399f',
    'Light pink': 'f4c6dc', 'Pink': 'e6a0c4', 'Hot pink': 'e0529a', 'Rose': 'd9707f', 'Salmon': 'f08a7a', 'Coral': 'e8706a',
    'Red': 'd9534f', 'Bright red': 'e02020', 'Dark red': '8c0f1d', 'Maroon': '6a1020', 'Burgundy': '7b1f2e'
  };
  const lin = c => { c /= 255; return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4); };
  function lab(hex) {
    const [r, g, b] = [0, 2, 4].map(i => lin(parseInt(hex.slice(i, i + 2), 16)));
    const f = t => t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116;
    const x = f((0.4124 * r + 0.3576 * g + 0.1805 * b) / 0.95047), y = f(0.2126 * r + 0.7152 * g + 0.0722 * b), z = f((0.0193 * r + 0.1192 * g + 0.9505 * b) / 1.08883);
    return [116 * y - 16, 500 * (x - y), 200 * (y - z)];
  }
  const table = Object.entries(NAMED).map(([name, hex]) => ({ name, lab: lab(hex) }));
  function nameOf(hex) {
    const h = String(hex).replace('#', '').toLowerCase();
    if (!/^[0-9a-f]{6}$/.test(h)) return 'Unknown';
    const l = lab(h);
    let best = table[0], d = Infinity;
    for (const t of table) {
      const x = (t.lab[0] - l[0]) ** 2 + (t.lab[1] - l[1]) ** 2 + (t.lab[2] - l[2]) ** 2;
      if (x < d) { d = x; best = t; }
    }
    return best.name;
  }
  root.ColourNames = { nameOf };
  if (typeof module !== 'undefined') module.exports = root.ColourNames;
})(typeof self !== 'undefined' ? self : this);
