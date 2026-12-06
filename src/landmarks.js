import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { RNG, clamp } from './utils.js';
import { terrainHeight, LAKE, CAVE, CITY_C, desertFactor, makeWaterMaterial } from './terrain.js';

// Landmarks & built environment: waterfall, cave, village, city, desert
// formations, valley mist. Everything is procedural geometry/materials.

function jitterGeo(geo, rng, amt = 0.2) {
  const pa = geo.attributes.position;
  const v = new THREE.Vector3();
  const cache = new Map();
  for (let i = 0; i < pa.count; i++) {
    v.fromBufferAttribute(pa, i);
    const k = `${v.x.toFixed(2)},${v.y.toFixed(2)},${v.z.toFixed(2)}`;
    if (!cache.has(k)) cache.set(k, 1 + (rng.next() - 0.5) * 2 * amt);
    const s = cache.get(k);
    pa.setXYZ(i, v.x * s, v.y * s, v.z * s);
  }
  geo.computeVertexNormals();
  return geo;
}

function fallsMaterial() {
  return new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, side: THREE.DoubleSide,
    uniforms: { uTime: { value: 0 } },
    vertexShader: `
      varying vec2 vUv;
      void main(){ vUv=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0); }`,
    fragmentShader: `
      uniform float uTime; varying vec2 vUv;
      float hash(vec2 p){ return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453); }
      float noise(vec2 p){ vec2 i=floor(p),f=fract(p); f=f*f*(3.-2.*f);
        return mix(mix(hash(i),hash(i+vec2(1,0)),f.x),mix(hash(i+vec2(0,1)),hash(i+vec2(1,1)),f.x),f.y); }
      void main(){
        float speed=uTime*1.5;
        float n=noise(vec2(vUv.x*16.0, vUv.y*3.0+speed));
        float n2=noise(vec2(vUv.x*38.0+7.0, vUv.y*7.0+speed*1.7));
        float streak=0.45+0.55*n;
        vec3 col=mix(vec3(0.55,0.72,0.72), vec3(0.95,0.99,0.99), streak*0.7+n2*0.3);
        float foam=smoothstep(0.30,0.0,vUv.y)*n2;
        col=mix(col,vec3(1.0),foam*0.7);
        float edge=sin(vUv.x*3.14159);
        float vert=smoothstep(0.0,0.12,vUv.y)*(1.0-smoothstep(0.82,1.0,vUv.y)*0.35);
        float a=edge*vert*(0.5+0.5*streak);
        gl_FragColor=vec4(col,a*0.92);
      }`,
  });
}

export class Landmarks {
  constructor(scene) {
    this.rng = new RNG(424242);
    this.group = new THREE.Group();
    this.group.name = 'landmarks';
    this.flickers = [];
    this.fallsMats = [];
    this.mists = [];
    scene.add(this.group);
    this.buildWaterfall();
    this.buildCave();
    this.buildVillage();
    this.buildCity();
    this.buildDesert();
    this.buildMistBands();
  }

  flicker(light, base, ph) { this.flickers.push({ light, base, ph }); }

