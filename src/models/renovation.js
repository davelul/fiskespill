// Saltwhistle — Total Island & Harbour Renovation (Stages 2–5).
// Provides:
// 1. Organic stone-brick road network & hilltop plazas across the Northern Quarter
// 2. Brand-new, completely rebuilt flagship waterfront shops (replacing Stage 0–2 shacks at Stage 3+)
// 3. Redesigned granite-and-teak Marina Pier (with octagonal terminal head) & T-head marina jetties
// 4. Master-planned Northern Quarter skyline (Grand Hotel, Hilltop Manor, Observatory, Villas, Bandstand)
//    where every single building faces directly onto a paved stone-brick boulevard.

import * as THREE from 'three';
import { SURF } from '../render/builder.js';

const PI = Math.PI, HP = PI / 2;

// ---------------------------------------------------------------------------
// 1. Natural Terrain-Hugging Stone-Brick Road Network & Plazas
// ---------------------------------------------------------------------------
function sampleCurve(pts, step = 0.85) {
  if (pts.length < 2) return pts;
  // Subdivide corners with Chaikin smoothing so roads curve organically across the hill
  let p = pts.map((pt) => [pt[0], pt[1]]);
  for (let pass = 0; pass < 2; pass++) {
    const nxt = [p[0]];
    for (let i = 0; i < p.length - 1; i++) {
      const a = p[i], b = p[i + 1];
      nxt.push([a[0] * 0.75 + b[0] * 0.25, a[1] * 0.75 + b[1] * 0.25]);
      nxt.push([a[0] * 0.25 + b[0] * 0.75, a[1] * 0.25 + b[1] * 0.75]);
    }
    nxt.push(p[p.length - 1]);
    p = nxt;
  }
  // Resample at uniform arc length
  const out = [p[0]];
  let carry = 0;
  for (let i = 1; i < p.length; i++) {
    const ax = p[i - 1][0], az = p[i - 1][1], dx = p[i][0] - ax, dz = p[i][1] - az;
    const seg = Math.hypot(dx, dz);
    if (seg < 1e-4) continue;
    let d = step - carry;
    while (d <= seg) {
      const t = d / seg;
      out.push([ax + dx * t, az + dz * t]);
      d += step;
    }
    carry = seg - (d - step);
  }
  const last = p[p.length - 1], tail = out[out.length - 1];
  if (Math.hypot(last[0] - tail[0], last[1] - tail[1]) > 0.25) out.push(last);
  return out;
}

function stoneRoad(b, H, pts, width = 3.0, opts = {}) {
  const { curb = true, lamps = false, lampEvery = 10, ctx = null, seed = 0 } = opts;
  const sm = sampleCurve(pts, 0.82);
  const hw = width * 0.5, cw = 0.22;
  const PAVER = [0x9f998d, 0xa8a194, 0x948e83, 0xb0a99c];
  const CURB = 0xc2bba9, SKIRT = 0x76726b;
  const th = (x, z) => H.terrainH(x, z);

  // Precompute frame at each sample
  const frames = sm.map((pt, i) => {
    const prev = sm[Math.max(0, i - 1)], next = sm[Math.min(sm.length - 1, i + 1)];
    let tx = next[0] - prev[0], tz = next[1] - prev[1];
    const len = Math.hypot(tx, tz) || 1;
    tx /= len; tz /= len;
    const nx = -tz, nz = tx; // right-hand normal
    const x = pt[0], z = pt[1];
    const yL = th(x - nx * hw, z - nz * hw);
    const yC = th(x, z);
    const yR = th(x + nx * hw, z + nz * hw);
    // Keep cross-section gently leveled so brick surface never slices into the hill
    const yMid = Math.max(yC, (yL + yR) * 0.5) + 0.09;
    const tilt = H.clamp((yR - yL) * 0.35, -0.22, 0.22);
    return { x, z, nx, nz, yL: yMid - tilt, yR: yMid + tilt, yC: yMid };
  });

  b.surf(SURF.COBBLE, 1.3);
  for (let i = 0; i < frames.length - 1; i++) {
    const a = frames[i], c = frames[i + 1];
    const col = PAVER[(i + seed) % PAVER.length];
    const aL = [a.x - a.nx * hw, a.yL, a.z - a.nz * hw];
    const aR = [a.x + a.nx * hw, a.yR, a.z + a.nz * hw];
    const cL = [c.x - c.nx * hw, c.yL, c.z - c.nz * hw];
    const cR = [c.x + c.nx * hw, c.yR, c.z + c.nz * hw];
    b.quad(aL, cL, cR, aR, col);
    // Subtle ashlar stone-brick course accent bar every 2 rows
    if (i % 2 === 0) {
      const mL = [H.lerp(aL[0], cL[0], 0.5), H.lerp(aL[1], cL[1], 0.5) + 0.012, H.lerp(aL[2], cL[2], 0.5)];
      const mR = [H.lerp(aR[0], cR[0], 0.5), H.lerp(aR[1], cR[1], 0.5) + 0.012, H.lerp(aR[2], cR[2], 0.5)];
      b.quad(aL, mL, mR, aR, H.shade(col, 0.96));
    }
    if (curb) {
      b.surf(SURF.MASON, 1.0);
      for (const s of [-1, 1]) {
        const yA = s < 0 ? a.yL : a.yR, yC2 = s < 0 ? c.yL : c.yR;
        const iaX = a.x + s * a.nx * hw, iaZ = a.z + s * a.nz * hw;
        const oaX = a.x + s * a.nx * (hw + cw), oaZ = a.z + s * a.nz * (hw + cw);
        const icX = c.x + s * c.nx * hw, icZ = c.z + s * c.nz * hw;
        const ocX = c.x + s * c.nx * (hw + cw), ocZ = c.z + s * c.nz * (hw + cw);
        const topA = yA + 0.11, topC = yC2 + 0.11;
        const botA = yA - 0.65, botC = yC2 - 0.65;
        if (s > 0) {
          b.quad([iaX, topA, iaZ], [icX, topC, icZ], [ocX, topC, ocZ], [oaX, topA, oaZ], CURB);
          b.quad([oaX, topA, oaZ], [ocX, topC, ocZ], [ocX, botC, ocZ], [oaX, botA, oaZ], SKIRT);
        } else {
          b.quad([oaX, topA, oaZ], [ocX, topC, ocZ], [icX, topC, icZ], [iaX, topA, iaZ], CURB);
          b.quad([oaX, botA, oaZ], [ocX, botC, ocZ], [ocX, topC, ocZ], [oaX, topA, oaZ], SKIRT);
        }
      }
      b.surf(SURF.COBBLE, 1.3);
    }
  }
  b.surf(0);

  if (lamps && ctx) {
    let dist = lampEvery * 0.45;
    for (let i = 1; i < frames.length - 1; i++) {
      const a = frames[i - 1], c = frames[i];
      dist += Math.hypot(c.x - a.x, c.z - a.z);
      if (dist >= lampEvery) {
        dist = 0;
        const sideSign = (i + seed) % 2 ? 1 : -1;
        const lx = c.x + sideSign * c.nx * (hw + 0.42);
        const lz = c.z + sideSign * c.nz * (hw + 0.42);
        const ly = (sideSign > 0 ? c.yR : c.yL) + 0.04;
        H.lampPost(b, ctx, lx, ly, lz, 3.05);
      }
    }
  }
}

function stonePlaza(b, H, cx, cz, radius, opts = {}) {
  const { rings = 12, centerFeature = false, yOverride = null } = opts;
  const y0 = yOverride ?? (H.terrainH(cx, cz) + 0.12);
  b.surf(SURF.MASON, 1.1);
  // Retaining stone apron skirt gripping the hill underneath
  b.cyl(cx, y0 - 1.15, cz, radius + 0.35, radius + 0.25, 1.25, H.C.stoneA, rings, { noBottom: true, topColor: 0xbcb5a4 });
  // Inner patterned stone-brick medallion
  b.surf(SURF.COBBLE, 1.2);
  b.cyl(cx, y0 + 0.06, cz, radius - 0.22, radius - 0.22, 0.08, 0xa8a194, rings, { noBottom: true });
  b.cyl(cx, y0 + 0.09, cz, radius * 0.56, radius * 0.56, 0.06, 0xbab3a4, rings, { noBottom: true });
  b.surf(0);
  if (centerFeature) {
    // Roundabout ornamental stone planter with flowering tree & stone kerb
    b.with(SURF.MASON, () => b.cyl(cx, y0 + 0.12, cz, 1.65, 1.55, 0.52, H.C.cap, 10, { noBottom: true, topColor: 0x6b563c }));
    for (let i = 0; i < 6; i++) {
      const a = i * PI / 3;
      b.sphere(cx + Math.cos(a) * 1.12, y0 + 0.72, cz + Math.sin(a) * 1.12, 0.28, i % 2 ? 0x4fa85a : 0xf08ab0, 5);
    }
    H.roundTree(b, cx, y0 + 0.58, cz, 0.92, 2);
  }
}

export function buildNorthRoadsStage2(b, ctx, H) {
  // Stage 2: Main stone-brick Chapel Avenue + Park Walk replacing the muddy dirt trail
  stoneRoad(b, H, [[-6.5, -6.5], [-14.2, -8.5], [-17.8, -14.5], [-20.5, -21.0], [-24.8, -24.8]], 3.0, { curb: true, lamps: true, lampEvery: 11, ctx, seed: 1 });
  stoneRoad(b, H, [[-2.0, -6.2], [-2.0, -13.5], [-2.5, -19.5], [-3.0, -25.0]], 2.6, { curb: true, lamps: false, seed: 2 });
  stonePlaza(b, H, -20.5, -21.0, 4.4, { rings: 12, centerFeature: true });
}

