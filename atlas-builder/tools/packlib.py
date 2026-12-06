"""Shared pack writer. A "pack" is one folder: pack.json + gzipped geometry chunks.

Chunk layout, per part, 4-byte aligned:
  positions  uint16 x,y,z quantised to the part's bounding box, delta coded per axis
  indices    uint16 (or uint32 if > 65535 vertices), delta coded
"""
import gzip, json, re
from pathlib import Path
import numpy as np

# ---------------------------------------------------------------- classification
# First match wins. (category, regex on lower-cased name, restrict-to-systems or None)
RULES = [
    ('cavity',    r'^cavity of|anterior chamber|vitreous|aqueous humor', None),
    ('csf',       r'(third|fourth|lateral) ventricle|horn of lateral ventricle|ventricle of brain|(body|atrium) of (the )?lateral ventricle|cerebral aqueduct|central canal|interventricular foramen|choroid plexus', None),
    ('valve',     r'(cusp|leaflet) of|\bvalve\b', {'cardiac'}),
    ('bileduct',  r'biliary|bile duct|hepatic duct|cystic duct|heptopancreatic|hepatopancreatic', None),
    ('pancreas',  r'pancrea.*duct', None),
    ('artery',    r'\barter|aorta|aortic arch|pulmonary trunk|celiac trunk|brachiocephalic trunk|coronary (?!sinus|ligament)|circumflex|marginal branch|descending branch|ventricular branch', {'arterial','cardiac','venous','nervous','sensory','pregnancy','lymphatic','digestive','respiratory','urinary','reproductive'}),
    ('vein',      r'\bveins?\b|venous|vena cava|\bvena\b|coronary sinus|portal vein', None),
    ('lymph',     r'lymph|follicles|paracortex', {'lymphatic'}),
    ('tooth',     r'tooth|teeth|molar|incisor|canine', {'skeletal'}),
    ('gum',       r'gingiva', None),
    ('muscle',    r'extraocular muscle|papillary muscle|fibularis (longus|brevis|tertius)', None),
    ('tendon',    r'tendon|aponeurosis|retinaculum|raphe|tendinous|iliotibial|linea alba|fasciae', None),
    ('ligament',  r'ligament|interosseous membrane|mesocolon|mesentery|mesoappendix|mesosalpinx|mesovarium|thyrohyoid membrane|trochlea of (left|right) superior', None),
    ('cartilage', r'cartilage|intervertebral dis|meniscus|conus elasticus|tarsal plate|epiglotti|carina', None),
    ('muscle',    r'tensor fasciae|constrictor|pharyngeus', None),
    ('liver',     r'liver|(left|right) (antero|postero|supero|infero)\w* segment|quadrate lobe|caudate lobe$|porta hepatis', {'digestive'}),
    ('gallbladder', r'gall ?bladder', None),
    ('stomach',   r'stomach', None),
    ('oesophagus', r'(o)?esophagus', {'digestive'}),
    ('pancreas',  r'pancrea|u[nc]{1,2}inate process', {'digestive'}),
    ('intestine', r'duoden|jejun|jejen|ileum|ileocecal|colon|c(a)?ecum|rectum|appendix|taenia|flexure', {'digestive'}),
    ('salivary',  r'gland', {'digestive'}),
    ('tongue',    r'tongue|tonsil|\blip\b', {'digestive'}),
    ('airway',    r'bronch(?!opulmonary)|trachea|nasal concha', {'respiratory'}),
    ('lung',      r'lung|bronchopulmonary|hil(um|us)', {'respiratory'}),
    ('gland',     r'lacrimal gland', None),
    ('brain',     r'.', {'brain'}),
    ('thymus',    r'thymus', None),
    ('spleen',    r'spleen|splenic', {'lymphatic'}),
    ('kidney',    r'kidney|renal (pyramid|column|papilla|cortex)|cortex of', {'urinary'}),
    ('urinary',   r'.', {'urinary'}),
    ('hair',      r'hair|eyebrow', {'integumentary'}),
    ('fat',       r'\bfat\b', {'integumentary'}),
    ('breast',    r'mammary|lactiferous|areola|nipple|breast', None),
    ('skin',      r'.', {'integumentary'}),
]
BY_SYSTEM = {'skeletal':'bone','muscular':'muscle','cardiac':'heart','arterial':'artery','venous':'vein',
             'nervous':'nerve','respiratory':'airway','digestive':'intestine','urinary':'urinary',
             'lymphatic':'lymph','endocrine':'gland','reproductive':'reproductive','integumentary':'skin',
             'pregnancy':'placenta','connective':'ligament','sensory':'eye'}
