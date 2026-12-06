// Deterministic RNG + simplex-style value noise, shared by every generator.
export function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
export class RNG {
  constructor(seed) { this.next = mulberry32(seed); this.seed = seed; }
  float(a = 1, b) { const v = this.next(); return b === undefined ? v * a : a + v * (b - a); }
  int(a, b) { return Math.floor(this.float(a, b + 1)); }
  pick(arr) { return arr[Math.floor(this.next() * arr.length) % arr.length]; }
  chance(p) { return this.next() < p; }
  gaussian() { let u = 0, v = 0; while (!u) u = this.next(); while (!v) v = this.next(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v); }
  sign() { return this.next() < 0.5 ? -1 : 1; }
}

const P = new Uint8Array(512);
{
  const perm = [...Array(256).keys()];
  const r = mulberry32(1337);
  for (let i = 255; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [perm[i], perm[j]] = [perm[j], perm[i]]; }
  for (let i = 0; i < 512; i++) P[i] = perm[i & 255];
}
const GRAD = [[1,1],[-1,1],[1,-1],[-1,-1],[1,0],[-1,0],[0,1],[0,-1]];
function fade(t) { return t * t * t * (t * (t * 6 - 15) + 10); }
export function lerp(a, b, t) { return a + (b - a) * t; }
export function simplex2(x, y) {
  const F2 = 0.5 * (Math.sqrt(3) - 1), G2 = (3 - Math.sqrt(3)) / 6;
  const s = (x + y) * F2, i = Math.floor(x + s), j = Math.floor(y + s);
  const t = (i + j) * G2, x0 = x - (i - t), y0 = y - (j - t);
  const i1 = x0 > y0 ? 1 : 0, j1 = x0 > y0 ? 0 : 1;
  const x1 = x0 - i1 + G2, y1 = y0 - j1 + G2, x2 = x0 - 1 + 2 * G2, y2 = y0 - 1 + 2 * G2;
  const ii = i & 255, jj = j & 255;
  let n = 0;
  let t0 = 0.5 - x0 * x0 - y0 * y0;
  if (t0 > 0) { const g = GRAD[P[ii + P[jj]] % 8]; t0 *= t0; n += t0 * t0 * (g[0] * x0 + g[1] * y0); }
  let t1 = 0.5 - x1 * x1 - y1 * y1;
  if (t1 > 0) { const g = GRAD[P[ii + i1 + P[jj + j1]] % 8]; t1 *= t1; n += t1 * t1 * (g[0] * x1 + g[1] * y1); }
  let t2 = 0.5 - x2 * x2 - y2 * y2;
  if (t2 > 0) { const g = GRAD[P[ii + 1 + P[jj + 1]] % 8]; t2 *= t2; n += t2 * t2 * (g[0] * x2 + g[1] * y2); }
  return 70 * n; // ~[-1,1]
}
export function fbm2(x, y, octaves = 5, lacunarity = 2.02, gain = 0.5) {
  let amp = 1, freq = 1, sum = 0, norm = 0;
  for (let o = 0; o < octaves; o++) { sum += amp * simplex2(x * freq, y * freq); norm += amp; freq *= lacunarity; amp *= gain; }
  return sum / norm;
}
export function ridged2(x, y, octaves = 4) {
  let amp = 1, freq = 1, sum = 0, norm = 0;
  for (let o = 0; o < octaves; o++) { const n = 1 - Math.abs(simplex2(x * freq, y * freq)); sum += amp * n * n; norm += amp; freq *= 2.1; amp *= 0.5; }
  return sum / norm;
}
export const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
export const lerpN = (a, b, t) => a + (b - a) * t;
export const smoothstep = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };

function makeCanvas(w, h, fn) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  fn(c.getContext('2d'), w, h); return c;
}