export function buildNorthRoadsStage3(b, ctx, H) {
  // Stage 3+: Full Northern Ridge Grand Boulevard loop connecting Hotel, Manor, Observatory, Villas & East/West Terraces!
  // 1) East Ridge Grand Boulevard (Roundabout -> Grand Hotel -> Hilltop Manor -> East Terrace stepped lane)
  stoneRoad(b, H, [
    [-20.5, -21.0], [-13.5, -24.5], [-6.5, -25.5], [1.5, -25.0], [9.5, -23.0], [14.0, -18.5], [14.4, -7.2],
  ], 3.1, { curb: true, lamps: true, lampEvery: 10.5, ctx, seed: 3 });

  // 2) West Ridge Promenade (Roundabout -> Observatory -> West Villa -> West Cottage -> West Terrace)
  stoneRoad(b, H, [
    [-20.5, -21.0], [-27.2, -15.0], [-28.5, -5.0], [-27.2, 4.5], [-20.8, 9.2], [-14.2, 9.2],
  ], 3.0, { curb: true, lamps: true, lampEvery: 11.5, ctx, seed: 5 });

  // 3) Paved spurs & forecourts connecting every landmark entrance cleanly to the boulevards!
  stoneRoad(b, H, [[-10.8, -23.8], [-11.6, -31.2]], 3.6, { curb: true, seed: 7 }); // Grand Hotel forecourt drive
  stoneRoad(b, H, [[-0.2, -24.0], [-0.2, -30.2]], 2.8, { curb: true, seed: 8 });   // Hilltop Manor entry walk
  stoneRoad(b, H, [[-26.0, -14.2], [-33.6, -15.6]], 2.5, { curb: true, seed: 9 }); // Observatory walkway
  stoneRoad(b, H, [[-27.2, 4.5], [-30.6, 8.6]], 2.2, { curb: true, seed: 10 });    // West Cottage spur
  stoneRoad(b, H, [[6.5, -23.6], [8.6, -30.2]], 2.2, { curb: true, seed: 11 });    // East Cottage spur
  stoneRoad(b, H, [[-2.5, -18.5], [-7.5, -18.5]], 2.2, { curb: true, seed: 12 });  // Bandstand garden path
  stonePlaza(b, H, -7.5, -18.5, 3.6, { rings: 10 });                               // Bandstand Park Square
  stonePlaza(b, H, -11.4, -29.8, 3.5, { rings: 10 });                              // Grand Hotel arrival plaza
}

// ---------------------------------------------------------------------------
// 2. COMPLETELY RENOVATED CORE WATERFRONT SHOPS (Stage 3–5 replace Stage 0–2)
// ---------------------------------------------------------------------------

// 2A) FISH MARKET -> Grand Victorian Iron-and-Glass Maritime Market Hall
function fishMarketNew(b, bg, ctx, H) {
  const { C, QY } = H;
  const w = 13.4, d = 8.4, Hw = 5.4;
  const brick = 0x8f3e34, slate = 0x263848, trim = 0xf0eadb, iron = 0x2a343d;
  b.push().move(22.5, QY, 2);
  // Heavy granite foundation plinth
  b.with(SURF.MASON, () => b.box(0, -3, 0, w + 0.6, 3.35, d + 0.6, C.stoneA, { noBottom: true, topColor: C.cap }));
  // Grand brick & dressed-stone pavilion body
  b.with(SURF.BRICK, () => b.box(0, 0.35, 0, w, Hw - 0.35, d, brick, { noBottom: true }), 1.2);
  // Twin corner limestone pilasters + arched arcade framing
  b.with(SURF.MASON, () => {
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) b.box(sx * (w / 2 - 0.2), 0.35, sz * (d / 2 - 0.1), 0.9, Hw + 0.25, 0.9, trim, { noBottom: true });
    for (const x of [-2.4, 2.4]) b.box(x, 0.35, d / 2 + 0.05, 0.55, Hw - 0.35, 0.35, trim, { noBottom: true });
    b.box(0, Hw - 0.15, 0, w + 0.5, 0.36, d + 0.5, trim);
  });
  // Glowing arched market hall windows along upper clerestory & sides
  for (const x of [-4.4, 0, 4.4]) H.win(b, x, 3.65, d / 2 + 0.04, 1.9, 1.35, { trim: iron, plain: true });
  for (const sg of [-1, 1]) H.side(b, sg, w / 2 + 0.02, () => {
    for (const z of [-2.1, 2.1]) {
      H.win(b, z, 2.0, 0, 1.5, 1.6, { trim });
      H.win(b, z, 4.15, 0, 1.5, 0.95, { trim: iron, plain: true });
    }
  });
  // Soaring Victorian Barrel-Vaulted Iron-and-Glass Atrium Roof (rises from 5.4m to 8.6m!)
  const archR = 3.2, archY = Hw + 0.15, segs = 8;
  for (let i = 0; i < segs; i++) {
    const a0 = (i / segs) * PI, a1 = ((i + 1) / segs) * PI;
    const z0 = -Math.cos(a0) * (d * 0.48), y0 = archY + Math.sin(a0) * archR;
    const z1 = -Math.cos(a1) * (d * 0.48), y1 = archY + Math.sin(a1) * archR;
    const isGlass = i >= 1 && i <= segs - 2;
    if (isGlass) {
      b.layer('window').quad([-w * 0.46, y0, z0], [w * 0.46, y0, z0], [w * 0.46, y1, z1], [-w * 0.46, y1, z1], 0xd8f4ff).layer('main');
    } else {
      b.with(SURF.METAL, () => b.quad([-w * 0.49, y0, z0], [w * 0.49, y0, z0], [w * 0.49, y1, z1], [-w * 0.49, y1, z1], slate));
    }
    // Iron arch ribs along the vault
    for (const rx of [-w * 0.47, -w * 0.23, 0, w * 0.23, w * 0.47]) {
      b.beam([rx, y0 + 0.04, z0], [rx, y1 + 0.04, z1], 0.09, iron, 4);
    }
  }
  // Glass & iron gable ends + ornate rooftop lantern cupola with brass fish weathervane
  b.with(SURF.METAL, () => {
    for (const sx of [-1, 1]) b.box(sx * (w * 0.47), archY, 0, 0.22, archR * 0.85, d * 0.72, slate);
  });
  b.box(0, archY + archR - 0.1, 0, 2.2, 1.0, 2.2, slate);
  b.layer('window').box(0, archY + archR + 0.15, 0, 1.8, 0.55, 1.85, 0xfff0c8).layer('main');
  b.with(SURF.METAL, () => b.cyl(0, archY + archR + 0.9, 0, 1.55, 0, 1.1, 0x3b7a72, 4, { phase: PI / 4 }));
  b.box(0, archY + archR + 2.0, 0, 0.06, 0.95, 0.06, C.brass);
  b.push().move(0, archY + archR + 2.95, 0).rotY(0.45); H.fishShape(b, 1.25, C.brass, 0.07); b.pop();

  // Sleek dark-steel & glass cantilevered waterfront arcade canopy over marble seafood stalls
  b.with(SURF.METAL, () => b.box(0, 3.35, d / 2 + 1.45, w + 0.4, 0.16, 2.9, slate));
  b.layer('window').quad([-w / 2 + 0.3, 3.44, d / 2 + 0.3], [w / 2 - 0.3, 3.44, d / 2 + 0.3], [w / 2 - 0.3, 3.44, d / 2 + 2.6], [-w / 2 + 0.3, 3.44, d / 2 + 2.6], 0xcceeff).layer('main');
  for (const x of [-6.3, -2.4, 2.4, 6.3]) {
    b.with(SURF.METAL, () => b.cyl(x, 0.0, d / 2 + 2.65, 0.12, 0.11, 3.35, iron, 6, { noBottom: true }));
    b.beam([x, 3.25, d / 2 + 0.1], [x, 3.38, d / 2 + 2.7], 0.07, iron, 4);
  }
  // Glowing underside arcade light strip & pendant lamps
  const glA = H.wp(b, 0, 3.24, d / 2 + 2.86);
  bg.layer('glow').box(glA.x, glA.y, glA.z, w - 0.4, 0.09, 0.07, 0xd8f8ff);
  for (const x of [-4.4, 0, 4.4]) {
    const lp = H.wp(b, x, 2.95, d / 2 + 1.55);
    bg.sphere(lp.x, lp.y, lp.z, 0.12, 0xffe8a8, 5);
  }
  bg.layer('main');

  // Upgraded white-marble & stainless refrigerated seafood display counters
  for (let k = 0; k < 3; k++) {
    const x = -4.2 + k * 4.2, z = d / 2 + 1.25;
    b.with(SURF.MASON, () => {
      b.box(x, 0, z, 3.4, 0.86, 1.2, 0xeae5d8, { noBottom: true });
      b.box(x, 0.86, z, 3.56, 0.1, 1.32, 0xf7f5ef);
    });
    b.box(x, 0.18, z + 0.62, 3.2, 0.46, 0.04, 0x1e4c72);
    b.box(x, 0.96, z - 0.08, 3.2, 0.18, 0.98, C.ice, { noBottom: true });
    for (let i = 0; i < 4; i++) {
      const fx = x - 1.15 + i * 0.77, col = [C.silver, C.salmon, C.mackerel, C.crab, 0x7fc4df][(i + k * 2) % 5];
      for (let j = 0; j < 3; j++) b.box(fx, 1.14, z - 0.36 + j * 0.28, 0.52, 0.07, 0.17, j === 1 ? H.shade(col, 0.88) : col, { noBottom: true });
    }
  }
  // Vivid Electric-Cyan Neon Marquee across the grand glass gable!
  H.neonSign(b, ctx, 'FISH MARKET', 0, Hw + 0.55, d / 2 + 0.32, 6.4, 1.32, { glow: '#5ef2ff', accent: '#ffe078', sub: 'GRAND MARITIME HALL' });
  b.pop();

  // Integrated Cold-Storage Annex Tower on the west flank (14.55, QY, 0.6)
  b.push().move(14.55, QY, 0.6);
  b.with(SURF.MASON, () => b.box(0, -3, 0, 2.7, 3.2, 5.2, C.stoneA, { noBottom: true }));
  b.with(SURF.METAL, () => b.box(0, 0.2, 0, 2.5, 4.6, 5.0, 0xeef6fa, { noBottom: true }), 0.9);
  b.box(0, 4.15, 0, 2.58, 0.42, 5.08, 0x1d5f8f);
  b.box(0, 4.8, 0, 2.68, 0.18, 5.18, slate);
  b.with(SURF.METAL, () => b.box(0, 0.28, 2.54, 1.35, 2.2, 0.14, 0xcad6dc), 0.7);
  b.with(SURF.METAL, () => { b.box(0, 4.98, -0.2, 1.6, 0.95, 1.7, 0x9aaab6); b.cyl(0, 5.93, -0.2, 0.56, 0.56, 0.16, 0x4a5864, 8); });
  H.neonSign(b, ctx, 'COLD STORE', 0, 3.85, 2.62, 2.35, 0.58, { glow: '#78e6ff', accent: '#ffffff' });
  b.pop();
  ctx.extraLights.push({ x: 22.5, y: QY + 4.4, z: 7.4, color: 0xb8f0ff, range: 13, power: 0.95 });
}

