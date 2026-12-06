import * as THREE from 'three';
import { RNG, fbm2, ridged2, simplex2, clamp, lerp, smoothstep } from './utils.js';

// World is 420x420 m. Terrain height is an analytic function so plants,
// water, collision and camera all share exactly the same ground.
export const WORLD = 640;
export const HALF = WORLD / 2;
// Lake basin in the south-west (papyrus shore, acacia woodland beyond).
export const LAKE = { x: -95, z: 105, r: 36, waterY: -2.0 };
// Urban district on the north-east ridge + cave corridor in the NW mountains.
export const CITY_C = { x: 185, z: -175 };
export const CAVE = { x: -118, z: -102, dx: -0.64, dz: -0.77, len: 28, floorY: -0.5 };
// Viewpoint clearings kept free of random trees so presets always frame cleanly.
export const VIEW_CLEARINGS = [
  { x: -52, z: 92, r: 8 }, { x: 95, z: -85, r: 8 }, { x: -15, z: 36, r: 6 },
  { x: -104, z: -88, r: 7 }, { x: -108, z: -94, r: 7 }, { x: -114, z: -97, r: 5 }, { x: 150, z: 150, r: 6 },
];
export function desertFactor(x, z) {
  return smoothstep(20, 150, (x + z) / 2) * smoothstep(340, 190, Math.hypot(x, z));
}
export function mountainFactor(x, z) {
  return smoothstep(70, 230, (-x - z) / 2);
}
export function caveInfo(x, z) {
  const t = clamp(((x - CAVE.x) * CAVE.dx + (z - CAVE.z) * CAVE.dz) / CAVE.len, 0, 1);
  const px = CAVE.x + CAVE.dx * t * CAVE.len, pz = CAVE.z + CAVE.dz * t * CAVE.len;
  return { t, dist: Math.hypot(x - px, z - pz) };
}

// Winding creek centreline (x as a function of z), carved into the heightfield.
export function creekX(z) {
  return 26 * Math.sin(z * 0.014) + 14 * Math.sin(z * 0.037 + 1.7) + 5 * Math.sin(z * 0.11);
}
export function creekDist(x, z) { return Math.abs(x - creekX(z)); }

export function rawHeight(x, z) {
  const hills = fbm2(x * 0.006, z * 0.006, 5) * 16;
  const detail = fbm2(x * 0.045 + 40, z * 0.045 + 40, 4) * 1.15;
  const ridge = Math.pow(ridged2(x * 0.004 + 9, z * 0.004 - 3, 4), 2) * 22;
  // gentle bowl so the playable forest reads as a valley with rising edges
  const r = Math.hypot(x, z);
  const bowl = smoothstep(90, 215, r) * 13;
  const mtn = mountainFactor(x, z);
  const desert = desertFactor(x, z);
  let h = hills + detail + ridge * smoothstep(120, 210, r) + bowl - 4
    + mtn * (Math.pow(ridged2(x * 0.008 - 4, z * 0.008 + 7, 4), 2) * 34 + 10)
    + desert * (Math.sin(x * 0.021 + z * 0.013) * 1.8 + fbm2(x * 0.02 + 31, z * 0.02 - 8, 3) * 3.4);
  // flatten a clearing at the spawn (south-west entrance)
  const dSpawn = Math.hypot(x - SPAWN.x, z - SPAWN.z);
  h = lerp(h, 0.4 + detail * 0.45, smoothstep(17, 5, dSpawn) * 0.62);
  // carve the creek channel (steep banks so the water strip stays visible)
  const cd = creekDist(x, z);
  const waterY = waterLevelAt(z);
  const carve = smoothstep(6.8, 1.8, cd);
  h = lerp(h, waterY - 0.55 - smoothstep(3.5, 0.5, cd) * 0.55, carve * 0.96);
  // raise banks slightly
  h += Math.exp(-Math.pow(cd - 5.5, 2) / 4) * 0.35;
  // lake basin in the south-west
  const dLake = Math.hypot(x - LAKE.x, z - LAKE.z);
  h = lerp(h, LAKE.waterY - 1.6, smoothstep(LAKE.r + 16, LAKE.r - 18, dLake));
  // terraced bench for the waterfall amphitheatre (NW flank), faded near the cave mouth
  const wfD = Math.hypot(x + 132, z + 118);
  const wfAlong = (x + 132) * 0.707 + (z + 118) * 0.707; // + toward valley (SE)
  const dCaveE = Math.hypot(x - CAVE.x, z - CAVE.z);
  h = lerp(h, 1.5 - wfAlong * 0.5, smoothstep(34, 14, wfD) * smoothstep(5, 13, dCaveE) * 0.92);
  // cave corridor cut into the mountain flank (applied last so it wins over the bench)
  const ci = caveInfo(x, z);
  const caveMask = smoothstep(4.6, 2.0, ci.dist);
  h = lerp(h, CAVE.floorY + ci.t * 4.0, caveMask * 0.96);
  return h;
}
export const SPAWN = { x: -18, z: 44 };
export function waterLevelAt(z) {
  // creek falls gently downstream (northwards, -z)
  return -1.15 - z * 0.004 + 0.35 * Math.sin(z * 0.02);
}
export function terrainHeight(x, z) { return rawHeight(x, z); }

