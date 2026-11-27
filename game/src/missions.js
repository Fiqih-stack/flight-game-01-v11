// Missions: ring routes, scoring (accuracy bonus), the landing
// judge with distinct crash reasons, the debrief, and the timer.

import { RUNWAYS, SORTIES, RING, METRE_TO_FEET, degToRad, clamp } from './config.js';

// Build the ring route for a sortie: rings march from the
// departure runway toward the destination, t = 0.08 → tGate.
// The last ring sits gateDist before the destination CENTRE along
// the COURSE direction (not on the extended centreline — the pilot
// must turn at the fix to line up). Altitude is a triangle arc
// peaking at 800 ft.
export function buildRings(def) {
  const from = RUNWAYS[def.from];
  const to = RUNWAYS[def.to];
  const dx = to.cx - from.cx;
  const dz = to.cz - from.cz;
  const legLen = Math.hypot(dx, dz);
  const ux = dx / legLen; const uz = dz / legLen;
  const gateDist = to.length / 2 + RING.finalGateDist;
  const tGate = 1 - gateDist / legLen;
  const rings = [];
  const n = def.rings;
  for (let i = 0; i < n; i++) {
    const t = 0.08 + (tGate - 0.08) * (n === 1 ? 0 : i / (n - 1));
    // Last ring: placed gateDist before the destination centre
    // along the course, at thresholdAlt + 350 ft.
    let x, z, alt;
    if (i === n - 1) {
      x = to.cx - ux * gateDist;
      z = to.cz - uz * gateDist;
      alt = to.thresholdAlt * METRE_TO_FEET + 350;
    } else {
      x = from.cx + dx * t;
      z = from.cz + dz * t;
      // Triangle arc: rises to 800 ft at mid-leg, falls to the
      // final ring altitude. Weave the course a little so the
      // route is not a dead straight line.
      const arc = 1 - Math.abs(t / tGate - 0.5) * 2;
      alt = 250 + arc * 550;
      const weave = Math.sin(t * Math.PI * 2.2) * 170 * 0.5;
      x += -uz * weave;
      z += ux * weave;
    }
    rings.push({ x, z, alt, passed: false, bonus: 0, dist: 0 });
  }
  return rings;
}

export function makeMission(sortieIndex) {
  const def = SORTIES[sortieIndex];
  return {
    def,
    index: sortieIndex,
    from: RUNWAYS[def.from],
    to: RUNWAYS[def.to],
    rings: buildRings(def),
    ringsPassed: 0,
    landedBonus: 0,
    debrief: null, // { sink, centreDist, fuel, bonus, breakdown }
    timeLeft: def.deadline, // game-seconds; 0 = untimed
    timedOut: false,
  };
}

// Ring pass check: tracks the CLOSEST approach while the plane is
// inside the pass radius, and only marks the ring passed when the
// plane leaves the radius — so the bonus rewards how centred the
// pass was, not the distance at the moment of entry (a straight
// pass enters the 58 m circle at its edge, which would always
// pay the minimum). Returns the ring and its closest distance
// when the pass completes, or null.
export function checkRing(mission, plane) {
  const ring = mission.rings[mission.ringsPassed];
  if (!ring) return null;
  const dx = plane.x - ring.x;
  const dz = plane.z - ring.z;
  const dist = Math.hypot(dx, dz);
  const altDiff = Math.abs(plane.alt - ring.alt);
  const passRadius = RING.radius + RING.margin;
  if (dist <= passRadius && altDiff <= 120) {
    // Inside the ring: track the closest approach.
    if (ring.minDist === undefined || dist < ring.minDist) ring.minDist = dist;
    return null;
  }
  if (ring.minDist !== undefined) {
    // The plane was inside and has now left: the pass is done.
    return { ring, dist: ring.minDist };
  }
  return null;
}

// Accuracy bonus: base 100 + up to 60 for a centred pass.
// dist is the distance from the ring centre at the crossing.
export function ringBonus(dist) {
  const passRadius = RING.radius + RING.margin;
  const frac = clamp(1 - dist / passRadius, 0, 1);
  return RING.baseBonus + Math.round(RING.accuracyBonus * frac);
}

// Landing bonus: monotonic in softness and centreline accuracy,
// floored at 180. sink is fpm (positive = sinking), centreDist
// is metres from the centreline.
export function landingBonus(sink, centreDist) {
  const soft = clamp(1 - sink / 900, 0, 1); // 1 = feather, 0 = limit
  const centred = clamp(1 - centreDist / 23, 0, 1); // 23 m = half-width
  const bonus = 180 + Math.round(220 * (0.6 * soft + 0.4 * centred));
  return { total: bonus, soft: Math.round(220 * 0.6 * soft), centred: Math.round(220 * 0.4 * centred) };
}

// Judge a touchdown. Returns { landed, reason, bonus, debrief }.
// Check order: stalled → too hard → too fast → hit terrain →
// off the runway → landed. `groundFt` is the ground height (ft)
// at the touchdown point; `thrAltFt` the destination threshold
// (ft); `onStrip` whether the touchdown is on the runway strip.
export function judgeLanding(mission, plane, groundFt, thrAltFt, onStrip) {
  const td = plane.touchdown || { sink: 0, speed: plane.speed };
  const sink = td.sink;
  const speed = td.speed;
  const centreDist = Math.abs(plane.z - mission.to.cz);
  const debriefBase = { sink: Math.round(sink), centreDist: Math.round(centreDist), fuel: Math.round(plane.fuel) };
  if (plane.stalled) {
    return { landed: false, reason: 'Stalled — fell out of the sky', bonus: 0, debrief: { ...debriefBase, bonus: 0, breakdown: null } };
  }
  if (sink > 900) {
    return { landed: false, reason: `Too hard — sank ${Math.round(sink)} fpm`, bonus: 0, debrief: { ...debriefBase, bonus: 0, breakdown: null } };
  }
  if (speed > 160) {
    return { landed: false, reason: `Too fast — landed at ${Math.round(speed)} kt`, bonus: 0, debrief: { ...debriefBase, bonus: 0, breakdown: null } };
  }
  if (groundFt > thrAltFt + 50) {
    return { landed: false, reason: 'Hit terrain — struck high ground', bonus: 0, debrief: { ...debriefBase, bonus: 0, breakdown: null } };
  }
  if (!onStrip) {
    return { landed: false, reason: `Off the runway — ${Math.round(centreDist)} m from the centreline`, bonus: 0, debrief: { ...debriefBase, bonus: 0, breakdown: null } };
  }
  const b = landingBonus(sink, centreDist);
  return {
    landed: true, reason: '', bonus: b.total,
    debrief: { ...debriefBase, bonus: b.total, breakdown: { base: 180, soft: b.soft, centred: b.centred } },
  };
}

// Is (x, z) on the destination runway strip? The strip is the
// runway rectangle (length × width) around its centre, aligned
// with its heading (both runways are east-west, so this is a
// simple axis check along the runway direction).
export function onRunwayStrip(mission, x, z) {
  const to = mission.to;
  const hdg = degToRad(to.heading);
  const ax = Math.sin(hdg); const az = Math.cos(hdg);
  // Along-track: distance from the centre along the runway.
  const along = (x - to.cx) * ax + (z - to.cz) * az;
  // Cross-track: distance from the centreline.
  const cross = Math.abs((x - to.cx) * az - (z - to.cz) * ax);
  return Math.abs(along) <= to.length / 2 && cross <= to.width / 2;
}