// 2B) HARBOUR OFFICE -> Grand Neoclassical Harbour Authority Palace & 16.5m Illuminated Clock Tower
function harbourOfficeNew(b, bg, ctx, H) {
  const { C, QY } = H;
  const navy = 0x22384e, stone = 0xf2ece0, trim = 0xd8ceb8, copper = 0x3b857b;
  b.push().move(33.5, QY, 3.5);
  // Stepped dressed granite base
  b.with(SURF.MASON, () => {
    b.box(0, -3, 0, 6.0, 3.25, 6.0, C.stoneB, { noBottom: true });
    b.box(0, 0.25, 0, 5.7, 3.55, 5.7, stone, { noBottom: true });
  });
  // Classical fluted limestone portico columns along the front facade (+Z)
  for (const x of [-2.25, -0.95, 0.95, 2.25]) {
    b.with(SURF.MASON, () => b.cyl(x, 0.25, 3.05, 0.22, 0.2, 3.45, 0xfaf6ec, 8, { noBottom: true }));
    b.box(x, 3.68, 3.05, 0.56, 0.16, 0.56, trim);
  }
  b.with(SURF.MASON, () => b.box(0, 3.84, 1.1, 6.1, 0.34, 4.5, trim));
  b.box(0, 4.18, 0, 6.0, 0.2, 6.0, navy);

  // Grand double doors at (-0.9, 0.25, 2.88) matching original door spot (32.6, 7.6)
  H.door(b, -0.9, 0.25, 2.86, { col: navy, trim: C.brass, w: 1.25, porch: navy, lampSide: -1, ctx });
  H.win(b, 1.45, 2.05, 2.88, 1.1, 1.55, { trim: navy });

  // 2nd Floor Civic Council Chamber (y = 4.38..7.8)
  b.with(SURF.MASON, () => b.box(0, 4.38, 0, 5.3, 3.42, 5.3, stone, { noBottom: true }));
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) b.box(sx * 2.66, 4.38, sz * 2.66, 0.32, 3.42, 0.32, navy, { noBottom: true });
  for (const x of [-1.4, 1.4]) H.win(b, x, 6.2, 2.66, 1.15, 1.65, { trim: navy });
  for (const sg of [-1, 1]) H.side(b, sg, 2.66, () => { for (const x of [-1.2, 1.2]) H.win(b, x, 6.2, 0, 1.1, 1.6, { trim: navy }); });
  b.box(0, 7.8, 0, 5.9, 0.3, 5.9, navy);

  // Soaring 4-Sided Illuminated Grand Clock Tower (y = 8.1..12.5)
  b.with(SURF.MASON, () => b.box(0, 8.1, 0, 4.1, 4.4, 4.1, 0xf7f2e8, { noBottom: true }));
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) b.box(sx * 2.05, 8.1, sz * 2.05, 0.28, 4.4, 0.28, navy, { noBottom: true });
  // Glowing oversized clock faces on all 4 sides!
  bg.layer('glow');
  for (const [fx, fz, ry] of [[0, 2.08, 0], [0, -2.08, PI], [2.08, 0, HP], [-2.08, 0, -HP]]) {
    b.push().move(fx, 10.35, fz).rotY(ry);
    b.push().rotX(HP); b.cyl(0, 0, 0, 1.12, 1.12, 0.1, C.brass, 12); b.pop();
    b.box(0, 0.14, 0.14, 0.1, 0.72, 0.04, navy);
    b.box(0.28, 0, 0.14, 0.56, 0.09, 0.04, navy);
    b.pop();
    const gp = H.wp(b, fx * 1.03, 10.35, fz * 1.03);
    bg.push().move(gp.x, gp.y, gp.z).rotY(ry).rotX(HP);
    bg.cyl(0, 0, 0, 0.96, 0.96, 0.04, 0xfff2c6, 12);
    bg.pop();
  }
  // Ornate Copper Lantern Cupola & Dome (y = 12.5..16.5)
  b.box(0, 12.5, 0, 4.6, 0.28, 4.6, navy);
  b.with(SURF.MASON, () => b.cyl(0, 12.78, 0, 1.85, 1.85, 1.6, stone, 8, { noBottom: true }));
  for (let i = 0; i < 8; i++) {
    const a = i * PI / 4, gx = Math.cos(a) * 1.75, gz = Math.sin(a) * 1.75;
    const lp = H.wp(b, gx, 13.55, gz);
    bg.sphere(lp.x, lp.y, lp.z, 0.18, 0xffe49e, 5);
  }
  bg.layer('main');
  b.with(SURF.METAL, () => {
    b.sphere(0, 14.35, 0, 1.92, copper, 10, 1.85, 1.92, { rings: 6, botColor: 0x265c56 });
    b.cyl(0, 16.05, 0, 0.12, 0.06, 2.4, C.brass, 6);
    b.sphere(0, 18.5, 0, 0.16, C.brass, 5);
  });
  // Architectural warm ivory-gold neon frieze
  H.neonSign(b, ctx, 'HARBOUR AUTHORITY', 0, 4.48, 2.95, 5.2, 0.78, { glow: '#fff0b2', accent: '#72ccff' });
  ctx.extraLights.push({ x: 33.5, y: QY + 11.2, z: 6.4, color: 0xffe8a8, range: 16, power: 1.0 });
  b.pop();
}