  // --- Three-tier waterfall on the NW mountain flank ----------------------------
  buildWaterfall() {
    const rng = this.rng;
    const base = new THREE.Vector3(-132, 0, -118);
    const baseY = terrainHeight(base.x, base.z);
    const dir = new THREE.Vector3(0.707, 0, 0.707); // downhill, toward the valley
    const rockMat = new THREE.MeshStandardMaterial({ color: 0x6f6a62, roughness: 0.97, flatShading: true, bumpMap: null });
    const g = new THREE.Group();
    g.name = 'waterfall';
    // cliff rocks behind and beside the falls
    for (let i = 0; i < 6; i++) {
      const s = rng.float(2.2, 4.6);
      const geo = jitterGeo(new THREE.IcosahedronGeometry(1, 1), rng, 0.3);
      const rock = new THREE.Mesh(geo, rockMat);
      const along = rng.float(-10, -5); // behind the cliff face only
      const side = (rng.chance(0.5) ? -1 : 1) * rng.float(5, 9);
      const px = base.x - dir.x * along + (-dir.z) * side;
      const pz = base.z - dir.z * along + dir.x * side;
      rock.position.set(px, terrainHeight(px, pz) + s * 0.25, pz);
      rock.scale.set(s * rng.float(0.9, 1.5), s * rng.float(0.7, 1.2), s);
      rock.rotation.set(rng.float(0.4), rng.float(Math.PI * 2), rng.float(0.4));
      rock.castShadow = true; rock.receiveShadow = true;
      g.add(rock);
    }
    // cliff slab the falls pour over
    const cliff = new THREE.Mesh(jitterGeo(new THREE.BoxGeometry(17, 24, 5, 5, 6, 2), rng, 0.24), rockMat);
    cliff.position.set(base.x - dir.x * 5, baseY + 9, base.z - dir.z * 5);
    cliff.rotation.y = Math.atan2(dir.x, dir.z);
    cliff.castShadow = true; cliff.receiveShadow = true;
    g.add(cliff);
    // three stepped water sheets down the cliff face
    const tiers = [
      { off: -2.4, y: 15.5, w: 4.6, h: 7.5 },
      { off: -0.6, y: 9.5, w: 4.0, h: 6.5 },
      { off: 1.2, y: 4.2, w: 3.4, h: 5.5 },
    ];
    for (const td of tiers) {
      const mat = fallsMaterial();
      this.fallsMats.push(mat);
      const geo = new THREE.PlaneGeometry(td.w, td.h, 1, 4);
      geo.translate(0, -td.h / 2, 0);
      const sheet = new THREE.Mesh(geo, mat);
      const top = new THREE.Vector3(
        base.x + dir.x * td.off,
        baseY + td.y + td.h,
        base.z + dir.z * td.off);
      sheet.position.copy(top);
      sheet.rotation.y = Math.atan2(dir.x, dir.z);
      sheet.rotation.x = 0.1;
      sheet.renderOrder = 3;
      g.add(sheet);
    }
    // plunge pool
    const poolPos = new THREE.Vector3(base.x + dir.x * 6, 0, base.z + dir.z * 6);
    let minY = 1e9;
    for (let a = 0; a < 8; a++) for (let r = 0; r <= 7; r += 3.5) {
      const px = poolPos.x + Math.cos(a / 8 * Math.PI * 2) * r;
      const pz = poolPos.z + Math.sin(a / 8 * Math.PI * 2) * r;
      minY = Math.min(minY, terrainHeight(px, pz));
    }
    const poolGeo = new THREE.CircleGeometry(7.5, 28);
    poolGeo.rotateX(-Math.PI / 2);
    const pool = new THREE.Mesh(poolGeo, makeWaterMaterial());
    pool.position.set(poolPos.x, minY + 0.5, poolPos.z);
    pool.renderOrder = 2;
    pool.name = 'waterfall-pool';
    g.add(pool);
    this.fallsMats.push(pool.material);
    // foam ring + mist sprites
    const foamGeo = new THREE.RingGeometry(3.2, 5.4, 24);
    foamGeo.rotateX(-Math.PI / 2);
    const foam = new THREE.Mesh(foamGeo, new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.4, depthWrite: false }));
    foam.position.set(poolPos.x, minY + 0.58, poolPos.z);
    foam.renderOrder = 4;
    g.add(foam);
    const mistN = 70;
    const mistPos = new Float32Array(mistN * 3);
    this._wfMistBase = [];
    for (let i = 0; i < mistN; i++) {
      const x = poolPos.x + rng.float(-4, 4), z = poolPos.z + rng.float(-4, 4), y = rng.float(0, 3);
      mistPos.set([x, minY + 0.6 + y, z], i * 3);
      this._wfMistBase.push({ x, y: minY + 0.6 + y, z, ph: rng.float(6.28) });
    }
    const mistGeo = new THREE.BufferGeometry();
    mistGeo.setAttribute('position', new THREE.BufferAttribute(mistPos, 3));
    this._wfMistMat = new THREE.PointsMaterial({ color: 0xeef4ee, size: 1.1, transparent: true, opacity: 0.16, depthWrite: false });
    const mist = new THREE.Points(mistGeo, this._wfMistMat);
    mist.frustumCulled = false;
    g.add(mist);
    this._wfMist = mist;
    this.group.add(g);
  }

  // --- Cave carved into the NW flank ---------------------------------------------
  buildCave() {
    const rng = this.rng;
    const g = new THREE.Group();
    g.name = 'cave';
    const dir = new THREE.Vector3(CAVE.dx, 4 / CAVE.len, CAVE.dz).normalize();
    const entrance = new THREE.Vector3(CAVE.x, CAVE.floorY, CAVE.z);
    const mid = entrance.clone().addScaledVector(new THREE.Vector3(CAVE.dx, 0, CAVE.dz), CAVE.len / 2);
    mid.y = CAVE.floorY + 2 + 3.0;
    const tunnelGeo = new THREE.CylinderGeometry(3.1, 3.1, CAVE.len + 2, 14, 1, true);
    const tunnel = new THREE.Mesh(tunnelGeo, new THREE.MeshStandardMaterial({ color: 0x4a4238, roughness: 1, side: THREE.BackSide }));
    tunnel.position.copy(mid);
    tunnel.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir);
    g.add(tunnel);
    // end cap glow-disc (deep dark)
    const capGeo = new THREE.CircleGeometry(3.1, 14);
    const capPos = entrance.clone().addScaledVector(new THREE.Vector3(CAVE.dx, 0, CAVE.dz), CAVE.len + 1);
    capPos.y = CAVE.floorY + 4 + 3.0;
    const cap = new THREE.Mesh(capGeo, new THREE.MeshBasicMaterial({ color: 0x050403 }));
    cap.position.copy(capPos);
    cap.lookAt(entrance.x, CAVE.floorY + 3, entrance.z);
    g.add(cap);
    // entrance rocks + lintel
    const rockMat = new THREE.MeshStandardMaterial({ color: 0x6f6a62, roughness: 0.97, flatShading: true });
    const perp = new THREE.Vector3(-CAVE.dz, 0, CAVE.dx);
    for (let i = 0; i < 7; i++) {
      const s = rng.float(1.6, 3.6);
      const rock = new THREE.Mesh(jitterGeo(new THREE.IcosahedronGeometry(1, 1), rng, 0.28), rockMat);
      const side = (i % 2 ? 1 : -1) * rng.float(2.2, 4.2);
      const px = entrance.x + perp.x * side + CAVE.dx * rng.float(-1, 2);
      const pz = entrance.z + perp.z * side + CAVE.dz * rng.float(-1, 2);
      rock.position.set(px, CAVE.floorY + s * 0.3, pz);
      rock.scale.set(s, s * rng.float(0.7, 1.2), s);
      rock.rotation.set(rng.float(0.5), rng.float(Math.PI * 2), rng.float(0.5));
      rock.castShadow = true; rock.receiveShadow = true;
      g.add(rock);
    }
    const lintel = new THREE.Mesh(jitterGeo(new THREE.BoxGeometry(6, 1.3, 2.2, 3, 1, 1), rng, 0.3), rockMat);
    lintel.position.set(entrance.x - CAVE.dx * 0.5, CAVE.floorY + 4.5, entrance.z - CAVE.dz * 0.5);
    lintel.rotation.y = Math.atan2(CAVE.dx, CAVE.dz);
    lintel.castShadow = true;
    g.add(lintel);
    // stalactites
    const stalMat = std0(0x5d5448);
    for (let i = 0; i < 9; i++) {
      const tt = 0.15 + (i / 9) * 0.75;
      const px = entrance.x + CAVE.dx * tt * CAVE.len + rng.float(-1.4, 1.4);
      const pz = entrance.z + CAVE.dz * tt * CAVE.len + rng.float(-1.4, 1.4);
      const cone = new THREE.Mesh(new THREE.ConeGeometry(rng.float(0.14, 0.3), rng.float(0.8, 1.7), 6), stalMat);
      cone.rotation.x = Math.PI;
      cone.position.set(px, CAVE.floorY + tt * 4 + rng.float(4.6, 5.6), pz);
      g.add(cone);
    }
    // glowing crystals along the walls
    const crystalMats = [
      new THREE.MeshStandardMaterial({ color: 0x0b2e2a, emissive: 0x38e0c8, emissiveIntensity: 2.0, roughness: 0.3 }),
      new THREE.MeshStandardMaterial({ color: 0x241033, emissive: 0x9a6ae0, emissiveIntensity: 1.7, roughness: 0.3 }),
    ];
    for (let i = 0; i < 14; i++) {
      const tt = 0.12 + rng.next() * 0.8;
      const side = rng.chance(0.5) ? 1 : -1;
      const px = entrance.x + CAVE.dx * tt * CAVE.len + perp.x * side * rng.float(1.8, 2.7);
      const pz = entrance.z + CAVE.dz * tt * CAVE.len + perp.z * side * rng.float(1.8, 2.7);
      const cry = new THREE.Mesh(new THREE.OctahedronGeometry(rng.float(0.14, 0.34)), crystalMats[i % 2]);
      cry.scale.y = rng.float(1.4, 2.2);
      cry.position.set(px, CAVE.floorY + tt * 4 + rng.float(0.25, 1.1), pz);
      cry.rotation.set(rng.float(0.6), rng.float(6.28), rng.float(0.6));
      g.add(cry);
    }
    // torch light mid-corridor
    const torch = new THREE.PointLight(0xff9a5c, 26, 24, 1.8);
    torch.position.set(entrance.x + CAVE.dx * 13, CAVE.floorY + 2 + 2.2, entrance.z + CAVE.dz * 13);
    g.add(torch);
    this.flicker(torch, 26, 1.7);
    this.group.add(g);
  }

  // --- Rural village by the lake's east shore ---------------------------------------
  buildVillage() {
    const rng = this.rng;
    const g = new THREE.Group();
    g.name = 'village';
    const C = new THREE.Vector3(-28, 0, 112);
    const wallCols = [0x8a6a4f, 0x97755a, 0x7d5f45];
    const thatchCols = [0x9a7f4f, 0x8a7046, 0xa88a58];
    const hutSpots = [];
    for (let i = 0; i < 9; i++) {
      const a = (i / 9) * Math.PI * 2 + rng.float(0.3);
      const rad = i < 3 ? rng.float(3, 5.5) : rng.float(8, 15);
      hutSpots.push({ x: C.x + Math.cos(a) * rad, z: C.z + Math.sin(a) * rad });
    }
    for (const s of hutSpots) {
      const r = rng.float(1.7, 2.4), h = rng.float(1.8, 2.4);
      const y = terrainHeight(s.x, s.z);
      const wall = new THREE.Mesh(
        new THREE.CylinderGeometry(r, r * 1.06, h, 10),
        new THREE.MeshStandardMaterial({ color: wallCols[Math.floor(rng.next() * 3)], roughness: 0.95 }));
      wall.position.set(s.x, y + h / 2 - 0.1, s.z);
      wall.castShadow = true; wall.receiveShadow = true;
      g.add(wall);
      const roofH = rng.float(1.6, 2.4);
      const roof = new THREE.Mesh(
        new THREE.ConeGeometry(r * 1.45, roofH, 10),
        new THREE.MeshStandardMaterial({ color: thatchCols[Math.floor(rng.next() * 3)], roughness: 1, flatShading: true }));
      roof.position.set(s.x, y + h + roofH / 2 - 0.15, s.z);
      roof.castShadow = true;
      g.add(roof);
      const door = new THREE.Mesh(new THREE.PlaneGeometry(0.7, 1.3),
        new THREE.MeshBasicMaterial({ color: 0x1c1410 }));
      const da = Math.atan2(C.x - s.x, C.z - s.z);
      door.position.set(s.x + Math.sin(da) * (r + 0.03), y + 0.65, s.z + Math.cos(da) * (r + 0.03));
      door.rotation.y = da;
      g.add(door);
    }
    // fence posts around the south/east perimeter (gap to the path)
    const postGeo = new THREE.CylinderGeometry(0.045, 0.055, 1.15, 5);
    postGeo.translate(0, 0.55, 0);
    const posts = [];
    for (let i = 0; i < 46; i++) {
      const a = (i / 46) * Math.PI * 2;
      if (a > 4.4 && a < 5.4) continue;
      posts.push({ x: C.x + Math.cos(a) * 17, z: C.z + Math.sin(a) * 17, a });
    }
    const fence = new THREE.InstancedMesh(postGeo, new THREE.MeshStandardMaterial({ color: 0x6d5136, roughness: 1 }), posts.length);
    const dummy = new THREE.Object3D();
    posts.forEach((p, i) => {
      dummy.position.set(p.x, terrainHeight(p.x, p.z), p.z);
      dummy.rotation.set(rng.float(-0.08, 0.08), rng.float(6.28), rng.float(-0.08, 0.08));
      dummy.scale.set(1, rng.float(0.85, 1.15), 1);
      dummy.updateMatrix();
      fence.setMatrixAt(i, dummy.matrix);
    });
    fence.name = 'village-fence';
    g.add(fence);
    // garden plots
    for (let i = 0; i < 3; i++) {
      const gx = C.x + rng.float(-16, 16), gz = C.z + rng.float(14, 20);
      const bed = new THREE.Mesh(new THREE.CircleGeometry(rng.float(2.4, 3.4), 18),
        new THREE.MeshStandardMaterial({ color: 0x4a3826, roughness: 1 }));
      bed.rotation.x = -Math.PI / 2;
      bed.position.set(gx, terrainHeight(gx, gz) + 0.06, gz);
      bed.receiveShadow = true;
      g.add(bed);
    }
    // fire pit: stones, logs, flame cones, light, smoke
    const fy = terrainHeight(C.x, C.z);
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      const stone = new THREE.Mesh(jitterGeo(new THREE.IcosahedronGeometry(rng.float(0.16, 0.26), 0), rng, 0.3),
        new THREE.MeshStandardMaterial({ color: 0x6f6a62, roughness: 1, flatShading: true }));
      stone.position.set(C.x + Math.cos(a) * 0.85, fy + 0.12, C.z + Math.sin(a) * 0.85);
      g.add(stone);
    }
    const flameMat = new THREE.MeshBasicMaterial({ color: 0xff8a3c, transparent: true, opacity: 0.85 });
    const flame = new THREE.Mesh(new THREE.ConeGeometry(0.34, 0.85, 8), flameMat);
    flame.position.set(C.x, fy + 0.55, C.z);
    g.add(flame);
    const flame2 = new THREE.Mesh(new THREE.ConeGeometry(0.18, 0.55, 8),
      new THREE.MeshBasicMaterial({ color: 0xffd98a, transparent: true, opacity: 0.9 }));
    flame2.position.set(C.x, fy + 0.5, C.z);
    g.add(flame2);
    this._flames = [flame, flame2];
    const fireLight = new THREE.PointLight(0xff8a4a, 22, 20, 1.8);
    fireLight.position.set(C.x, fy + 1.4, C.z);
    g.add(fireLight);
    this.flicker(fireLight, 22, 0.3);
    // smoke column
    const SN = 36;
    const sPos = new Float32Array(SN * 3);
    this._smokeBase = [];
    for (let i = 0; i < SN; i++) {
      this._smokeBase.push({ ph: rng.float(6.28), rise: rng.next() });
      sPos.set([C.x, fy + 1, C.z], i * 3);
    }
    const sGeo = new THREE.BufferGeometry();
    sGeo.setAttribute('position', new THREE.BufferAttribute(sPos, 3));
    this._smokeMat = new THREE.PointsMaterial({ color: 0xcfd4cc, size: 0.85, transparent: true, opacity: 0.32, depthWrite: false });
    this._smoke = new THREE.Points(sGeo, this._smokeMat);
    this._smoke.frustumCulled = false;
    g.add(this._smoke);
    this.group.add(g);
  }

  // --- Urban district on the NE ridge ------------------------------------------------
  buildCity() {
    const rng = this.rng;
    const g = new THREE.Group();
    g.name = 'kampala-city';
    // facade texture: window grid, some lit
    const cv = document.createElement('canvas');
    cv.width = cv.height = 256;
    const ctx = cv.getContext('2d');
    ctx.fillStyle = '#8a7f70';
    ctx.fillRect(0, 0, 256, 256);
    for (let y = 0; y < 12; y++) for (let x = 0; x < 8; x++) {
      const lit = rng.chance(0.16);
      ctx.fillStyle = lit ? '#ffca7a' : '#2c3138';
      ctx.fillRect(10 + x * 30, 10 + y * 20, 18, 12);
    }
    ctx.fillStyle = 'rgba(40,32,26,0.55)';
    ctx.fillRect(0, 232, 256, 24);
    const facadeTex = new THREE.CanvasTexture(cv);
    facadeTex.wrapS = facadeTex.wrapT = THREE.RepeatWrapping;
    facadeTex.colorSpace = THREE.SRGBColorSpace;
    this.cityFacadeMat = new THREE.MeshStandardMaterial({
      map: facadeTex, emissiveMap: facadeTex, emissive: 0xffb45e, emissiveIntensity: 0, roughness: 0.85,
    });
    const dummy = new THREE.Object3D();
    const col = new THREE.Color();
    // downtown towers
    const towerGeo = new THREE.BoxGeometry(1, 1, 1);
    towerGeo.translate(0, 0.5, 0);
    const NT = 44;
    const towers = new THREE.InstancedMesh(towerGeo, this.cityFacadeMat, NT);
    let placed = 0, guard = 4000;
    while (placed < NT && guard-- > 0) {
      const az = rng.float(Math.PI * 2), rad = Math.pow(rng.next(), 0.7) * 56;
      const x = CITY_C.x + Math.cos(az) * rad, z = CITY_C.z + Math.sin(az) * rad;
      if (Math.abs(x) > 315 || Math.abs(z) > 315) continue;
      const tall = rng.chance(0.18);
      const w = rng.float(7, 13), d = rng.float(7, 13), h = tall ? rng.float(22, 32) : rng.float(10, 20);
      dummy.position.set(x, terrainHeight(x, z) - 0.5, z);
      dummy.rotation.set(0, rng.float(Math.PI * 2), 0);
      dummy.scale.set(w, h, d);
      dummy.updateMatrix();
      towers.setMatrixAt(placed, dummy.matrix);
      towers.setColorAt(placed, col.setHSL(rng.float(0.07, 0.12), rng.float(0.12, 0.3), rng.float(0.75, 1.0)));
      placed++;
    }
    towers.count = placed;
    towers.name = 'city-towers';
    g.add(towers);
    // suburban houses ring
    const NS = 76;
    const houseGeo = new THREE.BoxGeometry(1, 1, 1);
    houseGeo.translate(0, 0.5, 0);
    const houses = new THREE.InstancedMesh(houseGeo, new THREE.MeshStandardMaterial({ roughness: 0.92 }), NS);
    const roofGeo = new THREE.ConeGeometry(0.72, 1, 4);
    roofGeo.translate(0, 0.5, 0);
    const roofs = new THREE.InstancedMesh(roofGeo, new THREE.MeshStandardMaterial({ roughness: 0.9, flatShading: true }), NS);
    let placed2 = 0; guard = 6000;
    while (placed2 < NS && guard-- > 0) {
      const az = rng.float(Math.PI * 2), rad = rng.float(58, 115);
      const x = CITY_C.x + Math.cos(az) * rad, z = CITY_C.z + Math.sin(az) * rad;
      if (Math.abs(x) > 312 || Math.abs(z) > 312) continue;
      const w = rng.float(4, 7), h = rng.float(2.8, 5), d = rng.float(4, 7), rot = rng.float(Math.PI * 2);
      const y = terrainHeight(x, z);
      dummy.position.set(x, y - 0.3, z);
      dummy.rotation.set(0, rot, 0);
      dummy.scale.set(w, h, d);
      dummy.updateMatrix();
      houses.setMatrixAt(placed2, dummy.matrix);
      houses.setColorAt(placed2, col.setHSL(rng.float(0.06, 0.13), rng.float(0.25, 0.5), rng.float(0.3, 0.5)));
      const rh = rng.float(1.3, 2.2);
      dummy.position.y = y - 0.3 + h;
      dummy.rotation.set(0, rot + Math.PI / 4, 0);
      dummy.scale.set(w * 0.85, rh, d * 0.85);
      dummy.updateMatrix();
      roofs.setMatrixAt(placed2, dummy.matrix);
      roofs.setColorAt(placed2, col.setHSL(rng.float(0.02, 0.07), rng.float(0.45, 0.7), rng.float(0.25, 0.42)));
      placed2++;
    }
    houses.count = placed2; roofs.count = placed2;
    houses.name = 'city-houses'; roofs.name = 'city-roofs';
    g.add(houses, roofs);
    // market stalls near the centre
    const stallGeo = new THREE.BoxGeometry(2, 2.2, 2);
    stallGeo.translate(0, 1.1, 0);
    const stalls = new THREE.InstancedMesh(stallGeo, new THREE.MeshStandardMaterial({ roughness: 0.9 }), 12);
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2 + rng.float(0.3);
      const x = CITY_C.x + Math.cos(a) * rng.float(14, 22), z = CITY_C.z + Math.sin(a) * rng.float(14, 22);
      dummy.position.set(x, terrainHeight(x, z), z);
      dummy.rotation.set(0, rng.float(Math.PI * 2), 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      stalls.setMatrixAt(i, dummy.matrix);
      stalls.setColorAt(i, col.setHSL(rng.float(0, 1), 0.55, rng.float(0.4, 0.55)));
    }
    stalls.name = 'market-stalls';
    g.add(stalls);
    // streetlights along the diagonal main street
    const lampDir = new THREE.Vector3(0.707, 0, -0.707);
    const lampPerp = new THREE.Vector3(0.707, 0, 0.707);
    const NL = 26;
    const poleGeo = new THREE.CylinderGeometry(0.07, 0.09, 4.6, 6);
    poleGeo.translate(0, 2.3, 0);
    const poles = new THREE.InstancedMesh(poleGeo, new THREE.MeshStandardMaterial({ color: 0x3a3f45, roughness: 0.8 }), NL);
    this.cityWindowMat = new THREE.MeshBasicMaterial({ color: 0xffd9a0, transparent: true, opacity: 0 });
    const globes = new THREE.InstancedMesh(new THREE.SphereGeometry(0.19, 8, 6), this.cityWindowMat, NL);
    for (let i = 0; i < NL; i++) {
      const along = -95 + i * (190 / (NL - 1));
      const side = (i % 2 ? 1 : -1) * 5.5;
      const x = CITY_C.x + lampDir.x * along + lampPerp.x * side;
      const z = CITY_C.z + lampDir.z * along + lampPerp.z * side;
      const y = terrainHeight(x, z);
      dummy.position.set(x, y, z);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      poles.setMatrixAt(i, dummy.matrix);
      dummy.position.y = y + 4.7;
      dummy.updateMatrix();
      globes.setMatrixAt(i, dummy.matrix);
    }
    poles.name = 'streetlight-poles';
    globes.name = 'streetlight-globes';
    g.add(poles, globes);
    this.group.add(g);
  }

  // --- Desert mesas, cacti, dry shrubs -------------------------------------------------
  buildDesert() {
    const rng = this.rng;
    const g = new THREE.Group();
    g.name = 'desert';
    const dummy = new THREE.Object3D();
    const col = new THREE.Color();
    const sampleDesert = () => {
      for (let k = 0; k < 40; k++) {
        const x = rng.float(90, 300), z = rng.float(60, 300);
        if (desertFactor(x, z) > 0.4) return { x, z };
      }
      return { x: 200, z: 200 };
    };
    // mesas
    const mesaGeo = jitterGeo(new THREE.CylinderGeometry(0.72, 1, 1, 9, 3), rng, 0.16);
    mesaGeo.translate(0, 0.5, 0);
    const mesas = new THREE.InstancedMesh(mesaGeo, new THREE.MeshStandardMaterial({ roughness: 1, flatShading: true }), 14);
    for (let i = 0; i < 14; i++) {
      const { x, z } = sampleDesert();
      const w = rng.float(16, 38), h = rng.float(10, 24);
      dummy.position.set(x, terrainHeight(x, z) - 2.5, z);
      dummy.rotation.set(0, rng.float(Math.PI * 2), 0);
      dummy.scale.set(w, h, w * rng.float(0.7, 1.1));
      dummy.updateMatrix();
      mesas.setMatrixAt(i, dummy.matrix);
      mesas.setColorAt(i, col.setHSL(rng.float(0.04, 0.09), rng.float(0.4, 0.6), rng.float(0.32, 0.48)));
    }
    mesas.castShadow = true; mesas.receiveShadow = true;
    mesas.name = 'desert-mesas';
    g.add(mesas);
    // euphorbia cacti (merged column + arms)
    const trunk = new THREE.CylinderGeometry(0.16, 0.22, 2.3, 7);
    trunk.translate(0, 1.15, 0);
    const armL = new THREE.CylinderGeometry(0.09, 0.11, 0.8, 6);
    armL.rotateZ(1.1); armL.translate(-0.45, 1.35, 0);
    const armL2 = new THREE.CylinderGeometry(0.08, 0.1, 0.7, 6);
    armL2.translate(-0.72, 1.75, 0);
    const armR = new THREE.CylinderGeometry(0.09, 0.11, 0.9, 6);
    armR.rotateZ(-1.05); armR.translate(0.48, 1.6, 0);
    const armR2 = new THREE.CylinderGeometry(0.08, 0.1, 0.8, 6);
    armR2.translate(0.78, 2.05, 0);
    const cactusGeo = mergeGeometries([trunk, armL, armL2, armR, armR2]);
    const cacti = new THREE.InstancedMesh(cactusGeo, new THREE.MeshStandardMaterial({ color: 0x4a6b35, roughness: 0.9 }), 130);
    for (let i = 0; i < 130; i++) {
      const { x, z } = sampleDesert();
      dummy.position.set(x, terrainHeight(x, z) - 0.05, z);
      dummy.rotation.set(0, rng.float(Math.PI * 2), 0);
      const s = rng.float(0.8, 1.7);
      dummy.scale.set(s, s * rng.float(0.85, 1.25), s);
      dummy.updateMatrix();
      cacti.setMatrixAt(i, dummy.matrix);
      cacti.setColorAt(i, col.setHSL(0.26, rng.float(0.3, 0.45), rng.float(0.3, 0.45)));
    }
    cacti.castShadow = true;
    cacti.name = 'desert-cacti';
    g.add(cacti);
    // dry shrubs
    const shrubGeo = new THREE.IcosahedronGeometry(0.55, 0);
    shrubGeo.scale(1, 0.55, 1);
    const shrubs = new THREE.InstancedMesh(shrubGeo, new THREE.MeshStandardMaterial({ roughness: 1, flatShading: true }), 220);
    for (let i = 0; i < 220; i++) {
      const { x, z } = sampleDesert();
      dummy.position.set(x, terrainHeight(x, z) + 0.2, z);
      dummy.rotation.set(0, rng.float(Math.PI * 2), 0);
      const s = rng.float(0.5, 1.2);
      dummy.scale.set(s, s, s);
      dummy.updateMatrix();
      shrubs.setMatrixAt(i, dummy.matrix);
      shrubs.setColorAt(i, col.setHSL(rng.float(0.12, 0.18), rng.float(0.25, 0.4), rng.float(0.26, 0.36)));
    }
    shrubs.name = 'desert-shrubs';
    g.add(shrubs);
    this.group.add(g);
  }

  // --- Drifting valley mist sheets -------------------------------------------------------
  buildMistBands() {
    const cv = document.createElement('canvas');
    cv.width = cv.height = 256;
    const ctx = cv.getContext('2d');
    const grad = ctx.createRadialGradient(128, 128, 10, 128, 128, 128);
    grad.addColorStop(0, 'rgba(255,255,255,0.85)');
    grad.addColorStop(0.6, 'rgba(255,255,255,0.35)');
    grad.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 256, 256);
    const tex = new THREE.CanvasTexture(cv);
    const spots = [
      { x: LAKE.x, z: LAKE.z, s: 95 }, { x: -20, z: -30, s: 80 },
      { x: 40, z: 60, s: 85 }, { x: -120, z: -40, s: 90 }, { x: 90, z: -90, s: 85 },
    ];
    for (const s of spots) {
      const geo = new THREE.PlaneGeometry(s.s, s.s * 0.45);
      geo.rotateX(-Math.PI / 2);
      const mat = new THREE.MeshBasicMaterial({
        map: tex, transparent: true, opacity: 0.16, depthWrite: false, color: 0xdfe8dd,
      });
      const m = new THREE.Mesh(geo, mat);
      m.position.set(s.x, terrainHeight(s.x, s.z) + 2.6, s.z);
      m.renderOrder = 4;
      m.userData.ph = this.rng.float(6.28);
      this.group.add(m);
      this.mists.push(m);
    }
  }

  update(dt, t) {
    for (const mat of this.fallsMats) mat.uniforms.uTime.value = t;
    for (const f of this.flickers) {
      f.light.intensity = f.base * (0.84 + 0.16 * Math.sin(t * 11 + f.ph) + 0.1 * Math.sin(t * 23 + f.ph * 2));
    }
    if (this._flames) {
      const s = 1 + Math.sin(t * 9.3) * 0.14 + Math.sin(t * 17.7) * 0.07;
      this._flames[0].scale.set(s, 2 - s, s);
      this._flames[1].scale.set(2 - s, s, 2 - s);
    }
    if (this._smoke) {
      const attr = this._smoke.geometry.attributes.position;
      for (let i = 0; i < this._smokeBase.length; i++) {
        const b = this._smokeBase[i];
        const rise = (b.rise + t * 0.09) % 1;
        attr.setXYZ(i,
          -28 + Math.sin(t * 0.6 + b.ph) * 0.3 * rise + rise * 1.2,
          terrainHeight(-28, 112) + 1.1 + rise * 4.2,
          112 + Math.cos(t * 0.5 + b.ph) * 0.3 * rise);
      }
      attr.needsUpdate = true;
    }
    if (this._wfMist) {
      const attr = this._wfMist.geometry.attributes.position;
      for (let i = 0; i < this._wfMistBase.length; i++) {
        const b = this._wfMistBase[i];
        const rise = (i * 0.37 + t * 0.12) % 1;
        attr.setXYZ(i, b.x + Math.sin(t * 0.8 + b.ph) * 0.5, b.y + rise * 1.6, b.z + Math.cos(t * 0.6 + b.ph) * 0.5);
      }
      attr.needsUpdate = true;
      this._wfMistMat.opacity = 0.13 + 0.05 * Math.sin(t * 0.9);
    }
    for (const m of this.mists) {
      m.rotation.y += dt * 0.008;
    }
  }
}

function std0(color) {
  return new THREE.MeshStandardMaterial({ color, roughness: 1 });
}