/** Procedural bark: vertical furrows + plates + moss tint in crevices. */
export function barkTexture(seed = 7, base = [92, 72, 55], deep = [48, 38, 28], lichen = true) {
  const rng = new RNG(seed);
  const c = makeCanvas(256, 512, (g, w, h) => {
    g.fillStyle = `rgb(${base[0]},${base[1]},${base[2]})`; g.fillRect(0, 0, w, h);
    for (let x = 0; x < w; x++) {
      const n = 0.5 + 0.5 * simplex2(x * 0.09, 0);
      const dark = Math.pow(1 - n, 2);
      g.fillStyle = `rgba(${deep[0]},${deep[1]},${deep[2]},${0.25 + dark * 0.65})`;
      g.fillRect(x, 0, 1, h);
    }
    for (let i = 0; i < 2600; i++) {
      const x = rng.float(w), y = rng.float(h), len = rng.float(6, 42), wid = rng.float(1, 4);
      const shade = rng.float(-28, 34);
      g.fillStyle = `rgba(${base[0] + shade | 0},${base[1] + shade * 0.8 | 0},${base[2] + shade * 0.6 | 0},${rng.float(0.12, 0.5)})`;
      g.fillRect(x, y, wid, len);
    }
    // cracks
    g.strokeStyle = 'rgba(25,19,13,0.65)'; g.lineWidth = 1.4;
    for (let i = 0; i < 46; i++) {
      g.beginPath(); let x = rng.float(w), y = rng.float(h); g.moveTo(x, y);
      const segs = rng.int(4, 9);
      for (let s = 0; s < segs; s++) { x += rng.float(-10, 10); y += rng.float(14, 40); g.lineTo(x, y); }
      g.stroke();
    }
    if (base[0] > 200) {
      // birch lenticels: short horizontal dark dashes
      for (let i = 0; i < 320; i++) {
        g.fillStyle = `rgba(66,60,54,${rng.float(0.3, 0.65)})`;
        g.fillRect(rng.float(w), rng.float(h), rng.float(4, 15), rng.float(1, 2.4));
      }
    }
    if (lichen) for (let i = 0; i < 260; i++) {
      const x = rng.float(w), y = rng.float(h), r = rng.float(1.5, 8);
      g.fillStyle = `rgba(${110 + rng.int(0, 40)},${130 + rng.int(0, 30)},${80 + rng.int(0, 30)},${rng.float(0.08, 0.3)})`;
      g.beginPath(); g.arc(x, y, r, 0, 7); g.fill();
    }
  });
  return c;
}

export function barkBumpCanvas(seed = 7) {
  const rng = new RNG(seed + 99);
  return makeCanvas(256, 512, (g, w, h) => {
    g.fillStyle = '#808080'; g.fillRect(0, 0, w, h);
    for (let x = 0; x < w; x++) {
      const n = 0.5 + 0.5 * simplex2(x * 0.09, 3.7);
      const v = 60 + Math.pow(n, 2) * 150;
      g.fillStyle = `rgb(${v|0},${v|0},${v|0})`; g.fillRect(x, 0, 1, h);
    }
    for (let i = 0; i < 1800; i++) {
      const v = rng.int(70, 200);
      g.fillStyle = `rgba(${v},${v},${v},0.5)`;
      g.fillRect(rng.float(w), rng.float(h), rng.float(1, 3), rng.float(6, 30));
    }
  });
}

