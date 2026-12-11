# Anatomy Print

Browser-based tools for anatomy teaching: preparing and presenting cadaveric material, printing teaching models, and slicing them. Static files only: no build step, no server code, nothing leaves the browser. Dark by default with an orange accent; every page has a light/dark switch that is remembered (`localStorage`, key `cp-theme`).

| Tool | Folder | What it does |
|---|---|---|
| Home | `index.html` | Landing page with a card for each tool, grouped |
| Positioning Kit Generator | `positioning-kit/` | Parametric rests for a head or limb; 3D preview and STL download |
| Brain Matrix Generator | `brain-matrix/` | Brain slicing matrices (fixed block or sliding halves); STL download |
| Atlas Builder | `atlas-builder/` | Printing anatomical parts for learning and teaching: pick structures from male and female atlases, colour by region, cut, magnet pockets, take-apart kits (brain, heart and vessels, airway and lungs, kidneys and bladder), slice series, skull explode, multicolour 3MF and STL |
| DICOM to 3D | `dicom/` | CT and MRI scans to printable models: slice views, tissue presets, trim, separate parts, STL and colour 3MF; all in the browser |
| Layerline Slicer | `slicer/` | Draft 3D print slicer for the Bambu Lab H2S, P2S and Elegoo Centauri Carbon: STL/OBJ/3MF, layer preview, G-code export |
| Changelog and References | `changelog/` | What changed in each release, the sources of the models and software, and the citation note; add an entry here with every release |
| Shared | `shared/` | `theme.js`, `nav.js`, `config.js` (settings codes) and one copy of three.js r128 used by the 3D tools |

## Run locally

```
npm run serve        # or: python3 -m http.server 8000
```

Open http://localhost:8000. Pages must be served over http: opening files from disk will not work, because Brain Matrix and Atlas Builder load WebAssembly and data files with `fetch`.

## Publish with GitHub Pages

Upload the files on github.com (see `PUBLISHING.md`), then Settings → Pages → "Deploy from a branch" → `main` → `/ (root)`. `.nojekyll` is included. Use relative links only so it also works under `https://<user>.github.io/<repo>/`.

## Version numbers

All version numbers live in `shared/versions.js`: one per tool plus `site`, the platform version. The platform version is the number on the zip (`anatomy-print-platform-vX.Y.Z.zip`), on the home page chip and in the header of every tool. Add a matching entry to `changelog/index.html` with every release.

Format `major.feature.minor` with an optional trailing letter, for example `1.4.2c`:

- first number: major version
- second number: a new feature within a major version
- third number: a minor change or a fix
- letter straight after the third number (no dot), starting at `a`: a trivial fix, such as an extremely minor bug, a typo or a cosmetic change

Counting restarted at 0.1.0 on 7 December 2026, when all earlier changes were consolidated.

## Adding a tool

1. Put it in its own folder with an `index.html`.
2. In `<head>` add `<script src="../shared/theme.js"></script>`; before `</body>` add `<script src="../shared/nav.js"></script>` (adds an "All tools" link and, if the page has no theme button of its own, a theme switch).
3. Define colours as CSS variables with the dark values on `:root` and the light values on `:root[data-theme="light"]`.
4. Add an entry to `TOOLS` in the root `index.html`, and a version for it in `shared/versions.js`.

## Notes per tool

**Positioning Kit Generator** is split into `core.js` (parameters, signed-distance models, mesher, STL and ZIP writers) and `app.js` (interface and 3D preview).

**Brain Matrix Generator** is split into `engine.js` (matrix geometry), `manifold.js` + `manifold.wasm` (mesh boolean kernel, loaded by `app.js` with `fetch`) and `app.js` (interface).

**Atlas Builder** has its own README-level notes in `atlas-builder/`: data packs in `data/`, the take-apart engine in `js/kit.js`, pathologies in `js/pathology.js`, cuts in `js/cuts.js`, tests in `tests/` (run `npm test`), and converters for your own scans in `tools/`. It keeps its own copy of three.js so the folder also runs alone.

## Third-party code

- Atlas Builder data: BodyParts3D (CC BY 4.0, plus 91 structures CC BY-SA 2.1 JP) and the HuBMAP Human Reference Atlas (CC BY 4.0). Full credits in `atlas-builder/ATTRIBUTION.md`; keep them with any models you share. Manifold 3.2.1 (Apache-2.0) is in `atlas-builder/vendor/`.

- three.js r128 (MIT), `shared/vendor/three.min.js`.
- `slicer/printers.js` holds machine start/end G-code taken from Bambu Studio (Bambu Lab H2S, P2S) and OrcaSlicer (Elegoo Centauri Carbon) profiles, which are AGPL-3.0. Keep the notice at the top of the file, and consider that licence when you choose one for the repo.
- `slicer/vendor/clipper.js` is Clipper 6.4.2 (Angus Johnson, Boost Software License). Keep its header if you redistribute it.
- `brain-matrix/manifold.js` and `manifold.wasm` are a WebAssembly build of the Manifold geometry library, which is Apache-2.0. Keep its notice with the files if you redistribute them.
- Fonts (IBM Plex, Inter, JetBrains Mono, Schibsted Grotesk) load from Google Fonts.

## Licence

MIT for the code written for this repo (replace the name in `LICENSE`). Third-party code keeps its own licence.
