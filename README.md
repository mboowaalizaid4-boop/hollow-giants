# THE HOLLOW GIANTS — a mathematically generated forest

**Play it live:** https://mboowaalizaid4-boop.github.io/hollow-giants/

A browser-explorable world by [Maf6](https://github.com/mboowaalizaid4-boop) (Uganda).
Want a custom procedural world, a game scene, or the commercial template?
See [Support & commercial use](#support--commercial-use) below.

An explorable old-growth forest built **entirely from code**: every trunk, branch,
leaf, fern, rock, hill, cloud and water surface is generated at runtime from seeded
mathematics. No image/video generation, no downloaded models or textures, no
photographic backgrounds.

## Run

```powershell
npm install          # only needed for the Node audit tool; the app itself uses the CDN build of three.js
npm start            # serves on http://127.0.0.1:5173/
```

Or serve the folder with any static server and open `index.html`.
Deep links work: `?quality=medium&loc=creek&t=17.5&clean=1`
(`quality=low|medium|high|ultra`,
`loc=spawn|creek|redwood|oak|birch|vista|lake|kampala|waterfall|cave|desert`,
`t=` hour of day, `clean=1` hides the HUD for screenshots).

## Controls

| Input | Action |
| --- | --- |
| Click forest | capture mouse (pointer lock) |
| W A S D | move |
| Shift | run |
| Space | jump |
| Esc | release mouse |
| T (hold, with day cycle on) | timelapse the living day/night cycle |
| Touch | left stick moves, drag right side to look, Jump/Run buttons |

HUD also offers quality re-generation, time-of-day (24 h, with moonlit nights),
wind strength with natural gusts, five easing weather states (clear → rain →
mist), an optional living day cycle, shadow and light-shaft toggles, eight
location presets (including Lake shore and Kampala hill), and a PNG capture button.

## What's generated, and how

| System | Technique |
| --- | --- |
| Noise/RNG | seeded mulberry32 RNG, simplex + FBM + ridged noise (`src/utils.js`) |
| Textures | canvas-generated bark (furrows, cracks, birch lenticels), leaf/spray masks, fern fronds, needle sprays, ground grain + bump (`src/utils.js`) |
| Terrain | 640 m analytic heightfield (FBM hills + NW snow-capped mountain ridge + SE desert dunes + carved creek channel + lake basin + cave corridor + spawn clearing), vertex-colour ecology (soil/moss/grass/litter/sand/snow/rock/wet bank), micro-relief displacement (`src/terrain.js`) |
| Landmarks | three-tier waterfall over a cliff slab, enterable cave with crystals/torchlight, rural lake village (huts, fire, smoke), urban Kampala district (window-lit towers, suburbs, market, streetlights), desert mesas/cacti, drifting valley mist (`src/landmarks.js`) |
| Water | creek ribbon following the carved channel, custom shader: procedural normal waves, Fresnel sky reflection, sun glitter, foam noise (`src/terrain.js`) |
| Trees | per-tree seeded recursive growth: curved tapering trunks, root flares, scaffold limbs, secondary/tertiary branchlets with species rules (angle, droop, whorling, depth, crown form) for redwood, oak, pine, birch, maple (`src/trees.js`) |
| Foliage | grouped spray cards (dozens of drawn leaves per quad) mixed with individual folded leaf cards; per-card size/orientation/colour variation; vertex-shader wind sway (`src/trees.js`, `src/main.js`) |
| Forest floor | instanced ferns (tree-base biased), grass tufts, small plants, noise-displaced rocks, fallen logs, leaf-litter patches, fallen-leaf cards, twig debris, and a papyrus ring on the lake shore (`src/groundcover.js`) |
| Wildlife & ambience | bird flocks with flapping wings, deer + goats (graze/walk/alert/flee reacting to the player), savanna elephants, creek trout, butterflies, dusk fireflies/motes, villagers/children/city pedestrians on paths (`src/creatures.js`) |
| Landscape | south-west lake basin, flat-top acacia woodland, distant hilltop settlement whose windows light at dusk (`src/terrain.js`, `src/trees.js`, `src/main.js`) |
| Weather & cycle | five easing weather states (cloud cover, fog, rain streaks), optional 24 h living cycle with moonlight (`src/main.js`, `src/sky.js`) |
| Sky | shader dome: Rayleigh-style gradient, Mie sun glow + disc, FBM clouds drifting over a plane projection, horizon haze (`src/sky.js`) |
| Light shafts | crossed additive sheets aligned to the sun vector through canopy gaps (`src/sky.js`) |
| Lighting | ACES tone mapping, PCF-soft shadow map following the player (texel-snapped), hemisphere sky/ground bounce, counter-fill directional, exponential haze fog |

Performance engineering: trees are merged per 42 m chunk x species/kind (frustum
culling per chunk), groundcover is `InstancedMesh`, distant trees use depth-capped
skeletons with sparser foliage (LOD by distance from spawn), and quality presets
scale tree count, leaf density, grass/fern counts, pixel ratio and shadow resolution.

## Quality presets

| Preset | Trees | Leaf scale | Grass tufts | Shadow map | Intended for |
| --- | --- | --- | --- | --- | --- |
| Low | 330 | 0.55 | 9,000 | 1024 | mobile / integrated GPU |
| Medium | 540 | 0.80 | 15,000 | 2048 | default laptop |
| High | 760 | 1.0 | 21,000 | 2048 | desktop |
| Ultra | 1,000 | 1.25 | 30,000 | 4096 | enthusiast |

## Layout

```
index.html          HUD, touch controls, import map (three@0.160 via CDN)
styles.css
src/main.js         renderer, lights, world assembly, player, UI, sun/time
src/terrain.js      heightfield, creek carve, water ribbon shader
src/trees.js        species parameters + recursive botanical growth + foliage
src/groundcover.js  ferns, grass, plants, rocks, logs, litter (instanced)
src/sky.js          sky dome shader + light shafts
src/creatures.js    birds, deer, goats, elephants, people, fish, butterflies, fireflies
src/landmarks.js    waterfall, cave, village, city, desert formations, valley mist
src/utils.js        RNG, simplex/FBM noise, procedural canvas textures
tools/serve.mjs     zero-dependency static preview server
tools/audit-trees.mjs  Node audit of per-species generation counts/timings
screenshots/        renderer captures used by REPORT.md
REPORT.md           visual comparison vs real old-growth references + measurements
```

See **REPORT.md** for the screenshot-based comparison, what looks realistic, what
still looks artificial, and measured performance. Photorealism is *not* claimed;
the report grades each system honestly.

## Support & commercial use

- Code is MIT licensed (see LICENSE) - free for personal and commercial projects.
- Template on Gumroad ($19): https://mboowaalizaid.gumroad.com/l/ytvaa
- Custom procedural world ($149): https://mboowaalizaid.gumroad.com/l/scpdns
- Everything else: https://mboowaalizaid.gumroad.com
- Found it useful? A tip or a paid template keeps these worlds growing:
  https://mboowaalizaid.gumroad.com