// 2C) SHIPYARD -> Modern Industrial Red-Brick & Steel Marine Engineering Hangar + Bridge Crane
function shipyardNew(b, bg, ctx, H) {
  const { C, QY } = H;
  const w = 13.0, d = 10.6, Hw = 6.5;
  const brick = 0x7c3a32, steel = 0x3b4d5e, yel = 0xf2c230, iron = 0x252d34;
  b.push().move(50, QY, 2);
  // Reinforced concrete foundation
  b.with(SURF.MASON, () => b.box(0, -3, 0, w + 0.5, 3.35, d + 0.5, C.stoneB, { noBottom: true }));
  // Lower industrial brick + upper corrugated blue-steel hangar walls
  b.with(SURF.BRICK, () => b.box(0, 0.35, 0, w, 3.1, d, brick, { noBottom: true }), 1.2);
  b.with(SURF.METAL, () => b.box(0, 3.45, 0, w, Hw - 3.45, d, steel, { noBottom: true }), 0.9);
  // Heavy steel I-beam pilasters
  b.with(SURF.METAL, () => {
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) b.box(sx * w / 2, 0.35, sz * d / 2, 0.38, Hw - 0.35, 0.38, iron, { noBottom: true });
    for (const z of [-2.4, 2.4]) for (const sx of [-1, 1]) b.box(sx * (w / 2 + 0.06), 0.35, z, 0.22, Hw - 0.35, 0.26, iron, { noBottom: true });
  });
  // Massive hangar bay doorway (dark industrial interior + warm welding glow + yellow hazard frame)
  b.box(0, 0.05, d / 2 + 0.02, 7.6, 5.2, 0.06, 0x1c1f24);
  b.box(0, 5.25, d / 2 + 0.1, 8.2, 0.34, 0.24, yel);
  for (const s of [-1, 1]) {
    b.box(s * 3.95, 0.05, d / 2 + 0.1, 0.34, 5.2, 0.24, yel);
    // Steel rolled-back hangar doors
    b.with(SURF.METAL, () => b.box(s * 5.15, 0.35, d / 2 + 0.12, 2.0, 4.9, 0.14, 0x263848), 0.8);
  }
  // Industrial arched steel truss monitor roof with glowing clerestory glass band!
  b.push().move(0, Hw, 0);
  H.gable(b, w + 0.2, 2.6, d + 0.2, 0x2c3b48, 0.35, 5, steel, iron, SURF.METAL, SURF.METAL);
  b.pop();
  // Clerestory roof lantern running the full ridge
  b.with(SURF.METAL, () => b.box(0, Hw + 2.2, 0, 3.6, 1.35, d - 1.2, 0x23303b));
  b.layer('window').box(0, Hw + 2.45, 0, 3.72, 0.72, d - 1.8, 0xffe4a0).layer('main');
  b.with(SURF.METAL, () => b.box(0, Hw + 3.55, 0, 4.1, 0.22, d - 0.8, 0x1e2830));

  // Cantilevered Glass Marine-Engineering Control Booth on upper west corner (facing the slipway & quay)
  b.with(SURF.METAL, () => b.box(-w / 2 - 0.65, 3.9, 2.8, 2.2, 2.35, 3.2, 0x263848));
  b.layer('window').box(-w / 2 - 0.68, 4.55, 2.85, 2.3, 1.2, 2.8, 0xd8f4ff).layer('main');
  b.box(-w / 2 - 0.65, 6.25, 2.8, 2.45, 0.16, 3.45, yel);
  // Side factory windows + twin industrial smoke stacks
  for (const sg of [-1, 1]) H.side(b, sg, w / 2 + 0.02, () => { for (const x of [-3.2, 0, 3.2]) H.win(b, x, 4.6, 0, 1.5, 1.45, { trim: iron, plain: true }); });
  for (const x of [-4.6, -3.5]) b.with(SURF.METAL, () => b.cyl(x, Hw + 0.4, -3.6, 0.34, 0.26, 4.6, 0x2a323a, 8));
  // Bold golden neon CARVER SHIPYARD sign mounted cleanly above the Dry Dock crane gantry
  H.neonSign(b, ctx, 'CARVER SHIPYARD', 0, 7.55, d / 2 + 0.22, 6.4, 1.08, { glow: '#ffe258', accent: '#58d4ff', sub: 'MARINE ENGINEERING' });
  // Halogen work floods over the slipway entrance
  bg.layer('glow');
  for (const x of [-3.4, 0, 3.4]) {
    const fl = H.wp(b, x, 5.15, d / 2 + 0.45);
    bg.box(fl.x, fl.y, fl.z, 0.55, 0.16, 0.14, 0xfff0c0);
  }
  bg.layer('main');
  b.pop();
  ctx.extraLights.push({ x: 50, y: QY + 5.6, z: 8.6, color: 0xffd890, range: 15, power: 1.0 });
}

// 2D) THE RUSTY ANCHOR -> Grand 3-Story Coastal Tavern, Inn & Waterfront Bistro
function tavernNew(b, bg, ctx, H) {
  const { C, QY } = H;
  const w = 11.4, d = 8.4, gH = 3.1, uH = 2.75, f3H = 2.55, Ht = 0.35 + gH + uH + f3H;
  const brick = 0x8f3a34, stone = 0xdad2be, timber = 0x3b2a1e, slate = 0x2e3b46, copper = 0x3b857b;
  b.push().move(2, QY, 22.5).rotY(HP);
  b.with(SURF.MASON, () => {
    b.box(0, -3, 0, w + 0.4, 3.35, d + 0.4, C.stoneB, { noBottom: true });
    b.box(0, 0.35, 0, w, gH, d, stone, { noBottom: true }); // dressed limestone pub ground floor
  });
  // 2nd & 3rd floor grand brick waterfront inn
  b.with(SURF.BRICK, () => b.box(0, 0.35 + gH, 0, w + 0.1, uH + f3H, d + 0.1, brick, { noBottom: true }), 1.2);
  b.with(SURF.MASON, () => {
    b.box(0, 0.35 + gH, 0, w + 0.45, 0.24, d + 0.45, stone);
    b.box(0, 0.35 + gH + uH, 0, w + 0.4, 0.22, d + 0.4, stone);
    b.box(0, Ht, 0, w + 0.5, 0.28, d + 0.5, stone);
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) b.box(sx * (w / 2 + 0.04), 0.35, sz * (d / 2 + 0.04), 0.45, Ht - 0.35, 0.45, stone, { noBottom: true });
  });
  // Ground floor pub entrance (-1.2, matching original door spot!) & tall warm leaded pub windows
  H.door(b, -1.2, 0.35, d / 2 + 0.06, { col: 0x5c1f1a, trim: C.brass, w: 1.2, porch: slate, lampSide: 1, ctx });
  for (const x of [-4.0, 1.5, 4.0]) H.win(b, x, 1.95, d / 2 + 0.06, 1.5, 1.55, { trim: timber, box: true, seed: 2 });

  // Wrap-around 2nd-floor illuminated timber & wrought-iron Guest Balcony (+Z front!)
  const yBal = 0.35 + gH + 0.15;
  b.with(SURF.WOOD, () => b.box(0, yBal, d / 2 + 0.72, w - 0.4, 0.18, 1.35, timber));
  b.box(0, yBal + 0.96, d / 2 + 1.34, w - 0.4, 0.08, 0.08, C.iron);
  for (let x = -w / 2 + 0.4; x <= w / 2 - 0.3; x += 1.05) b.box(x, yBal + 0.16, d / 2 + 1.34, 0.06, 0.82, 0.06, C.iron);
  for (const x of [-4.0, -1.4, 1.4, 4.0]) {
    H.win(b, x, yBal + 1.35, d / 2 + 0.08, 1.15, 1.55, { trim: stone, seed: 3 });
    H.win(b, x, yBal + uH + 1.25, d / 2 + 0.08, 1.1, 1.3, { trim: stone, shut: slate, seed: 5 });
  }
  for (const sg of [-1, 1]) H.side(b, sg, w / 2 + 0.06, () => {
    for (const x of [-2.0, 2.0]) {
      H.win(b, x, 1.95, 0, 1.2, 1.4, { trim: timber });
      H.win(b, x, yBal + 1.35, 0, 1.05, 1.35, { trim: stone });
      H.win(b, x, yBal + uH + 1.25, 0, 1.05, 1.2, { trim: stone });
    }
  });
  // Mansard slate roof + dormers + Corner Copper-Domed Lookout Turret facing the Plaza (-X, +Z corner)!
  b.with(SURF.SLATE, () => b.box(0, Ht + 0.25, 0, w + 0.2, 2.35, d + 0.2, slate, { top: 0.76 }), 1.2);
  for (const x of [-3.0, 0, 3.0]) H.dormer(b, x, Ht + 0.35, d / 2 - 0.3, slate, stone, timber, SURF.MASON);
  // Corner octagonal copper turret at (-w/2 + 0.4, +d/2 - 0.4) — iconic silhouette on the harbour plaza!
  const tx = -w / 2 + 0.25, tz = d / 2 - 0.25;
  b.with(SURF.BRICK, () => b.cyl(tx, 0.35, tz, 1.55, 1.55, Ht + 0.8, brick, 8, { noBottom: true }));
  b.with(SURF.MASON, () => b.cyl(tx, Ht + 0.75, tz, 1.68, 1.68, 0.26, stone, 8));
  b.layer('window').cyl(tx, Ht + 1.0, tz, 1.32, 1.32, 1.2, 0xffe4a0, 8).layer('main');
  b.with(SURF.METAL, () => {
    b.cyl(tx, Ht + 2.2, tz, 1.72, 0.08, 2.2, copper, 8);
    b.sphere(tx, Ht + 4.45, tz, 0.16, C.brass, 5);
  });
  H.chimney(b, ctx, w / 2 - 0.6, Ht + 0.5, -1.6, 3.0, brick, true);

  // Grand Stone-Pillared Bistro Pergola & Warm Patio String Lights over outdoor tables
  const px0 = 7.75, px1 = 10.75, pz0 = 17.6, pz1 = 27.4, py = QY + 3.1;
  // Build tables & stools in local tavern space first
  const tzT = d / 2 + 3.0;
  for (const [x, z] of [[-3.4, tzT], [0.3, tzT + 0.6], [3.6, tzT]]) {
    H.barrel(b, x, 0, z, 0.36, 0.82); b.with(SURF.WOOD, () => b.cyl(x, 0.82, z, 0.68, 0.68, 0.08, 0x6e4a2e, 8), 0.8);
    b.box(x + 0.2, 0.9, z + 0.1, 0.12, 0.18, 0.12, C.brass);
    for (let i = 0; i < 3; i++) { const a = i * 2.1 + x; b.cyl(x + Math.cos(a) * 0.98, 0, z + Math.sin(a) * 0.98, 0.2, 0.22, 0.36, timber, 6, { noBottom: true, topColor: C.woodC }); }
  }
  H.neonSign(b, ctx, 'THE RUSTY ANCHOR', 1.2, yBal + 0.45, d / 2 + 1.44, 5.4, 0.95, { glow: '#ff9e44', accent: '#ff5e5e', sub: 'GRAND TAVERN & INN' });
  b.pop();

  // Pergola in world space
  for (const x of [px0, px1]) for (const z of [pz0, pz1]) {
    b.with(SURF.MASON, () => b.box(x, QY, z, 0.36, 0.9, 0.36, stone, { noBottom: true }));
    b.with(SURF.WOOD, () => b.box(x, QY + 0.9, z, 0.18, 2.2, 0.18, timber, { noBottom: true }));
  }
  b.with(SURF.WOOD, () => {
    for (const x of [px0, px1]) b.box(x, py, (pz0 + pz1) / 2, 0.18, 0.18, pz1 - pz0 + 0.4, timber);
    for (let z = pz0; z <= pz1 + 0.01; z += 1.62) b.box((px0 + px1) / 2, py + 0.15, z, px1 - px0 + 0.6, 0.12, 0.12, C.woodB);
  });
  H.festoonLights(b, bg, [px0, py, pz0], [px1, py, pz0 + 3.2], 0.22, 0.68);
  H.festoonLights(b, bg, [px1, py, pz0 + 3.2], [px0, py, pz0 + 6.4], 0.22, 0.68);
  H.festoonLights(b, bg, [px0, py, pz0 + 6.4], [px1, py, pz1], 0.22, 0.68);
  H.festoonLights(b, bg, [px1, py, pz0], [px0, py, pz0 + 3.2], 0.22, 0.68);
  H.festoonLights(b, bg, [px0, py, pz0 + 3.2], [px1, py, pz0 + 6.4], 0.22, 0.68);
  H.festoonLights(b, bg, [px1, py, pz0 + 6.4], [px0, py, pz1], 0.22, 0.68);
  ctx.extraLights.push({ x: 9.2, y: QY + 3.2, z: 22.5, color: 0xffb862, range: 14, power: 1.0 });
}