BRAIN = re.compile(r'nerve|ganglion|spinal cord|cord segment|plexus|chiasm|optic tract|dura')

def classify(name, system):
    n = name.lower()
    brainish = system == 'nervous' and not BRAIN.search(n)
    for cat, rx, systems in RULES:
        if cat == 'brain':
            if brainish: return 'brain'
            continue
        if systems and system not in systems: continue
        if re.search(rx, n): return cat
    return BY_SYSTEM.get(system, 'ligament')

CAT_SYSTEM = {'artery':'arterial','vein':'venous','csf':'nervous','ligament':'connective','tendon':'connective',
              'cartilage':'connective','muscle':'muscular','breast':'integumentary'}

def system_for(cat, system):
    if system == 'pregnancy': return system
    if cat in ('ligament','tendon','cartilage') and system not in ('skeletal','muscular','connective'): return system
    return CAT_SYSTEM.get(cat, system)

# ---------------------------------------------------------------- geometry
def weld(v, f):
    u, inv = np.unique(v, axis=0, return_inverse=True)
    f = inv.reshape(-1)[f]
    f = f[(f[:,0]!=f[:,1]) & (f[:,1]!=f[:,2]) & (f[:,0]!=f[:,2])]
    return u, f

def stats(v, f):
    e = np.sort(np.concatenate([f[:,[0,1]], f[:,[1,2]], f[:,[2,0]]]), axis=1)
    _, c = np.unique(e, axis=0, return_counts=True)
    t = v[f] - v.mean(0)
    vol = np.einsum('ij,ij->i', t[:,0], np.cross(t[:,1], t[:,2])).sum() / 6
    return int((c != 2).sum()), float(vol)

class PackWriter:
    def __init__(self, out, pack_id, name, description, licences, chunk_limit=3_000_000):
        self.out = Path(out); self.out.mkdir(parents=True, exist_ok=True)
        self.meta = {'format':1,'id':pack_id,'name':name,'description':description,
                     'units':'m','up':'y','licences':licences,'chunks':[],'parts':[],'concepts':[]}
        self.buf = bytearray(); self.limit = chunk_limit

    def add(self, pid, name, system, vertices, faces, licence, category=None):
        v, f = weld(np.asarray(vertices, dtype=np.float64), np.asarray(faces, dtype=np.int64))
        if not len(f): return
        open_edges, vol = stats(v, f)
        if open_edges == 0 and vol < 0: f = f[:, ::-1]
        cat = category or classify(name, system)
        system = system_for(cat, system)
        lo, hi = v.min(0), v.max(0)
        span = np.where(hi > lo, hi - lo, 1)
        q = np.round((v - lo) / span * 65535).astype(np.int64)
        dq = np.diff(q, axis=0, prepend=0).astype(np.uint16)          # wraps mod 65536
        wide = len(v) > 65535
        di = np.diff(f.reshape(-1), prepend=0).astype(np.uint32 if wide else np.uint16)
        def append(b):
            while len(self.buf) % 4: self.buf.append(0)
            o = len(self.buf); self.buf.extend(b); return o
        vo = append(dq.astype('<u2').tobytes())
        io = append(di.astype('<u4' if wide else '<u2').tobytes())
        self.meta['parts'].append({'id':pid,'name':name[:1].upper()+name[1:],'sys':system,'cat':cat,'lic':licence,
            'c':len(self.meta['chunks']),'vo':vo,'vc':len(v),'io':io,'ic':int(f.size),'w':int(wide),
            'min':[round(float(x),6) for x in lo],'max':[round(float(x),6) for x in hi],
            'open':open_edges,'ml':round(abs(vol)*1e6,3) if open_edges == 0 else None})
        if len(self.buf) >= self.limit: self.flush()

    def flush(self):
        if not self.buf: return
        fn = f'g{len(self.meta["chunks"])}.bin'
        data = gzip.compress(bytes(self.buf), 9, mtime=0)
        (self.out/fn).write_bytes(data)
        self.meta['chunks'].append({'file':fn,'bytes':len(data)})
        self.buf = bytearray()

    def close(self, concepts=()):
        self.flush()
        index = {p['id']:i for i,p in enumerate(self.meta['parts'])}
        for name, ids in concepts:
            els = sorted({index[i] for i in ids if i in index})
            if els: self.meta['concepts'].append([name, els])
        (self.out/'pack.json').write_text(json.dumps(self.meta, separators=(',',':')))
        return self.meta
