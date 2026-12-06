import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import {
  RNG, clamp, lerp, smoothstep,
  barkTexture, barkBumpCanvas, leafTexture, needleTexture, fernTexture, groundDetailCanvas, sprayTexture,
} from './utils.js';
import {
  WORLD, HALF, SPAWN, LAKE, CITY_C, creekX, creekDist, terrainHeight, buildTerrain, buildWater, buildLakeWater, isPlantable, desertFactor, mountainFactor,
} from './terrain.js';
import { SPECIES, buildTree } from './trees.js';
import { buildGroundCover, updateWindMaterials } from './groundcover.js';
import { buildSky, createLightShafts, alignShafts } from './sky.js';
import { LivingWorld } from './creatures.js';
import { Landmarks } from './landmarks.js';

// ---------------------------------------------------------------------------
// The Hollow Giants — a mathematically generated old-growth forest.
// Everything visible is generated from seeds at runtime: terrain, water,
// sky, species-specific trees, foliage cards, groundcover and light shafts.
// ---------------------------------------------------------------------------

const params = new URLSearchParams(location.search);
const isCoarse = matchMedia('(pointer: coarse)').matches;
const QUALITY = {
  low:    { label: 'Low',    pixelRatio: 1,    shadow: 1024, shadowSpan: 55, trees: 330, leafScale: 0.55, grass: 9000, ferns: 420, plants: 520, rocks: 110, logs: 24, litter: 3200, papyrus: 500, litterCards: 2200, twigs: 900, leafShadows: true },
  medium: { label: 'Medium', pixelRatio: 1.5,  shadow: 2048, shadowSpan: 70, trees: 540, leafScale: 0.8,  grass: 15000, ferns: 700, plants: 850, rocks: 170, logs: 42, litter: 3200, papyrus: 800, litterCards: 3500, twigs: 1400, leafShadows: true },
  high:   { label: 'High',   pixelRatio: 1.75, shadow: 2048, shadowSpan: 80, trees: 760, leafScale: 1.0,  grass: 21000, ferns: 1000, plants: 1200, rocks: 240, logs: 60, litter: 5000, papyrus: 1100, litterCards: 5000, twigs: 2000, leafShadows: true },
  ultra:  { label: 'Ultra',  pixelRatio: 2,    shadow: 4096, shadowSpan: 95, trees: 1000, leafScale: 1.25, grass: 30000, ferns: 1500, plants: 1800, rocks: 330, logs: 85, litter: 7500, papyrus: 1400, litterCards: 7000, twigs: 2800, leafShadows: true },
};
const qualityKey = params.get('quality') || (isCoarse ? 'medium' : 'high');
const Q = QUALITY[qualityKey] || QUALITY.high;

const canvas = document.getElementById('scene');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, preserveDrawingBuffer: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(devicePixelRatio || 1, Q.pixelRatio));
renderer.setSize(innerWidth, innerHeight);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.08;
renderer.outputColorSpace = THREE.SRGBColorSpace;

const scene = new THREE.Scene();
scene.fog = new THREE.FogExp2(0xaebfa9, 0.0048);
const camera = new THREE.PerspectiveCamera(68, innerWidth / innerHeight, 0.1, 1600);
camera.rotation.order = 'YXZ';

const loadEl = document.getElementById('loading');
const loadStep = document.getElementById('loadStep');
const loadBar = document.getElementById('loadBar');
const nextFrame = () => new Promise((r) => requestAnimationFrame(r));
async function progress(pct, label) {
  loadStep.textContent = label;
  loadBar.style.width = `${pct}%`;
  await nextFrame();
}

