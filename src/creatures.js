import * as THREE from 'three';
import { RNG, clamp } from './utils.js';
import { terrainHeight, creekX, creekDist, waterLevelAt, LAKE } from './terrain.js';

// Living-world creatures: behaviour-driven birds, deer, creek fish,
// butterflies and firefly/dust motes. All procedural, all cheap.
// Deer follow a graze -> walk -> alert -> flee state machine and react to
// the player's distance, which is what makes the world feel inhabited.

function std(color, rough = 0.9) {
  return new THREE.MeshStandardMaterial({ color, roughness: rough, metalness: 0 });
}

export class LivingWorld {
  constructor(scene, seed = 777) {
    this.rng = new RNG(seed);
    this.group = new THREE.Group();
    this.group.name = 'living-world';
    scene.add(this.group);
    this.buildBirds();
    this.buildDeer();
    this.buildElephants();
    this.buildPeople();
    this.buildFish();
    this.buildButterflies();
    this.buildMotes();
  }

  // --- Birds: three circling flocks with flapping wings ----------------------
  buildBirds() {
    this.flocks = [];
    const centers = [
      { c: new THREE.Vector3(LAKE.x, 24, LAKE.z), r: 42, speed: 0.055, ph: 0 },
      { c: new THREE.Vector3(creekX(-40), 20, -40), r: 34, speed: 0.07, ph: 2.1 },
      { c: new THREE.Vector3(55, 27, -55), r: 38, speed: 0.048, ph: 4.0 },
    ];
    const bodyMat = std(0xe8e6df, 0.8);
    const wingMat = new THREE.MeshStandardMaterial({ color: 0xcfd4d8, roughness: 0.9, side: THREE.DoubleSide });
    const darkMat = std(0x5a5e63, 0.9);
    for (const fc of centers) {
      const flock = new THREE.Group();
      const birds = [];
      const n = 7;
      for (let i = 0; i < n; i++) {
        const bird = new THREE.Group();
        const matSel = this.rng.chance(0.3) ? darkMat : bodyMat;
        const bodyGeo = new THREE.ConeGeometry(0.13, 0.68, 6);
        bodyGeo.rotateX(Math.PI / 2);
        const body = new THREE.Mesh(bodyGeo, matSel);
        bird.add(body);
        const mkWing = (side) => {
          const g = new THREE.PlaneGeometry(1.05, 0.3);
          g.translate(side * 0.55, 0, 0);
          g.rotateX(-Math.PI / 2);
          const m = new THREE.Mesh(g, wingMat);
          return m;
        };
        const wl = mkWing(-1), wr = mkWing(1);
        bird.add(wl, wr);
        const side = i === 0 ? 0 : (i % 2 ? 1 : -1);
        const rank = Math.ceil(i / 2);
        bird.position.set(side * rank * 1.5, rank * 0.35, -rank * 1.6);
        flock.add(bird);
        birds.push({ wl, wr, ph: this.rng.float(6.28) });
      }
      this.group.add(flock);
      this.flocks.push({ fc, flock, birds });
    }
  }