export function terrainNormal(x, z, eps = 0.9) {
  const hx = terrainHeight(x + eps, z) - terrainHeight(x - eps, z);
  const hz = terrainHeight(x, z + eps) - terrainHeight(x, z - eps);
  const n = new THREE.Vector3(-hx / (2 * eps), 1, -hz / (2 * eps));
  return n.normalize();
}

export function buildTerrain(material) {
  const seg = 240;
  const geo = new THREE.PlaneGeometry(WORLD, WORLD, seg, seg);
  geo.rotateX(-Math.PI / 2);
  const pos = geo.attributes.position;
  const colors = new Float32Array(pos.count * 3);
  const cSoil = new THREE.Color(0x4a3826);
  const cLeaf = new THREE.Color(0x6b4a26);
  const cMoss = new THREE.Color(0x46662e);
  const cGrass = new THREE.Color(0x5c7a34);
  const cWet = new THREE.Color(0x2e2418);
  const cRock = new THREE.Color(0x6f6a60);
  const cSand = new THREE.Color(0xb08a5a);
  const cSnow = new THREE.Color(0xe8edf0);
  const tmp = new THREE.Color();
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), z = pos.getZ(i);
    const h = terrainHeight(x, z);
    pos.setY(i, h + simplex2(x * 1.35, z * 1.35) * 0.055 + simplex2(x * 4.2 + 9, z * 4.2) * 0.02);
    const n = terrainNormal(x, z);
    const slope = 1 - n.y; // 0 flat
    const moist = 0.5 + 0.5 * fbm2(x * 0.012 + 80, z * 0.012 - 30, 4);
    const grain = simplex2(x * 0.35, z * 0.35) * 0.5 + 0.5;
    const litter = simplex2(x * 0.06 - 50, z * 0.06 + 20) > 0.15;
    tmp.copy(cSoil).lerp(cMoss, clamp(moist * 1.25 - 0.18, 0, 1));
    tmp.lerp(cGrass, smoothstep(0.55, 0.85, moist) * (1 - smoothstep(0.12, 0.3, slope)));
    if (litter) tmp.lerp(cLeaf, 0.55 * grain);
    tmp.lerp(cRock, smoothstep(0.10, 0.30, slope) * 0.7);
    tmp.lerp(cSand, desertFactor(x, z) * 0.85);
    tmp.lerp(cSnow, smoothstep(30, 46, h) * mountainFactor(x, z) * 0.8);
    const cd = creekDist(x, z);
    tmp.lerp(cWet, smoothstep(7, 2.5, cd) * 0.8);
    tmp.lerp(cSand, smoothstep(3.6, 1.4, cd) * 0.45); // pale gravel bed under the water
    tmp.lerp(cWet, smoothstep(LAKE.r + 4, LAKE.r - 10, Math.hypot(x - LAKE.x, z - LAKE.z)) * 0.75);
    const dLakeC = Math.hypot(x - LAKE.x, z - LAKE.z);
    tmp.lerp(cGrass, smoothstep(LAKE.r + 16, LAKE.r + 2, dLakeC) * smoothstep(LAKE.r - 16, LAKE.r - 2, dLakeC) * 0.55);
    tmp.offsetHSL(0, 0, (grain - 0.5) * 0.13);
    colors[i * 3] = tmp.r; colors[i * 3 + 1] = tmp.g; colors[i * 3 + 2] = tmp.b;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geo.computeVertexNormals();
  const mesh = new THREE.Mesh(geo, material);
  mesh.name = 'terrain';
  mesh.receiveShadow = true;
  return mesh;
}

// Trees avoid the creek, the lake and the spawn clearing.
export function isPlantable(x, z, margin = 6) {
  if (Math.abs(x) > HALF - 12 || Math.abs(z) > HALF - 12) return false;
  if (creekDist(x, z) < margin + 2.2) return false;
  if (Math.hypot(x - LAKE.x, z - LAKE.z) < LAKE.r + 3) return false;
  if (Math.hypot(x - CITY_C.x, z - CITY_C.z) < 58) return false;
  if (caveInfo(x, z).dist < 5.5) return false;
  if (Math.hypot(x - SPAWN.x, z - SPAWN.z) < 13) return false;
  for (const v of VIEW_CLEARINGS) {
    if (Math.hypot(x - v.x, z - v.z) < v.r) return false;
  }
  return true;
}