// --- wind injection for foliage / grass ------------------------------------
const windMats = [];
function windifyFoliage(material, strength) {
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = { value: 0 };
    shader.uniforms.uWind = { value: strength };
    material.userData.shader = shader;
    shader.vertexShader = 'attribute float aSway;\nuniform float uTime;\nuniform float uWind;\n' +
      shader.vertexShader.replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
         float wp = position.x * 0.35 + position.z * 0.45 + position.y * 0.15;
         float w1 = sin(uTime * 1.6 + wp) * 0.6 + sin(uTime * 3.3 + wp * 1.9) * 0.4;
         transformed.xyz += vec3(w1, w1 * 0.28, w1 * 0.72) * uWind * aSway;`
      );
  };
  material.customProgramCacheKey = () => 'hg-foliage-wind';
  material.userData.baseWind = strength;
  windMats.push(material);
  return material;
}

// --- procedural textures / materials ----------------------------------------
function canvasTexture(cv, srgb = true) {
  const t = new THREE.CanvasTexture(cv);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}
const maps = { windMats };
{
  const groundCv = groundDetailCanvas(5);
  maps.groundBump = canvasTexture(groundCv, false);
  maps.groundBump.repeat.set(150, 150);
  maps.rockBump = canvasTexture(groundCv, false);
  maps.fernTex = canvasTexture(fernTexture());
  maps.leafTex = canvasTexture(leafTexture(12, 'oak'));

  const barkDefs = {
    redwood: { seed: 11, base: [122, 82, 60], deep: [62, 42, 30] },
    oak:     { seed: 12, base: [98, 78, 58],  deep: [46, 36, 26] },
    pine:    { seed: 13, base: [116, 76, 48], deep: [58, 36, 22] },
    birch:   { seed: 14, base: [216, 210, 198], deep: [96, 90, 82], lichen: false },
    maple:   { seed: 15, base: [106, 90, 74], deep: [52, 42, 32] },
  };
  maps.bark = {};
  for (const [k, d] of Object.entries(barkDefs)) {
    const map = canvasTexture(barkTexture(d.seed, d.base, d.deep, d.lichen !== false));
    const bump = canvasTexture(barkBumpCanvas(d.seed), false);
    maps.bark[k] = new THREE.MeshStandardMaterial({
      map, bumpMap: bump, bumpScale: 0.8, vertexColors: true, roughness: 0.94, metalness: 0,
    });
  }
  maps.barkOaks = [maps.bark.oak];

  const leafKinds = {
    oak: sprayTexture(21), birch: sprayTexture(22),
    maple: sprayTexture(23), needle: needleTexture(),
  };
  maps.foliage = {};
  for (const [kind, cv] of Object.entries(leafKinds)) {
    const tex = canvasTexture(cv);
    const m = windifyFoliage(new THREE.MeshStandardMaterial({
      map: tex, alphaTest: kind === 'needle' ? 0.08 : 0.35,
      side: THREE.DoubleSide, vertexColors: true, roughness: 0.88, metalness: 0,
      emissive: 0x243d16, emissiveIntensity: 0.85,
    }), 0.10);
    maps.foliage[kind] = m;
  }

  maps.rockMat = new THREE.MeshStandardMaterial({
    color: 0x8b867c, roughness: 0.96, metalness: 0.02,
    bumpMap: maps.rockBump, bumpScale: 0.5,
  });
}

// --- lights ------------------------------------------------------------------
const sun = new THREE.DirectionalLight(0xfff2d8, 3.2);
sun.castShadow = true;
sun.shadow.mapSize.set(Q.shadow, Q.shadow);
sun.shadow.camera.near = 10;
sun.shadow.camera.far = 320;
sun.shadow.bias = -0.0004;
sun.shadow.normalBias = 0.06;
scene.add(sun, sun.target);
const hemi = new THREE.HemisphereLight(0xbdd7e8, 0x39512e, 0.85);
scene.add(hemi);
const bounce = new THREE.DirectionalLight(0x9db98a, 0.5);
bounce.position.set(-40, 30, -60);
scene.add(bounce);

// --- world generation ---------------------------------------------------------
const treeColliders = [];
const treePositions = [];
const canopyCenters = [];
let generatedTrees = 0, generatedTips = 0, generatedLeaves = 0;

async function buildForest(onProgress) {
  const rng = new RNG(20261206);
  const chunks = new Map(); // key -> {wood: Map species->[], fol: Map kind->[]}
  const placed = [];
  const redwoodGroves = [{ x: -85, z: -55, r: 52 }, { x: 95, z: -125, r: 48 }, { x: -25, z: -155, r: 44 }];
  const oakHollow = { x: -72, z: 28, r: 58 };
  const birchStand = { x: 72, z: 88, r: 52 };

  function pickSpecies(x, z) {
    const cd = creekDist(x, z);
    for (const g of redwoodGroves) {
      const d = Math.hypot(x - g.x, z - g.z);
      if (d < g.r && rng.chance(0.72)) return 'redwood';
    }
    const dLakeS = Math.hypot(x - LAKE.x, z - LAKE.z);
    if (dLakeS > LAKE.r + 3 && dLakeS < LAKE.r + 32 && rng.chance(0.42)) return 'acacia';
    if (z > 55 && x > 0 && rng.chance(0.45)) return 'acacia';
    if (desertFactor(x, z) > 0.45) return rng.chance(0.75) ? 'acacia' : 'maple';
    if (mountainFactor(x, z) > 0.45) { const mr = rng.next(); return mr < 0.6 ? 'pine' : mr < 0.85 ? 'birch' : 'maple'; }
    if (cd > 3.5 && cd < 15) {
      const r = rng.next();
      return r < 0.42 ? 'birch' : r < 0.66 ? 'maple' : r < 0.88 ? 'oak' : 'pine';
    }
    if (Math.hypot(x - oakHollow.x, z - oakHollow.z) < oakHollow.r && rng.chance(0.62)) return rng.chance(0.68) ? 'oak' : 'maple';
    if (Math.hypot(x - birchStand.x, z - birchStand.z) < birchStand.r && rng.chance(0.6)) return rng.chance(0.7) ? 'birch' : 'maple';
    const rad = Math.hypot(x, z);
    if (rad > 135) { const r = rng.next(); return r < 0.5 ? 'pine' : r < 0.72 ? 'redwood' : r < 0.9 ? 'oak' : 'maple'; }
    const r = rng.next();
    return r < 0.3 ? 'oak' : r < 0.58 ? 'maple' : r < 0.76 ? 'pine' : r < 0.92 ? 'birch' : 'redwood';
  }

  // Hand-placed framing trees for the spawn vista (still grown from seeds).
  const heroes = [
    { x: -26, z: 31, species: 'oak' }, { x: -5, z: 29, species: 'pine' },
    { x: -16, z: 16, species: 'maple' }, { x: 4, z: 14, species: 'birch' },
    { x: -33, z: 14, species: 'redwood' }, { x: 13, z: -8, species: 'oak' },
    { x: -38, z: 88, species: 'acacia' }, { x: -128, z: 78, species: 'acacia' },
  ];
  for (const h of heroes) placed.push(h);

  let attempts = 0;
  while (placed.length < Q.trees && attempts++ < Q.trees * 160) {
    let x, z;
    if (rng.chance(0.16)) {
      // Fill the named redwood groves so they read as groves, not pole scatter.
      const g = redwoodGroves[Math.floor(rng.next() * redwoodGroves.length) % redwoodGroves.length];
      x = g.x + rng.gaussian() * 26; z = g.z + rng.gaussian() * 26;
    } else if (rng.chance(0.62)) {
      // Concentrate the explorable core; the far forest thins into fog.
      x = rng.gaussian() * 58; z = 5 + rng.gaussian() * 58;
    } else {
      x = rng.float(-HALF + 14, HALF - 14);
      z = rng.float(-HALF + 14, HALF - 14);
    }
    if (!isPlantable(x, z, 5)) continue;
    if (terrainHeight(x, z) > 30 && rng.chance(0.72)) continue; // alpine thinning
    const species = pickSpecies(x, z);
    const minD = species === 'redwood' ? 8 : species === 'oak' ? 6 : species === 'pine' ? 4.5 : 3.8;
    if (placed.some((p) => Math.hypot(p.x - x, p.z - z) < minD)) continue;
    placed.push({ x, z, species });
  }

  const CHUNK = 42;
  for (let i = 0; i < placed.length; i++) {
    const p = placed[i];
    const gy = terrainHeight(p.x, p.z);
    // LOD by distance from spawn: far trees are simpler skeletons + sprays.
    const dSpawn = Math.hypot(p.x - SPAWN.x, p.z - SPAWN.z);
    const lod = dSpawn < 90 ? { s: 1, cap: undefined } : dSpawn < 165 ? { s: 0.7, cap: 3 } : { s: 0.45, cap: 2 };
    const tree = buildTree(p.species, 9000 + i * 131, { x: p.x, z: p.z }, gy, { leafScale: Q.leafScale * lod.s, depthCap: lod.cap });
    generatedTrees++;
    generatedTips += tree.tipCount;
    generatedLeaves += tree.foliage.attributes.position.count / 4;
    treeColliders.push({ x: p.x, z: p.z, r: tree.baseRadius * 1.25 + 0.4 });
    treePositions.push({ x: p.x, z: p.z, species: p.species });
    if (tree.height > 9) canopyCenters.push(tree.canopyCenter.clone());
    const key = `${Math.floor(p.x / CHUNK)}:${Math.floor(p.z / CHUNK)}`;
    if (!chunks.has(key)) chunks.set(key, { wood: new Map(), fol: new Map() });
    const ch = chunks.get(key);
    if (!ch.wood.has(p.species)) ch.wood.set(p.species, []);
    ch.wood.get(p.species).push(tree.wood);
    const kind = SPECIES[p.species].leafKind;
    if (!ch.fol.has(kind)) ch.fol.set(kind, []);
    ch.fol.get(kind).push(tree.foliage);
    if (i % 24 === 0) await onProgress(18 + (i / placed.length) * 44);
  }

  const forest = new THREE.Group();
  forest.name = 'forest';
  for (const [, ch] of chunks) {
    for (const [species, geos] of ch.wood) {
      const merged = geos.length === 1 ? geos[0] : mergeGeometries(geos, false);
      const mesh = new THREE.Mesh(merged, maps.bark[SPECIES[species].bark]);
      mesh.castShadow = true; mesh.receiveShadow = true;
      mesh.name = `wood-${species}`;
      forest.add(mesh);
      if (merged !== geos[0]) geos.forEach((g) => g.dispose());
    }
    for (const [kind, geos] of ch.fol) {
      const merged = geos.length === 1 ? geos[0] : mergeGeometries(geos, false);
      const mat = maps.foliage[kind];
      const mesh = new THREE.Mesh(merged, mat);
      mesh.castShadow = Q.leafShadows;
      mesh.receiveShadow = true;
      if (Q.leafShadows) {
        mesh.customDepthMaterial = new THREE.MeshDepthMaterial({
          depthPacking: THREE.RGBADepthPacking, map: mat.map, alphaTest: mat.alphaTest,
        });
      }
      mesh.name = `foliage-${kind}`;
      forest.add(mesh);
      if (merged !== geos[0]) geos.forEach((g) => g.dispose());
    }
  }
  return forest;
}

// --- canopy shade baked into terrain colours (fake GI grounding) -------------
function bakeCanopyAO(mesh, trees) {
  const pos = mesh.geometry.attributes.position;
  const col = mesh.geometry.attributes.color;
  const cell = 16, grid = new Map();
  for (const tr of trees) {
    const k = `${Math.floor(tr.x / cell)},${Math.floor(tr.z / cell)}`;
    if (!grid.has(k)) grid.set(k, []);
    grid.get(k).push(tr);
  }
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), z = pos.getZ(i);
    const cx = Math.floor(x / cell), cz = Math.floor(z / cell);
    let dark = 0;
    for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) {
      const list = grid.get(`${cx + a},${cz + b}`);
      if (!list) continue;
      for (const tr of list) {
        const d = Math.hypot(x - tr.x, z - tr.z);
        if (d < 15) dark += (1 - d / 15) * 0.11;
      }
    }
    const f = clamp(1 - dark, 0.5, 1);
    col.setXYZ(i, col.getX(i) * f, col.getY(i) * f, col.getZ(i) * f);
  }
  col.needsUpdate = true;
}

// --- distant hilltop settlement (Kampala-inspired skyline on the NE ridge) ---
function buildSettlement() {
  const group = new THREE.Group();
  group.name = 'hilltop-settlement';
  const rng = new RNG(31337);
  const spots = [];
  let guard = 6000;
  while (spots.length < 80 && guard-- > 0) {
    const az = rng.float(Math.PI * 2), rad = Math.pow(rng.next(), 0.6) * 44;
    const x = 155 + Math.cos(az) * rad, z = -145 + Math.sin(az) * rad;
    if (Math.abs(x) > HALF - 14 || Math.abs(z) > HALF - 14) continue;
    if (spots.some((s) => Math.hypot(s.x - x, s.z - z) < 9)) continue;
    spots.push({ x, z });
  }
  const dummy = new THREE.Object3D();
  const col = new THREE.Color();
  const boxGeo = new THREE.BoxGeometry(1, 1, 1);
  boxGeo.translate(0, 0.5, 0);
  const boxes = new THREE.InstancedMesh(boxGeo, new THREE.MeshStandardMaterial({ roughness: 0.92 }), spots.length);
  const roofGeo = new THREE.ConeGeometry(0.72, 1, 4);
  roofGeo.translate(0, 0.5, 0);
  const roofs = new THREE.InstancedMesh(roofGeo, new THREE.MeshStandardMaterial({ roughness: 0.9, flatShading: true }), spots.length);
  const winSpots = [];
  spots.forEach((s, i) => {
    const w = rng.float(4, 9), h = rng.float(3, 7), d = rng.float(4, 9), rot = rng.float(Math.PI * 2);
    const y = terrainHeight(s.x, s.z);
    dummy.position.set(s.x, y - 0.4, s.z);
    dummy.rotation.set(0, rot, 0);
    dummy.scale.set(w, h, d);
    dummy.updateMatrix();
    boxes.setMatrixAt(i, dummy.matrix);
    boxes.setColorAt(i, col.setHSL(rng.float(0.06, 0.13), rng.float(0.25, 0.5), rng.float(0.22, 0.42)));
    const rh = rng.float(1.4, 2.6);
    dummy.position.y = y - 0.4 + h;
    dummy.rotation.set(0, rot + Math.PI / 4, 0);
    dummy.scale.set(w * 0.85, rh, d * 0.85);
    dummy.updateMatrix();
    roofs.setMatrixAt(i, dummy.matrix);
    roofs.setColorAt(i, col.setHSL(rng.float(0.02, 0.07), rng.float(0.45, 0.7), rng.float(0.25, 0.4)));
    if (rng.chance(0.85)) {
      winSpots.push({
        x: s.x - Math.cos(rot) * (w / 2 + 0.08),
        y: y + rng.float(1, Math.max(1.2, h - 0.8)),
        z: s.z + Math.sin(rot) * (w / 2 + 0.08),
      });
    }
  });
  boxes.name = 'settlement-houses';
  roofs.name = 'settlement-roofs';
  group.add(boxes, roofs);
  const winGeo = new THREE.PlaneGeometry(0.7, 0.9);
  const windowMat = new THREE.MeshBasicMaterial({ color: 0xffc26e, transparent: true, opacity: 0 });
  const wins = new THREE.InstancedMesh(winGeo, windowMat, winSpots.length);
  winSpots.forEach((s, i) => {
    dummy.position.set(s.x, s.y, s.z);
    dummy.rotation.set(0, -Math.PI / 2, 0);
    dummy.scale.set(1, 1, 1);
    dummy.updateMatrix();
    wins.setMatrixAt(i, dummy.matrix);
  });
  wins.name = 'settlement-windows';
  group.add(wins);
  return { group, windowMat };
}

// --- rain (points falling through a camera-centred box) -------------------------
let rainMesh = null, rainMat = null, rainY = null;
function makeRain() {
  const N = 1600;
  const pos = new Float32Array(N * 3);
  rainY = new Float32Array(N);
  const rng = new RNG(99);
  for (let i = 0; i < N; i++) {
    pos[i * 3] = rng.float(-35, 35);
    pos[i * 3 + 2] = rng.float(-35, 35);
    rainY[i] = rng.float(0, 35);
    pos[i * 3 + 1] = rainY[i];
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  rainMat = new THREE.PointsMaterial({ color: 0xafc4d4, size: 0.11, transparent: true, opacity: 0, depthWrite: false });
  rainMesh = new THREE.Points(geo, rainMat);
  rainMesh.frustumCulled = false;
  rainMesh.visible = false;
  scene.add(rainMesh);
}

// --- assemble -----------------------------------------------------------------
const sky = buildSky();
scene.add(sky.mesh);
let waterMeshes = [], shafts, shaftMat, living = null, settleWindowMat = null, landmarks = null, cityFacadeMat = null;
let groundColliders = [];

async function init() {
  await progress(4, 'procedural materials (bark, leaves, ferns)');
  await progress(10, 'terrain heightfield + creek carve');
  const terrainMat = new THREE.MeshStandardMaterial({
    map: maps.groundBump, vertexColors: true, roughness: 0.97, metalness: 0,
    bumpMap: maps.groundBump, bumpScale: 0.7,
  });
  const terrainMesh = buildTerrain(terrainMat);
  scene.add(terrainMesh);

  await progress(16, 'growing species-specific trees (unique seeds)');
  const forest = await buildForest(progress);
  scene.add(forest);
  bakeCanopyAO(terrainMesh, treePositions);

  await progress(64, 'forest floor: ferns, grass, rocks, deadfall, litter');
  await nextFrame();
  const cover = buildGroundCover(maps, {
    grass: Q.grass, ferns: Q.ferns, plants: Q.plants, rocks: Q.rocks, logs: Q.logs, litter: Q.litter,
    papyrus: Q.papyrus, litterCards: Q.litterCards, twigs: Q.twigs,
  }, treePositions);
  scene.add(cover.group);
  groundColliders = cover.colliders;

  await progress(76, 'creek water + sky + light shafts');
  waterMeshes = [buildWater(), buildLakeWater()];
  for (const w of waterMeshes) scene.add(w);
  living = new LivingWorld(scene);
  landmarks = new Landmarks(scene);
  cityFacadeMat = landmarks.cityFacadeMat;
  settleWindowMat = landmarks.cityWindowMat;
  makeRain();

  const shaftSpots = [];
  const rng = new RNG(55);
  for (let i = 0; i < canopyCenters.length && shaftSpots.length < 26; i++) {
    const c = canopyCenters[Math.floor(rng.next() * canopyCenters.length)];
    shaftSpots.push({ pos: c.clone().add(new THREE.Vector3(0, rng.float(3, 9), 0)), len: rng.float(14, 26), w: rng.float(4, 9) });
  }
  const made = createLightShafts(shaftSpots);
  shafts = made.group; shaftMat = made.mat;
  scene.add(shafts);

  await progress(88, 'placing camera at the old-growth entrance');
  applyTimeOfDay(parseFloat(document.getElementById('timeOfDay').value));
  teleport('spawn', true);
  applyLocParam();
  await progress(100, 'ready');
  setTimeout(() => loadEl.classList.add('done'), 250);
  window.__HG_READY__ = true;
}

// --- sun / time of day ---------------------------------------------------------
const clockEl = document.getElementById('timeLabel');
// Weather states ease toward their targets, so skies change like weather does.
const WEATHERS = {
  clear:    { cover: 0.10, dark: 0.0,  fogMul: 1.0,  rain: 0 },
  broken:   { cover: 0.45, dark: 0.15, fogMul: 1.1,  rain: 0 },
  overcast: { cover: 0.80, dark: 0.38, fogMul: 1.25, rain: 0 },
  rain:     { cover: 0.95, dark: 0.55, fogMul: 1.7,  rain: 1 },
  mist:     { cover: 0.55, dark: 0.25, fogMul: 2.8,  rain: 0 },
};
let weatherTarget = WEATHERS.clear;
const weatherState = { cover: 0.12, dark: 0, fogMul: 1, rain: 0 };
let baseSunI = 3, baseHemiI = 0.8, baseFog = 0.0052, duskFactor = 0, hourNow = 10.5;

function sunDirectionFor(hour) {
  const t = (hour - 6) / 12;
  const elev = THREE.MathUtils.degToRad(Math.sin(t * Math.PI) * 58 - 4);
  const azX = lerp(0.85, -0.75, clamp(t, 0, 1)), azZ = lerp(0.5, -0.35, clamp(t, 0, 1));
  const horiz = Math.hypot(azX, azZ) || 1;
  return new THREE.Vector3(
    (azX / horiz) * Math.cos(elev),
    Math.sin(elev),
    (azZ / horiz) * Math.cos(elev)
  ).normalize();
}
function applyTimeOfDay(hour) {
  hourNow = hour;
  const dir = sunDirectionFor(hour);
  const isDay = dir.y > 0.02;
  const effDir = isDay ? dir : new THREE.Vector3(-dir.x, Math.abs(dir.y) * 0.7 + 0.3, -dir.z).normalize();
  sky.mat.uniforms.uSunDir.value.copy(effDir);
  if (isDay) {
    sun.color.setHSL(0.11, lerp(0.75, 0.25, clamp(dir.y * 1.6, 0, 1)), lerp(0.72, 0.88, clamp(dir.y * 1.4, 0, 1)));
    baseSunI = lerp(1.6, 3.4, clamp(dir.y * 1.8, 0, 1));
    baseHemiI = lerp(0.45, 0.95, clamp(dir.y * 1.6, 0, 1));
    scene.fog.color.setHSL(0.29, lerp(0.22, 0.12, dir.y), lerp(0.62, 0.72, dir.y));
    baseFog = lerp(0.009, 0.0052, clamp(dir.y * 1.7, 0, 1));
    sky.mat.uniforms.uHaze.value = lerp(0.9, 0.35, clamp(dir.y * 1.6, 0, 1));
    duskFactor = clamp(1 - dir.y * 2.4, 0, 1);
    sky.mat.uniforms.uDay.value = clamp(Math.pow(Math.max(dir.y, 0) * 2.2, 0.55), 0, 1);
  } else {
    sun.color.setHex(0x8fb0d8);
    baseSunI = 0.32; baseHemiI = 0.16;
    scene.fog.color.setHex(0x1c2b33);
    baseFog = 0.0055;
    sky.mat.uniforms.uHaze.value = 0.9;
    duskFactor = 1;
    sky.mat.uniforms.uDay.value = 0.06;
  }
  sun.intensity = baseSunI * (1 - weatherState.dark * 0.7);
  hemi.intensity = baseHemiI * (1 - weatherState.dark * 0.35);
  scene.fog.density = baseFog * weatherState.fogMul;
  sky.mat.uniforms.uCover.value = weatherState.cover;
  for (const w of waterMeshes) w.material.uniforms.uSunDir.value.copy(effDir);
  if (shafts) alignShafts(shafts, effDir);
  const hh = Math.floor(hour), mm = Math.floor((hour - hh) * 60);
  clockEl.textContent = `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;
  updateShadowTarget(true);
}

