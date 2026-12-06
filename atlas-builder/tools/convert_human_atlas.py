"""Build the male and female packs from a checkout of github.com/cesarmariel/human-atlas.

  python3 atlas-builder/tools/convert_human_atlas.py /path/to/human-atlas atlas-builder/data
"""
import json, sys
from pathlib import Path
import numpy as np
from packlib import PackWriter

src, out = Path(sys.argv[1]), Path(sys.argv[2])
legacy = json.loads((src/'scripts/legacy-parts.json').read_text())

CCBY = {'text':'BodyParts3D, © The Database Center for Life Science licensed under CC Attribution 4.0 International',
        'url':'https://dbarchive.biosciencedbc.jp/en/bodyparts3d/lic.html'}
CCSA = {'text':'BodyParts3D, Copyright © The Database Center for Life Science licensed by CC Attribution-Share Alike 2.1 Japan',
        'url':'https://creativecommons.org/licenses/by-sa/2.1/jp/deed.en'}
HRA  = {'text':'Browne K, Schlehlein H. Human Reference Atlas / HuBMAP, 3D Reference Organ Set for Female v1.5 (2023), CC BY 4.0. https://doi.org/10.48539/HBM352.BTSQ.586',
        'url':'https://creativecommons.org/licenses/by/4.0/'}

def build(manifest, pack_id, name, desc, licences, lic_of):
    a = json.loads((src/'public/models'/manifest).read_text())
    blobs = [(src/'public/models'/c['url'].split('/')[-1]).read_bytes() for c in a['chunks']]
    w = PackWriter(out/pack_id, pack_id, name, desc, licences)
    # Group by system, then top-down, so one organ usually needs only one or two downloads.
    for p in sorted(a['parts'], key=lambda p: (p['system'], -round(p['bounds'][1][1], 1), p['name'])):
        b = blobs[p['chunk']]
        v = np.frombuffer(b, '<f4', p['vertexCount']*3, p['positions']).reshape(-1,3)
        f = np.frombuffer(b, '<u4', p['indexCount'], p['indices']).reshape(-1,3)
        # the source files the Allen brain atlas pieces under 'sensory', which would make them eye parts
        system = 'nervous' if p['id'].startswith('Allen_') and p['system'] == 'sensory' else p['system']
        w.add(p['id'], p['name'], system, v, f, lic_of(p))
    m = w.close([(c['name'], c['elements']) for c in a['concepts']])
    print(pack_id, len(m['parts']), 'parts', len(m['chunks']), 'chunks',
          round(sum(c['bytes'] for c in m['chunks'])/1e6, 1), 'MB')

legacy_chunk = lambda a: a['url'].endswith('body-15.bin')
male = json.loads((src/'public/models/atlas.json').read_text())
legacy_idx = {i for i,c in enumerate(male['chunks']) if legacy_chunk(c)}
build('atlas.json', 'male', 'Male reference (BodyParts3D)',
      'Adult male reference anatomy. Whole body, including skeleton, muscles and vessels.',
      {'ccby':CCBY, 'ccbysa':CCSA}, lambda p: 'ccbysa' if p['chunk'] in legacy_idx else 'ccby')
build('atlas-female.json', 'female', 'Female reference (HuBMAP HRA)',
      'Female organ set. Skeleton and muscle coverage is partial.', {'hra':HRA}, lambda p: 'hra')

(out/'packs.json').write_text(json.dumps([{'id':'male','name':'Male'},{'id':'female','name':'Female'}]))