// --- Water (shared creek + lake material) ------------------------------------
export function makeWaterMaterial() {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    uniforms: {
      uTime: { value: 0 },
      uSunDir: { value: new THREE.Vector3(0.4, 0.8, 0.3) },
      uCam: { value: new THREE.Vector3() },
      uSky: { value: new THREE.Color(0x8fb4c4) },
      uDeep: { value: new THREE.Color(0x17351f) },
    },
    vertexShader: `
      varying vec3 vW; varying vec2 vUv; varying vec3 vN;
      void main(){ vUv=uv; vec4 w=modelMatrix*vec4(position,1.0); vW=w.xyz; vN=normalize(mat3(modelMatrix)*normal);
        gl_Position=projectionMatrix*viewMatrix*w; }`,
    fragmentShader: `
      uniform float uTime; uniform vec3 uSunDir,uCam,uSky,uDeep;
      varying vec3 vW; varying vec2 vUv; varying vec3 vN;
      float hash(vec2 p){ return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453); }
      float noise(vec2 p){ vec2 i=floor(p),f=fract(p); f=f*f*(3.-2.*f);
        return mix(mix(hash(i),hash(i+vec2(1,0)),f.x),mix(hash(i+vec2(0,1)),hash(i+vec2(1,1)),f.x),f.y); }
      void main(){
        vec2 p=vW.xz*0.55;
        float n1=noise(p+vec2(uTime*0.35,uTime*0.55));
        float n2=noise(p*2.3-vec2(uTime*0.22,uTime*0.4));
        float n3=noise(p*5.0+vec2(uTime*0.8,0.0));
        vec3 N=normalize(vN+vec3((n1-0.5)*0.55+(n3-0.5)*0.25,0.0,(n2-0.5)*0.55+(n3-0.5)*0.2));
        vec3 V=normalize(uCam-vW);
        float fres=pow(1.0-max(dot(N,V),0.0),3.0);
        vec3 col=mix(uDeep,uSky,0.32+fres*0.55);
        vec3 R=reflect(-V,N);
        float spec=pow(max(dot(R,normalize(uSunDir)),0.0),140.0)*1.6;
        float sparkle=smoothstep(0.82,1.0,n3)*spec;
        col+=vec3(1.0,0.95,0.8)*(spec+sparkle);
        float foam=smoothstep(0.78,0.92,noise(p*7.0+vec2(0.0,uTime*1.4)))*0.25;
        col=mix(col,vec3(0.85,0.92,0.88),foam);
        float alpha=0.78+fres*0.2;
        gl_FragColor=vec4(col,alpha);
      }`,
  });
}

// --- Creek water ribbon -----------------------------------------------------
export function buildWater() {
  const pts = [];
  const width = 9.2;
  for (let z = -HALF + 4; z <= HALF - 4; z += 3.2) {
    const cx = creekX(z);
    const y = waterLevelAt(z) + 0.02;
    pts.push(new THREE.Vector3(cx - width / 2, y, z));
    pts.push(new THREE.Vector3(cx + width / 2, y, z));
  }
  const posArr = new Float32Array(pts.length * 3);
  const uvArr = new Float32Array(pts.length * 2);
  const idx = [];
  pts.forEach((p, i) => {
    posArr.set([p.x, p.y, p.z], i * 3);
    uvArr.set([i % 2, Math.floor(i / 2) * 0.35], i * 2);
  });
  for (let r = 0; r + 2 < pts.length; r += 2) {
    const a = r, b = r + 1, c = r + 2, d = r + 3;
    idx.push(a, b, c, b, d, c);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(posArr, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uvArr, 2));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  const mesh = new THREE.Mesh(geo, makeWaterMaterial());
  mesh.name = 'creek';
  mesh.renderOrder = 2;
  return mesh;
}

// --- Lake disc ----------------------------------------------------------------
export function buildLakeWater() {
  const geo = new THREE.CircleGeometry(LAKE.r + 3, 56);
  geo.rotateX(-Math.PI / 2);
  const mesh = new THREE.Mesh(geo, makeWaterMaterial());
  mesh.name = 'lake';
  mesh.position.set(LAKE.x, LAKE.waterY, LAKE.z);
  mesh.renderOrder = 2;
  return mesh;
}