// --- player ---------------------------------------------------------------------
const player = {
  pos: new THREE.Vector3(SPAWN.x, terrainHeight(SPAWN.x, SPAWN.z), SPAWN.z),
  vy: 0, grounded: true, yaw: 0.8, pitch: -0.04,
};
const keys = new Set();
const touch = { move: new THREE.Vector2(), lookId: null, lastX: 0, lastY: 0, run: false, jump: false };

function lookAtPoint(target) {
  const eye = player.pos.clone().add(new THREE.Vector3(0, 1.68, 0));
  const d = target.clone().sub(eye).normalize();
  player.yaw = Math.atan2(-d.x, -d.z);
  player.pitch = clamp(Math.asin(clamp(d.y, -1, 1)), -1.2, 1.2);
}
function teleport(name, instantLook = false) {
  const gy = (x, z) => terrainHeight(x, z);
  const spots = {
    spawn: { p: [-15, 36], t: [creekX(-14), gy(creekX(-14), -14) + 13, -14] },
    creek: { p: [creekX(12) - 1.2, 12], t: [creekX(-22), gy(creekX(-22), -22) + 2.2, -22] },
    redwood: { p: [-60, -30], t: [-86, gy(-86, -56) + 20, -56] },
    oak: { p: [-66, 38], t: [-76, gy(-76, 24) + 9, 24] },
    birch: { p: [creekX(48) + 11, 48], t: [creekX(30), gy(creekX(30), 30) + 7, 30] },
    lake: { p: [-52, 92], t: [LAKE.x, LAKE.waterY + 3, LAKE.z] },
    kampala: { p: [95, -85], t: [CITY_C.x, gy(CITY_C.x, CITY_C.z) + 10, CITY_C.z] },
    waterfall: { p: [-108, -94], t: [-134, gy(-134, -120) + 9, -120] },
    cave: { p: [-114, -97], t: [-128, gy(-128, -113) + 2, -113] },
    desert: { p: [150, 150], t: [235, gy(235, 235) + 8, 235] },
    vista: { p: [96, -38], t: [-40, gy(-40, -10) + 6, -10] },
  };
  if (name === 'vista') {
    // Stand on the highest sampled ground NE of centre, looking back over the valley.
    let best = null, bestH = -1e9;
    for (let x = 55; x <= 135; x += 4) for (let z = -110; z <= -25; z += 4) {
      const h = gy(x, z);
      if (h > bestH) { bestH = h; best = [x, z]; }
    }
    spots.vista = { p: best, t: [creekX(0), gy(creekX(0), 0) + 5, 0] };
  }
  const s = spots[name] || spots.spawn;
  player.pos.set(s.p[0], gy(s.p[0], s.p[1]), s.p[1]);
  player.vy = 0;
  lookAtPoint(new THREE.Vector3(...s.t));
  if (name === 'vista') player.pitch = Math.min(player.pitch, 0.08);
  updateShadowTarget(true);
}
function applyLocParam() {
  const loc = params.get('loc');
  if (loc) teleport(loc, true);
  const clean = params.get('clean') === '1';
  if (clean) document.getElementById('hud').style.display = 'none';
  const t = params.get('t');
  if (t) {
    const hour = parseFloat(t);
    document.getElementById('timeOfDay').value = hour;
    applyTimeOfDay(hour);
  }
  const yaw = params.get('yaw'), pitch = params.get('pitch');
  if (yaw) player.yaw = parseFloat(yaw);
  if (pitch) player.pitch = parseFloat(pitch);
  const px = params.get('x'), pz = params.get('z');
  if (px && pz) {
    player.pos.x = parseFloat(px); player.pos.z = parseFloat(pz);
    player.pos.y = terrainHeight(player.pos.x, player.pos.z);
  }
}