  // --- Deer -------------------------------------------------------------------
  buildDeer() {
    this.deer = [];
    const anchors = [
      new THREE.Vector3(-68, 0, 26), new THREE.Vector3(-12, 0, -6),
      new THREE.Vector3(-42, 0, 88), new THREE.Vector3(58, 0, -48),
      new THREE.Vector3(-30, 0, -60), new THREE.Vector3(24, 0, 30),
    ];
    const coat = [std(0x8a6a4a), std(0x97775a), std(0x7d6046), std(0xe3ddd2), std(0x9a7a58)];
    const dark = std(0x4c3a28);
    for (let i = 0; i < 11; i++) { // 0-5 deer, 6-10 village goats (scaled below)
      const g = new THREE.Group();
      const mat = coat[i % coat.length];
      const torso = new THREE.Mesh(new THREE.SphereGeometry(0.5, 10, 8), mat);
      torso.scale.set(1, 0.95, 1.9);
      torso.position.y = 1.05;
      torso.castShadow = true;
      g.add(torso);
      const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.17, 0.75, 7), mat);
      neck.position.set(0, 1.42, 0.78);
      neck.rotation.x = -0.65;
      g.add(neck);
      const headG = new THREE.Group();
      headG.position.set(0, 1.74, 1.02);
      const head = new THREE.Mesh(new THREE.SphereGeometry(0.21, 8, 7), mat);
      head.scale.set(0.75, 0.85, 1.5);
      headG.add(head);
      const muzzle = new THREE.Mesh(new THREE.ConeGeometry(0.09, 0.3, 6), dark);
      muzzle.rotation.x = Math.PI / 2;
      muzzle.position.set(0, -0.05, 0.34);
      headG.add(muzzle);
      for (const s of [-1, 1]) {
        const ear = new THREE.Mesh(new THREE.ConeGeometry(0.07, 0.24, 5), mat);
        ear.scale.set(1, 1, 0.45);
        ear.position.set(s * 0.17, 0.13, -0.05);
        ear.rotation.z = s * -0.7;
        headG.add(ear);
      }
      if (i % 2 === 0) {
        for (const s of [-1, 1]) {
          const ant = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.025, 0.55, 5), dark);
          ant.position.set(s * 0.1, 0.3, -0.08);
          ant.rotation.set(-0.5, 0, s * 0.45);
          headG.add(ant);
        }
      }
      g.add(headG);
      const tail = new THREE.Mesh(new THREE.ConeGeometry(0.08, 0.32, 6), dark);
      tail.position.set(0, 1.22, -0.95);
      tail.rotation.x = Math.PI * 0.82;
      g.add(tail);
      const legs = [];
      const legGeo = new THREE.CylinderGeometry(0.035, 0.05, 0.95, 6);
      legGeo.translate(0, -0.45, 0);
      for (const [lx, lz] of [[-0.2, 0.55], [0.2, 0.55], [-0.2, -0.55], [0.2, -0.55]]) {
        const leg = new THREE.Mesh(legGeo, mat);
        leg.position.set(lx, 0.95, lz);
        leg.castShadow = true;
        g.add(leg);
        legs.push(leg);
      }
      const anchor = i < 6 ? anchors[i % anchors.length]
        : new THREE.Vector3(-28 + this.rng.float(-6, 6), 0, 112 + this.rng.float(-6, 6));
      const px = anchor.x + this.rng.float(-8, 8), pz = anchor.z + this.rng.float(-8, 8);
      g.position.set(px, terrainHeight(px, pz), pz);
      if (i >= 6) g.scale.setScalar(0.55);
      this.group.add(g);
      this.deer.push({
        g, headG, legs, anchor,
        heading: this.rng.float(Math.PI * 2),
        state: 'graze', timer: this.rng.float(2, 8),
        phase: this.rng.float(6.28), target: null, speed: 0,
      });
    }
  }

  pickDeerTarget(d) {
    for (let t = 0; t < 12; t++) {
      const x = d.anchor.x + this.rng.float(-30, 30);
      const z = d.anchor.z + this.rng.float(-30, 30);
      if (Math.abs(x) > 190 || Math.abs(z) > 190) continue;
      if (Math.hypot(x - LAKE.x, z - LAKE.z) < LAKE.r + 7) continue;
      if (creekDist(x, z) < 4) continue;
      d.target = { x, z };
      return;
    }
    d.target = { x: d.anchor.x, z: d.anchor.z };
  }

  updateDeer(dt, t, playerPos) {
    for (const d of this.deer) {
      const p = d.g.position;
      const distP = Math.hypot(playerPos.x - p.x, playerPos.z - p.z);
      d.timer -= dt;
      let speed = 0, headPitch = 0.12, gait = 0;
      if (distP < 13) {
        d.state = 'flee';
        const away = Math.atan2(p.x - playerPos.x, p.z - playerPos.z);
        d.heading = turnToward(d.heading, away + Math.sin(t * 1.7 + d.phase) * 0.3, 3.2 * dt);
        speed = 8.2; gait = 11; headPitch = 0;
      } else if (d.state === 'flee') {
        d.state = 'alert'; d.timer = 2.5;
      } else if (d.state === 'alert') {
        headPitch = 0;
        if (d.timer <= 0) { d.state = 'graze'; d.timer = this.rng.float(3, 8); }
      } else if (d.state === 'graze') {
        headPitch = 0.95;
        if (d.timer <= 0) { d.state = 'walk'; this.pickDeerTarget(d); }
      } else if (d.state === 'walk') {
        if (!d.target) this.pickDeerTarget(d);
        const dx = d.target.x - p.x, dz = d.target.z - p.z;
        const dist = Math.hypot(dx, dz);
        if (dist < 1.2) { d.state = 'graze'; d.timer = this.rng.float(4, 10); }
        else {
          d.heading = turnToward(d.heading, Math.atan2(dx, dz), 1.6 * dt);
          speed = distP < 30 ? 2.6 : 1.5; gait = 5.2;
        }
      }
      if (speed > 0) {
        p.x += Math.sin(d.heading) * speed * dt;
        p.z += Math.cos(d.heading) * speed * dt;
        d.phase += dt * gait;
      }
      p.y = terrainHeight(p.x, p.z);
      d.g.rotation.y = d.heading;
      const swing = speed > 0 ? 1 : 0;
      d.legs.forEach((leg, li) => {
        const off = (li === 0 || li === 3) ? 0 : Math.PI;
        leg.rotation.x = Math.sin(d.phase + off) * 0.55 * swing;
      });
      d.headG.rotation.x += (headPitch - d.headG.rotation.x) * Math.min(1, dt * 4);
      d.headG.rotation.y = d.state === 'alert' ? Math.sin(t * 0.7 + d.phase) * 0.5 : 0;
    }
  }

  // --- Elephants (savanna wanderers) ----------------------------------------------
  buildElephants() {
    this.elephants = [];
    const grey = std(0x8d8d90, 0.95), dark = std(0x6d6d70, 0.95), ivory = std(0xe8e0cc, 0.6);
    const anchors = [[10, 125], [-35, 155], [65, 95]];
    for (let i = 0; i < 3; i++) {
      const g = new THREE.Group();
      const body = new THREE.Mesh(new THREE.SphereGeometry(1.5, 12, 10), grey);
      body.scale.set(1.05, 1, 1.55);
      body.position.y = 2.6;
      body.castShadow = true;
      g.add(body);
      const head = new THREE.Mesh(new THREE.SphereGeometry(0.95, 10, 8), grey);
      head.position.set(0, 3.05, 2.2);
      g.add(head);
      const trunkG = new THREE.Group();
      trunkG.position.set(0, 2.75, 2.95);
      const t1geo = new THREE.CylinderGeometry(0.13, 0.19, 1.15, 7);
      t1geo.translate(0, -0.55, 0);
      const t1 = new THREE.Mesh(t1geo, grey);
      t1.rotation.x = 0.3;
      trunkG.add(t1);
      const t2geo = new THREE.CylinderGeometry(0.08, 0.12, 0.9, 7);
      t2geo.translate(0, -0.45, 0);
      const t2 = new THREE.Mesh(t2geo, grey);
      t2.position.set(0, -0.95, 0.4);
      t2.rotation.x = -0.55;
      trunkG.add(t2);
      g.add(trunkG);
      const ears = [];
      for (const s of [-1, 1]) {
        const ear = new THREE.Mesh(new THREE.SphereGeometry(0.62, 8, 7), dark);
        ear.scale.set(0.22, 1, 1);
        ear.position.set(s * 0.88, 3.15, 1.95);
        ear.rotation.y = s * -0.25;
        g.add(ear);
        ears.push(ear);
        const tusk = new THREE.Mesh(new THREE.ConeGeometry(0.06, 0.75, 6), ivory);
        tusk.position.set(s * 0.34, 2.45, 3.05);
        tusk.rotation.x = 2.25;
        g.add(tusk);
      }
      const legs = [];
      const legGeo = new THREE.CylinderGeometry(0.2, 0.25, 1.9, 8);
      legGeo.translate(0, -0.95, 0);
      for (const [lx, lz] of [[-0.72, 1.0], [0.72, 1.0], [-0.72, -1.0], [0.72, -1.0]]) {
        const leg = new THREE.Mesh(legGeo, grey);
        leg.position.set(lx, 1.95, lz);
        leg.castShadow = true;
        g.add(leg);
        legs.push(leg);
      }
      const anchor = new THREE.Vector3(anchors[i][0], 0, anchors[i][1]);
      const px = anchor.x + this.rng.float(-10, 10), pz = anchor.z + this.rng.float(-10, 10);
      g.position.set(px, terrainHeight(px, pz), pz);
      this.group.add(g);
      this.elephants.push({
        g, trunkG, ears, legs, anchor,
        heading: this.rng.float(6.28), timer: this.rng.float(2, 7),
        phase: this.rng.float(6.28), target: null,
      });
    }
  }

  updateElephants(dt, t) {
    for (const e of this.elephants) {
      const p = e.g.position;
      e.timer -= dt;
      let moving = false;
      if (!e.target && e.timer <= 0) {
        for (let k = 0; k < 10; k++) {
          const x = e.anchor.x + this.rng.float(-45, 45), z = e.anchor.z + this.rng.float(-45, 45);
          if (Math.hypot(x - LAKE.x, z - LAKE.z) < LAKE.r + 10) continue;
          if (creekDist(x, z) < 5) continue;
          e.target = { x, z };
          break;
        }
        if (!e.target) e.target = { x: e.anchor.x, z: e.anchor.z };
      }
      if (e.target) {
        const dx = e.target.x - p.x, dz = e.target.z - p.z;
        const dist = Math.hypot(dx, dz);
        if (dist < 2) { e.target = null; e.timer = this.rng.float(5, 14); }
        else {
          e.heading = turnToward(e.heading, Math.atan2(dx, dz), 0.5 * dt);
          p.x += Math.sin(e.heading) * 1.15 * dt;
          p.z += Math.cos(e.heading) * 1.15 * dt;
          moving = true;
          e.phase += dt * 2.6;
        }
      }
      p.y = terrainHeight(p.x, p.z);
      e.g.rotation.y = e.heading;
      e.legs.forEach((leg, li) => {
        const off = (li === 0 || li === 3) ? 0 : Math.PI;
        leg.rotation.x = moving ? Math.sin(e.phase + off) * 0.32 : 0;
      });
      e.trunkG.rotation.x = 0.15 + Math.sin(t * 0.7 + e.phase) * 0.16;
      e.trunkG.rotation.y = Math.sin(t * 0.43 + e.phase) * 0.22;
      e.ears.forEach((ear, ei) => {
        ear.rotation.y = (ei === 0 ? 0.25 : -0.25) + Math.sin(t * 0.9 + e.phase + ei * 2) * 0.16 * (ei === 0 ? 1 : -1);
      });
    }
  }

  // --- People: villagers, children, city pedestrians --------------------------------
  buildPeople() {
    this.people = [];
    const skinM = std(0x6b4530), skinM2 = std(0x7d5138), skinM3 = std(0x5a3a28);
    const clothM = [std(0xb8542e), std(0x2e6da8), std(0x7a9a3c), std(0xc9a227), std(0x8a4a7a), std(0xd8d3c8)];
    const trouserM = [std(0x3c3c44), std(0x5a4a38), std(0x2e3c50)];
    const torsoGeo = new THREE.CylinderGeometry(0.145, 0.185, 0.62, 8);
    const headGeo = new THREE.SphereGeometry(0.14, 8, 7);
    const armGeo = new THREE.CylinderGeometry(0.04, 0.05, 0.58, 6);
    armGeo.translate(0, -0.28, 0);
    const legGeo = new THREE.CylinderGeometry(0.055, 0.07, 0.8, 6);
    legGeo.translate(0, -0.4, 0);
    const skins = [skinM, skinM2, skinM3];
    const makePerson = (cloth, skin, trousers, scale = 1) => {
      const g = new THREE.Group();
      const torso = new THREE.Mesh(torsoGeo, cloth);
      torso.position.y = 1.08;
      torso.castShadow = true;
      g.add(torso);
      const head = new THREE.Mesh(headGeo, skin);
      head.position.y = 1.56;
      g.add(head);
      const mkArm = (s) => {
        const a = new THREE.Mesh(armGeo, cloth);
        a.position.set(s * 0.22, 1.32, 0);
        a.rotation.z = s * 0.14;
        g.add(a);
        return a;
      };
      const mkLeg = (s) => {
        const l = new THREE.Mesh(legGeo, trousers);
        l.position.set(s * 0.09, 0.82, 0);
        g.add(l);
        return l;
      };
      const armL = mkArm(-1), armR = mkArm(1), legL = mkLeg(-1), legR = mkLeg(1);
      g.scale.setScalar(scale);
      return { g, armL, armR, legL, legR, head };
    };
    const addWalker = (pts, speed, scale = 1, loop = true) => {
      const i = this.people.length;
      const parts = makePerson(
        clothM[Math.floor(this.rng.next() * clothM.length) % clothM.length],
        skins[i % skins.length],
        trouserM[i % trouserM.length], scale);
      const p0 = pts[0];
      parts.g.position.set(p0.x, terrainHeight(p0.x, p0.z), p0.z);
      this.group.add(parts.g);
      this.people.push({
        ...parts, pts, seg: 0, dir: 1, loop, speed,
        phase: this.rng.float(6.28), standing: false, scale,
      });
    };
    const addStander = (x, z, faceRad, scale = 1) => {
      const i = this.people.length;
      const parts = makePerson(
        clothM[Math.floor(this.rng.next() * clothM.length) % clothM.length],
        skins[i % skins.length],
        trouserM[i % trouserM.length], scale);
      parts.g.position.set(x, terrainHeight(x, z), z);
      parts.g.rotation.y = faceRad;
      this.group.add(parts.g);
      this.people.push({ ...parts, standing: true, phase: this.rng.float(6.28), scale });
    };
    // Village life around the fire (-28, 112)
    const V = new THREE.Vector3(-28, 0, 112);
    for (let i = 0; i < 5; i++) {
      const pts = [];
      for (let k = 0; k < 5; k++) {
        const a = (k / 5) * Math.PI * 2 + i;
        pts.push(new THREE.Vector3(V.x + Math.cos(a) * this.rng.float(5, 11), 0, V.z + Math.sin(a) * this.rng.float(5, 11)));
      }
      addWalker(pts, this.rng.float(0.8, 1.2), i < 2 ? 0.62 : 1);
    }
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2 + 0.7;
      addStander(V.x + Math.cos(a) * 2.2, V.z + Math.sin(a) * 2.2, Math.atan2(-Math.cos(a), -Math.sin(a)));
    }
    // City pedestrians along the main street diagonal
    const A = new THREE.Vector3(138, 0, -128), B = new THREE.Vector3(230, 0, -222);
    for (let i = 0; i < 10; i++) {
      const f = this.rng.next();
      const p = A.clone().lerp(B, f);
      const pts = [A.clone(), B.clone()];
      addWalker(pts, this.rng.float(1.0, 1.6), 1, false);
      const person = this.people[this.people.length - 1];
      person.g.position.set(p.x + this.rng.float(-3, 3), terrainHeight(p.x, p.z), p.z + this.rng.float(-3, 3));
      person.seg = f < 0.5 ? 0 : 1;
      person.dir = f < 0.5 ? 1 : -1;
    }
  }

  updatePeople(dt, t) {
    for (const p of this.people) {
      if (p.standing) {
        p.g.position.y = terrainHeight(p.g.position.x, p.g.position.z);
        p.head.rotation.y = Math.sin(t * 0.5 + p.phase) * 0.55;
        p.armL.rotation.x = Math.sin(t * 0.8 + p.phase) * 0.12;
        p.armR.rotation.x = Math.sin(t * 0.8 + p.phase + 1.4) * 0.12;
        continue;
      }
      const target = p.pts[p.seg + p.dir] !== undefined ? p.pts[p.seg + p.dir] : p.pts[p.seg];
      const pos = p.g.position;
      const dx = target.x - pos.x, dz = target.z - pos.z;
      const dist = Math.hypot(dx, dz);
      if (dist < 0.6) {
        if (p.loop) {
          p.seg += p.dir;
          if (p.seg >= p.pts.length - 1) { p.seg = p.pts.length - 1; p.dir = -1; }
          if (p.seg <= 0) { p.seg = 0; p.dir = 1; }
        } else {
          p.seg += p.dir;
          if (p.seg >= p.pts.length - 1) { p.seg = p.pts.length - 1; p.dir = -1; }
          if (p.seg <= 0) { p.seg = 0; p.dir = 1; }
        }
        continue;
      }
      const heading = Math.atan2(dx, dz);
      p.g.rotation.y = heading;
      pos.x += Math.sin(heading) * p.speed * dt;
      pos.z += Math.cos(heading) * p.speed * dt;
      p.phase += dt * p.speed * 4.4;
      pos.y = terrainHeight(pos.x, pos.z) + Math.abs(Math.sin(p.phase)) * 0.04;
      p.legL.rotation.x = Math.sin(p.phase) * 0.5;
      p.legR.rotation.x = Math.sin(p.phase + Math.PI) * 0.5;
      p.armL.rotation.x = Math.sin(p.phase + Math.PI) * 0.35;
      p.armR.rotation.x = Math.sin(p.phase) * 0.35;
    }
  }

  // --- Creek fish ---------------------------------------------------------------
  buildFish() {
    this.fish = [];
    const mats = [std(0x9db3a8, 0.5), std(0x8a6f4d, 0.55)];
    const geo = new THREE.ConeGeometry(0.07, 0.42, 6);
    geo.rotateX(Math.PI / 2);
    for (let i = 0; i < 14; i++) {
      const m = new THREE.Mesh(geo, mats[i % 2]);
      this.group.add(m);
      this.fish.push({
        m, z: this.rng.float(-150, 150), dir: this.rng.chance(0.5) ? 1 : -1,
        speed: this.rng.float(0.7, 1.5), ph: this.rng.float(6.28), off: this.rng.float(-1.6, 1.6),
      });
    }
  }

  updateFish(dt, t) {
    for (const f of this.fish) {
      f.z += f.dir * f.speed * dt * (1 + 0.3 * Math.sin(t * 0.7 + f.ph));
      if (f.z > 175) { f.z = -175; }
      if (f.z < -175) { f.z = 175; }
      const wig = Math.sin(t * 3 + f.ph) * 0.9;
      const x = creekX(f.z) + Math.sin(f.z * 0.08 + f.ph) * 1.1 + f.off * 0.4;
      const y = waterLevelAt(f.z) - 0.3 + Math.sin(t * 1.8 + f.ph) * 0.05;
      f.m.position.set(x, y, f.z);
      const nz = f.z + f.dir * 2;
      const nx = creekX(nz) + Math.sin(nz * 0.08 + f.ph) * 1.1 + f.off * 0.4;
      f.m.lookAt(nx, y, nz);
      f.m.rotation.z += Math.sin(t * 6 + f.ph) * 0.18;
    }
  }

  // --- Butterflies ----------------------------------------------------------------
  buildButterflies() {
    this.butterflies = [];
    const anchors = [
      new THREE.Vector3(-15, 0, 36), new THREE.Vector3(-52, 0, 92),
      new THREE.Vector3(-66, 0, 30), new THREE.Vector3(creekX(20) - 6, 0, 20),
    ];
    const cols = [0xe08a3c, 0xf2ead8, 0x7fa8d8, 0xe0b93c];
    for (let i = 0; i < 10; i++) {
      const g = new THREE.Group();
      const mat = new THREE.MeshBasicMaterial({ color: cols[i % cols.length], side: THREE.DoubleSide });
      const mkWing = (s) => {
        const geo = new THREE.PlaneGeometry(0.17, 0.13);
        geo.translate(s * 0.085, 0, 0);
        geo.rotateX(-Math.PI / 2);
        return new THREE.Mesh(geo, mat);
      };
      const wl = mkWing(-1), wr = mkWing(1);
      g.add(wl, wr);
      this.group.add(g);
      this.butterflies.push({
        g, wl, wr,
        anchor: anchors[i % anchors.length].clone(),
        ph: this.rng.float(6.28), r1: this.rng.float(2.5, 6), r2: this.rng.float(2, 5),
        sp: this.rng.float(0.25, 0.5),
      });
    }
  }

  updateButterflies(t) {
    for (const b of this.butterflies) {
      const a = b.anchor;
      const x = a.x + Math.sin(t * b.sp + b.ph) * b.r1 + Math.sin(t * 1.7 + b.ph) * 0.4;
      const z = a.z + Math.cos(t * b.sp * 0.83 + b.ph) * b.r2;
      const y = terrainHeight(x, z) + 1.1 + Math.sin(t * 1.3 + b.ph * 2) * 0.45;
      const nx = a.x + Math.sin((t + 0.08) * b.sp + b.ph) * b.r1;
      const nz = a.z + Math.cos((t + 0.08) * b.sp * 0.83 + b.ph) * b.r2;
      b.g.position.set(x, y, z);
      b.g.lookAt(nx, y, nz);
      const flap = Math.sin(t * 17 + b.ph * 3) * 0.95;
      b.wr.rotation.z = flap;
      b.wl.rotation.z = -flap;
    }
  }

  // --- Fireflies / drifting motes ---------------------------------------------------
  buildMotes() {
    const N = 260;
    const pos = new Float32Array(N * 3);
    this.moteBase = [];
    for (let i = 0; i < N; i++) {
      const x = this.rng.float(-170, 170), z = this.rng.float(-170, 170);
      const y = terrainHeight(x, z) + this.rng.float(0.4, 5);
      pos.set([x, y, z], i * 3);
      this.moteBase.push({ x, y, z, ph: this.rng.float(6.28) });
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    this.moteMat = new THREE.PointsMaterial({
      color: 0xffe9a8, size: 0.14, transparent: true, opacity: 0.15,
      blending: THREE.AdditiveBlending, depthWrite: false, sizeAttenuation: true,
    });
    this.motes = new THREE.Points(geo, this.moteMat);
    this.motes.frustumCulled = false;
    this.group.add(this.motes);
  }

  updateMotes(t, duskFactor) {
    const attr = this.motes.geometry.attributes.position;
    for (let i = 0; i < this.moteBase.length; i++) {
      const b = this.moteBase[i];
      attr.setXYZ(i,
        b.x + Math.sin(t * 0.23 + b.ph) * 1.6,
        b.y + Math.sin(t * 0.5 + b.ph * 2) * 0.5,
        b.z + Math.cos(t * 0.19 + b.ph) * 1.6);
    }
    attr.needsUpdate = true;
    const pulse = 0.7 + 0.3 * Math.sin(t * 1.4);
    this.moteMat.opacity = Math.max(0.14, duskFactor * 0.85) * pulse;
  }

  update(dt, t, playerPos, duskFactor = 0) {
    for (const f of this.flocks) {
      const a = t * f.fc.speed * 6.28 + f.fc.ph;
      f.flock.position.set(
        f.fc.c.x + Math.cos(a) * f.fc.r,
        f.fc.c.y + Math.sin(t * 0.4 + f.fc.ph) * 2,
        f.fc.c.z + Math.sin(a) * f.fc.r);
      const vx = -Math.sin(a), vz = Math.cos(a);
      f.flock.rotation.y = Math.atan2(vx, vz);
      for (const b of f.birds) {
        const flap = Math.sin(t * 9 + b.ph) * 0.75;
        b.wr.rotation.z = flap;
        b.wl.rotation.z = -flap;
      }
    }
    this.updateDeer(dt, t, playerPos);
    this.updateElephants(dt, t);
    this.updatePeople(dt, t);
    this.updateFish(dt, t);
    this.updateButterflies(t);
    this.updateMotes(t, duskFactor);
    return;
    void clamp;
  }
}

function turnToward(cur, target, maxStep) {
  let d = target - cur;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return cur + clamp(d, -maxStep, maxStep);
}
