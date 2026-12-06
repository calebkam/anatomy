"""Copy the app with geometry wrapped as JSON, for hosts that will not serve .bin files.

  python3 atlas-builder/tools/build_hosted.py atlas-builder out_folder
"""
import base64, json, shutil, sys
from pathlib import Path
src, out = Path(sys.argv[1]), Path(sys.argv[2])
if out.exists(): raise SystemExit(f'{out} already exists; choose a new folder')
shutil.copytree(src, out)
for manifest in out.glob('data/*/pack.json'):
    meta = json.loads(manifest.read_text())
    for chunk in meta['chunks']:
        path = manifest.parent / chunk['file']
        path.with_suffix('.json').write_text(json.dumps({'b64': base64.b64encode(path.read_bytes()).decode()}))
        path.unlink()
        chunk['file'] = path.with_suffix('.json').name
    manifest.write_text(json.dumps(meta, separators=(',', ':')))