// 2E) TACKLE SHOP -> 2.5-Story Maritime Outfitter & Deep-Sea Tackle Emporium
function tackleShopNew(b, bg, ctx, H) {
  const { C, QY } = H;
  const w = 8.6, d = 8.4, Hw = 7.2;
  const cedar = 0x245c4a, navy = 0x22384e, cream = 0xf5efe0, copper = 0x3b857b;
  b.push().move(2, QY, 45.5).rotY(HP);
  b.with(SURF.MASON, () => b.box(0, -3, 0, w + 0.4, 3.35, d + 0.4, C.stoneA, { noBottom: true }));
  // Ground floor navy-brick flagship + upper painted cedar loft
  b.with(SURF.BRICK, () => b.box(0, 0.35, 0, w, 3.35, d, navy, { noBottom: true }), 1.2);
  b.with(SURF.PLANK_H, () => b.box(0, 3.7, 0, w + 0.12, Hw - 3.7, d + 0.12, cedar, { noBottom: true }), 1.4);
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) b.box(sx * (w / 2 + 0.04), 0.35, sz * (d / 2 + 0.04), 0.28, Hw - 0.35, 0.28, cream, { noBottom: true });
  b.box(0, 3.62, 0, w + 0.32, 0.22, d + 0.32, cream);
  b.box(0, Hw - 0.08, 0, w + 0.36, 0.2, d + 0.36, cream);

  // Flagship entrance (0, matching original door!) + double-height illuminated showcase bay windows
  H.door(b, 0, 0.35, d / 2 + 0.04, { col: 0xd9822b, trim: C.brass, w: 1.2, lamp: false });
  for (const s of [-1, 1]) {
    const x = s * 2.55;
    b.box(x, 0.55, d / 2 + 0.16, 2.75, 2.65, 0.26, cream);
    b.layer('window').quad([x - 1.22, 0.95, d / 2 + 0.3], [x + 1.22, 0.95, d / 2 + 0.3], [x + 1.22, 2.95, d / 2 + 0.3], [x - 1.22, 2.95, d / 2 + 0.3], 0xfff2c8).layer('main');
    for (let i = 0; i < 4; i++) b.box(x - 0.8 + i * 0.52, 1.3 + (i % 2) * 0.55, d / 2 + 0.32, 0.24, 0.26, 0.04, [0xf2c230, 0xe8502e, 0x58ff9a, 0x62e2ff][i]);
  }
  for (let i = 0; i < 3; i++) H.win(b, (i - 1) * 2.55, 5.45, d / 2 + 0.08, 1.15, 1.45, { trim: cream, shut: navy, seed: i });
  for (const sg of [-1, 1]) H.side(b, sg, w / 2 + 0.06, () => {
    for (const x of [-2.0, 2.0]) {
      H.win(b, x, 2.05, 0, 1.1, 1.45, { trim: cream });
      H.win(b, x, 5.45, 0, 1.05, 1.35, { trim: cream });
    }
  });
  // Sleek dark-emerald steel canopy with brass gooseneck spotlights
  b.with(SURF.METAL, () => b.box(0, 3.38, d / 2 + 1.0, w + 0.3, 0.16, 2.0, 0x1e4d3a));
  bg.layer('glow');
  for (const x of [-2.7, 0, 2.7]) {
    const lp = H.wp(b, x, 3.24, d / 2 + 1.85);
    bg.sphere(lp.x, lp.y, lp.z, 0.11, 0xffe8a8, 4);
  }
  bg.layer('main');
  // Gambrel / Mansard slate roof + giant sculpted Marlin trophy emblem + brass rooftop compass finial
  b.push().move(0, Hw, 0).rotY(HP); H.gable(b, d + 0.2, 3.1, w + 0.2, 0x263848, 0.4, 5, cedar, cream, SURF.PLANK_H, SURF.SLATE); b.pop();
  b.push().move(0, Hw + 1.7, d / 2 + 0.38); H.fishShape(b, 5.8, 0x28a4d8, 0.28, 0xf2c230); b.pop();
  b.with(SURF.METAL, () => {
    b.cyl(0, Hw + 3.1, 0, 0.08, 0.06, 1.6, C.brass, 6);
    b.sphere(0, Hw + 4.7, 0, 0.2, C.brass, 6);
  });
  // Neon emerald TIDEWELL TACKLE sign
  H.neonSign(b, ctx, 'TIDEWELL TACKLE', 0, 4.1, d / 2 + 0.26, 6.0, 0.92, { glow: '#58ff9a', accent: '#62e2ff', sub: 'DEEP-SEA OUTFITTER' });
  b.pop();
  ctx.extraLights.push({ x: 7.5, y: QY + 3.8, z: 45.5, color: 0x9effc8, range: 12, power: 0.9 });
}

// 2F) GRAND PLAZA FOUNTAIN + RENOVATED QUAY PROMENADE BORDER (Stage 3–5)
function fountainAndPromenadeNew(b, bg, ctx, H) {
  const { C, Q, QY } = H;
  // Grand 3-Tier Illuminated Marble & Turquoise Fountain at (7, QY, 7) with Compass Rose Plaza medallion!
  b.push().move(7, QY, 7);
  b.surf(SURF.MASON, 1.0);
  b.cyl(0, 0.01, 0, 5.2, 5.2, 0.06, 0x424d58, 16, { noBottom: true });
  b.cyl(0, 0.04, 0, 4.4, 4.4, 0.06, 0xd8d0be, 16, { noBottom: true });
  // Brass compass points inlaid in the plaza floor
  for (let i = 0; i < 8; i++) {
    const a = i * PI / 4;
    b.push().rotY(a);
    b.box(0, 0.08, 3.6, i % 2 ? 0.16 : 0.28, 0.04, 1.5, C.brass);
    b.pop();
  }
  // 3-tier marble fountain basins
  b.cyl(0, 0.06, 0, 3.1, 3.1, 0.22, 0xeee8da, 12, { noBottom: true });
  b.cyl(0, 0.28, 0, 2.55, 2.55, 0.68, 0xdad2be, 12, { noBottom: true, topColor: 0xf7f3e8 });
  b.surf(0);
  b.cyl(0, 0.86, 0, 2.22, 2.22, 0.12, 0x4fd2e8, 12, { noBottom: true });
  b.with(SURF.MASON, () => {
    b.cyl(0, 0.35, 0, 0.72, 0.56, 1.75, 0xeae3d2, 8);
    b.cyl(0, 2.05, 0, 1.35, 0.72, 0.26, 0xf7f3e8, 10);
    b.cyl(0, 2.3, 0, 0.42, 0.34, 1.15, 0xeae3d2, 8);
    b.cyl(0, 3.4, 0, 0.78, 0.42, 0.18, 0xf7f3e8, 8);
  });
  b.cyl(0, 2.24, 0, 1.15, 1.15, 0.1, 0x5ce0f4, 10);
  b.push().move(0, 4.35, 0).rotY(PI / 4).rotZ(0.88); H.fishShape(b, 2.2, C.brass, 0.36, 0xc89a38); b.pop();
  // Illuminated turquoise fountain jets & underwater ring glow!
  bg.layer('glow');
  for (let i = 0; i < 6; i++) {
    const a = i * PI / 3;
    const jp = H.wp(b, Math.cos(a) * 1.45, 1.05, Math.sin(a) * 1.45);
    bg.sphere(jp.x, jp.y, jp.z, 0.11, 0x6af0ff, 5);
  }
  const topG = H.wp(b, 0, 3.65, 0);
  bg.sphere(topG.x, topG.y, topG.z, 0.16, 0x8ef8ff, 6);
  bg.layer('main');
  b.pop();

  // Polished dark-slate & warm-sandstone architectural promenade edging along the entire harbour quay!
  b.surf(SURF.MASON, 1.0);
  // North quay promenade border (x = 13..56, z = 12.1..14.05) — skip slipway x = 46..54
  b.box(29.5, QY + 0.02, 13.1, 33.0, 0.08, 1.8, 0x49545f, { noBottom: true });
  b.box(29.5, QY + 0.07, 13.86, 33.0, 0.12, 0.34, 0xd8d0be, { noBottom: true });
  // West quay promenade border (x = 12.1..14.05, z = 13..56.5)
  b.box(13.1, QY + 0.02, 34.75, 1.8, 0.08, 43.5, 0x49545f, { noBottom: true });
  b.box(13.86, QY + 0.07, 34.75, 0.34, 0.12, 43.5, 0xd8d0be, { noBottom: true });
  b.surf(0);
  // Low recessed architectural promenade bollard lights along the quay edge
  bg.layer('glow');
  for (const x of [16, 22, 28, 34, 44.5]) {
    b.cyl(x, QY + 0.06, 13.68, 0.14, 0.14, 0.56, 0x26323d, 6, { noBottom: true });
    bg.cyl(x, QY + 0.52, 13.68, 0.12, 0.12, 0.12, 0xffe4a0, 6);
  }
  for (const z of [18, 25, 31, 41, 48, 55]) {
    b.cyl(13.68, QY + 0.06, z, 0.14, 0.14, 0.56, 0x26323d, 6, { noBottom: true });
    bg.cyl(13.68, QY + 0.52, z, 0.12, 0.12, 0.12, 0xffe4a0, 6);
  }
  bg.layer('main');
}

