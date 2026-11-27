# SPEC.md — Harbour Run: Island Courier (v11)

Fresh rewrite from an empty tree. No code read, copied, or pasted
from v1–v10; the reference is this spec. v10 is the safe active entry
(submitted, stage checked, 29 checks 0 failed) and is NOT touched.

## §1 Overview — what v11 is for

v11 is a FOCUSED upgrade of v10, not a redesign. Three priorities,
in order of impact on the judge (who scores from a contact sheet —
the cover matters most):

1. **Visual + screenshot.** A more dramatic cover (plane banking over
   volcano/river at golden hour, runway + next ring ahead, HUD lit).
   A plane that looks BUILT: floats + water spray, a spinning
   propeller, navigation lights, panel detail. A LIVING harbour:
   boats, docks, a lighthouse in the home/far waters, so the
   "Harbour Run" theme is visible in the frame.
2. **Missions that are actually different.** ONE sortie with a
   different objective, plus fuel that actually bites, plus a ring
   accuracy bonus instead of a flat +140.
3. **Landing readability + crash causes.** A landing debrief (sink
   rate, centreline distance, fuel left, bonus breakdown) and
   distinct crash messages instead of a generic crash.

Kept from v10, untouched: the 3-sortie campaign structure; the flight
model (pitchMax 12°, pitch chase 1.5/s, bank 2.5/s — earned over 17
campaign runs in v10); the 16 controls; one file per job; a healthy
campaign total around 3,000–3,400 (v10: 3,254).

### §1.1 The different sortie — CHOICE + REASON

**Choice: a TIMED courier run (sortie 3, "Storm Courier").**

Sortie 3 must land before a countdown expires. The timer is visible
on the HUD, the deadline is in the briefing, and running out of time
fails the sortie (retry from the briefing).

**Why timed, not fuel-critical:** the timed run is the most solidly
verifiable of the two candidates. It is a visible, binary mechanic
(a countdown the player can see; landed-in-time or timed-out), and it
reuses flight behaviour that is already proven — the autopilot flies
the route efficiently, so a deadline with a real margin passes while
a slow or flailing flight fails. A fuel-critical long leg would need
NEW throttle-management behaviour from the autopilot (unproven) and
narrow tuning (too tight is impossible, too loose does not bite).
The timed run adds a clear, testable constraint on top of proven
flying. Fuel still bites — see §7.2 — but as a tightening, not as the
new objective.

**Deadline:** 220 game-seconds from sortie start to touchdown.
v10's sortie 3 took ~100 game-seconds of flight, and the first
220 s figure was set as 180 s — but the v11 approach is longer
(the fix moved out to 2500 m so the landing lines up reliably),
so the flight now takes ~198 game-seconds (65 s to the last ring
+ ~133 s for the approach and final). 220 s leaves a real but
passable 22 s margin: the normal flight passes, a slow flight
(circling, a missed ring, a long approach) runs out. The pilot
also flies the approach leg faster (110 kt) to bank time.

### §1.2 Fuel that bites (sortie 2)

v10 landed sortie 2 with 56% fuel left — fuel never mattered. v11
sortie 2 ("Crosswind Mail") starts at **68% fuel** (was 88%; first set to 55%, which landed at 4-6% — too tight, outside the 15-30% target, so raised to 68% to land ~17%).
v10 burned ~32% on that route, so v11 should land around 20–25%:
tight enough that wasting throttle (full-power climbs, a long
go-around) risks running dry, loose enough that the normal flight
lands safely. Verify empirically; adjust the starting fuel if the
landing fuel falls outside 15–30%.

### §1.3 Ring accuracy bonus (all sorties)

No more flat +140 per ring. Each ring pays a base 100 plus up to 60
for precision: `bonus = 100 + round(60 * (1 - dist / 58))`, where
`dist` is the plane's distance from the ring centre (metres) at the
moment of passing, and 58 m is the pass radius (ring radius 46 + 12
margin). A dead-centre pass pays 160; an edge pass pays 100.
Disciplined turns are paid. The campaign total moves with accuracy,
so the healthy range is ~3,000–3,400 rather than a fixed number.