canvas.addEventListener('click', () => {
  if (!isCoarse && document.pointerLockElement !== canvas) canvas.requestPointerLock();
});
document.addEventListener('pointerlockchange', () => {
  document.body.classList.toggle('locked', document.pointerLockElement === canvas);
});
document.addEventListener('mousemove', (e) => {
  if (document.pointerLockElement !== canvas) return;
  player.yaw -= e.movementX * 0.0023;
  player.pitch = clamp(player.pitch - e.movementY * 0.0023, -1.45, 1.45);
});
addEventListener('keydown', (e) => { keys.add(e.code); if (e.code === 'Space') e.preventDefault(); });
addEventListener('keyup', (e) => keys.delete(e.code));

// touch: left stick + right-side look drag
if (isCoarse) document.body.classList.add('touch');
{
  const stick = document.getElementById('stick');
  const knob = document.getElementById('knob');
  let stickId = null;
  const setKnob = (dx, dy) => { knob.style.transform = `translate(${dx}px,${dy}px)`; };
  stick.addEventListener('pointerdown', (e) => { stickId = e.pointerId; stick.setPointerCapture(e.pointerId); });
  stick.addEventListener('pointermove', (e) => {
    if (e.pointerId !== stickId) return;
    const r = stick.getBoundingClientRect();
    let dx = (e.clientX - (r.left + r.width / 2)) / (r.width / 2);
    let dy = (e.clientY - (r.top + r.height / 2)) / (r.height / 2);
    const m = Math.hypot(dx, dy); if (m > 1) { dx /= m; dy /= m; }
    touch.move.set(dx, dy);
    setKnob(dx * 34, dy * 34);
  });
  const endStick = (e) => { if (e.pointerId === stickId) { stickId = null; touch.move.set(0, 0); setKnob(0, 0); } };
  stick.addEventListener('pointerup', endStick);
  stick.addEventListener('pointercancel', endStick);
  canvas.addEventListener('pointerdown', (e) => {
    if (e.pointerType === 'touch') { touch.lookId = e.pointerId; touch.lastX = e.clientX; touch.lastY = e.clientY; }
  });
  canvas.addEventListener('pointermove', (e) => {
    if (e.pointerId !== touch.lookId) return;
    player.yaw -= (e.clientX - touch.lastX) * 0.0045;
    player.pitch = clamp(player.pitch - (e.clientY - touch.lastY) * 0.0045, -1.45, 1.45);
    touch.lastX = e.clientX; touch.lastY = e.clientY;
  });
  const endLook = (e) => { if (e.pointerId === touch.lookId) touch.lookId = null; };
  canvas.addEventListener('pointerup', endLook);
  canvas.addEventListener('pointercancel', endLook);
  const jr = document.getElementById('jumpBtn'), rr = document.getElementById('runBtn');
  jr.addEventListener('pointerdown', () => (touch.jump = true));
  jr.addEventListener('pointerup', () => (touch.jump = false));
  rr.addEventListener('pointerdown', () => (touch.run = true));
  rr.addEventListener('pointerup', () => (touch.run = false));
}

