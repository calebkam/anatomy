# Attribution

Keep these credits with any redistribution of the data or of models made from it.
Every export includes the credits that apply to its contents.

## Male pack (`atlas-builder/data/male`)
- BodyParts3D, © The Database Center for Life Science licensed under CC Attribution 4.0 International.
  https://dbarchive.biosciencedbc.jp/en/bodyparts3d/lic.html
  The original OBJ files carry an older CC BY-SA 2.1 Japan notice; the database's current licence page states CC BY 4.0.
- 91 structures added from BodyParts3D Release 3.0 (for example the whole liver and lung lobes):
  BodyParts3D, Copyright © The Database Center for Life Science licensed by CC Attribution-Share Alike 2.1 Japan.
  https://creativecommons.org/licenses/by-sa/2.1/jp/deed.en
  Adapted models containing these must be shared under the same licence.
  Each part's licence is recorded in `pack.json` (`lic`).

## Female pack (`atlas-builder/data/female`)
- Browne K, Schlehlein H. Human Reference Atlas / HuBMAP, 3D Reference Organ Set for Female v1.5 (2023). CC BY 4.0.
  https://doi.org/10.48539/HBM352.BTSQ.586

## Intermediate source
Geometry was taken from https://github.com/cesarmariel/human-atlas (fork of ashemag/human-atlas, MIT code),
which had already converted units and axes and simplified the meshes (0.2 % error bound).

## Changes made here
Welded vertices, 16-bit position quantisation, recompression, new colour categories and system grouping.

## Software
three.js r128 with its OrbitControls and TransformControls (MIT), see `atlas-builder/vendor/THREE-LICENSE.txt`.
Manifold geometry kernel 3.2.1 (Apache-2.0), see `atlas-builder/vendor/MANIFOLD-LICENSE.txt`.
