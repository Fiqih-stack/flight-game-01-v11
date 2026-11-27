// Terrain: height functions, coast, volcanoes, rivers.
// The height functions are the single source of truth — the
// renderer draws from them, and the flight model collides with
// them, so what you see is what you fly over.

import { ISLANDS, MOUNTAINS, VOLCANO } from './config.js';
import { hash2 } from './random.js';

// Coast wobble: a gentle radial wobble so islands are not perfect
// circles. Generated ONCE per (island, angle) from a hash, so the
// drawn coast and the computed height always agree.
export function coastRadius(island, angle) {
  const wob = (hash2(Math.round(Math.cos(angle) * 100), Math.round(Math.sin(angle) * 100), 7) - 0.5) * 0.16;
  return island.r * (1 + wob);
}

// Smoothstep 0→1 over [0, 1].
function smooth(t) {
  const x = Math.max(0, Math.min(1, t));
  return x * x * (3 - 2 * x);
}

// Height of an island at (x, z): flat top through t <= 0.75, then
// a smoothstep slope down to the rim (0.5 m). t is the fraction of
// the (wobbled) radius.
export function islandHeightAt(island, x, z) {
  const dx = x - island.x;
  const dz = z - island.z;
  const d = Math.hypot(dx, dz);
  if (d >= island.r) return 0;
  const angle = Math.atan2(dz, dx);
  const r = coastRadius(island, angle);
  const t = d / r;
  if (t <= 0.75) return island.h;
  return island.h * (1 - smooth((t - 0.75) / 0.25)) + 0.5 * smooth((t - 0.75) / 0.25);
}

// Volcano profile for a mountain: a cone with a crater bowl.
// u = distance / base radius. Rim at VOLCANO.rimU, bowl depth
// VOLCANO.bowl, flank (1-u)^flankPow.
export function volcanoHeightAt(m, x, z) {
  const dx = x - m.x;
  const dz = z - m.z;
  const d = Math.hypot(dx, dz);
  if (d >= m.base) return 0;
  const u = d / m.base;
  if (u < VOLCANO.rimU) {
    // Crater bowl: dips down from the rim toward the centre.
    const bowlT = 1 - u / VOLCANO.rimU;
    return m.h * (1 - VOLCANO.bowl * bowlT * bowlT);
  }
  return m.h * Math.pow(1 - u, VOLCANO.flankPow);
}

// A mountain is a volcano if it is tall enough; shorter ones are
// plain cones (same profile, no bowl — the bowl only shows on the
// tall ones, but all four of ours clear the threshold).
export function mountainHeightAt(m, x, z) {
  if (m.h >= VOLCANO.craterMinH) return volcanoHeightAt(m, x, z);
  const dx = x - m.x;
  const dz = z - m.z;
  const d = Math.hypot(dx, dz);
  if (d >= m.base) return 0;
  return m.h * (1 - d / m.base);
}

// Ground height (metres) at (x, z): the highest of island and
// mountain, or 0 (sea level) if neither. Rivers carve a shallow
// channel (see riverDepthAt) — the flight model uses this too.
export function groundHeightAt(x, z) {
  let h = 0;
  for (const isl of ISLANDS) {
    const ih = islandHeightAt(isl, x, z);
    if (ih > h) h = ih;
  }
  for (const m of MOUNTAINS) {
    const mh = mountainHeightAt(m, x, z);
    if (mh > h) h = mh;
  }
  return h;
}

// Rivers — polylines in metres, the single source for both the
// drawn river and the height carve. River 1 runs across Home
// island (clearing M2's skirt by 89 m); river 2 runs across Far.
export const RIVER_PATHS = [
  // River 1 (Home): from the hills west of M2, dipping SOUTH of
  // the volcano (its skirt needs ~420 m), then across the island
  // to the east coast. Centreline clears M2's skirt by ~45 m.
  [[-1150, 480], [-700, 560], [-300, 620], [-50, 500], [200, 340], [500, 280], [800, 380], [1050, 600], [1250, 900]],
  // River 2 (Far): across the far island to the south coast.
  [[2600, -1500], [2900, -1300], [3200, -1150], [3500, -1000], [3800, -850]],
];

// Distance from (x, z) to a polyline (metres).
function distToPath(path, x, z) {
  let best = Infinity;
  for (let i = 0; i < path.length - 1; i++) {
    const [ax, az] = path[i];
    const [bx, bz] = path[i + 1];
    const abx = bx - ax; const abz = bz - az;
    const len2 = abx * abx + abz * abz;
    let t = len2 === 0 ? 0 : ((x - ax) * abx + (z - az) * abz) / len2;
    t = Math.max(0, Math.min(1, t));
    const px = ax + abx * t; const pz = az + abz * t;
    const d = Math.hypot(x - px, z - pz);
    if (d < best) best = d;
  }
  return best;
}

// How deep the river carves (metres) at (x, z): up to 3 m at the
// centreline, fading to 0 at 18 m out.
export function riverDepthAt(x, z) {
  let depth = 0;
  for (const path of RIVER_PATHS) {
    const d = distToPath(path, x, z);
    if (d < 18) {
      const local = 3 * (1 - d / 18);
      if (local > depth) depth = local;
    }
  }
  return depth;
}
