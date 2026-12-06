import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { RNG, fbm2, clamp } from './utils.js';
import { terrainHeight, terrainNormal, creekDist, isPlantable, HALF, LAKE } from './terrain.js';

const dummy = new THREE.Object3D();
const tmpC = new THREE.Color();

function windify(material, strength = 0.12, heightKey = 'uv') {
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = { value: 0 };
    shader.uniforms.uWind = { value: strength };
    material.userData.shader = shader;
    shader.vertexShader = 'uniform float uTime; uniform float uWind;\n' + shader.vertexShader.replace(
      '#include <begin_vertex>',
      `#include <begin_vertex>
       float swayPhase = position.x * 0.7 + position.z * 0.9;
       #ifdef USE_INSTANCING
         swayPhase += instanceMatrix[3][0] * 0.7 + instanceMatrix[3][2] * 0.9;
       #endif
       float swayW = ${heightKey === 'aSway' ? 'aSway' : 'uv.y'};
       float swayAmt = sin(uTime * 1.7 + swayPhase) * 0.6 + sin(uTime * 3.1 + swayPhase * 1.7) * 0.4;
       transformed.xyz += vec3(swayAmt * uWind * swayW, swayAmt * uWind * 0.25 * swayW, swayAmt * uWind * 0.7 * swayW);`
    );
  };
  return material;
}
export function updateWindMaterials(mats, t, wind) {
  for (const m of mats) {
    if (m.userData.shader) {
      m.userData.shader.uniforms.uTime.value = t;
      m.userData.shader.uniforms.uWind.value = m.userData.baseWind * wind;
    }
  }
}
function regWind(m, s) { m.userData.baseWind = s; return windify(m, s, m.userData.windKey || 'uv'); }

// Crossed alpha planes sharing a bottom edge (ferns / small plants).
function crossedPlanes(w, h, n = 3, heightFrac = 1) {
  const parts = [];
  for (let i = 0; i < n; i++) {
    const p = new THREE.PlaneGeometry(w, h, 1, 2);
    p.translate(0, h / 2, 0);
    // bend top outward a little
    const pa = p.attributes.position;
    for (let v = 0; v < pa.count; v++) {
      const y = pa.getY(v);
      pa.setZ(v, Math.pow(y / h, 2) * 0.18);
    }
    p.computeVertexNormals();
    p.rotateY((i / n) * Math.PI);
    parts.push(p);
  }
  const g = mergeGeometries(parts);
  parts.forEach((p) => p.dispose());
  return g;
}

