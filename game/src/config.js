// Harbour Run v11 — configuration: constants, world data, sorties,
// harbour data. All numbers are the design; the other modules read
// them, never duplicate them.

// Units: positions in metres, plane altitude in FEET, speeds in
// knots, angles in degrees. Threshold altitudes are in METRES
// (convert with METRE_TO_FEET where the plane needs feet).
export const METRE_TO_FEET = 1 / 0.3048;
export const FEET_TO_METRE = 0.3048;

export function degToRad(d) { return (d * Math.PI) / 180; }
export function radToDeg(r) { return (r * 180) / Math.PI; }
export function clamp(v, lo, hi) { return Math.max(lo, Math.min(hi, v)); }
// Wrap an angle to (-180, 180].
export function norm180(a) {
  let x = ((a + 180) % 360 + 360) % 360 - 180;
  return x === -180 ? 180 : x;
}

// Flight model — kept from v10 (earned over 17 campaign runs).
// pitchMax 12 and the slow 1.5/s pitch chase are what make the
// landing controllable at binary-key granularity; do not widen them.
export const FLIGHT = {
  minSpeed: 45, // kt — below this the plane cannot stay up
  maxSpeed: 185, // kt
  stallSpeed: 58, // kt — below this, nose-up + airborne = stall
  pitchMax: 12, // degrees of pitch authority (gentle seaplane)
  pitchChase: 1.5, // per second — slow, so a key press does not snap
  rollMax: 55, // degrees of bank
  bankChase: 2.5, // per second — turns stay responsive
  throttleStep: 0.5, // per game-second
  speedApproach: 0.55, // per second — speed chases throttle target
  landingMaxSpeed: 105, // kt — landing above this + margin = too fast
  landingMaxSink: 620, // fpm — used for the landing-bonus curve
  damageHardLanding: 34,
  crashSink: 900, // fpm — touchdown sink above this = crash
  crashSpeedMargin: 55, // kt — crash above landingMaxSpeed + margin
  fuelBurn: 0.74, // % per game-second at full throttle
  dtCap: 0.1, // s — main-loop delta cap
};

// Colours.
export const COLOURS = {
  sea: 0x1d6ea6,
  shallow: 0x2fa8a0,
  sand: 0xd8c48a,
  jungle: 0x2f6b2a,
  canopy: 0x3a7a33,
  rock: 0x6b5a4a,
  lava: 0xff5a1a,
  smoke: 0x8a8a8a,
  fogNear: 2200,
  fogFar: 12000,
  runway: 0x3a3a3a,
  runwayLine: 0xf5f5f5,
  ring: 0xffb020,
  planeBlue: 0x1e5fa8,
  planeWhite: 0xf2f2f2,
  planeTeal: 0x0e8a7a,
};

// Runways — both east-west. thresholdAlt in METRES.
export const RUNWAYS = {
  home09: {
    name: 'Runway 09', cx: 150, cz: 60, heading: 90,
    length: 900, width: 46, thresholdAlt: 26,
  },
  far27: {
    name: 'Runway 27', cx: 3350, cz: -850, heading: 270,
    length: 820, width: 46, thresholdAlt: 34,
  },
};

// Islands: x, z, radius (m), height (m).
export const ISLANDS = [
  { x: 0, z: 0, r: 1500, h: 26 }, // Home
  { x: 3400, z: -900, r: 1200, h: 34 }, // Far
  { x: 1700, z: 1400, r: 620, h: 14 }, // Palm Islet
  { x: -1400, z: -1500, r: 480, h: 58 }, // Rock Islet
];

// Mountains: x, z, base radius (m), height (m). All four are
// volcanoes (crater threshold 350 m).
export const MOUNTAINS = [
  { x: -700, z: -520, base: 420, h: 500 },
  { x: 420, z: 770, base: 350, h: 400 }, // M2 — by river 1
  { x: 2950, z: -1850, base: 370, h: 460 }, // M3 — far volcano
  { x: -1500, z: -1600, base: 320, h: 420 },
];

// Volcano profile: rim at u 0.35, bowl 0.13, flank (1-u)^0.65.
export const VOLCANO = { rimU: 0.35, bowl: 0.13, flankPow: 0.65, craterMinH: 350 };

// The harbour — boats, docks, lighthouse (§5 of the spec).
// All in the water near the islands.
export const HARBOUR = {
  lighthouse: { x: 650, z: 520, height: 28 },
  docksHome: [
    { x: 300, z: 350, len: 60, angle: 0.6 },
    { x: 500, z: 250, len: 60, angle: -0.4 },
  ],
  docksFar: [{ x: 3100, z: -500, len: 50, angle: 2.2 }],
  boatsAnchoredHome: [
    { x: 350, z: 300, hue: 0xc03028 },
    { x: 420, z: 380, hue: 0x2050c0 },
    { x: 480, z: 320, hue: 0xf0f0f0 },
    { x: 550, z: 420, hue: 0xe0a020 },
    { x: 600, z: 340, hue: 0x208040 },
  ],
  boatsAnchoredFar: [
    { x: 3050, z: -550, hue: 0xc03028 },
    { x: 3150, z: -400, hue: 0x2050c0 },
    { x: 3250, z: -480, hue: 0xf0f0f0 },
  ],
  // Two sailing boats that drift slowly along a short leg.
  boatsSailing: [
    { x1: 1200, z1: 200, x2: 1800, z2: 100, hue: 0xf0f0f0 },
    { x1: 2200, z1: -300, x2: 2600, z2: -600, hue: 0xe0a020 },
  ],
};

// Sorties. Ring routes are built from departure/destination in
// missions.js. fuel is starting fuel (%). hour is the starting
// hour of day (game clock runs 6x). deadline is only for the
// timed sortie (game-seconds from sortie start to touchdown).
export const SORTIES = [
  {
    name: 'First Light', hour: 6.5, fuel: 100, wind: 0,
    from: 'home09', to: 'far27', rings: 4, deadline: 0,
    brief: 'Dawn mail to the far island. Four rings, calm air.',
  },
  {
    name: 'Crosswind Mail', hour: 11, fuel: 68, wind: 14,
    from: 'far27', to: 'home09', rings: 5, deadline: 0,
    brief: 'Mail home across a 14 kt crosswind — and the tank is only just over two-thirds full. Spend throttle like it matters.',
  },
  {
    name: 'Storm Courier', hour: 17.5, fuel: 82, wind: 18,
    from: 'home09', to: 'far27', rings: 6, deadline: 220,
    brief: 'A storm is coming in behind you. Six rings, 18 kt of wind — and you have 220 seconds to be on the ground.',
  },
];

// Ring geometry.
export const RING = {
  radius: 46, // m — the visible ring
  margin: 12, // m — pass margin, so pass radius is 58 m
  baseBonus: 100, // points for passing at the edge
  accuracyBonus: 60, // extra points for a dead-centre pass
  finalGateDist: 700, // m — last ring sits this far before the destination centre, along the course
};