export function leafTexture(seed = 3, kind = 'oak') {
  const rng = new RNG(seed);
  return makeCanvas(128, 128, (g, w, h) => {
    g.clearRect(0, 0, w, h);
    g.translate(w / 2, h / 2);
    const lobes = kind === 'oak' ? 7 : kind === 'birch' ? 0 : 5;
    g.beginPath();
    if (lobes) {
      for (let i = 0; i <= lobes * 2; i++) {
        const a = -Math.PI / 2 + (i / (lobes * 2)) * Math.PI;
        const r = 52 * (i % 2 === 0 ? 1 : 0.62);
        const x = Math.cos(a) * r * 0.72, y = Math.sin(a) * r;
        i === 0 ? g.moveTo(x, y) : g.lineTo(x, y);
      }
      for (let i = lobes * 2; i >= 0; i--) {
        const a = Math.PI / 2 - (i / (lobes * 2)) * Math.PI;
        const r = 52 * (i % 2 === 0 ? 1 : 0.62);
        g.lineTo(Math.cos(a) * r * 0.72, Math.sin(a) * r);
      }
    } else {
      g.moveTo(0, -56);
      g.bezierCurveTo(38, -22, 34, 30, 0, 58);
      g.bezierCurveTo(-34, 30, -38, -22, 0, -56);
    }
    g.closePath();
    const grad = g.createLinearGradient(0, -56, 0, 58);
    grad.addColorStop(0, '#f4f4f4'); grad.addColorStop(0.55, '#d2d2d2'); grad.addColorStop(1, '#ababab');
    g.fillStyle = grad; g.fill();
    g.clip();
    for (let i = 0; i < 500; i++) {
      const gv = rng.int(120, 235);
      g.fillStyle = `rgba(${gv},${gv},${gv},${rng.float(0.05, 0.22)})`;
      g.fillRect(rng.float(-60, 60), rng.float(-60, 60), rng.float(1, 5), rng.float(1, 5));
    }
    g.strokeStyle = 'rgba(220,240,170,0.55)'; g.lineWidth = 2;
    g.beginPath(); g.moveTo(0, -56); g.lineTo(0, 58); g.stroke();
    g.lineWidth = 1; g.strokeStyle = 'rgba(220,240,170,0.35)';
    for (let i = -4; i <= 4; i++) {
      if (!i) continue;
      g.beginPath(); g.moveTo(0, i * 11); g.lineTo(26 * Math.sign(i) * 0 + (i % 2 ? 30 : -30) * 0 + (i > 0 ? 28 : -28) * 0, i * 11); g.stroke();
      // side veins (drawn properly below)
    }
    g.beginPath();
    for (let i = -4; i <= 4; i++) {
      if (!i) continue;
      const y = i * 11;
      g.moveTo(0, y); g.lineTo(30, y - 8); g.moveTo(0, y); g.lineTo(-30, y - 8);
    }
    g.stroke();
  });
}

export function needleTexture() {
  return makeCanvas(128, 128, (g, w, h) => {
    g.clearRect(0, 0, w, h);
    const rng = new RNG(21);
    for (let i = 0; i < 90; i++) {
      const x0 = w / 2 + rng.float(-14, 14), y0 = rng.float(6, 30);
      const x1 = x0 + rng.float(-52, 52), y1 = rng.float(88, 122);
      const gv = rng.int(150, 240);
      g.strokeStyle = `rgba(${gv},${gv},${gv},${rng.float(0.55, 0.98)})`;
      g.lineWidth = rng.float(1, 2.2);
      g.beginPath(); g.moveTo(x0, y0); g.quadraticCurveTo((x0 + x1) / 2, (y0 + y1) / 2 + 8, x1, y1); g.stroke();
    }
  });
}

/** Grouped-leaf spray texture (luminance mask; vertex colour carries species hue). */
export function sprayTexture(seed = 9) {
  const rng = new RNG(seed);
  return makeCanvas(256, 256, (g, w, h) => {
    g.clearRect(0, 0, w, h);
    // faint inner branchlets
    g.strokeStyle = 'rgba(120,120,120,0.8)'; g.lineWidth = 2.4;
    for (let i = 0; i < 7; i++) {
      const a = rng.float(Math.PI * 2);
      g.beginPath(); g.moveTo(w / 2, h / 2);
      g.quadraticCurveTo(w / 2 + Math.cos(a) * 40, h / 2 + Math.sin(a) * 40,
        w / 2 + Math.cos(a) * rng.float(70, 108), h / 2 + Math.sin(a) * rng.float(70, 108));
      g.stroke();
    }
    // soft underlay volume so backlit sprays don't read as confetti
    for (let i = 0; i < 42; i++) {
      const ang = rng.float(Math.PI * 2), rad = Math.pow(rng.next(), 0.7) * 84;
      const gv = rng.int(105, 155);
      g.fillStyle = `rgba(${gv},${gv},${gv},0.85)`;
      g.beginPath();
      g.ellipse(w / 2 + Math.cos(ang) * rad, h / 2 + Math.sin(ang) * rad * 0.9,
        rng.float(22, 44), rng.float(16, 34), rng.float(Math.PI), 0, 7);
      g.fill();
    }
    for (let i = 0; i < 135; i++) {
      const ang = rng.float(Math.PI * 2);
      const rad = Math.pow(rng.next(), 0.55) * 108;
      const cx = w / 2 + Math.cos(ang) * rad, cy = h / 2 + Math.sin(ang) * rad * 0.92;
      const len = rng.float(12, 28), wid = len * rng.float(0.34, 0.5);
      const rot = rng.float(Math.PI * 2);
      const gv = rng.chance(0.22) ? rng.int(105, 150) : rng.int(155, 242);
      g.save(); g.translate(cx, cy); g.rotate(rot);
      g.beginPath();
      g.moveTo(0, -len / 2);
      g.quadraticCurveTo(wid / 2, -len * 0.1, 0, len / 2);
      g.quadraticCurveTo(-wid / 2, -len * 0.1, 0, -len / 2);
      g.closePath();
      g.fillStyle = `rgba(${gv},${gv},${gv},0.97)`; g.fill();
      g.strokeStyle = 'rgba(90,90,90,0.55)'; g.lineWidth = 1;
      g.beginPath(); g.moveTo(0, -len / 2 + 3); g.lineTo(0, len / 2 - 3); g.stroke();
      g.restore();
    }
  });
}

