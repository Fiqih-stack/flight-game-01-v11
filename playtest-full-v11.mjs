// Campaign playtest: flies all 3 sorties with real keys only,
// title -> DONE. Reads state via window.__harbour but inputs ONLY
// real keyboard presses. Deadline 60 min wall. Dev only.
// The pilot design is the v10 one (proven over 19 runs): a latch
// for the final approach, a crab against the crosswind, a
// proportional pitch-down duty cycle, and a flare that only arrests
// a hard sink. v11 additions: press Enter through the debrief
// after each landing, and watch the sortie-3 timer.
import { chromium } from '/home/hatch/workspace/makefun/token-radar/shot/node_modules/playwright/index.mjs';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { dirname } from 'node:path';

const here = dirname(fileURLToPath(import.meta.url));
const PORT = 8083;
const DEADLINE_MS = 60 * 60 * 1000;
const server = spawn('node', ['serve.ts', '--port', String(PORT)], { cwd: here, stdio: 'ignore' });
await new Promise(r => setTimeout(r, 1500));
const browser = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader'] });
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
const errors = [];
page.on('pageerror', e => errors.push(String(e)));
page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
await page.goto(`http://localhost:${PORT}/`, { waitUntil: 'load' });
await page.waitForFunction(() => window.__harbour, null, { timeout: 30000 });
const snap = () => page.evaluate(() => {
  const g = window.__harbour; const p = g.plane; const m = g.mission;
  return {
    state: g.state, score: g.score, idx: g.sortieIndex,
    x: p.x, z: p.z, alt: p.alt, spd: p.speed, hdg: p.heading,
    pitch: p.pitch, bank: p.bank, vs: p.vs, fuel: p.fuel, thr: p.throttle,
    onGround: p.onGround, stalled: p.stalled, wind: m.def.wind,
    rings: m.ringsPassed, ringN: m.rings.length,
    ring: m.rings[m.ringsPassed] ? { x: m.rings[m.ringsPassed].x, z: m.rings[m.ringsPassed].z, alt: m.rings[m.ringsPassed].alt } : null,
    to: { cx: m.to.cx, cz: m.to.cz, heading: m.to.heading, thrAltFt: m.to.thresholdAlt / 0.3048 },
    timeLeft: m.timeLeft, deadline: m.def.deadline,
    debrief: m.debrief, crash: g.crashReason,
  };
});
const sleep = ms => new Promise(r => setTimeout(r, ms));
const t0 = Date.now();
let pulse = 0; // pitch-down duty counter (1-in-3 polls)
let onFinal = false;
const keys = new Set();
async function setKeys(want) {
  // want: { up, down, left, right, w, s }
  const map = { up: 'ArrowUp', down: 'ArrowDown', left: 'ArrowLeft', right: 'ArrowRight', w: 'KeyW', s: 'KeyS' };
  for (const [k, code] of Object.entries(map)) {
    const on = !!want[k];
    if (on && !keys.has(code)) { await page.keyboard.down(code); keys.add(code); }
    if (!on && keys.has(code)) { await page.keyboard.up(code); keys.delete(code); }
  }
}
async function releaseAll() { for (const c of [...keys]) { await page.keyboard.up(c); } keys.clear(); }

function norm180(a) { let x = ((a + 180) % 360 + 360) % 360 - 180; return x === -180 ? 180 : x; }

