// Geo check: river vs mountain skirt, river vs runways, leg and
// final clearances. Uses the same height functions the game flies
// over (imports RIVER_PATHS from terrain.js). Dev only.
import { RIVER_PATHS, groundHeightAt, islandHeightAt } from './game/src/terrain.js';
import { ISLANDS, MOUNTAINS, RUNWAYS, METRE_TO_FEET } from './game/src/config.js';

function distToPath(path, x, z) {
  let best = Infinity;
  for (let i = 0; i < path.length - 1; i++) {
    const [ax, az] = path[i]; const [bx, bz] = path[i + 1];
    const abx = bx - ax, abz = bz - az;
    const len2 = abx * abx + abz * abz;
    let t = len2 === 0 ? 0 : ((x - ax) * abx + (z - az) * abz) / len2;
    t = Math.max(0, Math.min(1, t));
    const px = ax + abx * t, pz = az + abz * t;
    best = Math.min(best, Math.hypot(x - px, z - pz));
  }
  return best;
}

// River 1 vs M2 (420, 770): skirt clearance.
const M2 = MOUNTAINS[1];
let skirtMin = Infinity;
for (let a = 0; a < Math.PI * 2; a += 0.02) {
  const x = M2.x + Math.cos(a) * M2.base;
  const z = M2.z + Math.sin(a) * M2.base;
  skirtMin = Math.min(skirtMin, distToPath(RIVER_PATHS[0], x, z));
}
console.log(`river1 vs M2 skirt: ${skirtMin.toFixed(0)} m (need > 0)`);
console.log(`river1 vs Runway 09: ${distToPath(RIVER_PATHS[0], RUNWAYS.home09.cx, RUNWAYS.home09.cz).toFixed(0)} m`);
console.log(`river2 vs Runway 27: ${distToPath(RIVER_PATHS[1], RUNWAYS.far27.cx, RUNWAYS.far27.cz).toFixed(0)} m`);
// Leg clearance: sample the Home→Far leg ground vs the ring arc
// (valid only up to tGate — past that the plane is on final).
const from = RUNWAYS.home09, to = RUNWAYS.far27;
const gateDist = to.length / 2 + 700;
const legLen = Math.hypot(to.cx - from.cx, to.cz - from.cz);
const tGate = 1 - gateDist / legLen;
let worstLeg = Infinity;
for (let t = 0; t <= tGate; t += 0.01) {
  const x = from.cx + (to.cx - from.cx) * t;
  const z = from.cz + (to.cz - from.cz) * t;
  const g = groundHeightAt(x, z) * METRE_TO_FEET;
  const arc = 250 + (1 - Math.abs(t / tGate - 0.5) * 2) * 550;
  worstLeg = Math.min(worstLeg, arc - g);
}
console.log(`worst leg clearance (to tGate): ${worstLeg.toFixed(0)} ft (need > 0)`);
// Final approach: the 3-degree slope (0.172 ft/m) from 1100 m out
// to the threshold, vs the ground under it.
const thrAltFt = to.thresholdAlt * METRE_TO_FEET;
const hdg = to.heading * Math.PI / 180;
const ax = Math.sin(hdg), az = Math.cos(hdg);
let worstFinal = Infinity;
for (let along = -1100; along <= 0; along += 25) {
  const x = to.cx - ax * (-along);
  const z = to.cz - az * (-along);
  const g = groundHeightAt(x, z) * METRE_TO_FEET;
  const target = thrAltFt + 0.172 * (-along);
  worstFinal = Math.min(worstFinal, target - g);
}
console.log(`worst final clearance: ${worstFinal.toFixed(0)} ft (need > 0)`);
// Final: the far runway threshold ground.
console.log(`far threshold ground: ${(groundHeightAt(to.cx, to.cz) * METRE_TO_FEET).toFixed(0)} ft (thresholdAlt ${to.thresholdAlt * METRE_TO_FEET} ft)`);
console.log('geo check done');
