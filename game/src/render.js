// Render: the three.js scene. Terrain, the seaplane (now with
// floats, a spinning propeller, water spray, nav lights, and panel
// detail), the living harbour (lighthouse, docks, boats), sky, and
// rings. The camera is a chase view; shots.js can override it.

import { COLOURS, ISLANDS, MOUNTAINS, HARBOUR, RING, METRE_TO_FEET, FEET_TO_METRE, degToRad } from './config.js';
import { islandHeightAt, volcanoHeightAt, groundHeightAt, RIVER_PATHS } from './terrain.js';
import { makeRng } from './random.js';

let renderer, scene, camera, sun, hemi, skyDome;
let sunGlow, sunCore; // visible sun: a soft glow + a bright core, so dawn and golden hour actually read as low warm light instead of just a blue sky
let skyCloudMat = null; // shared material for the scattered cumulus layer, tinted warm at low sun
let planeGroup, propGroup, sprayGroup, ringMeshes = [];
let boatsSailing = [];
let lighthouseBeam;
let mistSprites = [];
let softTex = null;

// A soft radial-gradient texture for sprites (mist, clouds, smoke,
// spray). Without a map, a THREE.Sprite renders as a hard white
// SQUARE — the texture is what makes it a soft puff.
function softTexture() {
  if (softTex) return softTex;
  const cv = document.createElement('canvas');
  cv.width = 64; cv.height = 64;
  const c = cv.getContext('2d');
  const g = c.createRadialGradient(32, 32, 2, 32, 32, 32);
  g.addColorStop(0, 'rgba(255,255,255,1)');
  g.addColorStop(0.5, 'rgba(255,255,255,0.5)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  c.fillStyle = g;
  c.fillRect(0, 0, 64, 64);
  softTex = new THREE.CanvasTexture(cv);
  return softTex;
}

function parseColour(c) {
  if (typeof c === 'number') return c;
  if (typeof c === 'string' && c.startsWith('#')) return parseInt(c.slice(1), 16);
  if (typeof c === 'string' && c.startsWith('rgb')) {
    const parts = c.match(/\d+/g).map(Number);
    return (parts[0] << 16) | (parts[1] << 8) | parts[2];
  }
  return 0xffffff;
}

function darken(hex, f) {
  const r = Math.max(0, Math.min(255, Math.round(((hex >> 16) & 255) * f)));
  const g = Math.max(0, Math.min(255, Math.round(((hex >> 8) & 255) * f)));
  const b = Math.max(0, Math.min(255, Math.round((hex & 255) * f)));
  return (r << 16) | (g << 8) | b;
}

// Sky colours by hour: returns { top, horizon, sun, warmth }.
// Golden hour (~17.5) is warm amber; dawn (6.5) is soft rose;
// midday (11) is clean blue.
function skyColours(hour) {
  const t = hour;
  let top, horizon, sun, warmth;
  if (t < 8) { // dawn
    top = '#7a9cc8'; horizon = '#f2b8a0'; sun = '#ffb060'; warmth = 0.7;
  } else if (t < 15) { // midday
    top = '#3f7fd0'; horizon = '#bfe0f0'; sun = '#fff2cc'; warmth = 0.2;
  } else if (t < 19) { // golden hour / dusk
    top = '#4a5a9a'; horizon = '#ff9a50'; sun = '#ff7a20'; warmth = 1.0;
  } else { // night (not used by the sorties, but safe)
    top = '#1a2440'; horizon = '#3a4a6a'; sun = '#c0c8e0'; warmth = 0.1;
  }
  return { top, horizon, sun, warmth };
}

// Build a ringed-disc island: concentric rings of vertices, every
// height from islandHeightAt, rim lifted to 0.5 m. Winding is
// up-facing (fan indices (0, (i%N)+1, i)).
function buildIsland(isl, rng) {
  const RINGS = [0, 0.25, 0.5, 0.75, 0.9, 1.0];
  const SEG = 48;
  const pos = []; const idx = []; const col = [];
  const green = new THREE.Color(COLOURS.jungle);
  const sandC = new THREE.Color(COLOURS.sand);
  // Centre vertex.
  pos.push(isl.x, islandHeightAt(isl, isl.x, isl.z), isl.z);
  col.push(green.r, green.g, green.b);
  for (let r = 1; r < RINGS.length; r++) {
    for (let s = 0; s < SEG; s++) {
      const a = (s / SEG) * Math.PI * 2;
      const rad = RINGS[r] * isl.r;
      const x = isl.x + Math.cos(a) * rad;
      const z = isl.z + Math.sin(a) * rad;
      let h = islandHeightAt(isl, x, z);
      if (RINGS[r] >= 1.0) h = Math.max(h, 0.5);
      pos.push(x, h, z);
      // Sand near the rim, jungle inside.
      const c = RINGS[r] >= 0.9 ? sandC : green;
      const jitter = 0.92 + rng() * 0.16;
      col.push(c.r * jitter, c.g * jitter, c.b * jitter);
    }
  }
  // Fans: centre to ring 1, then quads between rings.
  const ringStart = (r) => 1 + (r - 1) * SEG;
  for (let s = 0; s < SEG; s++) {
    const n = (s + 1) % SEG;
    idx.push(0, ringStart(1) + n, ringStart(1) + s);
  }
  for (let r = 1; r < RINGS.length - 1; r++) {
    for (let s = 0; s < SEG; s++) {
      const n = (s + 1) % SEG;
      const a0 = ringStart(r) + s, a1 = ringStart(r) + n;
      const b0 = ringStart(r + 1) + s, b1 = ringStart(r + 1) + n;
      idx.push(a0, b1, b0, a0, a1, b1);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  const m = new THREE.Mesh(g, new THREE.MeshLambertMaterial({ vertexColors: true }));
  m.receiveShadow = true;
  return m;
}

// A volcano cone with a crater bowl, lava flows in the gullies,
// and a smoke column.
function buildVolcano(m, rng) {
  const group = new THREE.Group();
  const SEG = 32;
  const geo = new THREE.ConeGeometry(m.base, m.h, SEG, 6, true);
  // Displace the cone into a volcano profile (rim + bowl).
  const posA = geo.attributes.position;
  for (let i = 0; i < posA.count; i++) {
    const x = posA.getX(i); const y = posA.getY(i); const z = posA.getZ(i);
    const r = Math.hypot(x, z) / m.base; // 0 at apex, 1 at base
    const h = volcanoHeightAt(m, m.x + x, m.z + z);
    posA.setY(i, h - m.h / 2 + m.h * 0); // height from the profile
    void y; void r;
  }
  geo.computeVertexNormals();
  const rock = new THREE.Mesh(geo, new THREE.MeshLambertMaterial({ color: COLOURS.rock }));
  rock.castShadow = true; rock.receiveShadow = true;
  rock.position.set(m.x, m.h / 2, m.z);
  group.add(rock);
  // Lava flows: 3 thin glowing strips down the gullies.
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * Math.PI * 2 + rng() * 0.8;
    const len = m.base * 0.75;
    const flow = new THREE.Mesh(
      new THREE.PlaneGeometry(14, len),
      new THREE.MeshBasicMaterial({ color: COLOURS.lava })
    );
    const fx = m.x + Math.cos(a) * m.base * 0.45;
    const fz = m.z + Math.sin(a) * m.base * 0.45;
    flow.position.set(fx, volcanoHeightAt(m, fx, fz) + 2, fz);
    flow.rotation.x = -Math.PI / 2;
    flow.rotation.z = -a;
    flow.lookAt(m.x, volcanoHeightAt(m, m.x, m.z), m.z);
    group.add(flow);
  }
  // Smoke: a column of soft sprites rising 200 m.
  const smokeMat = new THREE.SpriteMaterial({ map: softTexture(), color: COLOURS.smoke, opacity: 0.35, transparent: true, depthWrite: false });
  for (let i = 0; i < 8; i++) {
    const s = new THREE.Sprite(smokeMat);
    const t = i / 8;
    s.position.set(m.x + (rng() - 0.5) * 30, m.h + t * 200, m.z + (rng() - 0.5) * 30);
    const sc = 30 + t * 60;
    s.scale.set(sc, sc, 1);
    group.add(s);
  }
  return group;
}

// Rivers: 3 layers (dark bed, mid water, bright surface) following
// RIVER_PATHS, slightly above the carved ground.
function buildRivers() {
  const group = new THREE.Group();
  const layers = [
    { w: 26, c: 0x1a4a6a, y: 1.2 },
    { w: 18, c: 0x2a7ab8, y: 1.8 },
    { w: 10, c: 0x6ec8e8, y: 2.4 },
  ];
  for (const path of RIVER_PATHS) {
    for (const L of layers) {
      const pts = path.map(([x, z]) => new THREE.Vector3(x, 0, z));
      const curve = new THREE.CatmullRomCurve3(pts);
      const geo = new THREE.TubeGeometry(curve, 64, L.w / 2, 6, false);
      // Flatten the tube into a ribbon on the ground.
      geo.scale(1, 0.12, 1);
      const mesh = new THREE.Mesh(geo, new THREE.MeshLambertMaterial({ color: L.c }));
      mesh.position.y = L.y;
      group.add(mesh);
    }
  }
  return group;
}

// Waterfall on the far volcano's north face (+π/2): a bright
// falling sheet + a foam pool at its base.
function buildWaterfall(m) {
  const group = new THREE.Group();
  const ang = Math.PI / 2; // north face (+Z)
  const x = m.x + Math.cos(ang) * m.base * 0.55;
  const z = m.z + Math.sin(ang) * m.base * 0.55;
  const topY = volcanoHeightAt(m, x, z);
  const sheet = new THREE.Mesh(
    new THREE.PlaneGeometry(16, topY * 0.7),
    new THREE.MeshBasicMaterial({ color: 0xd8f0ff, transparent: true, opacity: 0.85 })
  );
  sheet.position.set(x, topY * 0.35, z);
  sheet.lookAt(x + Math.cos(ang) * 10, topY * 0.35, z + Math.sin(ang) * 10);
  group.add(sheet);
  const pool = new THREE.Mesh(
    new THREE.CircleGeometry(18, 20),
    new THREE.MeshBasicMaterial({ color: 0x9ad8f0, transparent: true, opacity: 0.7 })
  );
  pool.rotation.x = -Math.PI / 2;
  pool.position.set(x + Math.cos(ang) * 12, 2, z + Math.sin(ang) * 12);
  group.add(pool);
  return group;
}

// Canopy: undulating crowns (cones) scattered on the islands,
// multi-tone greens, ~750 crowns.
function buildCanopy(rng) {
  const group = new THREE.Group();
  const tones = [0x2f6b2a, 0x3a7a33, 0x4a8a3f, 0x5a9a4a, 0x2a5a28];
  const geo = new THREE.ConeGeometry(9, 16, 6);
  for (let i = 0; i < 750; i++) {
    const isl = ISLANDS[Math.floor(rng() * 2)]; // Home + Far only
    const a = rng() * Math.PI * 2;
    const r = Math.sqrt(rng()) * isl.r * 0.85;
    const x = isl.x + Math.cos(a) * r;
    const z = isl.z + Math.sin(a) * r;
    const h = groundHeightAt(x, z);
    if (h < 3) continue;
    const tone = tones[Math.floor(rng() * tones.length)];
    const tree = new THREE.Mesh(geo, new THREE.MeshLambertMaterial({ color: tone }));
    const s = 0.7 + rng() * 0.9;
    tree.scale.set(s, s * (0.9 + rng() * 0.5), s);
    tree.position.set(x, h + 6 * s, z);
    tree.castShadow = true;
    group.add(tree);
  }
  return group;
}

// Valley mist: 12 soft sprites in the valleys, opacity 0.5.
function buildMist(rng) {
  const group = new THREE.Group();
  const mat = new THREE.SpriteMaterial({ map: softTexture(), color: 0xffffff, opacity: 0.5, transparent: true, depthWrite: false });
  for (let i = 0; i < 12; i++) {
    const s = new THREE.Sprite(mat);
    const isl = ISLANDS[Math.floor(rng() * 2)];
    const a = rng() * Math.PI * 2;
    const r = rng() * isl.r * 0.6;
    s.position.set(isl.x + Math.cos(a) * r, 40 + rng() * 60, isl.z + Math.sin(a) * r);
    const sc = 120 + rng() * 120;
    s.scale.set(sc, sc * 0.4, 1);
    group.add(s);
    mistSprites.push(s);
  }
  return group;
}

// Mountain clouds: 4 soft puffs per volcano.
function buildClouds(rng) {
  const group = new THREE.Group();
  const mat = new THREE.SpriteMaterial({ map: softTexture(), color: 0xffffff, opacity: 0.8, transparent: true, depthWrite: false });
  for (const m of MOUNTAINS) {
    for (let i = 0; i < 4; i++) {
      const s = new THREE.Sprite(mat);
      const a = rng() * Math.PI * 2;
      const r = m.base * (0.3 + rng() * 0.5);
      s.position.set(m.x + Math.cos(a) * r, m.h + 60 + rng() * 80, m.z + Math.sin(a) * r);
      const sc = 80 + rng() * 80;
      s.scale.set(sc, sc * 0.5, 1);
      group.add(s);
    }
  }
  return group;
}

// Scattered cumulus: the cloudscape v10 had and the reference
// photo shows — big soft clouds spread across the sky, not just
// puffs hugging the volcanoes. v11 lost this layer in the fresh
// build (its buildClouds only does the volcano puffs), so the sky
// read as empty. 26 clouds (was 14 — Fiqih asked for more),
 // each a cluster of 3 overlapping puffs so it reads as one
 // cumulus mass, at 600–1400 m — above the plane (≤800 ft) and
 // above the volcano tops — spread over the whole play area so
 // every shot has clouds in frame. One shared material, so the
 // whole layer tints warm at dawn and dusk (updated per frame
 // in drawWorld) and stays white at midday. Seeded rng, so the
 // layout is deterministic.
function buildSkyClouds(rng) {
  const group = new THREE.Group();
  skyCloudMat = new THREE.SpriteMaterial({ map: softTexture(), color: 0xffffff, transparent: true, opacity: 0.85, depthWrite: false, fog: false });
  for (let i = 0; i < 26; i++) {
    const cx = -2000 + rng() * 7500;
    const cz = -3000 + rng() * 6000;
    const cy = 600 + rng() * 800;
    for (let j = 0; j < 3; j++) {
      const s = new THREE.Sprite(skyCloudMat);
      // Puffs 400–700 m wide (was 180–380): at 2–4 km away a
      // 300 m puff subtends only ~6° and reads as a speck, not a
      // cloud. A 400–700 m puff subtends 8–15° and reads as a
      // proper cumulus mass, like the reference and v10.
      const sc = 400 + rng() * 300;
      s.position.set(cx + (rng() - 0.5) * 400, cy + (rng() - 0.5) * 100, cz + (rng() - 0.5) * 200);
      s.scale.set(sc, sc * (0.35 + rng() * 0.2), 1);
      group.add(s);
    }
  }
  return group;
}

// The seaplane: blue, white star on the wings, teal swoosh +
// pinstripe, dark glass canopy. NEW in v11: floats on struts, a
// spinning propeller, water-spray particles, nav lights, and a
// panel-line texture so it reads as built.
function buildPlane() {
  const g = new THREE.Group();
  const blue = new THREE.MeshPhongMaterial({ color: COLOURS.planeBlue, shininess: 70 });
  const white = new THREE.MeshPhongMaterial({ color: COLOURS.planeWhite, shininess: 60 });
  const teal = new THREE.MeshPhongMaterial({ color: COLOURS.planeTeal, shininess: 70 });
  const dark = new THREE.MeshPhongMaterial({ color: 0x1a2a3a, shininess: 90 });

  // Fuselage: a canvas texture with panel lines + registration,
  // so the plane reads as built rather than a flat toy.
  const cv = document.createElement('canvas');
  cv.width = 256; cv.height = 64;
  const cx = cv.getContext('2d');
  cx.fillStyle = '#1e5fa8'; cx.fillRect(0, 0, 256, 64);
  cx.strokeStyle = 'rgba(255,255,255,0.35)'; cx.lineWidth = 1;
  for (let x = 16; x < 256; x += 32) { cx.beginPath(); cx.moveTo(x, 0); cx.lineTo(x, 64); cx.stroke(); }
  cx.strokeStyle = 'rgba(0,0,0,0.25)';
  cx.beginPath(); cx.moveTo(0, 20); cx.lineTo(256, 20); cx.stroke();
  cx.beginPath(); cx.moveTo(0, 44); cx.lineTo(256, 44); cx.stroke();
  // Teal swoosh.
  cx.fillStyle = '#0e8a7a';
  cx.beginPath(); cx.moveTo(0, 48); cx.quadraticCurveTo(128, 30, 256, 40); cx.lineTo(256, 52); cx.quadraticCurveTo(128, 42, 0, 58); cx.closePath(); cx.fill();
  // Registration.
  cx.fillStyle = '#ffffff'; cx.font = 'bold 16px sans-serif';
  cx.fillText('HR-11', 180, 18);
  const fusTex = new THREE.CanvasTexture(cv);
  const fusMat = new THREE.MeshPhongMaterial({ map: fusTex, shininess: 70 });
  const fus = new THREE.Mesh(new THREE.CylinderGeometry(1.1, 0.9, 9, 12), fusMat);
  fus.rotation.z = Math.PI / 2; // fuselage along X
  fus.castShadow = true;
  g.add(fus);
  // Nose + tail cones.
  const nose = new THREE.Mesh(new THREE.ConeGeometry(1.1, 2.2, 12), blue);
  nose.rotation.z = -Math.PI / 2; nose.position.x = 5.6; nose.castShadow = true;
  g.add(nose);
  const tail = new THREE.Mesh(new THREE.ConeGeometry(0.9, 2.4, 12), white);
  tail.rotation.z = Math.PI / 2; tail.position.x = -5.7; tail.castShadow = true;
  g.add(tail);
  // Dark glass canopy.
  const canopy = new THREE.Mesh(new THREE.SphereGeometry(1.0, 12, 8), dark);
  canopy.scale.set(1.6, 0.8, 0.9);
  canopy.position.set(2.2, 0.9, 0);
  g.add(canopy);
  // Wings (along Z) with a white star on top of each.
  const wing = new THREE.Mesh(new THREE.BoxGeometry(2.6, 0.25, 15.2), blue);
  wing.position.set(0.5, 0.6, 0); wing.castShadow = true;
  g.add(wing);
  const starMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
  for (const sz of [-4.5, 4.5]) {
    const star = new THREE.Mesh(new THREE.CircleGeometry(0.9, 5), starMat);
    star.rotation.x = -Math.PI / 2;
    star.position.set(0.5, 0.74, sz);
    g.add(star);
  }
  // Tailplane + fin.
  const tp = new THREE.Mesh(new THREE.BoxGeometry(1.4, 0.2, 5.2), white);
  tp.position.set(-5.2, 0.5, 0); g.add(tp);
  const fin = new THREE.Mesh(new THREE.BoxGeometry(1.4, 2.2, 0.25), teal);
  fin.position.set(-5.2, 1.4, 0); g.add(fin);
  // Floats: two pontoons under the fuselage on struts.
  for (const fz of [-2.2, 2.2]) {
    const float = new THREE.Mesh(new THREE.CylinderGeometry(0.45, 0.45, 5.5, 10), white);
    float.rotation.z = Math.PI / 2;
    float.position.set(0.5, -1.5, fz);
    float.castShadow = true;
    g.add(float);
    const strut = new THREE.Mesh(new THREE.BoxGeometry(0.25, 1.2, 0.25), dark);
    strut.position.set(1.8, -0.9, fz); g.add(strut);
    const strut2 = new THREE.Mesh(new THREE.BoxGeometry(0.25, 1.2, 0.25), dark);
    strut2.position.set(-0.8, -0.9, fz); g.add(strut2);
  }
  // Propeller: spinner + two blades, spinning around the X axis.
  propGroup = new THREE.Group();
  const spinner = new THREE.Mesh(new THREE.ConeGeometry(0.45, 1.0, 10), teal);
  spinner.rotation.z = -Math.PI / 2; spinner.position.x = 0.5;
  propGroup.add(spinner);
  const bladeMat = new THREE.MeshPhongMaterial({ color: 0x222222, shininess: 40 });
  for (const ang of [0, Math.PI]) {
    const blade = new THREE.Mesh(new THREE.BoxGeometry(0.12, 4.6, 0.7), bladeMat);
    blade.rotation.x = ang;
    blade.position.y = 0;
    propGroup.add(blade);
  }
  propGroup.position.set(6.9, 0, 0);
  g.add(propGroup);
  // Nav lights: red left (-Z), green right (+Z), white tail.
  const navL = new THREE.Mesh(new THREE.SphereGeometry(0.22, 8, 6), new THREE.MeshBasicMaterial({ color: 0xff2020 }));
  navL.position.set(0.5, 0.7, -7.6); g.add(navL);
  const navR = new THREE.Mesh(new THREE.SphereGeometry(0.22, 8, 6), new THREE.MeshBasicMaterial({ color: 0x20ff40 }));
  navR.position.set(0.5, 0.7, 7.6); g.add(navR);
  const navT = new THREE.Mesh(new THREE.SphereGeometry(0.18, 8, 6), new THREE.MeshBasicMaterial({ color: 0xffffff }));
  navT.position.set(-6.8, 0.6, 0); g.add(navT);
  g.userData.tailLight = navT;
  return g;
}

// Water spray: white particle sprites at the floats, emitted when
// the plane is below 50 ft over water and moving. Created once,
// recycled per frame.
function buildSpray() {
  const group = new THREE.Group();
  const mat = new THREE.SpriteMaterial({ map: softTexture(), color: 0xffffff, opacity: 0.55, transparent: true, depthWrite: false });
  const parts = [];
  for (let i = 0; i < 24; i++) {
    const s = new THREE.Sprite(mat);
    s.scale.set(2, 2, 1);
    s.visible = false;
    group.add(s);
    parts.push({ s, life: 0 });
  }
  group.userData.parts = parts;
  return group;
}

// Harbour: lighthouse (striped tower + lamp + beam), wooden docks,
// boats (anchored + two sailing, bobbing and drifting).
function buildHarbour(rng) {
  const group = new THREE.Group();
  const H = HARBOUR;
  // Lighthouse: white tower with two red bands, lamp room, beam.
  const lh = new THREE.Group();
  const tower = new THREE.Mesh(
    new THREE.CylinderGeometry(2.2, 3.0, H.lighthouse.height, 12),
    new THREE.MeshLambertMaterial({ color: 0xf2f2f2 })
  );
  tower.position.y = H.lighthouse.height / 2;
  tower.castShadow = true;
  lh.add(tower);
  for (const by of [8, 18]) {
    const band = new THREE.Mesh(
      new THREE.CylinderGeometry(2.45, 2.6, 3, 12),
      new THREE.MeshLambertMaterial({ color: 0xc03028 })
    );
    band.position.y = by;
    lh.add(band);
  }
  const lamp = new THREE.Mesh(
    new THREE.SphereGeometry(1.6, 10, 8),
    new THREE.MeshBasicMaterial({ color: 0xffe080 })
  );
  lamp.position.y = H.lighthouse.height + 1;
  lh.add(lamp);
  lighthouseBeam = new THREE.Mesh(
    new THREE.ConeGeometry(6, 60, 12, 1, true),
    new THREE.MeshBasicMaterial({ color: 0xffe080, transparent: true, opacity: 0.18, side: THREE.DoubleSide, depthWrite: false })
  );
  lighthouseBeam.rotation.z = Math.PI / 2;
  lighthouseBeam.position.set(30, H.lighthouse.height + 1, 0);
  lh.add(lighthouseBeam);
  lh.position.set(H.lighthouse.x, 0, H.lighthouse.z);
  group.add(lh);
  // Docks: wooden piers (planks + posts + a shed on the first).
  const wood = new THREE.MeshLambertMaterial({ color: 0x8a6a42 });
  const woodDark = new THREE.MeshLambertMaterial({ color: 0x6a4a2a });
  const allDocks = [...H.docksHome, ...H.docksFar];
  allDocks.forEach((d, di) => {
    const dock = new THREE.Group();
    const deck = new THREE.Mesh(new THREE.BoxGeometry(d.len, 0.8, 6), wood);
    deck.position.y = 1.2;
    deck.castShadow = true;
    dock.add(deck);
    for (let p = 0; p <= d.len; p += 10) {
      for (const pz of [-2.5, 2.5]) {
        const post = new THREE.Mesh(new THREE.CylinderGeometry(0.4, 0.4, 3, 6), woodDark);
        post.position.set(-d.len / 2 + p, 0.5, pz);
        dock.add(post);
      }
    }
    if (di === 0) {
      const shed = new THREE.Mesh(new THREE.BoxGeometry(8, 4, 5), woodDark);
      shed.position.set(-d.len / 2 + 2, 3.5, 0);
      dock.add(shed);
    }
    dock.position.set(d.x, 0, d.z);
    dock.rotation.y = d.angle;
    group.add(dock);
  });
  // Boats: hull (elongated, pointed bow) + mast; sails on the
  // sailing boats. Anchored boats bob; sailing boats drift.
  function makeBoat(hue, withSail) {
    const b = new THREE.Group();
    const hull = new THREE.Mesh(
      new THREE.CylinderGeometry(1.2, 0.8, 7, 8),
      new THREE.MeshLambertMaterial({ color: hue })
    );
    hull.rotation.x = Math.PI / 2;
    hull.scale.set(1, 1, 0.55);
    hull.position.y = 0.8;
    hull.castShadow = true;
    b.add(hull);
    const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.15, 7, 6), woodDark);
    mast.position.y = 4.5;
    b.add(mast);
    if (withSail) {
      const sail = new THREE.Mesh(
        new THREE.PlaneGeometry(4, 5),
        new THREE.MeshLambertMaterial({ color: 0xffffff, side: THREE.DoubleSide })
      );
      sail.position.set(0, 4.5, 1.2);
      b.add(sail);
    }
    return b;
  }
  for (const ba of H.boatsAnchoredHome) {
    const b = makeBoat(ba.hue, false);
    b.position.set(ba.x, 0, ba.z);
    b.rotation.y = rng() * Math.PI * 2;
    b.userData.bob = rng() * Math.PI * 2;
    group.add(b);
  }
  for (const ba of H.boatsAnchoredFar) {
    const b = makeBoat(ba.hue, false);
    b.position.set(ba.x, 0, ba.z);
    b.rotation.y = rng() * Math.PI * 2;
    b.userData.bob = rng() * Math.PI * 2;
    group.add(b);
  }
  for (const bs of H.boatsSailing) {
    const b = makeBoat(bs.hue, true);
    b.position.set(bs.x1, 0, bs.z1);
    b.userData.leg = bs;
    b.userData.t = rng();
    b.userData.dir = 1;
    group.add(b);
    boatsSailing.push(b);
  }
  return group;
}

