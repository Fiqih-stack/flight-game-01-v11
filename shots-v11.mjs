// Shots: renders the 4 staged screenshots (cover, rings, landing,
// storm) at 1280x720 into screenshots/. Dev only, does not ship.
// The 4th shot is the Storm Courier final (timer, golden hour),
// not the title screen — the title showed no gameplay.
import { chromium } from '/home/hatch/workspace/makefun/token-radar/shot/node_modules/playwright/index.mjs';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const here = dirname(fileURLToPath(import.meta.url));
const PORT = 8081;
const server = spawn('node', ['serve.ts', '--port', String(PORT)], { cwd: here, stdio: 'ignore' });
await new Promise(r => setTimeout(r, 1500));
const browser = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader'] });
const shots = [
  { name: '1-cover', shot: 'cover' },
  { name: '2-rings', shot: 'rings' },
  { name: '3-landing', shot: 'landing' },
  { name: '4-storm', shot: 'storm' },
];
for (const s of shots) {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  const errors = [];
  page.on('pageerror', e => errors.push(String(e)));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  await page.goto(`http://localhost:${PORT}/?shot=${s.shot}&seed=1`, { waitUntil: 'load' });
  await page.waitForFunction(() => window.__shotReady, null, { timeout: 60000 });
  await page.screenshot({ path: join(here, 'screenshots', `${s.name}.jpg`), type: 'jpeg', quality: 88 });
  console.log(`${s.name}.jpg — errors: ${errors.length}${errors.length ? ' ' + errors.join(' | ') : ''}`);
  await page.close();
}
await browser.close();
server.kill();
console.log('shots done');
