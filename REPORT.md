# The Hollow Giants — visual comparison & performance report

Date: 2026-12-06 · Renderer captures: `screenshots/*-medium.jpg` (medium preset),
progression: `screenshots/iteration1..5-*.jpg` (low preset).
Reference photographs inspected for comparison (not used in the build):
old-growth coast redwoods at Muir Woods, Marin County
(Michael Barera, CC BY-SA 4.0, via Wikimedia Commons
"Redwoods in Muir Woods 2.JPG") and humid understory/fern references
(Wikimedia Commons). No reference imagery is bundled or textured into the scene.

**Verdict up front: not photoreal.** At medium distance the forest reads as a
convincing, explorable old-growth woodland — massive trunks, closed canopy,
dappled shade, a winding creek, layered haze. At close inspection the
card-based foliage, smooth tube wood and low-frequency terrain are visibly
synthetic. This report grades each requested area honestly.

## Per-system inspection (vs real old-growth photographs)

### 1. Individual tree trunks — mostly convincing
- Realistic: redwood trunk scale/taper and root flare read correctly in
  `redwood-medium.jpg`; bark furrows, plates and cracks are canvas-generated
  per species; birch lenticel dashes are visible on the foreground trunk in
  `birch-medium.jpg`.
- Artificial: trunks are smooth tubes (8 radial segments) — no fluting,
  burl, broken-top snags are rare, and bark detail repeats visibly at
  glancing angles. Birch trunks are still too clean and cylindrical.

### 2. Branch structures — recognisable, simplified
- Realistic: recursive scaffold + secondary/tertiary branching with species
  rules (whorled drooping pine limbs, wide oak scaffold, fine birch
  twiggery, height-scaled limb lengths). Node audit (seeded, leafScale 1):
  redwood 63 tips/tree, oak 130, pine 98, birch 55, maple 56.
- Artificial: branchlets are straight between nodes (ring decimation),
  no branch collars/graft unions, and distant pine/redwood crowns still
  read as tufted poles against the sky (`oak-medium.jpg` background).

### 3. Individual foliage — weakest close-up
- Realistic: two-level system — grouped spray cards (135 drawn leaves +
  underlay volume per quad) mixed with individual folded leaf cards;
  per-card size/orientation/colour variation; wind sway in the vertex
  shader; gaps between clusters (see `spawn-medium.jpg` canopy).
- Artificial: flat cards silhouette as dark shards against bright sky at
  medium range; no true leaf translucency (approximated with emissive);
  spray texture leaf shapes are generic ellipses, not species-true leaves.

### 4. Dense canopies — convincing from inside
- Realistic: closed overhead canopy with layered depth and fog at spawn and
  in the grove (`spawn-medium.jpg`, `redwood-medium.jpg`); sunlight breaks
  through gaps onto the floor.
- Artificial: canopy volume is card clusters, not leaf-area density;
  far LOD trees (depth-capped skeletons) thin out noticeably at the horizon.

### 5. Forest floor — mixed
- Realistic: ferns biased to trunk bases, rocks concentrated at the creek,
  fallen logs, leaf litter under trees, dappled canopy shadow pooling on
  the ground (`creek-medium.jpg`, `birch-medium.jpg`).
- Artificial: clearings still read smooth/lawn-like — 2 m terrain grid plus
  vertex colours can't fake twigs/duff at close range; grass tufts are
  spiky triangles; rocks remain faceted low-poly boulders; fern cards can
  look like flat fans when the camera is close and edge-on.

### 6. Sky and clouds — plausible, painterly
- Realistic: Rayleigh-style gradient, Mie glow + sun disc, drifting FBM
  clouds, horizon haze; time-of-day slider warms/lowdens the light
  convincingly at dawn/dusk angles.
- Artificial: noon sky is saturated blue; clouds are streaky value-noise,
  not cast shadows or volumetric; no weather variation.

### 7. Lighting and shadows — good bones, no GI
- Realistic: ACES tone mapping, player-following PCF-soft shadow map,
  hemisphere + bounce fill, dappled canopy shadows, subtle sun-aligned
  light shafts through gaps.