// Rings: amber torus rings, pulsing; the next ring is brighter.
function buildRings(rings) {
  const group = new THREE.Group();
  ringMeshes = [];
  for (const r of rings) {
    const mesh = new THREE.Mesh(
      // Tube 3.5 (was 2.2): at a distance a 2.2 m tube is only a
      // few pixels and washes out against a bright sky, so the
      // rings barely read in the small contact-sheet cells. The
      // pass radius is unchanged (missions.js) — this is visual
      // only, the ring still reads as a gate to fly through.
      new THREE.TorusGeometry(RING.radius, 3.5, 10, 40),
      new THREE.MeshBasicMaterial({ color: COLOURS.ring, transparent: true, opacity: 0.9 })
    );
    mesh.position.set(r.x, r.alt * 0.3048, r.z);
    mesh.rotation.y = Math.PI / 2; // face along the route (east-west)
    group.add(mesh);
    ringMeshes.push(mesh);
  }
  return group;
}

// Sea: a big plane at y=0 with a slight glitter (shininess).
function buildSea() {
  const sea = new THREE.Mesh(
    new THREE.PlaneGeometry(12000, 12000),
    new THREE.MeshPhongMaterial({ color: COLOURS.sea, shininess: 70, specular: 0x88bbcc })
  );
  sea.rotation.x = -Math.PI / 2;
  sea.position.y = 0;
  sea.receiveShadow = true;
  return sea;
}