export function buildRenovatedShops(b, bg, ctx, H) {
  fishMarketNew(b, bg, ctx, H);
  harbourOfficeNew(b, bg, ctx, H);
  shipyardNew(b, bg, ctx, H);
  tavernNew(b, bg, ctx, H);
  tackleShopNew(b, bg, ctx, H);
  fountainAndPromenadeNew(b, bg, ctx, H);
}

// ---------------------------------------------------------------------------
// 3. COMPLETELY REDESIGNED HARBOUR PIERS & MARINA (Stage 3–5 replace Stage 0–2)
// ---------------------------------------------------------------------------

// 3A) Main Pier -> Grand Stone-Granite & Teak Marina Esplanade with Wide Winged Terminal Plaza!
function mainPierNew(b, bg, ctx, H) {
  const { C, QY, PIER } = H;
  const x0 = 37.5, x1 = PIER.x1, z0 = PIER.z0, z1 = PIER.z1; // keep x1=42.4 flush for DOCK & STAGE!
  const hx0 = 31.8, hz0 = 56.5, y = QY;
  const xc = (x0 + x1) / 2;
  const stone = 0x5c6670, kerb = 0xdad2be, teakA = 0x9c744e, teakB = 0x8d6744, navy = 0x22384e, steel = 0x3b4d5e;

  // Solid granite concrete-and-stone marine caisson piers beneath (arched seawall bays instead of old wood posts!)
  b.surf(SURF.MASON, 1.0);
  // Caisson bridge piers every 7.5m along the stem
  for (let z = z0 + 3.5; z < hz0 - 1; z += 7.5) {
    b.box(xc, -1.8, z, x1 - x0 + 0.4, y + 1.55, 2.2, stone, { noBottom: true });
    b.box(xc, y - 0.36, z, x1 - x0 + 0.56, 0.24, 2.4, kerb);
  }
  // Solid stone-masonry terminal caisson under the widened octagonal/winged pier head (hx0..x1, hz0..z1)
  b.box((hx0 + x1) / 2, -1.8, (hz0 + z1) / 2, x1 - hx0 + 0.3, y + 1.66, z1 - hz0 + 0.3, stone, { noBottom: true });
  // Angled decorative granite corner buttresses on the west pier head giving it a distinct modern terminal shape!
  for (const [cx, cz] of [[hx0 + 0.6, hz0 + 0.6], [hx0 + 0.6, z1 - 0.6]]) {
    b.cyl(cx, -1.8, cz, 1.35, 1.25, y + 1.72, stone, 8, { noBottom: true, topColor: kerb });
  }
  // Continuous deck slab + bright limestone perimeter kerbs
  b.box(xc, y - 0.24, (z0 + hz0) / 2, x1 - x0 + 0.16, 0.24, hz0 - z0 + 0.2, kerb, { noBottom: true });
  b.box((hx0 + x1) / 2, y - 0.24, (hz0 + z1) / 2, x1 - hx0 + 0.2, 0.24, z1 - hz0 + 0.2, kerb, { noBottom: true });
  b.surf(0);

  // Teak-slatted architectural promenade decking inset cleanly inside the limestone kerbs
  b.surf(SURF.WOOD, 1.2);
  for (let z = z0 + 0.2, i = 0; z < z1 - 0.2; z += 0.75, i++) {
    const xa = z >= hz0 ? hx0 + 0.35 : x0 + 0.32;
    const xb = x1 - 0.32;
    b.box((xa + xb) / 2, y - 0.04, z + 0.37, xb - xa, 0.07, 0.7, i % 2 ? teakA : teakB, { noBottom: true });
  }
  b.surf(0);

  // Modern rubber marine bumper fenders along the east berth face (x1 = 42.4)
  for (let z = 45; z <= z1 - 1; z += 3.0) {
    b.box(x1 + 0.16, 0.72, z, 0.24, 1.25, 0.42, 0x22262b);
    b.box(x1 + 0.18, 1.22, z, 0.26, 0.16, 0.44, 0xf2c230);
  }
  for (const z of [48, 54, 60, 65]) H.bollard(b, x1 - 0.38, y, z);
  for (const z of [24, 34, 44]) H.bollard(b, x0 + 0.38, y, z);

  // 4 Sleek Curved Architectural Steel Light Arches spanning the pier esplanade + blue shore-power pedestals
  bg.layer('glow');
  for (const gz of [22, 33, 44, 54]) {
    b.with(SURF.METAL, () => {
      for (const gx of [x0 + 0.16, x1 - 0.16]) {
        b.cyl(gx, y, gz, 0.13, 0.11, 3.85, navy, 6, { noBottom: true });
      }
      b.box(xc, y + 3.85, gz, x1 - x0 + 0.1, 0.22, 0.22, steel);
      b.box(xc, y + 4.02, gz, x1 - x0 - 0.6, 0.12, 0.12, 0x72ccff);
    });
    // Overhead warm LED light bar under each arch
    bg.box(xc, y + 3.7, gz, x1 - x0 - 1.1, 0.1, 0.12, 0xffecc0);
    // Blue marine shore-power pedestal on west kerb
    b.with(SURF.METAL, () => b.box(x0 + 0.32, y, gz + 2.2, 0.34, 1.02, 0.3, 0x245c8a, { noBottom: true }));
    bg.box(x0 + 0.32, y + 0.88, gz + 2.2, 0.26, 0.1, 0.32, 0x62e2ff);
  }
  // Recessed emerald/amber runway approach lights along both pier kerbs
  for (let rz = 18; rz <= 64; rz += 4.5) {
    bg.sphere(x0 + 0.18, y + 0.16, rz, 0.11, 0x58ff9a, 5);
    bg.sphere(x1 - 0.18, y + 0.16, rz, 0.11, 0xffcc58, 5);
  }
  bg.layer('main');

  // Sleek Modern Glass-and-Copper PIER 1 TERMINAL Pavilion on the widened western pier head (clear of Tobias at 36.2, 65.3!)
  b.push().move(33.5, y, 59.8);
  b.with(SURF.MASON, () => b.box(0, 0, 0, 3.0, 0.22, 4.4, kerb, { noBottom: true }));
  b.with(SURF.METAL, () => b.box(0, 0.22, 0, 2.75, 2.85, 4.1, navy, { noBottom: true }));
  b.layer('window').box(0, 1.1, 0, 2.84, 1.45, 3.5, 0xfff0c8).layer('main');
  // Curved cantilevered copper-teal modern terminal wing roof
  b.with(SURF.METAL, () => {
    b.box(0.25, 3.08, 0, 3.9, 0.22, 5.2, 0x3b857b);
    b.box(0.25, 3.3, 0, 3.1, 0.16, 4.6, steel);
  });
  H.neonSign(b, ctx, 'PIER 1', 0.25, 3.65, 2.55, 2.9, 0.72, { glow: '#62e2ff', accent: '#ffe078' });
  b.pop();

  // Heavy Hydraulic Davit Hoist Crane on SW pier corner (32.6, y, 64.2)
  b.push().move(32.6, y, 64.2).rotY(0.5);
  b.with(SURF.METAL, () => {
    b.cyl(0, 0, 0, 0.42, 0.34, 0.55, steel, 8, { noBottom: true });
    b.cyl(0, 0.55, 0, 0.2, 0.16, 3.2, 0xe8b434, 6);
    b.beam([0, 3.5, 0], [0, 4.3, 2.5], 0.13, 0xe8b434, 5);
    b.beam([0, 2.5, 0], [0, 3.9, 1.4], 0.08, steel, 4);
  });
  b.beam([0, 4.2, 2.4], [0, 2.1, 2.4], 0.03, C.iron, 3);
  b.pop();

  // Tall Modern Port Entry Lighthouse Beacon Tower with Radar Dish on SW corner (32.4, y, 65.2)
  const bx = 32.4, bz = 65.2;
  b.with(SURF.MASON, () => b.cyl(bx, y, bz, 0.65, 0.56, 0.45, kerb, 10, { noBottom: true }));
  for (let i = 0; i < 4; i++) b.cyl(bx, y + 0.45 + i * 0.72, bz, 0.46 - i * 0.03, 0.43 - i * 0.03, 0.72, i % 2 ? 0xf5f2ea : navy, 10, { noBottom: true, noTop: true });
  b.cyl(bx, y + 3.33, bz, 0.52, 0.52, 0.14, C.iron, 10);
  bg.layer('glow').cyl(bx, y + 3.47, bz, 0.28, 0.28, 0.48, 0x68ffaa, 8).layer('main');
  b.cyl(bx, y + 3.95, bz, 0.38, 0, 0.36, 0x2f8f5a, 8);
  b.box(bx, y + 4.42, bz, 0.9, 0.1, 0.16, 0xf2f5f7); // spinning radar crossbar

  // Grand Twin-Towered SALTWHISTLE HARBOUR Golden-Neon Portal at the Pier Entrance (z = 14.9)
  const px0 = x0 + 0.2, px1 = x1 - 0.2, top = y + 3.85;
  for (const x of [px0, px1]) {
    b.with(SURF.MASON, () => b.box(x, y, 14.9, 0.62, 1.1, 0.62, kerb, { noBottom: true }));
    b.with(SURF.METAL, () => b.box(x, y + 1.1, 14.9, 0.32, 2.95, 0.32, navy, { noBottom: true }));
    b.sphere(x, top + 0.36, 14.9, 0.2, C.brass, 6);
  }
  b.with(SURF.METAL, () => b.box(xc, top, 14.9, px1 - px0 + 0.6, 0.28, 0.34, navy));
  b.box(xc, top + 0.28, 14.9, px1 - px0 + 0.25, 0.92, 0.22, navy);
  b.box(xc, top + 1.2, 14.9, px1 - px0 + 0.7, 0.16, 0.32, C.brass);
  H.neonSign(b, ctx, 'SALTWHISTLE HARBOUR', xc, top + 0.74, 15.05, 4.4, 0.78, { glow: '#ffdf6b', accent: '#62e2ff' });
  ctx.extraLights.push(
    { x: xc, y: y + 4.0, z: 22, color: 0xffe4a8, range: 14, power: 0.9 },
    { x: xc, y: y + 4.0, z: 44, color: 0xffe4a8, range: 14, power: 0.9 },
    { x: 34.5, y: y + 4.2, z: 61.5, color: 0x72e6ff, range: 15, power: 0.95 },
  );
}