export function fernTexture() {
  return makeCanvas(256, 256, (g, w, h) => {
    g.clearRect(0, 0, w, h);
    const rng = new RNG(31);
    for (let f = 0; f < 9; f++) {
      const baseA = -Math.PI / 2 + (f - 4) * 0.34;
      const bx = w / 2, by = h - 4;
      const len = rng.float(150, 225);
      const bend = rng.float(-18, 18);
      let x = bx, y = by, ang = baseA;
      const pts = [];
      for (let s = 0; s <= 14; s++) {
        pts.push([x, y, ang]);
        const step = len / 14;
        ang += bend * 0.012 + Math.sin(s * 0.5 + f) * 0.02;
        x += Math.cos(ang) * step; y += Math.sin(ang) * step;
      }
      g.strokeStyle = 'rgba(150,150,150,0.9)'; g.lineWidth = 2;
      g.beginPath(); pts.forEach(([px, py], i) => i ? g.lineTo(px, py) : g.moveTo(px, py)); g.stroke();
      for (let s = 2; s < pts.length; s++) {
        const [px, py, pa] = pts[s];
        const t = s / pts.length;
        const ll = (1 - t) * 52 + 10;
        for (const side of [-1, 1]) {
          const la = pa + side * (0.72 - t * 0.18);
          const ex = px + Math.cos(la) * ll, ey = py + Math.sin(la) * ll;
          const gv = rng.int(165, 242);
          g.strokeStyle = `rgba(${gv},${gv},${gv},0.92)`;
          g.lineWidth = 2.4;
          g.beginPath(); g.moveTo(px, py);
          g.quadraticCurveTo(px + Math.cos(la) * ll * 0.5, py + Math.sin(la) * ll * 0.5 + 4, ex, ey + 6);
          g.stroke();
          // leaflets ticks
          g.lineWidth = 1.1;
          for (let k = 1; k < 5; k++) {
            const fx = px + (ex - px) * k / 5, fy = py + (ey - py) * k / 5;
            g.beginPath(); g.moveTo(fx, fy); g.lineTo(fx + Math.cos(la + side * 0.5) * 7, fy + Math.sin(la + side * 0.5) * 7); g.stroke();
          }
        }
      }
    }
  });
}

export function groundDetailCanvas(seed = 5) {
  const rng = new RNG(seed);
  return makeCanvas(512, 512, (g, w, h) => {
    g.fillStyle = '#e3e3e3'; g.fillRect(0, 0, w, h);
    for (let i = 0; i < 9000; i++) {
      const v = rng.int(178, 255);
      g.fillStyle = `rgba(${v},${v},${v},${rng.float(0.1, 0.5)})`;
      g.beginPath(); g.arc(rng.float(w), rng.float(h), rng.float(0.6, 3.4), 0, 7); g.fill();
    }
    for (let i = 0; i < 700; i++) {
      const v = rng.int(130, 185);
      g.fillStyle = `rgba(${v},${v},${v},0.45)`;
      g.fillRect(rng.float(w), rng.float(h), rng.float(1, 6), rng.float(1, 3));
    }
  });
}