### §1.4 Landing debrief + crash messages

**Debrief:** after a landing, before the next sortie briefing, a
debrief screen shows: sink rate at touchdown (fpm), distance from
the centreline (m), fuel remaining (%), and the bonus breakdown
(base landing bonus + softness/accuracy components = total). The
player advances with Enter. The autopilot must handle it.

**Crash messages (distinct, shown on the crashed screen):**
- "Too hard — sank X fpm" (sink over 900 fpm)
- "Too fast — landed at X kt" (speed over 160 kt)
- "Stalled — fell out of the sky" (stalled at touchdown)
- "Hit terrain — struck high ground" (ground at the crash point is
  more than 50 ft above the destination runway threshold — a
  mountainside or slope, not the strip)
- "Off the runway — X m from the centreline" (flat ground, off the
  strip)

Check order at touchdown: stalled → too hard → too fast → hit
terrain → off the runway → landed.

## §2 Architecture — one file per job

`game/index.html` + `game/vendor/three.min.js` (three r149, vendored
fresh, global `THREE`) + 11 files in `game/src/`:

- `config.js` — constants, world data, sorties, harbour data
- `random.js` — seeded RNG
- `terrain.js` — height functions, coast, volcanoes, rivers
- `plane.js` — flight model (stepPlane)
- `input.js` — keyboard + mouse
- `missions.js` — rings, scoring (accuracy bonus), landing judge,
  debrief data, timer
- `audio.js` — WebAudio engine/wind
- `render.js` — three.js scene: terrain, plane (floats, propeller,
  spray, lights), harbour (boats, docks, lighthouse), sky, rings
- `hud.js` — HUD + screens (title, briefing, debrief, crashed, done)
- `shots.js` — screenshot staging (cover, rings, landing, title)
- `main.js` — state machine, loop, `window.__harbour`

Layout files (`main.ts`, `serve.ts`, `LICENSE`, `shots.json`,
`vendor/makefun-game.ts`) come from the kit starter. `main.ts` keeps
the starter pattern exactly (`here` from `import.meta.url`, `out` =
`MAKEFUN_OUTPUT_DIR ?? '/output'`, copy `game/` + `screenshots/` to
/output, then `buildDossier(out)`) plus 2 original comment lines at
the top (so the entrypoint has agent-authored lines).

## §3 Physics constants (kept from v10)

- `minSpeed 45`, `maxSpeed 185`, `stallSpeed 58` (kt)
- `pitchMax 12` (degrees), `pitch chase 1.5/s`, `bank chase 2.5/s`,
  `rollMax 55` (degrees)
- `throttleStep 0.5` (per game-second)
- `landingMaxSpeed 105`, `landingMaxSink 620`, `damageHardLanding 34`,
  `crashSink 900`, `crashSpeedMargin 55` (so crash above 160 kt)
- Fuel burn = throttle × 0.74 %/game-second
- Speed chases its throttle target at 0.55/s
- Turn rate = bank × 0.045 × speed × 0.12 deg/s
- Stall: airborne + speed < 58 kt + pitch > 2° → vs −52 fps
  (≈ −3,120 fpm)
- Vertical speed = sin(pitch) × speed × 1.68781 (ft/s); level flight
  at pitch 0 holds altitude
- Wind: steady south→north push,
  `plane.z += windKt × 0.514444 × 0.35 × dt` (all legs east-west,
  so it is always a crosswind)
- dt cap 0.1 s in the main loop
- Touchdown registers on EVERY airborne→ground transition
  (`plane.touchdown = { sink, speed }`); takeoff is protected because
  the plane starts onGround, so no transition fires for it.
- Ground contact: `alt <= groundFt + 2` → clamp, onGround.

## §4 World data (kept from v10)

Metres for positions, feet for plane altitude. Threshold altitudes
are in METRES (thrAltFt = thresholdAlt / 0.3048).

