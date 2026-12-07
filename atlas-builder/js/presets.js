/* One-click organs and regions. Each preset may combine:
     concepts : names from the pack's anatomy hierarchy
     parts    : regex on structure names
     system   : whole system ids
     box      : test on the centre of each structure's bounding box
     only     : keep just these categories
     skip     : categories left out (chamber casts would overlap heart walls)
   A preset only appears if it matches something in the loaded pack. */
(function (root) {
  'use strict';
  const P = (group, name, rule) => Object.assign({ group, name }, rule);
  root.PRESETS = {
    male: [
      P('Organs', 'Heart', { concepts: ['heart'], parts: /^wall of (ventricle|left atrium|right atrium)$/i, skip: ['cavity', 'csf'] }),
      P('Organs', 'Heart and great vessels', { concepts: ['heart', 'aorta'], parts: /^(wall of (ventricle|left atrium|right atrium)|pulmonary trunk|(left|right) pulmonary artery|superior vena cava|inferior vena cava|trunk of (left|right) .*pulmonary.*)$/i, skip: ['cavity', 'csf'] }),
      P('Organs', 'Brain', { parts: /^(?!tentorium|central canal of spinal).*/i, only: ['brain', 'csf'] }),
      P('Organs', 'Lungs', { parts: /lobe of (left |right )?lung/i }),
      P('Organs', 'Airway and bronchial tree', { parts: /^(trachea|.*bronch.*)$/i, skip: ['artery', 'vein'] }),
      P('Organs', 'Respiratory system', { parts: /lobe of (left |right )?lung|^(trachea|.*bronch.*)$|(thyroid|cricoid|arytenoid|corniculate|cuneiform) cartilage|^epiglottis$/i, skip: ['artery', 'vein', 'muscle'] }),
      P('Organs', 'Liver and gallbladder', { parts: /^(liver|caudate lobe of liver|gallbladder|common hepatic duct|cystic duct|(left|right) hepatic duct)$/i }),
      P('Organs', 'Kidneys', { parts: /kidney|renal (column|papilla|pyramid|pelvis)|calyx/i, skip: ['vessel'] }),
      P('Organs', 'Bladder and ureters', { parts: /bladder|ureter|urethra|trigone/i, skip: ['artery', 'vein', 'gallbladder'] }),
      P('Organs', 'Kidneys and urinary tract', { system: ['urinary'] }),
      P('Organs', 'Stomach and oesophagus', { parts: /^(stomach|esophagus)$/i }),
      P('Organs', 'Intestines', { concepts: ['small intestine', 'large intestine'] }),
      P('Organs', 'Pancreas and spleen', { parts: /^(pancreas|spleen|pancreatic duct)$/i }),
      P('Organs', 'Right eye', { concepts: ['right eyeball'] }),
      P('Organs', 'Larynx', { parts: /(thyroid|cricoid|arytenoid|corniculate|cuneiform) cartilage|^epiglottis$/i }),
      P('Skeleton', 'Skull and teeth', { concepts: ['skull'], parts: / tooth$/i, only: ['bone', 'tooth'] }),
      P('Skeleton', 'Vertebral column', { concepts: ['vertebral column'] }),
      P('Skeleton', 'Rib cage', { concepts: ['rib cage'] }),
      P('Skeleton', 'Pelvis', { concepts: ['bony pelvis'] }),
      P('Skeleton', 'Right hand bones', { concepts: ['right hand'] }),
      P('Skeleton', 'Right foot', { concepts: ['right foot'] }),
      P('Skeleton', 'Full skeleton', { system: ['skeletal'], skip: ['gum'] }),
      P('Regions', 'Head', { concepts: ['head'] }),
      // Limbs are picked by position (metres; the subject's right is -x) so they include
      // muscles and vessels that the source hierarchy does not file under the limb.
      P('Regions', 'Right arm and hand', { box: c => c[0] < -0.175 && c[1] > 0.6 && c[1] < 1.45, skip: ['skin', 'hair'] }),
      P('Regions', 'Right leg and foot', { box: c => c[0] < -0.01 && c[0] > -0.25 && c[1] < 0.8, skip: ['skin', 'hair', 'reproductive'] }),
      P('Regions', 'Body surface', { parts: /^skin$/i })
    ],
    female: [
      P('Organs', 'Heart', { concepts: ['heart'], skip: ['cavity', 'csf'] }),
      P('Organs', 'Heart and great vessels', { concepts: ['heart', 'aorta', 'blood vasculature of heart'], parts: /^((left|right) (superior |inferior )?pulmonary (artery|vein)|pulmonary trunk|(superior|inferior) vena cava|brachiocephalic artery|coronary sinus)$/i, skip: ['cavity', 'csf'] }),
      P('Organs', 'Brain', { parts: /./, only: ['brain'] }),
      P('Organs', 'Spinal cord', { parts: /cord segment|spinal cord/i }),
      P('Organs', 'Lungs', { parts: /bronchopulmonary segment|lung hil/i }),
      P('Organs', 'Airway and bronchial tree', { parts: /bronchus|trachea|carina/i }),
      P('Organs', 'Respiratory system', { parts: /bronchopulmonary segment|lung hil|bronchus|trachea|carina|epiglott|(thyroid|cricoid|arytenoid) cartilage/i, skip: ['artery', 'vein', 'muscle'] }),
      P('Organs', 'Liver', { concepts: ['liver'] }),
      P('Organs', 'Pancreas', { concepts: ['pancreas'] }),
      P('Organs', 'Spleen', { concepts: ['spleen'] }),
      P('Organs', 'Intestines', { parts: /./, only: ['intestine'] }),
      P('Organs', 'Kidneys', { parts: /kidney|renal (column|papilla|pyramid|pelvis)|calyx/i, skip: ['vessel'] }),
      P('Organs', 'Bladder and ureters', { parts: /bladder|ureter|urethra|trigone/i, skip: ['artery', 'vein', 'gallbladder'] }),
      P('Organs', 'Kidneys and urinary tract', { system: ['urinary'] }),
      P('Organs', 'Uterus, tubes and ovaries', { parts: /\buter|ovary|ovarian|cervix|fimbria|vagina$/i, skip: ['artery', 'vein'] }),
      P('Skeleton', 'Pelvis', { concepts: ['pelvis'] }),
      P('Skeleton', 'Vertebral column', { parts: /vertebra \d|sacrum|coccyx/i }),
      P('Skeleton', 'Right knee', { parts: /^(right (femur|tibia|fibula|patella|meniscus|anterior cruciate ligament|posterior cruciate ligament|patellar ligament|tibial collateral ligament|fibular collateral ligament))$/i }),
      P('Regions', 'Body surface', { parts: /^skin of body$/i })
    ]
  };
  root.resolvePreset = function (preset, pack) {
    const hit = new Set();
    for (const name of preset.concepts || []) {
      const c = pack.concepts.find(x => x[0].toLowerCase() === name);
      if (c) c[1].forEach(i => hit.add(i));
    }
    pack.parts.forEach((p, i) => {
      if ((preset.parts && preset.parts.test(p.name)) || (preset.system && preset.system.includes(p.sys))) hit.add(i);
      if (preset.box && preset.box(p.min.map((m, a) => (m + p.max[a]) / 2))) hit.add(i);
    });
    return [...hit].filter(i => {
      const cat = pack.parts[i].cat;
      return !(preset.skip || []).includes(cat) && (!preset.only || preset.only.includes(cat));
    });
  };
})(this);
