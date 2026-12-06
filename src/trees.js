import * as THREE from 'three';
import { RNG, clamp } from './utils.js';

// ---------------------------------------------------------------------------
// Procedural botanical growth.
//
// Each tree is grown individually from its own seed:
//  - a curved, tapering trunk with root flare and buttress roots
//  - recursive scaffold limbs and secondary/tertiary branchlets
//  - species rules for branch angle, droop, whorling, depth and crown shape
//  - foliage scattered at branch tips and along outer branchlets, with
//    per-leaf size, orientation, fold and colour variation
// The resulting wood + foliage are plain BufferGeometry, merged per chunk by
// the caller. No geometry is shared between trees.
// ---------------------------------------------------------------------------

export const SPECIES = {
  redwood: {
    label: 'Giant redwood', height: [42, 62], trunkR: [1.35, 2.2], trunkSeg: 0.9,
    maxDepth: 3, branchAngle: 1.12, branchLen: 0.62, branchProb: 0.20,
    upBias: 0.10, wander: 0.045, droop: 0.015, scaffold: 9, scaffoldStart: 0.34, scaffoldLen: [6, 11], maxBranches: 300,
    leafKind: 'needle', leafSize: [0.9, 1.7], spraySize: [1.2, 2.1], clusterPerTip: 3, clusterR: 1.8,
    color: [0x2e5226, 0x4a7a34], woodTint: [0.72, 0.62, 0.55], bark: 'redwood',
  },
  oak: {
    label: 'Oak', height: [10, 17], trunkR: [0.5, 0.85], trunkSeg: 0.7,
    maxDepth: 5, branchAngle: 0.72, branchLen: 0.66, branchProb: 0.22,
    upBias: 0.16, wander: 0.10, droop: 0.02, scaffold: 5, scaffoldStart: 0.42, scaffoldLen: [4, 7.5], maxBranches: 340,
    leafKind: 'oak', leafSize: [0.42, 0.72], spraySize: [0.8, 1.45], clusterPerTip: 3, clusterR: 1.0,
    color: [0x4c7229, 0x7fa843], woodTint: [0.85, 0.8, 0.74], bark: 'oak',
  },
  pine: {
    label: 'Pine', height: [24, 38], trunkR: [0.4, 0.65], trunkSeg: 0.8,
    maxDepth: 3, branchAngle: 1.38, branchLen: 0.62, branchProb: 0.18,
    upBias: 0.05, wander: 0.04, droop: 0.16, scaffold: 16, scaffoldStart: 0.30, scaffoldLen: [3.2, 6.2], maxBranches: 280,
    leafKind: 'needle', leafSize: [0.8, 1.4], spraySize: [1.05, 1.85], clusterPerTip: 3, clusterR: 1.4,
    color: [0x2c5427, 0x51753a], woodTint: [0.8, 0.7, 0.62], bark: 'pine',
  },
  birch: {
    label: 'Birch', height: [13, 22], trunkR: [0.2, 0.38], trunkSeg: 0.6,
    maxDepth: 4, branchAngle: 0.58, branchLen: 0.62, branchProb: 0.24,
    upBias: 0.18, wander: 0.07, droop: 0.06, scaffold: 4, scaffoldStart: 0.38, scaffoldLen: [2.4, 4.6], maxBranches: 320,
    leafKind: 'birch', leafSize: [0.34, 0.58], spraySize: [0.75, 1.25], clusterPerTip: 2, clusterR: 1.05,
    color: [0x6da344, 0x9cc46a], woodTint: [1, 1, 1], bark: 'birch',
  },
  maple: {
    label: 'Maple (small woodland)', height: [7, 13], trunkR: [0.3, 0.52], trunkSeg: 0.6,
    maxDepth: 4, branchAngle: 0.85, branchLen: 0.64, branchProb: 0.22,
    upBias: 0.20, wander: 0.10, droop: 0.03, scaffold: 5, scaffoldStart: 0.40, scaffoldLen: [2.2, 4.2], maxBranches: 320,
    leafKind: 'maple', leafSize: [0.4, 0.66], spraySize: [0.85, 1.4], clusterPerTip: 3, clusterR: 1.0,
    color: [0x5d8a33, 0x93b04d], woodTint: [0.88, 0.84, 0.78], bark: 'maple',
  },
  acacia: {
    label: 'Acacia (flat-top)', height: [6, 10.5], trunkR: [0.35, 0.62], trunkSeg: 0.55,
    maxDepth: 3, branchAngle: 1.32, branchLen: 0.7, branchProb: 0.20,
    upBias: 0.05, wander: 0.09, droop: 0.02, scaffold: 5, scaffoldStart: 0.22, scaffoldLen: [3.5, 6], maxBranches: 260,
    leafKind: 'oak', leafSize: [0.4, 0.65], spraySize: [1.3, 2.2], clusterPerTip: 3, clusterR: 1.7, flatTop: true,
    color: [0x5d6b33, 0x8a9455], woodTint: [0.8, 0.72, 0.62], bark: 'oak',
  },
};

