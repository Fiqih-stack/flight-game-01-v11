// Input: keyboard + mouse-drag steering. The game reads real input
// only — the autopilot in the dev scripts presses real keys, so
// this module cannot tell a human from a test, which is the point.

export function makeInput() {
  return {
    keys: {}, // code -> boolean
    dragX: 0, // -1..1, mouse-drag steering
    dragging: false,
    lastX: 0,
    refresh: () => {}, // replaced by main.js — called on every input event
  };
}

// Wire the listeners. `onFirst` fires on the first interaction
// (used to unlock audio).
export function bindInput(input, onFirst) {
  let fired = false;
  const fire = () => { if (!fired) { fired = true; onFirst(); } };
  window.addEventListener('keydown', (e) => {
    if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code)) e.preventDefault();
    if (!e.repeat) input.keys[e.code] = true;
    fire();
    input.refresh();
  });
  window.addEventListener('keyup', (e) => {
    input.keys[e.code] = false;
    input.refresh();
  });
  window.addEventListener('pointerdown', (e) => {
    input.dragging = true; input.lastX = e.clientX; input.dragX = 0;
    fire();
    input.refresh();
  });
  window.addEventListener('pointermove', (e) => {
    if (!input.dragging) return;
    const dx = e.clientX - input.lastX;
    input.lastX = e.clientX;
    // Accumulate freely — no deadzone here. A deadzone applied
    // after every small increment eats a slow, deliberate drag:
    // each 13 px step adds 0.052, which is below the 0.08
    // deadzone and gets reset, so dragX never builds up at all.
    // The deadzone lives in readControls, on the accumulated value.
    input.dragX = Math.max(-1, Math.min(1, input.dragX + dx * 0.004));
    input.refresh();
  });
  window.addEventListener('pointerup', () => {
    input.dragging = false; input.dragX = 0;
    input.refresh();
  });
  window.addEventListener('blur', () => {
    input.keys = {}; input.dragging = false; input.dragX = 0;
  });
}

// Read the control state for one frame from the input.
export function readControls(input) {
  const k = input.keys;
  const ctl = {
    pitch: 0, roll: 0,
    throttleUp: !!k['KeyW'],
    throttleDown: !!k['KeyS'],
    brake: !!k['Space'],
  };
  if (k['ArrowUp']) ctl.pitch += 1;
  if (k['ArrowDown']) ctl.pitch -= 1;
  if (k['ArrowLeft']) ctl.roll -= 1;
  if (k['ArrowRight']) ctl.roll += 1;
  // Mouse drag steers (roll) when active. The deadzone (0.08)
  // is applied to the ACCUMULATED dragX here, not during the
  // accumulation — a slow drag that builds up past 0.08 steers,
  // a tiny drag does nothing.
  if (input.dragging && Math.abs(input.dragX) >= 0.08) ctl.roll = input.dragX;
  ctl.pitch = Math.max(-1, Math.min(1, ctl.pitch));
  ctl.roll = Math.max(-1, Math.min(1, ctl.roll));
  return ctl;
}