// Runway strips: dark rectangles with a centreline, on the islands.
function buildRunways() {
  const group = new THREE.Group();
  for (const rw of [COLOURS.runway]) void rw;
  const defs = [
    { cx: 150, cz: 60, len: 900, wid: 46, alt: 26 },
    { cx: 3350, cz: -850, len: 820, wid: 46, alt: 34 },
  ];
  for (const d of defs) {
    const strip = new THREE.Mesh(
      new THREE.BoxGeometry(d.len, 1, d.wid),
      new THREE.MeshLambertMaterial({ color: COLOURS.runway })
    );
    strip.position.set(d.cx, d.alt + 0.5, d.cz);
    strip.receiveShadow = true;
    group.add(strip);
    const line = new THREE.Mesh(
      new THREE.BoxGeometry(d.len - 40, 0.3, 2),
      new THREE.MeshBasicMaterial({ color: COLOURS.runwayLine })
    );
    line.position.set(d.cx, d.alt + 1.1, d.cz);
    group.add(line);
  }
  return group;
}

// Build the whole world. Called once. Sets the debug hooks.
export function initWorld(game) {
  const rng = makeRng(11);
  renderer = new THREE.WebGLRenderer({ antialias: true });
  renderer.setSize(window.innerWidth, window.innerHeight);
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  document.getElementById('game').appendChild(renderer.domElement);
  scene = new THREE.Scene();
  scene.fog = new THREE.Fog(0xffffff, COLOURS.fogNear, COLOURS.fogFar);
  camera = new THREE.PerspectiveCamera(62, window.innerWidth / window.innerHeight, 1, 20000);
  sun = new THREE.DirectionalLight(0xffffff, 1.1);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  sun.shadow.camera.left = -2500; sun.shadow.camera.right = 2500;
  sun.shadow.camera.top = 2500; sun.shadow.camera.bottom = -2500;
  sun.shadow.camera.far = 8000;
  scene.add(sun);
  // Visible sun: the directional light above lights the scene but
  // is not itself an object, so a low sun never showed in the sky
  // and golden hour read as plain blue. Two sprites at the sun's
  // position — a wide soft glow and a small bright core — fix that.
  // They use the same radial-gradient texture as the mist/smoke.
  sunGlow = new THREE.Sprite(new THREE.SpriteMaterial({ map: softTexture(), color: 0xffb060, transparent: true, opacity: 0.55, depthWrite: false, fog: false }));
  sunGlow.scale.set(1600, 1600, 1);
  scene.add(sunGlow);
  sunCore = new THREE.Sprite(new THREE.SpriteMaterial({ map: softTexture(), color: 0xfff2cc, transparent: true, opacity: 0.95, depthWrite: false, fog: false }));
  sunCore.scale.set(380, 380, 1);
  scene.add(sunCore);
  hemi = new THREE.HemisphereLight(0xbfd8ff, 0x3a5a2a, 0.55);
  scene.add(hemi);
  // Sky dome: a big sphere whose colour follows the hour.
  skyDome = new THREE.Mesh(
    new THREE.SphereGeometry(9000, 24, 12),
    new THREE.MeshBasicMaterial({ color: 0x3f7fd0, side: THREE.BackSide, fog: false })
  );
  scene.add(skyDome);
  scene.add(buildSea());
  for (const isl of ISLANDS) scene.add(buildIsland(isl, rng));
  for (const m of MOUNTAINS) scene.add(buildVolcano(m, rng));
  scene.add(buildRivers());
  scene.add(buildWaterfall(MOUNTAINS[2])); // M3 north face
  scene.add(buildCanopy(rng));
  scene.add(buildMist(rng));
  scene.add(buildClouds(rng));
  scene.add(buildSkyClouds(rng));
  scene.add(buildRunways());
  scene.add(buildHarbour(rng));
  planeGroup = buildPlane();
  scene.add(planeGroup);
  sprayGroup = buildSpray();
  scene.add(sprayGroup);
  scene.add(buildRings(game.mission.rings));
  window.__scene = scene;
  window.__planeGroup = planeGroup;
  window.__camera = camera;
  window.__renderer = renderer;
  window.addEventListener('resize', () => {
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(window.innerWidth, window.innerHeight);
  });
}