class Accumulator {
  constructor() {
    this.pos = []; this.nor = []; this.uv = []; this.col = [];
    this.sway = []; this.idx = [];
  }
  quad(a, b, c, d, ca, cb, cc, cd, uvs, sa, sb, sc, sd, na, nb, nc, nd) {
    const base = this.pos.length / 3;
    for (const [p, col, uv, s, n] of [[a, ca, uvs[0], sa, na], [b, cb, uvs[1], sb, nb], [c, cc, uvs[2], sc, nc], [d, cd, uvs[3], sd, nd]]) {
      this.pos.push(p.x, p.y, p.z);
      this.nor.push(n.x, n.y, n.z);
      this.col.push(col[0], col[1], col[2]);
      this.uv.push(uv[0], uv[1]);
      this.sway.push(s);
    }
    this.idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
  }
  tube(pointsIn, radiiIn, radial, tint, vScale = 0.55, uRepeat = 2) {
    if (pointsIn.length < 2) return;
    // Decimate rings for rendering (growth keeps finer resolution).
    let points = pointsIn, radii = radiiIn;
    if (pointsIn.length > 7) {
      points = []; radii = [];
      for (let i = 0; i < pointsIn.length; i += 2) { points.push(pointsIn[i]); radii.push(radiiIn[i]); }
      if (points[points.length - 1] !== pointsIn[pointsIn.length - 1]) {
        points.push(pointsIn[pointsIn.length - 1]); radii.push(radiiIn[radiiIn.length - 1]);
      }
    }
    const rings = [];
    let length = 0;
    const up0 = Math.abs(points[1].clone().sub(points[0]).normalize().y) > 0.9
      ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(0, 1, 0);
    for (let i = 0; i < points.length; i++) {
      const p = points[i];
      const tan = (i === 0 ? points[1].clone().sub(p) : i === points.length - 1 ? p.clone().sub(points[i - 1]) : points[i + 1].clone().sub(points[i - 1])).normalize();
      if (i > 0) length += p.distanceTo(points[i - 1]);
      const side = new THREE.Vector3().crossVectors(tan, up0);
      if (side.lengthSq() < 1e-6) side.set(1, 0, 0); else side.normalize();
      const upv = new THREE.Vector3().crossVectors(side, tan).normalize();
      const ring = [];
      for (let j = 0; j <= radial; j++) {
        const a = (j / radial) * Math.PI * 2;
        const n = side.clone().multiplyScalar(Math.cos(a)).addScaledVector(upv, Math.sin(a));
        ring.push({
          pos: p.clone().addScaledVector(n, radii[i]),
          nor: n,
          uv: [(j / radial) * uRepeat, length * vScale],
        });
      }
      rings.push(ring);
    }
    for (let i = 0; i < rings.length - 1; i++) {
      for (let j = 0; j < radial; j++) {
        const a = rings[i][j], b = rings[i][j + 1], c = rings[i + 1][j + 1], d = rings[i + 1][j];
        const base = this.pos.length / 3;
        for (const v of [a, b, c, d]) {
          this.pos.push(v.pos.x, v.pos.y, v.pos.z);
          this.nor.push(v.nor.x, v.nor.y, v.nor.z);
          this.col.push(tint[0], tint[1], tint[2]);
          this.uv.push(v.uv[0], v.uv[1]);
          this.sway.push(0);
        }
        this.idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
      }
    }
    // tip cap: cone to a point slightly beyond the last ring
    const last = points[points.length - 1];
    const tan = last.clone().sub(points[points.length - 2]).normalize();
    const tip = last.clone().addScaledVector(tan, Math.max(0.06, radii[radii.length - 1] * 1.4));
    const ring = rings[rings.length - 1];
    for (let j = 0; j < radial; j++) {
      const a = ring[j], b = ring[j + 1];
      const base = this.pos.length / 3;
      for (const [p, n, uv] of [[a.pos, a.nor, a.uv], [b.pos, b.nor, b.uv], [tip, tan, [0, length * vScale + 0.2]]]) {
        this.pos.push(p.x, p.y, p.z);
        this.nor.push(n.x, n.y, n.z);
        this.col.push(tint[0], tint[1], tint[2]);
        this.uv.push(uv[0], uv[1]);
        this.sway.push(0);
      }
      this.idx.push(base, base + 1, base + 2);
    }
  }
  build() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nor, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
    g.setAttribute('aSway', new THREE.Float32BufferAttribute(this.sway, 1));
    g.setIndex(this.idx);
    return g;
  }
}

