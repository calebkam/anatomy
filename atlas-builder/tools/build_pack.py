"""Turn a folder of your own STL / OBJ files (e.g. CT segmentations) into a pack.

  pip install numpy trimesh
  python3 atlas-builder/tools/build_pack.py my_scans/ atlas-builder/data --id knee-ct --name "Knee CT" \
      --units mm --licence "Own data, de-identified"

Optional my_scans/parts.csv with header  file,name,system,category
Without it the file name is the part name and the system is guessed as "skeletal".
Files must already share one coordinate frame. Z-up input is assumed (slicer / DICOM style).
"""
import argparse, csv, json
from pathlib import Path
import numpy as np, trimesh
from packlib import PackWriter

ap = argparse.ArgumentParser()
ap.add_argument('source'); ap.add_argument('data_dir')
ap.add_argument('--id', required=True); ap.add_argument('--name', required=True)
ap.add_argument('--units', choices=['mm','m'], default='mm')
ap.add_argument('--licence', required=True)
a = ap.parse_args()
if not a.id.replace('-','').replace('_','').isalnum(): raise SystemExit('--id: letters, digits, - and _ only')

src = Path(a.source)
table = {}
if (src/'parts.csv').exists():
    with open(src/'parts.csv', newline='', encoding='utf-8') as fh:
        table = {r['file']: r for r in csv.DictReader(fh)}

w = PackWriter(Path(a.data_dir)/a.id, a.id, a.name, 'User pack', {'own':{'text':a.licence,'url':''}})
scale = 0.001 if a.units == 'mm' else 1.0
files = sorted(p for p in src.iterdir() if p.suffix.lower() in ('.stl','.obj'))
for i, path in enumerate(files):
    m = trimesh.load(path, force='mesh')
    v = np.asarray(m.vertices) * scale
    v = np.stack([v[:,0], v[:,2], -v[:,1]], axis=1)          # Z-up -> pack Y-up
    row = table.get(path.name, {})
    w.add(f'{a.id}-{i}', row.get('name') or path.stem.replace('_',' '),
          row.get('system') or 'skeletal', v, m.faces, 'own', row.get('category') or None)
meta = w.close()

index = Path(a.data_dir)/'packs.json'
packs = json.loads(index.read_text()) if index.exists() else []
packs = [p for p in packs if p['id'] != a.id] + [{'id':a.id,'name':a.name}]
index.write_text(json.dumps(packs))
print(f'Wrote {len(meta["parts"])} parts to {Path(a.data_dir)/a.id}')