// 3B) Marina Jetties J1, J2, J3 -> Floating Concrete & Teak Pontoons with T-Head Hammerheads & Glass Slip Canopies!
function marinaJettyNew(b, bg, H, len, seed = 0) {
  const { QY, C } = H;
  const hw = 1.25, y = 1.05;
  const conc = 0xc8c4b8, teak = 0x9b744d, navy = 0x22384e, steel = 0x3b4d5e;
  // Aluminum gangway ramp down from quay (0..3.1)
  b.with(SURF.METAL, () => {
    for (let z = 0.2; z < 3.0; z += 0.6) {
      const yy = H.lerp(QY, y, H.clamp(z / 3.0, 0, 1));
      b.box(0, yy - 0.1, z + 0.3, hw * 1.85, 0.1, 0.58, 0xb6c2cc, { noBottom: true });
    }
    for (const s of [-1, 1]) b.beam([s * (hw * 0.92), QY + 0.85, 0.2], [s * (hw * 0.92), y + 0.85, 3.1], 0.05, 0xd8e2ea, 4);
  });
  // Floating concrete pontoon hull + teak promenade top (3.0..len)
  b.with(SURF.MASON, () => b.box(0, y - 0.45, (3.0 + len) / 2, hw * 2.1, 0.45, len - 3.0, conc));
  b.with(SURF.WOOD, () => b.box(0, y - 0.02, (3.0 + len) / 2, hw * 1.72, 0.06, len - 3.2, teak, { noBottom: true }));
  // Wide T-Head Hammerhead at the end of the pontoon (width 4.4m, depth 2.1m — completely new marina shape!)
  const tz = len - 0.85;
  b.with(SURF.MASON, () => b.box(0, y - 0.45, tz, 4.5, 0.46, 2.1, conc));
  b.with(SURF.WOOD, () => b.box(0, y - 0.02, tz, 4.1, 0.06, 1.75, teak, { noBottom: true }));
  // White & navy marine bumper rails + steel guide pilings with glowing marina bollard caps
  for (const s of [-1, 1]) {
    b.box(s * (hw + 0.06), y - 0.14, (3.2 + len - 1.9) / 2, 0.1, 0.18, len - 5.1, navy);
    b.cyl(s * 2.15, -1.6, tz, 0.2, 0.18, y + 2.4, steel, 6, { noBottom: true });
    b.cyl(s * 2.15, y + 0.8, tz, 0.24, 0.24, 0.12, C.white, 6);
    const bp = H.wp(b, s * 2.15, y + 0.98, tz);
    bg.layer('glow').sphere(bp.x, bp.y, bp.z, 0.11, seed % 2 ? 0x58ff9a : 0x62e2ff, 5).layer('main');
  }
  // Curved Steel-and-Glass Marina Boat-Slip Canopy Shelter near the midpoint
  const cz = len * 0.56;
  b.with(SURF.METAL, () => {
    for (const s of [-1, 1]) for (const dz of [-1.7, 1.7]) b.cyl(s * (hw - 0.14), y, cz + dz, 0.08, 0.07, 2.3, steel, 6, { noBottom: true });
    b.box(0, y + 2.34, cz, hw * 2.15, 0.16, 4.2, navy);
    b.box(0, y + 2.52, cz, hw * 1.45, 0.16, 4.1, 0x2f7fb8);
  });
  const cp = H.wp(b, 0, y + 2.22, cz);
  bg.layer('glow').sphere(cp.x, cp.y, cp.z, 0.11, 0xffe4a0, 4).layer('main');
}

export function buildRenovatedHarbour(b, bg, ctx, H) {
  const { J1, J2, J3 } = H;
  mainPierNew(b, bg, ctx, H);
  b.push().move(J1.x0, 0, J1.z).rotY(HP); marinaJettyNew(b, bg, H, J1.x1 - J1.x0, 0); b.pop();
  b.push().move(J2.x, 0, J2.z0); marinaJettyNew(b, bg, H, J2.z1 - J2.z0, 1); b.pop();
  b.push().move(J3.x0, 0, J3.z).rotY(HP); marinaJettyNew(b, bg, H, J3.x1 - J3.x0, 2); b.pop();
}

// ---------------------------------------------------------------------------
// 4. MASTER-PLANNED NORTHERN QUARTER BUILDINGS (Every door faces a stone-brick road!)
// ---------------------------------------------------------------------------

// Stage 3: Bandstand Park Gazebo + 3 Nordic Hillside Villas neatly facing the new stone-brick boulevards
export function buildNorthStage3(b, bg, ctx, H) {
  const { C, T2, terrainH } = H;
  // 1) Octagonal Bandstand Gazebo at (-7.5, y, -18.5) in full sunlight on the North Park lawn!
  const by0 = terrainH(-7.5, -18.5) + 0.16;
  b.push().move(-7.5, by0, -18.5);
  b.with(SURF.MASON, () => {
    b.cyl(0, -0.5, 0, 2.65, 2.65, 0.82, C.cap, 8, { noBottom: true, topColor: 0xd6ccb6 });
    b.cyl(0, 0.32, 0, 2.35, 2.35, 0.2, C.stoneC, 8, { noBottom: true });
  });
  for (let i = 0; i < 8; i++) {
    const a = i * PI / 4, px = Math.cos(a) * 2.08, pz = Math.sin(a) * 2.08;
    b.box(px, 0.52, pz, 0.14, 2.55, 0.14, C.white, { noBottom: true });
    if (i !== 0) {
      const a2 = (i + 1) * PI / 4;
      b.beam([px, 1.35, pz], [Math.cos(a2) * 2.08, 1.35, Math.sin(a2) * 2.08], 0.05, C.white, 3);
    }
  }
  b.with(SURF.SLATE, () => b.cyl(0, 3.05, 0, 2.6, 0, 1.65, 0x2f536e, 8), 1.2);
  b.cyl(0, 4.7, 0, 0.12, 0.06, 0.65, C.brass, 6);
  const gp = H.wp(b, 0, 2.86, 0);
  bg.layer('glow').sphere(gp.x, gp.y, gp.z, 0.2, 0xffe49e, 5).layer('main');
  ctx.extraLights.push({ x: +gp.x.toFixed(2), y: +gp.y.toFixed(2), z: +gp.z.toFixed(2), color: 0xffd288, range: 12, power: 0.95 });
  b.pop();
  // Park bench & planter framing the Bandstand garden walk
  H.bench(b, -4.6, terrainH(-4.6, -16.8) + 0.05, -16.8, -0.3, 0x34506b);
  H.planter(b, -4.6, terrainH(-4.6, -20.2) + 0.05, -20.2, 2);

  // 2) Three 3-story Nordic Boulevard Villas facing directly onto the stone-brick boulevards!
  // West Ridge Villa facing +X directly onto West Ridge Boulevard (-28.5, -3.5)
  H.townhouse(b, ctx, { x: -35.0, y: terrainH(-35.0, -3.5) + 0.65, z: -3.5, rot: 1.48, w: 6.4, d: 5.4, floors: 3, fh: 2.55, wall: 0xc9b48a, roof: 0x344656, door: 0x8c3a30, shut: 0x2f5f6a, boxes: true, seed: 21, gable: 'side', rh: 2.6 });
  // South-West Connector Villa facing +X/+Z onto the West Terrace Connector Road with generous curb clearance
  H.townhouse(b, ctx, { x: -20.5, y: terrainH(-20.5, 0.2) + 0.6, z: 0.2, rot: 0.45, w: 6.0, d: 5.0, floors: 3, fh: 2.55, wall: 0x7fae8e, roof: 0x4a5560, door: 0xf2c230, shut: 0xf4efe2, boxes: true, seed: 23, gable: 'side', rh: 2.5 });
  // East Boulevard Villa facing -X/+Z onto the East Ridge Boulevard curve (14.0, -18.5)
  H.townhouse(b, ctx, { x: 16.4, y: terrainH(16.4, -21.0) + 0.55, z: -21.0, rot: -0.32, w: 6.0, d: 5.2, floors: 3, fh: 2.55, wall: 0x5f8fa8, roof: 0x8c3a30, door: 0xf2c230, shut: 0xf4efe2, boxes: true, seed: 24, gable: 'side', rh: 2.5 });
}