- Artificial: no global illumination or AO (hemisphere approximation only);
  2048² shadow map over a 140 m span makes leaf shadows chunky; shafts are
  additive sheets, not volumetric scattering.

### 8. Water and reflections — present, simplified
- Realistic: winding carved channel, rocks in the stream, animated
  procedural normals, Fresnel sky reflection, sun glitter and foam streaks
  (`creek-medium.jpg` centre distance).
- Artificial: reflection is a sky-colour approximation (no scene reflection
  or refraction), the visible water strip is narrow because banks bury the
  ribbon edges, and there are no caustics or flow particles. In deep shade
  the creek can nearly disappear against wet bank colours.

## Performance measurements

Measured in the project's embedded Chromium harness on this machine.
**FPS here is not representative of a discrete GPU** — the harness renderer
is far slower than typical desktop hardware; triangle/call counts and
generation times are the transferable numbers.

| Preset | Trees | Generation to ready | Frame (spawn) | Frame (birch view) |
| --- | --- | --- | --- | --- |
| Low | 330 | ~6 s | ~1.10M tris, ~190 calls, 24–29 fps | — |
| Medium | 540 | ~9 s after navigation | 1.23M tris, 147 calls, ~20 fps | 1.88M tris, 239 calls, ~20 fps |

Per-species generation audit (`node tools/audit-trees.mjs`, leafScale 1,
3 trees each): redwood 63 tips / 1,708 cards / 5,103 wood tris / 56.3 m /
~119 ms per tree; oak 130 / 2,094 / 6,740 / 15.2 m / ~99 ms; pine 98 /
2,491 / 6,338 / 33.8 m / ~110 ms; birch 55 / 634 / 3,188 / 19.5 m /
~41 ms; maple 56 / 929 / 3,217 / 11.3 m / ~38 ms. Every tree is grown from
its own seed — no shared tree geometry (meshes are merged per chunk only
to cut draw calls).

## Iteration trail

- `iteration1` (low): pole trees with black specks — foliage double-darkened
  (green texture × green vertex colour), 14–22 tips/tree. *Fixed: luminance
  mask textures, growth rework, spray cards.*
- `iteration2` (low): savanna density (170 trees / 420 m). *Fixed: counts up,
  core-concentrated sampling, hero framing trees, LOD depth caps.*
- `iteration3` (low): forest-like density, but lawn foreground, black
  silhouetted canopy, white ribbon birches. *Fixed: emissive/hemisphere
  lift, denser spray texture, gentler clearing flattening, groundcover
  biasing to trunks/core.*
- `iteration4` (low): creek viewpoint inside the bank; faceted black rocks;
  paper-like litter. *Fixed: shallows viewpoint, smooth rock geometry,
  subtler litter, terrain micro-relief.*
- `iteration5` → medium finals: grove-biased placement, wider/brighter
  creek ribbon, cheaper denser grass (4 blades × 2 rows), sampled vista
  high point. Remaining defects are the ones graded above.

## Highest-value next improvements (ranked)

1. Near-LOD true leaf geometry (instanced leaf shapes within ~15 m) to kill
   the card-shard look in close-ups.
2. Splat-mapped terrain detail (soil/litter/moss/rock blend by slope+noise
   at texel level) to fix the lawn clearings.
3. Planar-reflection or SSR for the creek; widen visible water by steepening
   banks in the carve profile.
4. SSAO/GI approximation (e.g. bent-normal hemisphere occlusion baked per
   vertex from canopy density) for grounded contact shadows.
5. Branch collars, epicormic twigs and dead snags for trunk close-ups;
   denser pine/redwood crown branchlets at distance.

---

## v2 addendum — the living valley (2026-12-06, later)

