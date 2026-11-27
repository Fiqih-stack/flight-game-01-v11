// Screenshot staging: ?shot=cover|rings|landing|storm&seed=1.
// Sets window.__shotReady after 3 frames. The cover is the money
// shot — a banking plane over the volcano/river at dawn, the sun
// ahead, runway + next ring ahead, harbour + lighthouse below,
// HUD lit. The storm shot replaces the old title shot: the title
// screen showed no gameplay, while a Storm Courier final — timer
// pill, golden hour, sun ahead — shows the game's depth.

import { degToRad } from './config.js';
import { makeMission } from './missions.js';

export function stageShot(game, shot) {
  const plane = game.plane;
  const mission = game.mission;
  // Default: put the plane in the air, flying, so every shot has
  // a live scene with the HUD on.
  game.state = 'flying';
  if (shot === 'cover') {
    // Dawn, banking ~25° over the home island heading east toward
    // the first ring and the far runway, the river below and the
    // volcano to the left. Dawn (hour 6.5) — not golden hour
    // (17.5): at dusk the sun sets in the west, behind a plane
    // heading east, so the cover read as plain blue sky. At dawn
    // the sun rises in the east, ahead of the plane, so the warm
    // sun and the peach horizon are in the frame with the ring.
    // The default chase camera keeps the plane large in frame (a
    // fixed override put the volcano in the way and shrank the
    // plane to a speck).
    mission.def.hour = 6.5;
    plane.x = 200; plane.z = 300; plane.alt = 450;
    plane.heading = 110; plane.speed = 95; plane.pitch = -2;
    plane.bank = 25; plane.throttle = 0.6; plane.fuel = 80;
    window.__camOverride = null;
  } else if (shot === 'storm') {
    // Storm Courier on final to the far runway: all six rings
    // done (Rings 6/6, the guide arrow points at the runway),
    // 45 seconds on the timer, golden hour, the sun ahead to the
    // west. The mission swaps to sortie 3 so the HUD shows the
    // TIME pill and the "Storm Courier" label; the rendered rings
    // stay sortie 1's (built at boot) but all read as passed, and
    // the first ring sits in the same place in both sorties.
    game.mission = makeMission(2);
    game.mission.ringsPassed = 6;
    game.mission.timeLeft = 45;
    plane.x = 3950; plane.z = -850; plane.alt = 180;
    plane.heading = 270; plane.speed = 85; plane.pitch = -3;
    plane.bank = 0; plane.throttle = 0.35; plane.fuel = 32;
    window.__camOverride = null;
  } else if (shot === 'rings') {
    // Mid-flight: rings ahead over jungle/river, midday light.
    // (Two harbour poses were tried here — over land west of the
    // harbour, and over the sea east of it — but in both the big
    // volcano M2 (420,770) sits between the camera and the
    // lighthouse and hides the harbour, and the composition came
    // out worse than this one: a hill filled the frame, then M2
    // filled it. The harbour stays a gameplay feature and shows
    // in the source outline as buildHarbour; it does not need a
    // screenshot at the cost of a worse shot.)
    mission.def.hour = 11;
    const ring = mission.rings[1] || mission.rings[0];
    plane.x = ring.x - 400; plane.z = ring.z + 150; plane.alt = ring.alt;
    plane.heading = 90; plane.speed = 110; plane.pitch = 0;
    plane.bank = 0; plane.throttle = 0.7; plane.fuel = 88;
    window.__camOverride = null;
  } else if (shot === 'landing') {
    // On final to the far runway: the plane is EAST of the
    // runway (x > 3350), heading 270 (west) toward it, so the
    // strip is ahead in the frame. Low over the island, golden hour.
    mission.def.hour = 17.5;
    plane.x = 3950; plane.z = -850; plane.alt = 180;
    plane.heading = 270; plane.speed = 85; plane.pitch = -3;
    plane.bank = 0; plane.throttle = 0.35; plane.fuel = 60;
    window.__camOverride = null;
  } else { // title
    mission.def.hour = 6.5;
    plane.x = 0; plane.z = 0; plane.alt = 26;
    plane.heading = 90; plane.speed = 0; plane.pitch = 0;
    plane.bank = 0; plane.throttle = 0; plane.fuel = 100;
    game.state = 'title';
    window.__camOverride = {
      x: -600, y: 320, z: 900,
      tx: 400, ty: 60, tz: -200,
    };
  }
  // The shot is ready after 3 frames (lets the scene settle).
  let frames = 0;
  const check = () => {
    frames++;
    if (frames >= 3) window.__shotReady = true;
    else requestAnimationFrame(check);
  };
  requestAnimationFrame(check);
}