// Per-frame draw. `dt` is the clamped game delta.
export function drawWorld(game, dt) {
  const plane = game.plane;
  const hour = game.mission.def.hour + game.time / 600;
  const sky = skyColours(hour);
  // Sun position: low and warm at golden hour, high at midday.
  const sunAng = degToRad((hour - 6) / 12 * 180);
  const sunX = Math.cos(sunAng) * 6000;
  const sunY = Math.sin(sunAng) * 6000 + 800;
  sun.position.set(sunX, sunY, 0);
  sun.color.setHex(parseColour(sky.sun));
  sun.intensity = 0.75 + sky.warmth * 0.6;
  hemi.intensity = 0.55 + (1 - sky.warmth) * 0.15;
  // The visible sun rides at the light's position and takes its
  // colour, so it tracks dawn and dusk. The core stays near-white;
  // the glow takes the sun's warm colour. The sun sits at z = 0
  // (due east at dawn, due west at dusk): the old z = 3000 put it
  // north-east at dawn, 49° off a plane heading east, so the cover
  // never showed the sun at all.
  if (sunGlow) {
    sunGlow.position.set(sunX, sunY, 0);
    sunGlow.material.color.setHex(parseColour(sky.sun));
    sunCore.position.set(sunX, sunY, 0);
  }
  // The scattered clouds tint with the sun: white at midday,
  // warm at dawn and dusk (the reference's golden-edged
  // cumulus). The lerp factor follows the sky's warmth.
  // Storm Courier (sortie 3, index 2) darkens the clouds toward
  // slate grey on top of the warm tint, so the sortie reads as a
  // storm front rather than just golden hour — the cover (dawn)
  // and the storm shot (dusk) would otherwise look the same.
  if (skyCloudMat) {
    skyCloudMat.color.setHex(0xffffff).lerp(new THREE.Color(parseColour(sky.sun)), sky.warmth * 0.55);
    if (game.mission && game.mission.index === 2) {
      skyCloudMat.color.lerp(new THREE.Color(0x3a3a48), 0.65);
    }
  }
  skyDome.material.color.setHex(parseColour(sky.top));
  scene.fog.color.setHex(parseColour(sky.horizon));
  scene.background = new THREE.Color(parseColour(sky.top));
  // Plane transform: the model faces +X; heading 90 = east.
  planeGroup.position.set(plane.x, plane.alt * FEET_TO_METRE, plane.z);
  planeGroup.rotation.set(degToRad(-plane.bank), degToRad(plane.heading - 90), degToRad(plane.pitch), 'YXZ');
  // Propeller spin: speed follows throttle; a blur disc at speed.
  if (propGroup) {
    propGroup.rotation.x += (2 + plane.throttle * 40) * dt;
  }
  // Tail strobe blink.
  const tail = planeGroup.userData.tailLight;
  if (tail) tail.visible = (game.time % 1.2) < 0.15;
  // Water spray at the floats when low over water and moving.
  const overWater = groundHeightAt(plane.x, plane.z) <= 0.5;
  const spraying = overWater && plane.alt < 50 && plane.speed > 40 && !plane.onGround;
  const parts = sprayGroup.userData.parts;
  parts.forEach((p, i) => {
    if (spraying && i < 12) {
      if (p.life <= 0) {
        p.life = 0.5 + Math.random() * 0.4;
        const fz = (i % 2 === 0 ? -2.2 : 2.2);
        p.s.position.set(plane.x - Math.sin(degToRad(plane.heading)) * 2, plane.alt * FEET_TO_METRE - 1, plane.z - Math.cos(degToRad(plane.heading)) * 2 + fz * 0.3);
        p.s.visible = true;
      }
      p.life -= dt;
      p.s.position.y += 3 * dt;
      p.s.position.x -= Math.sin(degToRad(plane.heading)) * plane.speed * 0.3 * dt;
      p.s.position.z -= Math.cos(degToRad(plane.heading)) * plane.speed * 0.3 * dt;
      const sc = 2 + (0.9 - p.life) * 4;
      p.s.scale.set(sc, sc, 1);
      if (p.life <= 0) p.s.visible = false;
    } else if (p.s.visible) {
      p.life -= dt;
      if (p.life <= 0) p.s.visible = false;
    }
  });
  // Boats: anchored bob; sailing boats drift along their leg.
  const t = game.time;
  scene.traverse((o) => {
    if (o.userData && o.userData.bob !== undefined && o.userData.leg === undefined) {
      o.position.y = Math.sin(t * 0.8 + o.userData.bob) * 0.4;
      o.rotation.z = Math.sin(t * 0.6 + o.userData.bob) * 0.03;
    }
  });
  for (const b of boatsSailing) {
    const leg = b.userData.leg;
    b.userData.t += b.userData.dir * dt * 0.008;
    if (b.userData.t >= 1) { b.userData.t = 1; b.userData.dir = -1; }
    if (b.userData.t <= 0) { b.userData.t = 0; b.userData.dir = 1; }
    const tt = b.userData.t;
    b.position.x = leg.x1 + (leg.x2 - leg.x1) * tt;
    b.position.z = leg.z1 + (leg.z2 - leg.z1) * tt;
    b.position.y = Math.sin(t * 0.8) * 0.4;
    b.rotation.y = Math.atan2(leg.x2 - leg.x1, leg.z2 - leg.z1) + (b.userData.dir < 0 ? Math.PI : 0);
  }
  // Lighthouse beam sweeps slowly.
  if (lighthouseBeam) lighthouseBeam.rotation.y = t * 0.25;
  // Mist drifts.
  mistSprites.forEach((s, i) => {
    s.position.x += Math.sin(t * 0.05 + i) * 0.15;
  });
  // Rings pulse; the next ring is brightest.
  ringMeshes.forEach((m, i) => {
    const isNext = i === game.mission.ringsPassed;
    const pulse = 0.75 + Math.sin(t * 3 + i) * 0.25;
    m.material.opacity = isNext ? 1 : 0.7 * pulse;
    const s = isNext ? 1 + Math.sin(t * 3) * 0.04 : 1;
    m.scale.set(s, s, 1);
  });
  // Camera: chase view, unless a shot override is set.
  if (window.__camOverride) {
    const o = window.__camOverride;
    camera.position.set(o.x, o.y, o.z);
    camera.lookAt(o.tx, o.ty, o.tz);
  } else {
    const hdg = degToRad(plane.heading);
    const back = 26, up = 9;
    camera.position.set(
      plane.x - Math.sin(hdg) * back,
      plane.alt * FEET_TO_METRE + up,
      plane.z - Math.cos(hdg) * back
    );
    camera.lookAt(
      plane.x + Math.sin(hdg) * 60,
      plane.alt * FEET_TO_METRE + 1,
      plane.z + Math.cos(hdg) * 60
    );
  }
  renderer.render(scene, camera);
}
