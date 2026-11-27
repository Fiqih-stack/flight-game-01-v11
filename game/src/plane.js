// Flight model: the seaplane. Kept from v10 — pitchMax 12 and the
// slow 1.5/s pitch chase are what make the landing controllable at
// binary-key granularity. Do not widen them.

import { FLIGHT, METRE_TO_FEET, FEET_TO_METRE, degToRad, clamp } from './config.js';
import { groundHeightAt } from './terrain.js';

export function makePlane() {
  return {
    x: 0, z: 0, alt: 0, // metres (x, z), feet (alt)
    heading: 90, // degrees, 90 = east
    speed: 0, // kt
    pitch: 0, // degrees, + = nose up
    bank: 0, // degrees, + = right
    throttle: 0, // 0..1
    fuel: 100, // %
    vs: 0, // fpm
    stalled: false,
    onGround: true,
    airborne: false,
    wasAirborne: false,
    touchdown: null, // { sink, speed } — set on every landing
    damage: 0, // 0..100
  };
}

// Put the plane on a runway for takeoff: 350 m from the runway
// centre along its heading, on the ground (+2 ft so it never
// starts under the terrain).
export function placePlane(plane, runway) {
  const hdg = degToRad(runway.heading);
  const ax = Math.sin(hdg); const az = Math.cos(hdg);
  plane.x = runway.cx - ax * 350;
  plane.z = runway.cz - az * 350;
  plane.heading = runway.heading;
  plane.speed = 0; plane.pitch = 0; plane.bank = 0;
  plane.throttle = 0;
  plane.alt = groundHeightAt(plane.x, plane.z) * METRE_TO_FEET + 2;
  plane.onGround = true; plane.airborne = false; plane.wasAirborne = false;
  plane.touchdown = null; plane.damage = 0; plane.stalled = false;
  plane.vs = 0;
}

// One step of the flight model. ctl has throttleUp/throttleDown
// booleans, brake, and the wind in knots pushing from the side.
// Returns nothing; the plane is mutated.
export function stepPlane(plane, ctl, dt, windKt) {
  // Throttle: W/S move it, but never up on an empty tank.
  if (ctl.throttleUp && plane.fuel > 0) {
    plane.throttle = clamp(plane.throttle + FLIGHT.throttleStep * dt, 0, 1);
  }
  if (ctl.throttleDown) {
    plane.throttle = clamp(plane.throttle - FLIGHT.throttleStep * dt, 0, 1);
  }
  if (plane.fuel <= 0) {
    plane.throttle = Math.max(0, plane.throttle - FLIGHT.throttleStep * dt);
  }

  // Fuel burns with throttle.
  if (plane.throttle > 0 && plane.fuel > 0) {
    plane.fuel = Math.max(0, plane.fuel - plane.throttle * FLIGHT.fuelBurn * dt);
  }

  // Speed chases its throttle target; the brake drags it down.
  const target = FLIGHT.minSpeed + plane.throttle * (FLIGHT.maxSpeed - FLIGHT.minSpeed);
  let speed = plane.speed + (target - plane.speed) * Math.min(1, FLIGHT.speedApproach * dt);
  if (ctl.brake) speed = Math.max(FLIGHT.minSpeed, speed - 40 * dt);
  plane.speed = speed;

  // Pitch and bank chase the stick. Pitch chases SLOWER (1.5/s)
  // than bank (2.5/s): a seaplane's pitch must not snap, and a
  // fast pitch chase makes each key press swing the nose too far,
  // so the touchdown sink spikes over the 900 fpm crash limit even
  // on a gentle average descent. A slower pitch chase shrinks the
  // per-press swing and the spike.
  const pitchTarget = ctl.pitch * FLIGHT.pitchMax;
  plane.pitch += (pitchTarget - plane.pitch) * Math.min(1, FLIGHT.pitchChase * dt);
  const rollTarget = ctl.roll * FLIGHT.rollMax;
  plane.bank += (rollTarget - plane.bank) * Math.min(1, FLIGHT.bankChase * dt);

  // A stall is slow + nose-up + airborne.
  plane.stalled = plane.airborne && plane.speed < FLIGHT.stallSpeed && plane.pitch > 2;

  // Vertical speed: pitch converts speed into climb; a stalled
  // plane sinks hard. Level flight at pitch 0 holds altitude.
  let vsFps;
  if (plane.stalled) {
    vsFps = -52; // ≈ −3,120 fpm
  } else {
    vsFps = Math.sin(degToRad(plane.pitch)) * plane.speed * 1.68781;
  }
  // On the ground, no climb until the wings lift the plane.
  if (plane.onGround && plane.speed < 62) vsFps = 0;
  plane.vs = vsFps * 60;

  // Heading turns with bank.
  plane.heading = (plane.heading + plane.bank * 0.045 * plane.speed * dt * 0.12 + 360) % 360;

  // Crosswind: a steady wind from the south, blowing north (+Z).
  // Every leg flies east-west, so it is always a crosswind and the
  // pilot must crab to hold the centreline. The 0.35 factor is the
  // plane's mass resisting the push.
  if (windKt) {
    plane.z += windKt * 0.514444 * 0.35 * dt;
  }

  // Move.
  const hdg = degToRad(plane.heading);
  const dist = plane.speed * 1.68781 * dt; // knots -> ft/s
  plane.x += Math.sin(hdg) * dist * FEET_TO_METRE;
  plane.z += Math.cos(hdg) * dist * FEET_TO_METRE;
  plane.alt += vsFps * dt;

  // Ground contact.
  const groundFt = groundHeightAt(plane.x, plane.z) * METRE_TO_FEET;
  if (plane.alt <= groundFt + 2) {
    plane.alt = groundFt + 2;
    if (!plane.onGround) {
      // Any airborne-to-ground transition is a touchdown. The
      // old guard (vs < -30 fpm or speed < stall) refused gentle
      // touchdowns, so a plane that flared and floated onto the
      // runway at ~0 fpm never counted as landed and taxied
      // forever. A low fly-by that actually touches the ground IS
      // a landing (or a crash, judged in main.js); the takeoff
      // roll is already excluded because the plane starts
      // onGround, so no transition fires for it.
      plane.touchdown = { sink: -plane.vs, speed: plane.speed };
    }
    plane.onGround = true;
    plane.airborne = false;
    if (plane.speed < 62) plane.vs = 0;
  } else {
    plane.onGround = false;
    if (plane.alt > groundFt + 30) plane.airborne = true;
  }
  if (plane.airborne) plane.wasAirborne = true;
}