function grassTuftGeometry(rng) {
  const pos = [], nor = [], uv = [], col = [], idx = [];
  let base = 0;
  const blades = 4;
  for (let b = 0; b < blades; b++) {
    const az = rng.float(Math.PI * 2), lean = rng.float(0.12, 0.4), hgt = rng.float(0.35, 0.6);
    const dx = Math.cos(az), dz = Math.sin(az);
    const px = -dz, pz = dx;
    const wid = rng.float(0.022, 0.038);
    const bx = rng.float(-0.09, 0.09), bz = rng.float(-0.09, 0.09);
    const shade = rng.float(0.75, 1.15);
    const rows = 2;
    for (let r = 0; r <= rows; r++) {
      const t = r / rows;
      const wdt = wid * (1 - t * 0.85);
      const cx = bx + dx * lean * t * t * hgt, cz = bz + dz * lean * t * t * hgt, cy = hgt * t;
      for (const s of [-1, 1]) {
        pos.push(cx + px * wdt * s, cy, cz + pz * wdt * s);
        nor.push(px * s, 0.6, pz * s);
        uv.push(s * 0.5 + 0.5, t);
        col.push(0.9 * shade, 1.0 * shade, 0.85 * shade);
      }
    }
    for (let r = 0; r < rows; r++) {
      const a = base + r * 2;
      idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
    }
    base += (rows + 1) * 2;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setIndex(idx);
  return g;
}

function rockGeometry(seed) {
  const rng = new RNG(seed);
  let g = new THREE.IcosahedronGeometry(1, 2);
  const pa = g.attributes.position;
  const v = new THREE.Vector3();
  const cache = new Map();
  for (let i = 0; i < pa.count; i++) {
    v.fromBufferAttribute(pa, i);
    const key = `${v.x.toFixed(3)},${v.y.toFixed(3)},${v.z.toFixed(3)}`;
    if (!cache.has(key)) {
      const n = fbm2(v.x * 1.6 + seed, v.y * 1.6 + v.z, 3);
      const s = 0.72 + (n * 0.5 + 0.5) * 0.55;
      cache.set(key, s);
    }
    const s = cache.get(key);
    pa.setXYZ(i, v.x * s * rng.float(0.96, 1.04), v.y * s * 0.78, v.z * s);
  }
  g.computeVertexNormals();
  return g;
}

export function buildGroundCover(mats, counts, treePos = []) {
  const group = new THREE.Group();
  group.name = 'groundcover';
  const colliders = []; // {x,z,r}
  const rng = new RNG(4242);

  function scatter(n, accept) {
    const out = [];
    let guard = n * 30;
    while (out.length < n && guard-- > 0) {
      const x = rng.float(-HALF + 14, HALF - 14), z = rng.float(-HALF + 14, HALF - 14);
      if (accept(x, z, out.length)) out.push([x, z]);
    }
    return out;
  }

  // --- Ferns ---------------------------------------------------------------
  {
    const geo = crossedPlanes(1.5, 0.95, 3);
    const mat = regWind(new THREE.MeshStandardMaterial({
      map: mats.fernTex, alphaTest: 0.32, side: THREE.DoubleSide,
      color: 0xffffff, roughness: 0.95, metalness: 0,
    }), 0.05);
    mats.windMats.push(mat);
    const spots = [];
    // Most ferns hug tree bases (damp shade), the rest scatter by moisture.
    let guard = counts.ferns * 20;
    while (spots.length < Math.floor(counts.ferns * 0.65) && treePos.length && guard-- > 0) {
      const t = treePos[Math.floor(rng.next() * treePos.length) % treePos.length];
      const az = rng.float(Math.PI * 2), d = rng.float(1.6, 4.4);
      const x = t.x + Math.cos(az) * d, z = t.z + Math.sin(az) * d;
      if (Math.abs(x) > HALF - 10 || Math.abs(z) > HALF - 10) continue;
      if (creekDist(x, z) < 3.2) continue;
      spots.push([x, z]);
    }
    for (const s of scatter(counts.ferns - spots.length, (x, z) => {
      if (!isPlantable(x, z, 1)) return false;
      const moist = 0.5 + 0.5 * fbm2(x * 0.012 + 80, z * 0.012 - 30, 3);
      return rng.chance(moist * 1.15);
    })) spots.push(s);
    const im = new THREE.InstancedMesh(geo, mat, spots.length);
    spots.forEach(([x, z], i) => {
      const y = terrainHeight(x, z);
      dummy.position.set(x, y - 0.04, z);
      dummy.rotation.set(0, rng.float(Math.PI * 2), 0);
      const s = rng.float(1.0, 1.9);
      dummy.scale.set(s, s * rng.float(0.8, 1.15), s);
      dummy.updateMatrix();
      im.setMatrixAt(i, dummy.matrix);
      tmpC.setHSL(rng.float(0.24, 0.3), rng.float(0.35, 0.55), rng.float(0.36, 0.52));
      im.setColorAt(i, tmpC);
    });
    im.castShadow = false; im.receiveShadow = true;
    im.name = 'ferns';
    group.add(im);
  }

  // --- Grass tufts -----------------------------------------------------------
  {
    const geo = grassTuftGeometry(new RNG(77));
    const mat = regWind(new THREE.MeshStandardMaterial({
      vertexColors: true, side: THREE.DoubleSide, roughness: 0.95, metalness: 0,
    }), 0.16);
    mats.windMats.push(mat);
    const spots = [];
    {
      let guard = counts.grass * 24;
      while (spots.length < counts.grass && guard-- > 0) {
        let x, z;
        if (rng.chance(0.55)) { x = rng.gaussian() * 62; z = 5 + rng.gaussian() * 62; }
        else { x = rng.float(-HALF + 14, HALF - 14); z = rng.float(-HALF + 14, HALF - 14); }
        if (Math.abs(x) > HALF - 12 || Math.abs(z) > HALF - 12) continue;
        if (!(isPlantable(x, z, 0.5) || creekDist(x, z) > 4)) continue;
        spots.push([x, z]);
      }
    }
    const im = new THREE.InstancedMesh(geo, mat, spots.length);
    spots.forEach(([x, z], i) => {
      const y = terrainHeight(x, z);
      dummy.position.set(x, y - 0.02, z);
      dummy.rotation.set(0, rng.float(Math.PI * 2), 0);
      const s = rng.float(0.7, 1.25);
      dummy.scale.set(s, s * rng.float(0.8, 1.3), s);
      dummy.updateMatrix();
      im.setMatrixAt(i, dummy.matrix);
      tmpC.setHSL(rng.float(0.22, 0.29), rng.float(0.4, 0.6), rng.float(0.28, 0.45));
      im.setColorAt(i, tmpC);
    });
    im.name = 'grass';
    im.receiveShadow = true;
    group.add(im);
  }

  // --- Small woodland plants ---------------------------------------------------
  {
    const geo = crossedPlanes(0.8, 0.55, 2);
    geo.userData.windKey = 'uv';
    const mat = regWind(new THREE.MeshStandardMaterial({
      map: mats.leafTex, alphaTest: 0.4, side: THREE.DoubleSide,
      color: 0xffffff, roughness: 0.95,
    }), 0.05);
    mat.userData.windKey = 'uv';
    mats.windMats.push(mat);
    const spots = scatter(counts.plants, (x, z) => isPlantable(x, z, 1));
    const im = new THREE.InstancedMesh(geo, mat, spots.length);
    spots.forEach(([x, z], i) => {
      dummy.position.set(x, terrainHeight(x, z) - 0.03, z);
      dummy.rotation.set(0, rng.float(Math.PI * 2), 0);
      const s = rng.float(0.6, 1.4);
      dummy.scale.set(s, s, s);
      dummy.updateMatrix();
      im.setMatrixAt(i, dummy.matrix);
      im.setColorAt(i, tmpC.setHSL(rng.float(0.22, 0.31), 0.45, rng.float(0.42, 0.6)));
    });
    im.name = 'small-plants';
    im.receiveShadow = true;
    group.add(im);
  }

  // --- Rocks -------------------------------------------------------------------
  {
    const per = Math.ceil(counts.rocks / 3);
    for (let a = 0; a < 3; a++) {
      const geo = rockGeometry(100 + a * 37);
      const im = new THREE.InstancedMesh(geo, mats.rockMat, per);
      let placed = 0, guard = per * 40;
      while (placed < per && guard-- > 0) {
        const creekside = rng.chance(0.45);
        let x, z;
        if (creekside) {
          z = rng.float(-HALF + 16, HALF - 16);
          const cx = (Math.abs(z) <= HALF ? 0 : 0);
          // creek centreline duplicated here via terrain module consumers:
          x = creekXOf(z) + rng.sign() * rng.float(2.5, 8.5);
        } else {
          x = rng.float(-HALF + 14, HALF - 14); z = rng.float(-HALF + 14, HALF - 14);
        }
        if (Math.abs(x) > HALF - 12 || Math.abs(z) > HALF - 12) continue;
        const s = creekside ? rng.float(0.4, 2.4) : rng.float(0.3, 1.8);
        const y = terrainHeight(x, z);
        dummy.position.set(x, y + s * 0.12, z);
        dummy.rotation.set(rng.float(0.4), rng.float(Math.PI * 2), rng.float(0.4));
        dummy.scale.set(s * rng.float(0.8, 1.5), s * rng.float(0.55, 0.95), s * rng.float(0.8, 1.4));
        dummy.updateMatrix();
        im.setMatrixAt(placed, dummy.matrix);
        im.setColorAt(placed, tmpC.setHSL(0.09, rng.float(0.02, 0.1), rng.float(0.3, 0.5)));
        if (s > 1.1) colliders.push({ x, z, r: s * 0.9 });
        placed++;
      }
      im.count = placed;
      im.castShadow = true; im.receiveShadow = true;
      im.name = `rocks-${a}`;
      group.add(im);
    }
  }

  // --- Fallen logs & deadfall ----------------------------------------------------
  {
    const logGeo = new THREE.CylinderGeometry(0.16, 0.3, 1, 8, 1);
    logGeo.translate(0, 0.5, 0);
    logGeo.rotateZ(Math.PI / 2);
    const n = counts.logs;
    const im = new THREE.InstancedMesh(logGeo, mats.barkOaks[0], n);
    for (let i = 0; i < n; i++) {
      let x = rng.float(-HALF + 18, HALF - 18), z = rng.float(-HALF + 18, HALF - 18), tries = 0;
      while (!isPlantable(x, z, 2) && tries++ < 8) { x = rng.float(-HALF + 18, HALF - 18); z = rng.float(-HALF + 18, HALF - 18); }
      const len = rng.float(3.5, 9);
      dummy.position.set(x, terrainHeight(x, z) + 0.16, z);
      dummy.rotation.set(rng.float(-0.05, 0.05), rng.float(Math.PI * 2), rng.float(-0.04, 0.04));
      dummy.scale.set(len, rng.float(0.8, 1.5), rng.float(0.8, 1.5));
      dummy.updateMatrix();
      im.setMatrixAt(i, dummy.matrix);
      im.setColorAt(i, tmpC.setHSL(0.07, 0.18, rng.float(0.28, 0.42)));
      colliders.push({ x, z, r: len * 0.22 });
    }
    im.castShadow = true; im.receiveShadow = true;
    im.name = 'fallen-logs';
    group.add(im);
  }

  // --- Leaf litter patches ---------------------------------------------------------
  {
    const geo = new THREE.CircleGeometry(0.16, 7);
    geo.rotateX(-Math.PI / 2);
    const mat = new THREE.MeshStandardMaterial({ roughness: 1, metalness: 0, polygonOffset: true, polygonOffsetFactor: -1 });
    const n = counts.litter;
    const im = new THREE.InstancedMesh(geo, mat, n);
    for (let i = 0; i < n; i++) {
      let x, z;
      if (treePos.length && rng.chance(0.6)) {
        const t = treePos[Math.floor(rng.next() * treePos.length) % treePos.length];
        const az = rng.float(Math.PI * 2), d = rng.float(0.8, 5);
        x = clamp(t.x + Math.cos(az) * d, -HALF + 12, HALF - 12);
        z = clamp(t.z + Math.sin(az) * d, -HALF + 12, HALF - 12);
      } else {
        x = rng.float(-HALF + 12, HALF - 12); z = rng.float(-HALF + 12, HALF - 12);
      }
      dummy.position.set(x, terrainHeight(x, z) + 0.025, z);
      dummy.rotation.set(rng.float(-0.08, 0.08), rng.float(Math.PI * 2), rng.float(-0.08, 0.08));
      const s = rng.float(0.8, 1.9);
      dummy.scale.set(s, 1, s * rng.float(0.6, 1.2));
      dummy.updateMatrix();
      im.setMatrixAt(i, dummy.matrix);
      // autumnal litter tones
      im.setColorAt(i, tmpC.setHSL(rng.float(0.05, 0.12), rng.float(0.4, 0.65), rng.float(0.12, 0.22)));
    }
    im.receiveShadow = true;
    im.name = 'leaf-litter';
    group.add(im);
  }

  // --- Papyrus ring on the lake shore -----------------------------------------
  {
    const n = counts.papyrus || 0;
    if (n > 0) {
      const stemGeo = new THREE.CylinderGeometry(0.028, 0.045, 1, 5);
      stemGeo.translate(0, 0.5, 0);
      const stemMat = new THREE.MeshStandardMaterial({ color: 0x5d7038, roughness: 0.95 });
      const headGeo = new THREE.ConeGeometry(0.11, 0.42, 6);
      headGeo.translate(0, 0.18, 0);
      const headMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 1, flatShading: true });
      const stems = new THREE.InstancedMesh(stemGeo, stemMat, n);
      const heads = new THREE.InstancedMesh(headGeo, headMat, n);
      let placed = 0, guard = n * 40;
      while (placed < n && guard-- > 0) {
        const az = rng.float(Math.PI * 2);
        const rad = LAKE.r + rng.float(-3.5, 3.5);
        const x = LAKE.x + Math.cos(az) * rad, z = LAKE.z + Math.sin(az) * rad;
        const y = terrainHeight(x, z);
        if (y < LAKE.waterY - 0.7 || y > LAKE.waterY + 0.9) continue;
        const hgt = rng.float(2.1, 3.5);
        dummy.position.set(x, Math.min(y, LAKE.waterY) - 0.15, z);
        dummy.rotation.set(rng.float(-0.06, 0.06), rng.float(Math.PI * 2), rng.float(-0.06, 0.06));
        dummy.scale.set(1, hgt, 1);
        dummy.updateMatrix();
        stems.setMatrixAt(placed, dummy.matrix);
        dummy.position.y += hgt + 0.08;
        const hs = rng.float(0.35, 0.6);
        dummy.scale.set(hs, hs, hs);
        dummy.updateMatrix();
        heads.setMatrixAt(placed, dummy.matrix);
        heads.setColorAt(placed, tmpC.setHSL(rng.float(0.16, 0.24), rng.float(0.35, 0.5), rng.float(0.25, 0.38)));
        placed++;
      }
      stems.count = placed; heads.count = placed;
      stems.name = 'papyrus-stems'; heads.name = 'papyrus-heads';
      group.add(stems, heads);
    }
  }

  // --- Fallen-leaf cards + twig debris near trunks ------------------------------
  {
    const nearTree = () => {
      const t = treePos[Math.floor(rng.next() * treePos.length) % treePos.length];
      const az = rng.float(Math.PI * 2), d = rng.float(0.7, 5.5);
      return [clamp(t.x + Math.cos(az) * d, -HALF + 12, HALF - 12),
              clamp(t.z + Math.sin(az) * d, -HALF + 12, HALF - 12)];
    };
    const nL = counts.litterCards || 0;
    if (nL > 0) {
      const geo = new THREE.PlaneGeometry(0.38, 0.38);
      geo.rotateX(-Math.PI / 2);
      const mat = new THREE.MeshStandardMaterial({ map: mats.leafTex, alphaTest: 0.35, roughness: 1, side: THREE.DoubleSide });
      const im = new THREE.InstancedMesh(geo, mat, nL);
      for (let i = 0; i < nL; i++) {
        const [x, z] = treePos.length && rng.chance(0.65) ? nearTree()
          : [rng.float(-HALF + 12, HALF - 12), rng.float(-HALF + 12, HALF - 12)];
        dummy.position.set(x, terrainHeight(x, z) + 0.03, z);
        dummy.rotation.set(rng.float(-0.12, 0.12), rng.float(Math.PI * 2), rng.float(-0.12, 0.12));
        const s = rng.float(0.6, 1.2);
        dummy.scale.set(s, 1, s);
        dummy.updateMatrix();
        im.setMatrixAt(i, dummy.matrix);
        im.setColorAt(i, tmpC.setHSL(rng.float(0.05, 0.14), rng.float(0.35, 0.6), rng.float(0.12, 0.22)));
      }
      im.receiveShadow = true;
      im.name = 'fallen-leaves';
      group.add(im);
    }
    const nT = counts.twigs || 0;
    if (nT > 0) {
      const geo = new THREE.CylinderGeometry(0.011, 0.02, 1, 4);
      geo.rotateZ(Math.PI / 2);
      const mat = new THREE.MeshStandardMaterial({ roughness: 1 });
      const im = new THREE.InstancedMesh(geo, mat, nT);
      for (let i = 0; i < nT; i++) {
        const [x, z] = treePos.length && rng.chance(0.7) ? nearTree()
          : [rng.float(-HALF + 12, HALF - 12), rng.float(-HALF + 12, HALF - 12)];
        dummy.position.set(x, terrainHeight(x, z) + 0.045, z);
        dummy.rotation.set(rng.float(-0.15, 0.15), rng.float(Math.PI * 2), rng.float(-0.1, 0.1));
        dummy.scale.set(rng.float(0.35, 0.95), 1, 1);
        dummy.updateMatrix();
        im.setMatrixAt(i, dummy.matrix);
        im.setColorAt(i, tmpC.setHSL(0.07, rng.float(0.25, 0.45), rng.float(0.14, 0.28)));
      }
      im.name = 'twig-debris';
      group.add(im);
    }
  }

  return { group, colliders };
}

// creek centreline is defined in terrain.js; local import avoids a cycle at module top.
import { creekX as creekXOf } from './terrain.js';