function collide() {
  const all = treeColliders.concat(groundColliders);
  for (const c of all) {
    const dx = player.pos.x - c.x, dz = player.pos.z - c.z;
    const d2 = dx * dx + dz * dz, rr = c.r + 0.35;
    if (d2 > 0.0001 && d2 < rr * rr) {
      const d = Math.sqrt(d2);
      player.pos.x = c.x + (dx / d) * rr;
      player.pos.z = c.z + (dz / d) * rr;
    }
  }
  player.pos.x = clamp(player.pos.x, -HALF + 8, HALF - 8);
  player.pos.z = clamp(player.pos.z, -HALF + 8, HALF - 8);
}

let bobPhase = 0, lastShadowX = 1e9, lastShadowZ = 1e9;
function updateShadowTarget(force = false) {
  const snap = 4;
  const sx = Math.round(player.pos.x / snap) * snap;
  const sz = Math.round(player.pos.z / snap) * snap;
  if (!force && Math.hypot(sx - lastShadowX, sz - lastShadowZ) < 1) return;
  lastShadowX = sx; lastShadowZ = sz;
  const dir = sky.mat.uniforms.uSunDir.value;
  const span = Q.shadowSpan;
  const cam = sun.shadow.camera;
  cam.left = -span; cam.right = span; cam.top = span; cam.bottom = -span;
  cam.updateProjectionMatrix();
  sun.position.set(sx + dir.x * 160, Math.max(sx, 0) * 0 + dir.y * 160 + 40, sz + dir.z * 160);
  sun.position.set(sx + dir.x * 160, dir.y * 160 + Math.max(terrainHeight(sx, sz), 0), sz + dir.z * 160);
  sun.target.position.set(sx, terrainHeight(sx, sz), sz);
  sun.target.updateMatrixWorld();
}