// Stage 4: Towering 5-Story Grand Saltwhistle Hotel at (-12.0, y, -35.0) facing +Z/+X straight onto the Grand Boulevard!
export function buildGrandHotel(b, bg, ctx, H) {
  const { C, terrainH } = H;
  const x = -12.0, z = -35.0, y0 = terrainH(x, z) + 0.35;
  const w = 10.6, d = 7.4, fl = 5, fh = 2.48, Ht = 0.4 + fl * fh;
  const wall = 0xf2ead6, trim = 0xdad2be, brick = 0xb85242, roofC = 0x2c6e6a, slate = 0x2f3b44;
  b.push().move(x, y0, z).rotY(0.16);
  // Deep dressed stone hillside terrace plinth + grand front entry staircase down to the forecourt!
  b.with(SURF.MASON, () => {
    b.box(0, -6.5, 0, w + 1.0, 6.9, d + 1.0, C.stoneA, { noBottom: true, topColor: C.cap });
    b.box(0, -1.6, d / 2 + 1.15, 4.4, 2.0, 2.0, C.cap, { noBottom: true });
    for (let s = 0; s < 5; s++) b.box(0, -0.4 - s * 0.28, d / 2 + 2.0 + s * 0.36, 3.6, 0.32, 0.42, C.warmC);
  });
  // Main 5-story classical façade
  b.with(SURF.PLASTER, () => b.box(0, 0.4, 0, w, Ht - 0.4, d, wall, { noBottom: true }));
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) b.with(SURF.BRICK, () => b.box(sx * (w / 2 - 0.1), 0.4, sz * (d / 2 - 0.1), 0.72, Ht - 0.4, 0.72, brick, { noBottom: true }));
  for (let f = 1; f <= fl; f++) b.box(0, 0.4 + f * fh - 0.08, 0, w + 0.3, 0.18, d + 0.3, trim);
  b.box(0, Ht + 0.08, 0, w + 0.6, 0.28, d + 0.6, slate);

  // Grand double entrance + striped marquee awning opening directly onto the Grand Hotel Forecourt & Boulevard!
  H.door(b, 0, 0.4, d / 2 + 0.02, { col: 0x6e2420, trim: C.brass, w: 1.55, porch: slate, lampSide: 1, ctx });
  H.awning(b, -2.3, 2.3, 3.05, d / 2 + 0.04, 2.45, d / 2 + 2.1, 0xc83e34, 0xf7f2e6, 0.56);
  for (const sx of [-2.1, 2.1]) b.box(sx, 0.4, d / 2 + 1.95, 0.12, 2.15, 0.12, C.brass, { noBottom: true });

  // 5 floors of windows & wrought-iron balconies on front & sides
  for (let f = 0; f < fl; f++) {
    const wy = 0.4 + f * fh + 1.32;
    for (let c = 0; c < 5; c++) {
      const wx = -3.7 + c * 1.85;
      if (f === 0 && c === 2) continue;
      H.win(b, wx, wy, d / 2 + 0.02, 1.02, 1.32, { trim, shut: slate, seed: f * 5 + c });
      if (f >= 1 && (c === 1 || c === 2 || c === 3)) {
        b.box(wx, 0.4 + f * fh + 0.12, d / 2 + 0.36, 1.48, 0.1, 0.58, trim);
        b.box(wx, 0.4 + f * fh + 0.72, d / 2 + 0.62, 1.48, 0.07, 0.06, C.iron);
        for (const bx of [-0.62, 0, 0.62]) b.box(wx + bx, 0.4 + f * fh + 0.18, d / 2 + 0.62, 0.05, 0.56, 0.05, C.iron);
      }
    }
    for (const sg of [-1, 1]) H.side(b, sg, w / 2 + 0.02, () => {
      for (const sx of [-2.1, 0, 2.1]) H.win(b, sx, wy, 0, 1.0, 1.3, { trim, shut: slate, seed: f * 3 + sg + 2 });
    });
  }
  // Copper-green Mansard roof + 3 dormers + towering rooftop GRAND HOTEL golden neon marquee!
  b.with(SURF.METAL, () => b.box(0, Ht + 0.32, 0, w + 0.2, 2.4, d + 0.2, roofC, { top: 0.78 }), 1.2);
  for (const dx of [-3.0, 0, 3.0]) H.dormer(b, dx, Ht + 0.42, d / 2 - 0.35, slate, wall, trim, SURF.PLASTER);
  for (const sx of [-2.9, 2.9]) b.box(sx, Ht + 2.4, d / 2 - 1.1, 0.14, 1.7, 0.14, C.iron);
  H.neonSign(b, ctx, 'GRAND HOTEL', 0, Ht + 3.45, d / 2 - 0.95, 6.8, 1.25, { glow: '#ffd966', accent: '#ff7b8a', sub: 'SALTWHISTLE PALACE' });

  const flPos = H.wp(b, 0, Ht + 3.6, d / 2 + 1.2);
  ctx.floodLights.push({ x: +flPos.x.toFixed(2), y: +flPos.y.toFixed(2), z: +flPos.z.toFixed(2), color: 0xffd98a, range: 20, power: 1.0 });
  const entL = H.wp(b, 0, 2.6, d / 2 + 2.2);
  ctx.floodLights.push({ x: +entL.x.toFixed(2), y: +entL.y.toFixed(2), z: +entL.z.toFixed(2), color: 0xffc878, range: 13, power: 0.9 });
  b.pop();
}

// Stage 5: Coastal Observatory at (-36.5, y, -16.5) facing +X/+Z onto West Boulevard + 4-Story Hilltop Manor at (-0.2, y, -33.0) facing +Z onto Grand Boulevard!
export function buildNorthStage5(b, bg, ctx, H) {
  const { C, terrainH } = H;
  // 1) Coastal Observatory facing +X/+Z directly onto the West Ridge Stone-Brick Boulevard!
  const x = -36.5, z = -16.5, y0 = terrainH(x, z) + 0.35;
  b.push().move(x, y0, z).rotY(1.15);
  b.with(SURF.MASON, () => b.cyl(0, -5.0, 0, 5.2, 4.8, 5.5, C.stoneA, 12, { noBottom: true, topColor: C.cap }));
  b.with(SURF.PLASTER, () => b.cyl(0, 0.5, 0, 3.7, 3.55, 6.2, 0xf4efe2, 12, { noBottom: true }));
  b.cyl(0, 3.5, 0, 3.82, 3.82, 0.22, 0xd8ceb8, 12);
  b.cyl(0, 6.7, 0, 3.92, 3.92, 0.28, 0x3b4d5e, 12);
  for (let i = 0; i < 6; i++) {
    const a = i * PI / 3;
    b.push().rotY(a).move(0, 0, 3.6);
    H.win(b, 0, 4.9, 0, 0.9, 1.4, { trim: 0x3b4d5e });
    b.pop();
  }
  H.door(b, 0, 0.5, 3.62, { col: 0x26445e, trim: C.white, w: 1.2, porch: 0x3b7a72, ctx });
  b.with(SURF.METAL, () => b.sphere(0, 6.9, 0, 3.55, 0x45857c, 12, 3.4, 3.55, { rings: 6, botColor: 0x2e5e58 }));
  b.box(0, 8.2, 2.35, 0.9, 2.4, 1.5, 0x1e2b34);
  const sp = H.wp(b, 0, 8.5, 3.15);
  bg.layer('glow').sphere(sp.x, sp.y, sp.z, 0.38, 0x9eeeff, 6).layer('main');
  b.beam([0, 8.4, 2.2], [0, 10.6, 5.1], 0.24, C.brass, 8, 0.18);
  H.neonSign(b, ctx, 'OBSERVATORY', 0, 3.95, 3.85, 4.3, 0.7, { glow: '#8cf0ff', accent: '#ffe078' });
  const ol = H.wp(b, 0, 8.8, 3.6);
  ctx.extraLights.push({ x: +ol.x.toFixed(2), y: +ol.y.toFixed(2), z: +ol.z.toFixed(2), color: 0x9ceeff, range: 16, power: 0.95 });
  b.pop();

  // 2) Grand 4-Story Hilltop Manor at (-0.2, y, -33.0) facing +Z straight onto the East Ridge Stone-Brick Boulevard!
  const mx = -0.2, mz = -33.0;
  H.townhouse(b, ctx, { x: mx, y: terrainH(mx, mz) + 0.55, z: mz, rot: 0.0, w: 7.6, d: 6.0, floors: 4, fh: 2.55, wall: 0xb5483a, roof: 0x3b4d5e, door: 0xf2c230, shut: 0xf4efe2, boxes: true, seed: 31, gable: 'side', rh: 2.8 });
}