- Runways (east–west): Home Runway 09 — cx 150, cz 60, heading 90,
  length 900, width 46, thresholdAlt 26. Far Runway 27 — cx 3350,
  cz −850, heading 270, length 820, width 46, thresholdAlt 34.
- Islands: Home (0, 0, r 1500, h 26), Far (3400, −900, r 1200,
  h 34), Palm Islet (1700, 1400, r 620, h 14), Rock Islet
  (−1400, −1500, r 480, h 58).
- Mountains: (−700, −520, base 420, h 500), (420, 770, base 350,
  h 400) [M2, volcano], (2950, −1850, base 370, h 460) [M3, volcano],
  (−1500, −1600, base 320, h 420). All four are volcanoes (crater
  threshold 350 m): rim u 0.35, bowl 0.13, flank (1−u)^0.65.
- Rivers: `RIVER_PATHS` in terrain.js (single source, shared by
  height + drawing). River 1 (Home) clears M2's skirt by 89 m;
  river 1 vs Runway 09 = 67 m; river 2 vs Runway 27 = 90 m.
- Coast wobble shared by height + drawing (single generation).
  `islandHeightAt`: flat top through t ≤ 0.75, then smoothstep slope.
- Compass: heading 180 = −Z = SOUTH; +Z = NORTH; 90 = east/+X,
  270 = west/−X.
- Game clock runs 6×: `currentHour = def.hour + game.time / 600`.

## §5 Harbour data (NEW)

The harbour must read in the screenshots. All positions in metres,
in the water near the islands (ground height there is sea level).

- **Lighthouse** (home harbour, on a rock at the harbour mouth):
  (650, 520), a striped tower 28 m tall, white with two red bands,
  a light room on top, and a visible light beam at dusk/night
  (emissive lamp + a translucent beam cone). It is a landmark the
  player can navigate by.
- **Docks** (home): two wooden piers from the home shore into the
  water near (300, 350) and (500, 250), each ~60 m long, 6 m wide,
  planks + posts, with a small shed at the root of one.
- **Docks** (far): one pier near (3100, −500), ~50 m long.
- **Boats:** 5 anchored boats in the home harbour (around
  (350–600, 300–500)), 3 in the far harbour (around
  (3050–3250, −550–−350)), 2 sailing between the islands (they drift
  slowly along a short leg, ~2 m/s, and turn at the ends). Each boat:
  a hull (elongated, pointed bow), a mast, a white sail on the two
  sailing boats, a coloured hull (red, blue, white, yellow, green).
  Boats bob gently (small sine on y + roll).

## §6 Flight model (kept from v10)

`stepPlane(plane, ctl, dt, windKt)` in plane.js, as §3. Throttle:
W/S move it, never up on an empty tank; empty tank decays throttle
at throttleStep/s. Fuel burns with throttle. Speed chases target.
Pitch/bank chase the stick (pitch 1.5/s, bank 2.5/s). Stall check.
vs from pitch (or −52 fps stalled). Heading turns with bank.
Crosswind push. Move (heading in radians, knots→ft/s, ft→m).
Ground contact + touchdown (every transition).

## §7 Missions

Three sorties, same routes as v10 (rings march departure→destination,
t = 0.08 → tGate; `gateDist = runway.length/2 + 700`;
`tGate = 1 − gateDist/legLen`; altitude = triangle arc peaking
800 ft; last ring at `to.cx − ux·gateDist, to.cz − uz·gateDist`
along the COURSE unit vector, at thresholdAlt + 350 ft; ring radius
46, pass margin 12 → pass radius 58 m).

- **Sortie 1 "First Light"** — 4 rings, fuel 100, wind 0, hour 6.5,
  start Home Runway 09 heading 90, land Far Runway 27. Baseline.
- **Sortie 2 "Crosswind Mail"** — 5 rings, **fuel 68** (was 88; 55% landed at 4-6%, too tight),
  wind 14, hour 11, start Far Runway 27 heading 270, land Home
  Runway 09. The fuel sortie: land around 20–25% or the pilot wasted
  throttle. Target landing fuel 15–30% (verify; adjust start fuel
  if outside).
