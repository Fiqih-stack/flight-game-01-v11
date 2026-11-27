// Controls verification: 16 checks, real keyboard/mouse input
// only, zero console/page errors. Dev only, does not ship.
// Ports: 8082. Fuel budget 2400 polls (the heavy scene runs at
// ~0.145x wall under SwiftShader, so a full tank needs ~935 s wall).
import { chromium } from '/home/hatch/workspace/makefun/token-radar/shot/node_modules/playwright/index.mjs';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { dirname } from 'node:path';

const here = dirname(fileURLToPath(import.meta.url));
const PORT = 8082;
const server = spawn('node', ['serve.ts', '--port', String(PORT)], { cwd: here, stdio: 'ignore' });
await new Promise(r => setTimeout(r, 1500));
const browser = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader'] });
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
const errors = [];
page.on('pageerror', e => errors.push(String(e)));
page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
await page.goto(`http://localhost:${PORT}/`, { waitUntil: 'load' });
await page.waitForFunction(() => window.__harbour, null, { timeout: 30000 });
const st = () => page.evaluate(() => {
  const g = window.__harbour; const p = g.plane;
  return { state: g.state, alt: p.alt, spd: p.speed, fuel: p.fuel, thr: p.throttle, pitch: p.pitch, bank: p.bank, hdg: p.heading, vs: p.vs, dmg: p.damage, stalled: p.stalled, muted: g.muted, score: g.score, rings: g.mission.ringsPassed, idx: g.sortieIndex, onGround: p.onGround };
});
const sleep = ms => new Promise(r => setTimeout(r, ms));
const results = [];
function check(name, ok, detail) {
  results.push({ name, ok, detail });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? ' — ' + detail : ''}`);
}
// 1. Click chain: title -> briefing (click) -> flying (Enter).
await page.mouse.click(640, 360);
await sleep(400);
let s = await st();
check('click title->briefing', s.state === 'briefing', s.state);
await page.keyboard.press('Enter');
await sleep(400);
s = await st();
check('Enter briefing->flying', s.state === 'flying', s.state);
// 2. Takeoff: full throttle, pitch up, wait for lift.
await page.keyboard.down('KeyW');
await page.keyboard.down('ArrowUp');
let tookOff = false;
for (let i = 0; i < 60; i++) {
  await sleep(500);
  s = await st();
  if (s.alt > 100 && s.spd > 80) { tookOff = true; break; }
}
await page.keyboard.up('ArrowUp');
check('takeoff', tookOff, `alt ${Math.round(s.alt)} ft, spd ${Math.round(s.spd)} kt`);
// 3-4. P pause freezes, P resumes. Let the pause settle before
// reading a1: a frame already in flight when P is pressed can
// advance the plane by a few feet, which is not a pause failure.
await page.keyboard.press('KeyP');
await sleep(1000);
const a1 = await st();
await sleep(1000);
const a2 = await st();
check('P pause freezes', a2.state === 'paused' && Math.abs(a2.alt - a1.alt) < 1 && Math.abs(a2.fuel - a1.fuel) < 0.01, `alt ${a1.alt.toFixed(0)}->${a2.alt.toFixed(0)}, fuel ${a1.fuel.toFixed(1)}->${a2.fuel.toFixed(1)}`);
await page.keyboard.press('KeyP');
await sleep(400);
s = await st();
check('P resume', s.state === 'flying', s.state);
// 5-6. M mute on/off.
await page.keyboard.press('KeyM');
s = await st();
check('M mute on', s.muted === true, String(s.muted));
await page.keyboard.press('KeyM');
s = await st();
check('M mute off', s.muted === false, String(s.muted));
// 7. Mouse-drag steers: drag right, bank and heading change.
// The bank chases at 2.5/s, so hold the drag 3 s to reach >5°.
const h0 = (await st()).hdg;
await page.mouse.move(640, 360);
await page.mouse.down();
await page.mouse.move(900, 360, { steps: 20 });
await sleep(3000);
s = await st();
const drag = await page.evaluate(() => ({ dragging: window.__harbour.input.dragging, dragX: window.__harbour.input.dragX }));
await page.mouse.up();
check('mouse-drag steers', Math.abs(s.bank) > 5 && ((s.hdg - h0 + 540) % 360 - 180) !== 0, `bank ${s.bank.toFixed(1)}°, hdg ${h0.toFixed(0)}→${s.hdg.toFixed(0)}, dragging ${drag.dragging} dragX ${drag.dragX.toFixed(2)}`);
// 8. Stall: hold S to cut the throttle (releasing W does NOT
// reduce it — the throttle is a persistent value), and hold pitch
// up. The speed decays toward 45 kt and the plane stalls below 58.
await page.keyboard.up('KeyW');
await page.keyboard.down('KeyS');
await page.keyboard.down('ArrowUp');
let stalled = false;
for (let i = 0; i < 80; i++) {
  await sleep(500);
  s = await st();
  if (s.stalled) { stalled = true; break; }
  if (s.onGround) break;
}
await page.keyboard.up('KeyS');
check('stall', stalled, `spd ${Math.round(s.spd)} kt, pitch ${s.pitch.toFixed(1)}°, vs ${Math.round(s.vs)} fpm`);
// 9. Stall recovery: nose down, full throttle, speed rebuilds.
await page.keyboard.up('ArrowUp');
await page.keyboard.down('ArrowDown');
await page.keyboard.down('KeyW');
let recovered = false;
for (let i = 0; i < 80; i++) {
  await sleep(500);
  s = await st();
  if (!s.stalled && s.spd > 66) { recovered = true; break; }
}
await page.keyboard.up('ArrowDown');
check('stall recovery', recovered, `spd ${Math.round(s.spd)} kt, stalled ${s.stalled}`);
// 10. Crash: dive into the ground (pitch down, no pull-up).
await page.keyboard.down('ArrowDown');
let crashed = false;
for (let i = 0; i < 120; i++) {
  await sleep(500);
  s = await st();
  if (s.state === 'crashed') { crashed = true; break; }
}
await page.keyboard.up('ArrowDown');
await page.keyboard.up('KeyW');
check('crash', crashed && (await st()).dmg === 100, `state ${(await st()).state}, dmg ${(await st()).dmg}`);
// 11. R restarts the same sortie.
await page.keyboard.press('KeyR');
await sleep(500);
s = await st();
check('R restarts sortie', s.state === 'briefing' && s.idx === 0, `state ${s.state}, sortie ${s.idx}`);
// 12. Refly: Enter, take off again.
await page.keyboard.press('Enter');
await sleep(300);
await page.keyboard.down('KeyW');
await page.keyboard.down('ArrowUp');
let reflew = false;
for (let i = 0; i < 60; i++) {
  await sleep(500);
  s = await st();
  if (s.alt > 100 && s.spd > 80) { reflew = true; break; }
}
await page.keyboard.up('ArrowUp');
check('refly after R', reflew, `alt ${Math.round(s.alt)} ft`);
// 13. W throttle up.
await page.keyboard.down('KeyW');
await sleep(1500);
s = await st();
check('W throttle up', s.thr > 0.5, `thr ${s.thr.toFixed(2)}`);
// 14. S throttle down: release W first — W and S held together
// cancel out. Poll until the throttle drops: game time runs at
// ~0.145x wall under SwiftShader, so a fixed 2 s hold only moves
// the throttle by ~0.15 (the last run read 0.85).
await page.keyboard.up('KeyW');
await page.keyboard.down('KeyS');
let thrDown = false;
for (let i = 0; i < 60; i++) {
  await sleep(500);
  s = await st();
  if (s.thr < 0.5) { thrDown = true; break; }
}
await page.keyboard.up('KeyS');
check('S throttle down', thrDown, `thr ${s.thr.toFixed(2)}`);
// 15. Space brake.
const spd0 = (await st()).spd;
await page.keyboard.down('Space');
await sleep(1500);
s = await st();
await page.keyboard.up('Space');
check('Space brake', s.spd < spd0, `spd ${spd0.toFixed(0)}→${s.spd.toFixed(0)} kt`);
// 16. Fuel-empty dead-stick: hold W + ArrowUp (climb) so the
// plane climbs clear of terrain while the tank drains. A full
// tank at full throttle needs ~135 game-s (~935 s wall).
await page.keyboard.down('KeyW');
await page.keyboard.down('ArrowUp');
let emptied = false;
for (let i = 0; i < 2400; i++) {
  await sleep(500);
  s = await st();
  if (s.fuel <= 0 && s.thr === 0) { emptied = true; break; }
  if (s.state === 'crashed') break;
}
await page.keyboard.up('ArrowUp');
await page.keyboard.up('KeyW');
s = await st();
check('fuel-empty dead-stick', emptied, `fuel ${s.fuel.toFixed(1)}, thr ${s.thr.toFixed(2)}, spd ${Math.round(s.spd)} kt, alt ${Math.round(s.alt)} ft, state ${s.state}`);
const passed = results.filter(r => r.ok).length;
console.log(`\nCONTROLS ${passed}/${results.length} — console/page errors: ${errors.length}${errors.length ? ' ' + errors.join(' | ') : ''}`);
await browser.close();
server.kill();
process.exit(passed === results.length && errors.length === 0 ? 0 : 1);