function basisFromDir(dir) {
  const up = Math.abs(dir.y) > 0.9 ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(0, 1, 0);
  const s = new THREE.Vector3().crossVectors(dir, up).normalize();
  const u = new THREE.Vector3().crossVectors(s, dir).normalize();
  return [s, u];
}
function rotateDir(dir, azimuth, polar, rng) {
  const [s, u] = basisFromDir(dir);
  const local = new THREE.Vector3(
    Math.sin(polar) * Math.cos(azimuth),
    Math.cos(polar),
    Math.sin(polar) * Math.sin(azimuth));
  return s.multiplyScalar(local.x).addScaledVector(u, local.y)
    .addScaledVector(dir, local.z).normalize();
}

export function buildTree(speciesKey, seed, base, groundY, opts = {}) {
  const sp = SPECIES[speciesKey];
  const maxDepth = opts.depthCap !== undefined ? Math.min(sp.maxDepth, opts.depthCap) : sp.maxDepth;
  const rng = new RNG(seed);
  const leafScale = opts.leafScale ?? 1;
  const height = rng.float(sp.height[0], sp.height[1]);
  const trunkR0 = rng.float(sp.trunkR[0], sp.trunkR[1]);
  const branches = []; // {points, radii, depth, dead}
  const tips = [];     // foliage anchors
  let branchCount = 0;
  const lean = new THREE.Vector3(rng.float(-1, 1), 0, rng.float(-1, 1)).multiplyScalar(height * 0.06);

  function grow(start, dir, len, r0, depth, dead = false) {
    branchCount++;
    const step = depth === 0 ? sp.trunkSeg : Math.max(0.12, len / 12);
    const steps = Math.max(2, Math.ceil(len / step));
    const pts = [start.clone()];
    const radii = [r0];
    const d = dir.clone();
    const pos = start.clone();
    const scaffoldAt = new Set();
    if (depth === 0) {
      for (let i = 0; i < sp.scaffold; i++) {
        const frac = sp.scaffoldStart + (0.92 - sp.scaffoldStart) * (sp.scaffold <= 1 ? 0 : i / (sp.scaffold - 1)) + rng.float(-0.015, 0.015);
        scaffoldAt.add(clamp(1 + Math.floor((steps - 2) * frac), 1, steps - 1));
      }
    }
    let lenAcc = 0;
    let children = 0;
    for (let i = 1; i <= steps; i++) {
      const t = i / steps;
      // wander + upward phototropism (negated for drooping pine limbs)
      const wob = depth === 0 ? (speciesKey === 'birch' ? 0.18 : 0.45) : 1;
      d.x += rng.gaussian() * sp.wander * wob;
      d.z += rng.gaussian() * sp.wander * wob;
      d.y += (sp.upBias * (depth === 0 ? 1.4 : 1) - sp.droop * (depth > 0 ? 1 : 0)) * step * 0.55;
      if (sp.flatTop && depth === 1) d.y *= 0.35; // umbrella limbs run horizontal
      if (depth === 0) d.addScaledVector(lean, t * 0.002);
      d.normalize();
      pos.addScaledVector(d, step);
      lenAcc += step;
      pts.push(pos.clone());
      const taper = Math.pow(1 - t, depth === 0 ? 0.75 : 0.62);
      const bulge = 1 + (i % 3 === 0 ? 0.12 : 0);
      radii.push(Math.max(0.012, r0 * taper * bulge));
      // child branches
      if (depth < maxDepth && !dead && branchCount < sp.maxBranches) {
        let spawn = false;
        if (depth === 0) spawn = scaffoldAt.has(i);
        else spawn = children < 3 && i >= 1 && i < steps && rng.chance(sp.branchProb * (depth >= 3 ? 1.35 : 1));
        if (spawn) {
          children++;
          const az = rng.float(Math.PI * 2);
          const polar = sp.branchAngle * rng.float(0.75, 1.2) * (depth === 0 ? rng.float(0.9, 1.15) : 1);
          const childDir = rotateDir(d, az, clamp(polar, 0.15, 1.65), rng);
          const childLen = depth === 0
            ? rng.float(sp.scaffoldLen[0], sp.scaffoldLen[1]) * clamp(1.3 - t * 0.85, 0.45, 1.3)
            : len * sp.branchLen * rng.float(0.6, 1.0);
          const childR = Math.max(0.02, r0 * (depth === 0 ? rng.float(0.34, 0.48) : rng.float(0.42, 0.6)) * (1 - t * 0.4));
          grow(pos.clone(), childDir, Math.max(0.6, childLen), childR, depth + 1, rng.chance(0.045));
        }
      }
    }
    branches.push({ points: pts, radii, depth, dead });
    tips.push({ pos: pos.clone(), dir: d.clone(), depth, dead });
    return pts;
  }

  const origin = new THREE.Vector3(base.x, groundY - 0.25, base.z);
  // Trunk: starts vertical, wanders and leans.
  const trunkDir = new THREE.Vector3(rng.float(-0.06, 0.06), 1, rng.float(-0.06, 0.06)).normalize();
  grow(origin, trunkDir, height, trunkR0, 0);

  // Roots: buttress flare + exposed surface roots.
  const rootCount = rng.int(4, 7);
  for (let i = 0; i < rootCount; i++) {
    const az = (i / rootCount) * Math.PI * 2 + rng.float(0.4);
    const dir = new THREE.Vector3(Math.cos(az), -0.18, Math.sin(az)).normalize();
    const pts = [new THREE.Vector3(base.x, groundY + trunkR0 * 0.42, base.z)];
    let p = pts[0].clone();
    const d = dir;
    const rLen = trunkR0 * rng.float(1.5, 2.5);
    const segs = 4;
    for (let s = 1; s <= segs; s++) {
      p = p.clone().addScaledVector(d, rLen / segs);
      p.y = Math.max(groundY - 0.18 + (1 - s / segs) * 0.12, p.y - 0.04);
      pts.push(p.clone());
    }
    const radii = pts.map((_, k) => trunkR0 * 0.30 * Math.pow(1 - k / segs, 0.8) + 0.02);
    branches.push({ points: pts, radii, depth: 99, dead: false });
  }

  // ---- wood geometry -------------------------------------------------------
  const wood = new Accumulator();
  for (const b of branches) {
    const radial = b.depth === 0 || b.radii[0] > 0.3 ? 8 : b.depth >= 3 ? 4 : 6;
    let tint = sp.woodTint;
    if (b.dead) tint = [0.62, 0.6, 0.58];
    else if (speciesKey === 'birch' && b.depth >= 2) tint = [0.34, 0.30, 0.28];
    else if (speciesKey === 'birch' && b.depth === 1) tint = [0.62, 0.58, 0.55];
    else if (b.depth >= 3) tint = [tint[0] * 0.8, tint[1] * 0.78, tint[2] * 0.74];
    const uRep = clamp(b.radii[0] * 5, 1, 5);
    wood.tube(b.points, b.radii, radial, tint, 0.5, uRep);
  }

  // ---- foliage geometry ----------------------------------------------------
  const fol = new Accumulator();
  const cA = new THREE.Color(sp.color[0]), cB = new THREE.Color(sp.color[1]);
  const tmpC = new THREE.Color();
  const isNeedle = sp.leafKind === 'needle';

  function addCard(center, dirOut, w, h) {
    // random orientation, biased outward from the branch
    const a = rng.float(Math.PI * 2), tilt = rng.float(-0.9, 0.9);
    const [s0, u0] = basisFromDir(dirOut);
    const longDir = s0.clone().multiplyScalar(Math.cos(a)).addScaledVector(u0, Math.sin(a))
      .addScaledVector(dirOut, tilt * 0.35).normalize();
    const [s1] = basisFromDir(longDir);
    const sideDir = s1;
    const nrm = new THREE.Vector3().crossVectors(sideDir, longDir).normalize();
    const corners = [
      center.clone().addScaledVector(longDir, -h / 2).addScaledVector(sideDir, -w / 2),
      center.clone().addScaledVector(longDir, -h / 2).addScaledVector(sideDir, w / 2),
      center.clone().addScaledVector(longDir, h / 2).addScaledVector(sideDir, w / 2),
      center.clone().addScaledVector(longDir, h / 2).addScaledVector(sideDir, -w / 2),
    ];
    // fold: pull side midpoints back along the leaf normal
    corners[1].addScaledVector(nrm, -w * 0.10);
    corners[3].addScaledVector(nrm, -w * 0.10);
    // colour: darker inside, sunlit at the top; occasional warm accent
    const sun = clamp(0.55 + center.y * 0.004 + rng.float(-0.25, 0.45), 0, 1);
    tmpC.copy(cA).lerp(cB, sun);
    if (rng.chance(0.035)) tmpC.offsetHSL(rng.float(-0.03, 0.06), 0.1, rng.float(0.02, 0.08));
    tmpC.offsetHSL(rng.float(-0.015, 0.015), rng.float(-0.08, 0.08), rng.float(-0.05, 0.05));
    const shade = rng.float(0.82, 1.08);
    const col = [tmpC.r * shade, tmpC.g * shade, tmpC.b * shade];
    const uvs = [[0, 0], [1, 0], [1, 1], [0, 1]];
    fol.quad(corners[0], corners[1], corners[2], corners[3],
      col, col, col, col, uvs, 0, 0.25, 1, 1, nrm, nrm, nrm, nrm);
  }

  function addLeaf(center, dirOut) {
    const size = rng.float(sp.leafSize[0], sp.leafSize[1]);
    addCard(center, dirOut, size * (isNeedle ? 1.5 : rng.float(0.8, 1.1)), size * rng.float(0.85, 1.15));
  }
  function addSpray(center, dirOut) {
    const size = rng.float(sp.spraySize[0], sp.spraySize[1]);
    addCard(center, dirOut, size, size * rng.float(0.8, 1.05));
  }

  for (const tip of tips) {
    if (tip.dead) continue;
    const clusters = Math.max(1, Math.round(sp.clusterPerTip * leafScale));
    for (let ci = 0; ci < clusters; ci++) {
      if (!rng.chance(Math.min(1, leafScale * 1.15))) continue;
      const center = tip.pos.clone().add(new THREE.Vector3(
        rng.gaussian() * sp.clusterR * 0.45,
        rng.gaussian() * sp.clusterR * 0.32 * (sp.flatTop ? 0.45 : 1) + sp.clusterR * 0.12,
        rng.gaussian() * sp.clusterR * 0.45));
      if (rng.chance(0.62)) {
        // Grouped spray card: dozens of leaves in one textured quad (canopy volume).
        const nSpray = rng.int(3, 4);
        for (let si = 0; si < nSpray; si++) {
          addSpray(center.clone().add(new THREE.Vector3(
            rng.gaussian() * sp.clusterR * 0.4,
            rng.gaussian() * sp.clusterR * 0.3,
            rng.gaussian() * sp.clusterR * 0.4)), tip.dir);
        }
      } else {
        const leavesHere = rng.int(4, 8);
        for (let li = 0; li < leavesHere; li++) {
          const p = center.clone().add(new THREE.Vector3(
            rng.gaussian() * sp.clusterR * 0.55,
            rng.gaussian() * sp.clusterR * 0.4,
            rng.gaussian() * sp.clusterR * 0.55));
          addLeaf(p, tip.dir);
        }
      }
    }
  }
  // Sparse interior filling along outer branchlets so canopies are not hollow.
  for (const b of branches) {
    if (b.depth < maxDepth - 1 || b.dead) continue;
    for (let i = 1; i < b.points.length - 1; i++) {
      if (!rng.chance(0.35 * leafScale)) continue;
      const p = b.points[i];
      const dir = p.clone().sub(b.points[i - 1]).normalize();
      for (let li = 0; li < 3; li++) addLeaf(p.clone().add(new THREE.Vector3(
        rng.float(-0.4, 0.4), rng.float(-0.1, 0.5), rng.float(-0.4, 0.4))), dir);
    }
  }
  // Redwoods/pines: short branchlet sprays near the crown get denser clusters.
  if (speciesKey === 'redwood' || speciesKey === 'pine') {
    for (const b of branches) {
      if (b.depth !== 1 && b.depth !== 2) continue;
      for (let i = Math.floor(b.points.length * 0.45); i < b.points.length; i++) {
        if (!rng.chance(0.5 * leafScale)) continue;
        const p = b.points[i];
        for (let li = 0; li < 3; li++) addSpray(p.clone().add(new THREE.Vector3(
          rng.float(-0.7, 0.7), rng.float(-0.2, 0.4), rng.float(-0.7, 0.7))),
          p.clone().sub(b.points[Math.max(0, i - 1)]).normalize());
      }
    }
  }

  let topY = groundY;
  for (const t of tips) topY = Math.max(topY, t.pos.y);
  return {
    wood: wood.build(),
    foliage: fol.build(),
    height: topY - groundY,
    topY,
    baseRadius: trunkR0,
    canopyCenter: new THREE.Vector3(base.x, groundY + (topY - groundY) * 0.72, base.z),
    tipCount: tips.length,
  };
}
