// Bringing the boat in to the berth by itself: a way round the pier and the
// moored boats, smoothed into a curve that ends alongside the landing stage,
// bow out to sea and ready to go again.

import { clamp } from '../util.js';

const CELL = 1, HALF = 42;

// A clear straight run from a to b for a hull of radius r?
function clear(world, ax, az, bx, bz, r) {
  const d = Math.hypot(bx - ax, bz - az), n = Math.max(1, Math.ceil(d / 0.5));
  for (let i = 0; i <= n; i++) { const t = i / n; if (world.collide(ax + (bx - ax) * t, az + (bz - az) * t, r)) return false; }
  return true;
}

// A* over a coarse grid round the berth, from (sx, sz) to (gx, gz). Returns [[x, z], ...] or null.
function search(world, sx, sz, gx, gz, cx, cz, r) {
  const N = HALF * 2 + 1, X0 = cx - HALF, Z0 = cz - HALF;
  const idx = (i, j) => j * N + i, at = (v, o) => Math.round((v - o) / CELL);
  const si = clamp(at(sx, X0), 0, N - 1), sj = clamp(at(sz, Z0), 0, N - 1), gi = clamp(at(gx, X0), 0, N - 1), gj = clamp(at(gz, Z0), 0, N - 1);
  const blocked = new Uint8Array(N * N), seen = new Uint8Array(N * N);
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) blocked[idx(i, j)] = world.collide(X0 + i * CELL, Z0 + j * CELL, r) ? 1 : 0;
  blocked[idx(si, sj)] = 0; blocked[idx(gi, gj)] = 0;
  const g = new Float32Array(N * N).fill(Infinity), from = new Int32Array(N * N).fill(-1);
  const open = [idx(si, sj)]; g[open[0]] = 0;
  const h = (k) => Math.hypot(k % N - gi, ((k / N) | 0) - gj);
  while (open.length) {
    let bi = 0;
    for (let k = 1; k < open.length; k++) if (g[open[k]] + h(open[k]) < g[open[bi]] + h(open[bi])) bi = k;
    const c = open[bi]; open[bi] = open[open.length - 1]; open.pop();
    if (seen[c]) continue;
    seen[c] = 1;
    const i = c % N, j = (c / N) | 0;
    if (i === gi && j === gj) {
      const out = [];
      for (let k = c; k >= 0; k = from[k]) out.push([X0 + (k % N) * CELL, Z0 + ((k / N) | 0) * CELL]);
      return out.reverse();
    }
    for (let di = -1; di <= 1; di++) for (let dj = -1; dj <= 1; dj++) {
      if (!di && !dj) continue;
      const a = i + di, b = j + dj;
      if (a < 0 || b < 0 || a >= N || b >= N) continue;
      const k = idx(a, b);
      if (blocked[k] || seen[k] || (di && dj && (blocked[idx(a, j)] || blocked[idx(i, b)]))) continue;
      const ng = g[c] + (di && dj ? Math.SQRT2 : 1);
      if (ng < g[k]) { g[k] = ng; from[k] = c; open.push(k); }
    }
  }
  return null;
}

// Catmull-Rom through the points, sampled every `step` metres or so.
function spline(pts, step = 0.25) {
  const out = [];
  for (let k = 0; k < pts.length - 1; k++) {
    const p0 = pts[Math.max(0, k - 1)], p1 = pts[k], p2 = pts[k + 1], p3 = pts[Math.min(pts.length - 1, k + 2)];
    const n = Math.max(2, Math.ceil(Math.hypot(p2[0] - p1[0], p2[1] - p1[1]) / step));
    for (let s = 0; s < n; s++) {
      const t = s / n, t2 = t * t, t3 = t2 * t;
      const f = (a, b, c, d) => 0.5 * (2 * b + (-a + c) * t + (2 * a - 5 * b + 4 * c - d) * t2 + (-a + 3 * b - 3 * c + d) * t3);
      out.push([f(p0[0], p1[0], p2[0], p3[0]), f(p0[1], p1[1], p2[1], p3[1])]);
    }
  }
  out.push(pts[pts.length - 1]);
  return out;
}

// The way in, as { pts: [[x, z], ...], len: [cumulative metres] }, or null if there is none.
export function planDock(world, ship, dock) {
  const r = Math.min(ship.B * 0.5, 2.6) + 0.45;
  const fx = Math.sin(dock.heading), fz = Math.cos(dock.heading);
  const run = Math.max(8, ship.L * 0.45);                       // the last straight stretch alongside
  const sx = dock.x - fx * run, sz = dock.z - fz * run;         // where it starts
  // a little way on in the direction she is already going, so she does not spin on the spot
  const hx = Math.sin(ship.heading), hz = Math.cos(ship.heading), ahead = clamp(Math.abs(ship.speed) * 1.1, 1.5, 6) * Math.sign(ship.speed || 1);
  const ax = ship.x + hx * ahead, az = ship.z + hz * ahead;
  const lead = clear(world, ship.x, ship.z, ax, az, r) ? [[ax, az]] : [];
  const p0 = lead.length ? lead[0] : [ship.x, ship.z];
  const raw = search(world, p0[0], p0[1], sx, sz, dock.x, dock.z, r);
  if (!raw) return null;
  // pull the grid path straight wherever the water is clear
  const keep = [raw[0]];
  for (let a = 0; a < raw.length - 1;) {
    let b = raw.length - 1;
    while (b > a + 1 && !clear(world, raw[a][0], raw[a][1], raw[b][0], raw[b][1], r)) b--;
    keep.push(raw[b]); a = b;
  }
  keep[keep.length - 1] = [sx, sz];
  const via = [[ship.x, ship.z], ...lead, ...keep.slice(1), [dock.x - fx * run * 0.45, dock.z - fz * run * 0.45], [dock.x, dock.z]];
  // drop points that sit on top of each other
  const pts0 = via.filter((p, i) => i === 0 || Math.hypot(p[0] - via[i - 1][0], p[1] - via[i - 1][1]) > 0.4);
  const pts = spline(pts0);
  const len = [0];
  for (let i = 1; i < pts.length; i++) len.push(len[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
  return { pts, len, heading: dock.heading };
}