const statsEl = document.getElementById('stats');
let fpsAcc = 0, fpsN = 0, fps = 0, statTimer = 0;
function updatePlayer(dt, t) {
  const run = keys.has('ShiftLeft') || keys.has('ShiftRight') || touch.run;
  let speed = run ? 10.5 : 4.6;
  const cd = creekDist(player.pos.x, player.pos.z);
  if (cd < 3.4) speed *= 0.62; // wading the creek

  const fwd = new THREE.Vector3(-Math.sin(player.yaw), 0, -Math.cos(player.yaw));
  const right = new THREE.Vector3(-fwd.z, 0, fwd.x);
  const wish = new THREE.Vector3();
  if (keys.has('KeyW')) wish.add(fwd);
  if (keys.has('KeyS')) wish.sub(fwd);
  if (keys.has('KeyD')) wish.add(right);
  if (keys.has('KeyA')) wish.sub(right);
  if (touch.move.lengthSq() > 0.01) {
    wish.addScaledVector(fwd, -touch.move.y).addScaledVector(right, touch.move.x);
  }
  if (wish.lengthSq() > 1) wish.normalize();
  const moving = wish.lengthSq() > 0.01;
  player.pos.addScaledVector(wish, speed * dt);
  collide();

  const ground = terrainHeight(player.pos.x, player.pos.z);
  const jump = keys.has('Space') || touch.jump;
  if (jump && player.grounded) { player.vy = 4.4; player.grounded = false; }
  if (!player.grounded || player.pos.y > ground + 0.02) {
    player.vy -= 11.5 * dt;
    player.pos.y += player.vy * dt;
    if (player.pos.y <= ground) { player.pos.y = ground; player.vy = 0; player.grounded = true; }
  } else {
    player.pos.y = lerp(player.pos.y, ground, Math.min(1, dt * 14));
    player.grounded = true;
  }
  if (moving && player.grounded) bobPhase += dt * speed * 1.35;
  const bob = moving && player.grounded ? Math.sin(bobPhase) * 0.035 : 0;
  camera.position.set(player.pos.x, player.pos.y + 1.68 + bob, player.pos.z);
  camera.rotation.set(player.pitch, player.yaw, moving ? Math.sin(bobPhase * 0.5) * 0.004 : 0);
  updateShadowTarget(false);
  return moving;
}