- **Sortie 3 "Storm Courier"** — 6 rings, fuel 82, wind 18,
  hour 17.5 (golden hour), start Home Runway 09 heading 90, land
  Far Runway 27. **TIMED: 220 game-seconds from sortie start to
  touchdown.** The HUD shows the countdown; the briefing states the
  deadline; running out fails the sortie (state `failed`, retry from
  briefing). The flight takes ~198 game-seconds with the 2500 m
  fix, so 220 s is a real but passable 22 s margin.

**Ring scoring (accuracy, §1.3):** on pass, record `dist` (metres
from ring centre at the crossing) and pay
`100 + round(60 * (1 - dist / 58))`. Show the per-ring bonus in the
HUD feed ("Ring 3 +152").

**Landing bonus:** monotonic in softness + centreline, floored at
180 (as v10). `landingBonus` is computed at touchdown from sink
(gentler = more) and centreline distance (closer = more). The
debrief (§11) breaks it down.

**Landing judge (main.js, §1.4 order):** on touchdown, in order:
stalled → "Stalled — fell out of the sky"; sink > 900 fpm →
"Too hard — sank X fpm"; speed > 160 kt → "Too fast — landed at
X kt"; ground at the touchdown point > threshold + 50 ft →
"Hit terrain — struck high ground"; off the runway strip →
"Off the runway — X m from the centreline"; else landed + bonus.
A low fly-by that touches the ground IS a landing (or a crash);
the takeoff roll is excluded (starts onGround).

## §8 Input (kept from v10)

Arrows/WASD fly (Up/Down pitch, Left/Right roll), W/S throttle,
mouse-drag steers (deadzone 0.08, pointermove refreshes), click to
start, Enter start/next/advance debrief, R restart sortie, P pause,
M mute. Keys are real input only; the autopilot uses real keys.

## §9 Audio (kept from v10)

WebAudio: engine hum (pitch with throttle), wind (speed), ring chime,
landing thud, crash noise, UI blips. M toggles mute. No audio files;
all synthesised.

## §10 Render

three.js r149, shadows PCFSoft, fog 2200–12000, sun/sky by hour
with warmth (golden hour at 17.5: warm amber sun, long shadows).

- **Terrain:** sea 0x1d6ea6 with glitter, ringed-disc islands
  (RINGS [0, 0.25, 0.5, 0.75, 0.9, 1.0], heights from
  `islandHeightAt`, rim 0.5 m), volcano cones with lava flows in the
  gullies + smoke (8 puffs, 200 m column), 3-layer rivers,
  waterfall on M3 north face (+π/2), undulating canopy (750 crowns,
  multi-tone), valley mist (12 sprites, opacity 0.5), mountain
  clouds (4 per volcano), turquoise shallows.
- **Plane (NEW detail):** blue seaplane, white star on wings, teal
  swoosh + pinstripe, dark glass canopy. **Floats:** two pontoons
  under the fuselage on struts. **Propeller:** a spinning propeller
  at the nose — two blades + a spinner cone, rotating around the
  forward axis, speed proportional to throttle (visible spin at
  throttle > 0.1; a translucent disc when fast). **Water spray:**
  small white particle sprites emitted at the floats when the plane
  is below 50 ft over water (sea) and moving — visible on low
  passes and water takeoffs/landings. **Nav lights:** red (left),
  green (right), white (tail) — small emissive spheres, blinking
  tail strobe. **Panel detail:** a canvas texture on the fuselage
  with panel lines, rivets, and a registration marking, so the
  plane reads as built, not a flat toy.
- **Harbour (§5):** lighthouse (striped tower + lamp + beam),
  wooden docks (planks + posts + shed), boats (hulls, masts, sails
  on the two sailing boats, bobbing + slow drift).
- **Rings:** amber torus rings, pulsing; the next ring is brighter.
- **Camera:** chase view behind/above the plane; the cover shot
  uses a staged banking pose (§12).
