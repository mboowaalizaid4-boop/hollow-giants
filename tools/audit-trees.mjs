// Node-side generation audit: tips / foliage cards / wood triangles / height
// per species. Run after `npm install` (needs local three for module resolution).
import { SPECIES, buildTree } from '../src/trees.js';
import { terrainHeight } from '../src/terrain.js';

const gy = terrainHeight(0, 0);
for (const sp of Object.keys(SPECIES)) {
  const t0 = Date.now();
  let tips = 0, cards = 0, woodTris = 0, h = 0;
  const N = 3;
  for (let i = 0; i < N; i++) {
    const t = buildTree(sp, 1000 + i * 77, { x: 0, z: 0 }, gy, { leafScale: 1 });
    tips += t.tipCount;
    cards += t.foliage.attributes.position.count / 4;
    woodTris += t.wood.index.count / 3;
    h += t.height / N;
  }
  console.log(
    `${sp.padEnd(8)} tips/tree=${(tips / N).toFixed(0)}`.padEnd(34),
    `cards/tree=${Math.round(cards / N)}`.padEnd(22),
    `woodTris=${Math.round(woodTris / N)}`.padEnd(20),
    `h=${h.toFixed(1)}m`,
    `${Date.now() - t0}ms/${N} trees`
  );
}