// --- UI wiring -------------------------------------------------------------------
document.getElementById('quality').value = qualityKey;
document.getElementById('quality').addEventListener('change', (e) => {
  const u = new URL(location.href);
  u.searchParams.set('quality', e.target.value);
  location.href = u.toString();
});
document.getElementById('timeOfDay').addEventListener('input', (e) => applyTimeOfDay(parseFloat(e.target.value)));
const timeSlider = document.getElementById('timeOfDay');
const cycleEl = document.getElementById('cycle');
const weatherEl = document.getElementById('weather');
if (weatherEl) weatherEl.addEventListener('change', (e) => { weatherTarget = WEATHERS[e.target.value] || WEATHERS.clear; });
const windEl = document.getElementById('wind');
windEl.addEventListener('input', (e) => document.getElementById('windLabel').textContent = parseFloat(e.target.value).toFixed(2));
document.getElementById('shadows').addEventListener('change', (e) => (sun.castShadow = e.target.checked));
document.getElementById('shafts').addEventListener('change', (e) => { if (shafts) shafts.visible = e.target.checked; });
document.querySelectorAll('[data-loc]').forEach((b) => b.addEventListener('click', () => teleport(b.dataset.loc)));
document.getElementById('helpBtn').addEventListener('click', () => document.getElementById('help').classList.remove('hidden'));
document.getElementById('closeHelp').addEventListener('click', () => document.getElementById('help').classList.add('hidden'));
document.getElementById('captureBtn').addEventListener('click', () => {
  renderer.render(scene, camera);
  canvas.toBlob((blob) => {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `hollow-giants-${qualityKey}-${Date.now()}.png`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  });
});