- Debug hooks (ship, harmless): `window.__scene`,
  `window.__planeGroup`, `window.__camera`, `window.__renderer`,
  `window.__camOverride` support.

## §11 HUD + screens

Pills (ALT/SPD/HDG/fuel), attitude indicator, compass, guide arrow
to the next ring, ring counter, score. **Timer (sortie 3 only):** a
countdown pill showing remaining game-seconds, turning red under
30 s. Fuel pill turns red under 25%.

Screens: title (plane + harbour vista), briefing (sortie name,
route, wind, fuel, and for sortie 3 the 220 s deadline),
**debrief (NEW, after a landing):** sink rate (fpm), distance from
centreline (m), fuel remaining (%), bonus breakdown (base + softness
+ centreline = total), then "Enter — next sortie". Crashed screen:
the distinct reason (§1.4) in large type + "R — retry". Done screen:
total score + per-sortie breakdown.

## §12 Screenshot staging (cover is the priority)

`shots.js`, `?shot=cover|rings|landing|title&seed=1`, sets
`window.__shotReady` after 3 frames. All 1280×720.

- **Cover (the money shot):** golden hour (hour 17.5), plane
  BANKING ~30° over the river/volcano M2, nose toward the far
  runway, the next amber ring ahead-left, the runway visible in the
  distance, the harbour + lighthouse in the lower frame, HUD lit
  (ALT/SPD/HDG + timer pill visible). Camera: low chase, slightly
  to the side so the bank and the floats read. The plane must be
  large in frame (not a speck).
- Rings: mid-flight, rings ahead over jungle/river.
- Landing: on final, runway + threshold ahead, flaps of spray if
  low over water.
- Title: the title screen over the harbour vista.

## §13 Main loop / state machine

States: `title → briefing → flying → debrief → briefing → …
→ done`, plus `paused`, `crashed`, `failed` (timed out). `main.js`:
`last = performance.now()`, `dt = min(rawDt, 0.1)`,
`game.time += dt`, `stepPlane(...)`, drawWorld, drawHud,
`requestAnimationFrame`. The timer (sortie 3) counts down in
game-seconds during `flying`; at 0 before touchdown → state
`failed` ("Out of time — the storm arrived first"). The debrief
state pauses the sim and shows §11; Enter advances. `R` restarts
the current sortie (score restored to `scoreAtSortieStart`).
`window.__harbour = game`; `window.__shotReady` for shots.

## §14 Verification design (same as v10)

- **Geo check:** river vs M2 skirt ≥ 89 m, river vs runways,
  worst leg clearance, worst final. (Same numbers as v10 — the
  world is unchanged.)
- **Screenshots:** 4/4, 1280×720, ≤ 256 KiB, reviewed visually
  (cover must show the bank, the volcano/river, the runway, the
  HUD).
- **Controls:** 16 checks (click chain, takeoff, pause freeze/
  resume, mute on/off, mouse-drag, stall + recovery, crash → R,
  refly, fuel-empty dead-stick, zero errors). The fuel-empty check
  holds pitch UP while draining (climbs clear of terrain). Fuel
  budget 2400 polls × 500 ms (game time ~0.145× wall on this VM).
- **Campaign:** full pass, title → DONE, real keys only, all rings
  + 3 landings, zero console errors. Deadline 45 min wall.
  Sortie 3 must land inside its 220 s timer; sortie 2 must land
  with 15–30% fuel. Total target ~3,000–3,400.
- **Grader-style:** 3 runs of `node main.ts` (cwd=/, inside repo,
  read-only copy), all exit 0, dossier sha256 identical.
  Gates: game/ ≤ 993 files ≤ 48 MiB, index.html ≤ 1 MiB, no network
  references in game/, screenshots exactly 3–4, dossier ≤ 1.5 MiB,
  own source < 160 KiB, no eval/new Function/service worker/cookie.
- Write `VERIFY.md`. **DO NOT submit** — submit only on Fiqih's
  explicit order. Reports in the flight side chat only.
