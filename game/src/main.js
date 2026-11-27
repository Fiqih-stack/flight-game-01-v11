// Main: the state machine, the loop, and window.__harbour.
// States: title → briefing → flying → debrief → briefing → …
// → done. Plus paused, crashed, failed (timed out).

import { FLIGHT, METRE_TO_FEET } from './config.js';
import { makePlane, placePlane, stepPlane } from './plane.js';
import { makeMission, checkRing, ringBonus, judgeLanding, onRunwayStrip } from './missions.js';
import { makeInput, bindInput, readControls } from './input.js';
import { makeAudio, startAudio, updateAudio, playRing, playLand, playCrash, playClick, playTimeout } from './audio.js';
import { initWorld, drawWorld } from './render.js';
import { initHud, drawHud } from './hud.js';
import { stageShot } from './shots.js';
import { groundHeightAt } from './terrain.js';

export function makeGame() {
  return {
    state: 'title',
    time: 0, // game-seconds since boot
    score: 0,
    scoreAtSortieStart: 0,
    sortieIndex: 0,
    plane: makePlane(),
    mission: makeMission(0),
    input: makeInput(),
    audio: makeAudio(),
    feed: [], // HUD messages (newest last)
    crashReason: '',
    muted: false,
  };
}

function startSortie(game, index) {
  game.sortieIndex = index;
  game.mission = makeMission(index);
  game.scoreAtSortieStart = game.score;
  game.feed = [];
  game.crashReason = '';
  placePlane(game.plane, game.mission.from);
  game.plane.fuel = game.mission.def.fuel;
  game.plane.throttle = 0;
  game.state = 'briefing';
}

function pushFeed(game, msg) {
  game.feed.push(msg);
  if (game.feed.length > 6) game.feed.shift();
}

export function boot() {
  const game = makeGame();
  window.__harbour = game;
  initHud();
  initWorld(game);
  // Screenshot staging (?shot=...).
  const params = new URLSearchParams(window.location.search);
  const shot = params.get('shot');
  if (shot) {
    stageShot(game, shot);
  }
  bindInput(game.input, () => startAudio(game.audio));
  game.input.refresh = () => {
    const k = game.input.keys;
    // Click-to-start on the title screen.
    if (game.state === 'title' && k['Enter']) { /* Enter handled below */ }
  };
  // Click to start (title) — any pointerdown on title starts.
  window.addEventListener('pointerdown', () => {
    if (game.state === 'title') {
      playClick(game.audio);
      startSortie(game, 0);
    }
  });
  // Keys that change state (not per-frame flight controls).
  window.addEventListener('keydown', (e) => {
    if (e.repeat) return;
    if (e.code === 'Enter') {
      if (game.state === 'title') { playClick(game.audio); startSortie(game, 0); }
      else if (game.state === 'briefing') { playClick(game.audio); game.state = 'flying'; }
      else if (game.state === 'debrief') {
        playClick(game.audio);
        if (game.sortieIndex + 1 < 3) startSortie(game, game.sortieIndex + 1);
        else game.state = 'done';
      }
    } else if (e.code === 'KeyR') {
      if (game.state === 'crashed' || game.state === 'failed' || game.state === 'flying' || game.state === 'paused' || game.state === 'debrief') {
        // Restart the current sortie; the score rolls back to
        // where the sortie started.
        game.score = game.scoreAtSortieStart;
        startSortie(game, game.sortieIndex);
      }
    } else if (e.code === 'KeyP') {
      if (game.state === 'flying') game.state = 'paused';
      else if (game.state === 'paused') game.state = 'flying';
    } else if (e.code === 'KeyM') {
      game.muted = !game.muted;
      game.audio.muted = game.muted;
    }
  });

  let last = performance.now();
  function frame(now) {
    const rawDt = (now - last) / 1000;
    last = now;
    const dt = Math.min(rawDt, FLIGHT.dtCap);
    game.time += dt;
    if (game.state === 'flying') {
      const ctl = readControls(game.input);
      stepPlane(game.plane, ctl, dt, game.mission.def.wind);
      // Timer (timed sortie only): counts down in game-seconds.
      if (game.mission.def.deadline) {
        game.mission.timeLeft -= dt;
        if (game.mission.timeLeft <= 0 && !game.mission.timedOut) {
          game.mission.timedOut = true;
          game.state = 'failed';
          playTimeout(game.audio);
        }
      }
      // Ring passing (accuracy bonus). A dead-centre pass
      // (closest approach ≤ 10 m, bonus 150–160) is called out
      // as PERFECT in the feed, so the accuracy bonus reads as
      // something earned rather than a number that just appears.
      const hit = checkRing(game.mission, game.plane);
      if (hit) {
        const bonus = ringBonus(hit.dist);
        hit.ring.passed = true;
        hit.ring.bonus = bonus;
        hit.ring.dist = hit.dist;
        game.mission.ringsPassed++;
        game.score += bonus;
        const perfect = hit.dist <= 10 ? ' PERFECT' : '';
        pushFeed(game, `Ring ${game.mission.ringsPassed}${perfect} +${bonus}`);
        playRing(game.audio);
      }
      // Touchdown: judge it (landing or crash).
      if (game.plane.touchdown) {
        const td = game.plane.touchdown;
        game.plane.touchdown = null;
        const groundFt = groundHeightAt(game.plane.x, game.plane.z) * METRE_TO_FEET;
        const thrAltFt = game.mission.to.thresholdAlt * METRE_TO_FEET;
        const strip = onRunwayStrip(game.mission, game.plane.x, game.plane.z);
        const verdict = judgeLanding(game.mission, game.plane, groundFt, thrAltFt, strip);
        if (verdict.landed) {
          game.mission.landedBonus = verdict.bonus;
          game.mission.debrief = verdict.debrief;
          // A hard landing (sink past the soft limit) damages the
          // airframe — the config's damageHardLanding was dead code
          // until now. The damage shows in the debrief and on the
          // HUD's DMG pill. It cannot reach 100 from one landing
          // (34 per hard landing, and the sortie ends here), so a
          // hard landing never turns a landing into a crash.
          if (td.sink > FLIGHT.landingMaxSink) {
            game.plane.damage = Math.min(100, game.plane.damage + FLIGHT.damageHardLanding);
            game.mission.debrief.damage = Math.round(game.plane.damage);
          } else {
            game.mission.debrief.damage = 0;
          }
          game.score += verdict.bonus;
          playLand(game.audio);
          game.state = 'debrief';
        } else {
          game.crashReason = verdict.reason;
          game.plane.damage = 100;
          playCrash(game.audio);
          game.state = 'crashed';
        }
      }
      // Fuel empty while airborne: the plane glides (dead-stick).
      // Nothing special — the throttle already decays to 0, and
      // the plane will sink and touch down (judged there).
    }
    updateAudio(game.audio, game.plane, game.state === 'flying');
    drawWorld(game, dt);
    drawHud(game);
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
  return game;
}

boot();