// The pilot: one decision per poll (~300 ms wall).
async function fly() {
  const s = await snap();
  if (s.state !== 'flying') return s;
  pulse++;
  const k = { up: false, down: false, left: false, right: false, w: false, s: false };
  const ring = s.ring;
  const thr = s.to;
  const thrX = thr.cx, thrZ = thr.cz;
  const hdgRad = thr.heading * Math.PI / 180;
  const ax = Math.sin(hdgRad), az = Math.cos(hdgRad);
  // Along-track: distance from the threshold along the runway.
  const along = (thrX - s.x) * ax + (thrZ - s.z) * az;
  // Distance to the fix (2500 m out on the centreline). The
  // 180-degree turn at the fix drifts the plane 200-400 m
  // sideways (the bank builds slowly, so the turn is wide), and
  // the final has to correct that drift. 700 m was not enough
  // (runs 1-2 crashed 29-34 m off); 1200 m landed once and
  // crashed once (17 m vs 38 m). 2500 m gives the final room to
  // correct a 400 m drift at a gentle 9-degree angle.
  const fixX = thrX - ax * 2500, fixZ = thrZ - az * 2500;
  const distFix = Math.hypot(s.x - fixX, s.z - fixZ);
  if (distFix < 300) onFinal = true;
  // Crab against the crosswind: aim south of the target by the
  // drift the wind causes over the distance to the threshold.
  // The drift is wind*0.35 m/s against a forward speed of
  // spd*0.514 m/s, so the offset is wind*0.35*dist/spd. The cap
  // was 60 m, but at 14 kt the drift over a 2000 m approach is
  // ~103 m — the cap made the pilot under-crab and drift north,
  // and sortie 2 crashed 49 m off the centreline. Cap 150 m.
  const crab = Math.min(150, s.wind * 0.35 * Math.max(30, Math.hypot(s.x - thrX, s.z - thrZ)) / Math.max(30, s.spd));
  let tx, tz, targetAlt, speedTarget;
  if (ring && !onFinal) {
    // Ring leg: aim at a fixed intercept 350 m beyond the ring.
    const dx = ring.x - s.x, dz = ring.z - s.z;
    const len = Math.hypot(dx, dz) || 1;
    tx = ring.x + (dx / len) * 350;
    tz = ring.z + (dz / len) * 350;
    targetAlt = ring.alt;
    const dRing = Math.hypot(dx, dz);
    speedTarget = dRing < 400 ? 85 : 120;
  } else if (!onFinal) {
    // Approach: the fix, crabbed south, 250 ft, 110 kt (faster
    // than the old 95 kt — the long 2500 m fix needs the speed so
    // the timed sortie still lands inside its deadline).
    tx = fixX; tz = fixZ - crab;
    targetAlt = 250;
    speedTarget = 110;
  } else {
    // Final: centreline point 300 m ahead, crabbed south.
    tx = thrX + ax * 300; tz = thrZ + az * 300 - crab;
    const hdgErr = Math.abs(norm180(Math.atan2(tx - s.x, tz - s.z) * 180 / Math.PI - s.hdg));
    if (hdgErr > 45) { targetAlt = 250; speedTarget = 95; }
    else if (along > -300) { targetAlt = thr.thrAltFt + 0.172 * along; speedTarget = 90; }
    else { targetAlt = thr.thrAltFt + 2; speedTarget = 80; }
  }
  // Heading: steer to the target, 3° deadband.
  const wantHdg = (Math.atan2(tx - s.x, tz - s.z) * 180 / Math.PI + 360) % 360;
  const hErr = norm180(wantHdg - s.hdg);
  if (hErr > 3) k.right = true;
  else if (hErr < -3) k.left = true;
  // Altitude: asymmetric control (no deadband above target).
  // Pitch-down is pulsed 1-in-3 (duty 3) when near/below target,
  // and forced to duty 3 below thrAltFt + 200 (a full-authority
  // join leaves the pitch at -12° and it does not decay before
  // the ground). Pitch-up is never pulsed.
  if (s.alt > targetAlt + 15) {
    const duty = (s.alt < thr.thrAltFt + 200) ? 3 : (s.alt > targetAlt + 100 ? 1 : 3);
    if (pulse % duty === 0) k.down = true;
  } else if (s.alt < targetAlt - 15) {
    k.up = true;
  }
  // Speed: throttle to the target; bleed on short final.
  if (onFinal && along > -100 && along < 600) speedTarget = Math.min(speedTarget, 85);
  if (s.spd < speedTarget - 3) k.w = true;
  else if (s.spd > speedTarget + 5) k.s = true;
  // Flare (safety net only): active along in (-800, 250), alt <
  // thrAltFt + 100; ONLY arrests if vs < -850 fpm.
  if (onFinal && along > -800 && along < 250 && s.alt < thr.thrAltFt + 100 && s.vs < -850) {
    k.up = true; k.down = false;
  }
  await setKeys(k);
  return s;
}

console.log('campaign start');
await page.mouse.click(640, 360);
await sleep(500);
let s = await snap();
console.log(`state after click: ${s.state}`);
await page.keyboard.press('Enter');
await sleep(500);
let lastRing = 0, lastIdx = -1;
while (Date.now() - t0 < DEADLINE_MS) {
  s = await snap();
  if (s.state === 'done') break;
  if (s.state === 'debrief') {
    const d = s.debrief;
    console.log(`LANDED sortie ${s.idx + 1}: sink ${d?.sink} fpm, centre ${d?.centreDist} m, fuel ${d?.fuel}%, bonus ${d?.bonus}, score ${s.score}`);
    await releaseAll();
    await page.keyboard.press('Enter'); // -> next briefing
    await sleep(400);
    await page.keyboard.press('Enter'); // -> flying
    await sleep(400);
    onFinal = false;
    continue;
  }
  if (s.state === 'crashed') {
    console.log(`CRASHED sortie ${s.idx + 1}: ${s.crash} (score ${s.score})`);
    break;
  }
  if (s.state === 'failed') {
    console.log(`TIMED OUT sortie ${s.idx + 1} (score ${s.score})`);
    break;
  }
  if (s.state === 'briefing') {
    await page.keyboard.press('Enter');
    await sleep(400);
    onFinal = false;
    continue;
  }
  if (s.state === 'flying') {
    if (s.idx !== lastIdx) {
      console.log(`sortie ${s.idx + 1} flying — fuel ${s.fuel.toFixed(0)}%, wind ${s.wind} kt${s.deadline ? `, timer ${s.deadline}s` : ''}`);
      lastIdx = s.idx; lastRing = 0;
    }
    if (s.rings !== lastRing) {
      console.log(`  ring ${s.rings}/${s.ringN} — score ${s.score}, fuel ${s.fuel.toFixed(0)}%${s.deadline ? `, time left ${Math.round(s.timeLeft)}s` : ''}`);
      lastRing = s.rings;
    }
    await fly();
    await sleep(300);
    continue;
  }
  await sleep(500);
}
await releaseAll();
s = await snap();
const wall = ((Date.now() - t0) / 1000).toFixed(0);
console.log(`\nCAMPAIGN ${s.state === 'done' ? 'PASS' : 'FAIL'} — state ${s.state}, score ${s.score}, ${wall}s wall, console/page errors: ${errors.length}${errors.length ? ' ' + errors.join(' | ') : ''}`);
await browser.close();
server.kill();
process.exit(s.state === 'done' && errors.length === 0 ? 0 : 1);