Direction change after comparing this build against a second independent
implementation of the same brief (`reference-claude-creek.png`, creek-bank
view, 09:30 clear): that version wins on **readable wide creek water over a
visible bed, fine grainy ground detail, fog-layered depth, wildlife in
frame, and instancing efficiency** (its HUD: 92 draws, 4.88M tris,
2,001 instances, ~530 fps in its harness). This build wins on **sky/clouds,
near-canopy shadow dapple, tree scale variety and HUD richness**. The v2
upgrade therefore targeted aliveness and exploration (Crimson Desert /
No Man's Sky feel — wander first, objectives never) rather than simulation:

- **Lake + creek water**: south-west lake basin with warm sky reflection,
  steeper creek banks so the water strip reads in shade (`v2-lake-medium.jpg`).
- **Ugandan landscape layer**: flat-top acacia species, papyrus shore ring,
  and a distant hilltop settlement (Kampala-inspired) whose windows light at
  dusk (`v2-kampala-dusk.jpg`, 17:12 golden hour).
- **Ground grounding**: canopy shade baked into terrain vertex colours
  (spatial-hash AO under trees), fallen-leaf cards and twig debris near
  trunks, grassier lake shore band.
- **Weather + day cycle**: five easing weather states (clear → mist/rain)
  driving cloud cover, sun dimming and fog; rain streaks around the camera;
  optional living day cycle (hold **T** for timelapse) with dusk warm-up,
  moonlit nights (sky day-factor uniform), and settlement windows after dark.
- **Wildlife** (`src/creatures.js`): three circling bird flocks with flapping
  wings, six deer with graze/walk/alert/flee behaviour reacting to the
  player, trout swimming the creek, butterflies at clearings, and
  firefly/pollen motes that brighten at dusk.

New defects honestly noted from v2 captures: papyrus heads still read as
small pegs in rows at point-blank range; settlement houses are plain masses
(window lights sell them only at dusk); rain points render as small squares
in stills; the lake far shore can look like a pale cliff band at grazing
angles. Medium-preset frame cost at the rain view: ~1.74M tris, 325 calls
(embedded harness fps unchanged ~20; see caveat above).

---

## v3 addendum — adopted design, bigger living map (2026-12-06, later)

Per player feedback ("adopt Claude's way of design, small polish, bigger map,
mountains/waterfalls/caves/wildlife/deserts/villages/cities/people — beauty
and exploration over graphics"), the world was expanded around Claude's
proven design traits (readable wide water, grainy ground, fog layers,
instancing discipline, weather + day/night, creatures) without copying code:

- **Map 420 m → 640 m** with biome zones: NW snow-capped **mountains**
  (ridged FBM, snowline blend), SE **red desert** (dunes, mesas, euphorbia
  cacti, dry shrubs), acacia savanna belt, lake/forest core unchanged.
- **Waterfall**: three shader sheets pouring over a crumpled cliff slab into
  a plunge pool with foam ring and mist (`v3-waterfall-low.jpg`).
- **Cave**: corridor carved into the mountain flank with a tunnel roof mesh,
  stalactites, glowing crystals and a flickering torch light — walkable
  (`v3-cave-low.jpg`, mouth visible below the falls).
- **Rural village** by the lake: thatch huts, fence, gardens, fire pit with
  flickering light and rising smoke, **villagers and children** on paths,
  goats grazing the herd's edge.
- **Urban Kampala**: downtown towers with a window-grid facade texture whose
  emissive windows switch on at dusk, suburban houses, market stalls,
  streetlights (`v3-kampala-dusk.jpg`, 17:12).
- **People**: ~23 low-poly figures (villagers, children, city pedestrians)
  with walk cycles along paths — deliberately simple; they sell *life*,
  not portraits. Elephants wander the southern savanna.
- **Ground/water polish from Claude's strengths**: pale gravel creek bed
  visible through shallower water, steeper banks, canopy-shade AO baked
  into terrain, fallen-leaf cards and twig debris.

Honest v3 defects: the cliff slab still reads rectangular at its edges;
desert shrubs can look like green gems at point-blank range; city houses
are plain masses (windows carry them only at dusk); people are capsule-
simple by design; snow peaks are stylised-white. Frame cost at low preset,
Kampala view: ~0.46M tris, 145 calls (embedded harness ~34 fps; see the
caveat in the performance section — discrete GPUs will run far higher).