addEventListener('resize', () => {
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(innerWidth, innerHeight);
});

// --- run ---------------------------------------------------------------------------
const clock = new THREE.Clock();
function animate() {
  requestAnimationFrame(animate);
  const dt = Math.min(clock.getDelta(), 0.05);
  const t = clock.elapsedTime;
  // living day cycle (T held = fast-forward, like a timelapse)
  if (cycleEl && cycleEl.checked) {
    hourNow = (hourNow + dt * 0.02 * (keys.has('KeyT') ? 40 : 1)) % 24;
    timeSlider.value = hourNow;
    applyTimeOfDay(hourNow);
  }
  // weather eases toward its target; visuals follow the eased state
  for (const k of ['cover', 'dark', 'fogMul', 'rain']) {
    weatherState[k] += (weatherTarget[k] - weatherState[k]) * Math.min(1, dt / 6);
  }
  sun.intensity = baseSunI * (1 - weatherState.dark * 0.7);
  hemi.intensity = baseHemiI * (1 - weatherState.dark * 0.35);
  scene.fog.density = baseFog * weatherState.fogMul;
  sky.mat.uniforms.uCover.value = weatherState.cover;
  if (settleWindowMat) settleWindowMat.opacity = duskFactor * 0.95;
  if (cityFacadeMat) cityFacadeMat.emissiveIntensity = duskFactor * 1.15;
  if (landmarks) landmarks.update(dt, t);
  // wind gusts breathe through the canopy
  const gust = clamp(0.8 + 0.45 * Math.sin(t * 0.13) + 0.25 * Math.sin(t * 0.041 + 2), 0.25, 1.6);
  const wind = parseFloat(windEl.value) * gust;
  sky.mat.uniforms.uTime.value = t;
  for (const w of waterMeshes) {
    w.material.uniforms.uTime.value = t;
    w.material.uniforms.uCam.value.copy(camera.position);
  }
  if (shaftMat) shaftMat.uniforms.uTime.value = t;
  updateWindMaterials(windMats, t, wind);
  updateWindMaterials(maps.windMats, t, wind);
  // rain
  if (rainMesh) {
    const raining = weatherState.rain > 0.04;
    rainMesh.visible = raining;
    if (raining) {
      rainMat.opacity = weatherState.rain * 0.65;
      rainMesh.position.set(Math.round(camera.position.x / 2) * 2, 0, Math.round(camera.position.z / 2) * 2);
      const a = rainMesh.geometry.attributes.position;
      for (let i = 0; i < rainY.length; i++) {
        rainY[i] -= dt * 21;
        if (rainY[i] < 0) rainY[i] = 35;
        a.setY(i, rainY[i] + Math.max(0, camera.position.y - 6));
      }
      a.needsUpdate = true;
    }
  }
  if (living) living.update(dt, t, player.pos, duskFactor);
  updatePlayer(dt, t);
  renderer.render(scene, camera);

  fpsAcc += dt; fpsN++; 
  if (fpsAcc >= 0.5) { fps = Math.round(fpsN / fpsAcc); fpsAcc = 0; fpsN = 0; }
  statTimer += dt;
  if (statTimer > 0.6) {
    statTimer = 0;
    const info = renderer.info.render;
    statsEl.textContent =
      `${Q.label} · ${fps} fps\n` +
      `calls ${info.calls} · tris ${(info.triangles / 1000).toFixed(0)}k\n` +
      `trees ${generatedTrees} · tips ${generatedTips.toLocaleString()}\n` +
      `leaf cards ~${generatedLeaves.toLocaleString()}\n` +
      `pos ${player.pos.x.toFixed(0)}, ${player.pos.y.toFixed(1)}, ${player.pos.z.toFixed(0)}`;
    window.__HG_STATS__ = { fps, calls: info.calls, triangles: info.triangles, trees: generatedTrees };
  }
}
window.__HG__ = {
  teleport, player, camera, renderer, scene, applyTimeOfDay, terrainHeight, weatherState,
  setWeather: (n) => { weatherTarget = WEATHERS[n] || WEATHERS.clear; if (weatherEl) weatherEl.value = n; },
};
init().catch((e) => {
  console.error(e);
  loadStep.textContent = 'error: ' + e.message;
});
animate();
