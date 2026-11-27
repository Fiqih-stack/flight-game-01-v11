// Audio: all synthesised WebAudio, no files. Engine hum follows
// the throttle, wind follows speed, plus ring chime, landing thud,
// crash noise, and UI blips. M toggles mute.

export function makeAudio() {
  return {
    ctx: null, muted: false,
    engine: null, engineGain: null,
    wind: null, windGain: null,
    started: false,
  };
}

function ensureCtx(audio) {
  if (audio.ctx) return audio.ctx;
  const Ctx = window.AudioContext || window.webkitAudioContext;
  if (!Ctx) return null;
  audio.ctx = new Ctx();
  // Engine: a low sawtooth through a low-pass filter.
  audio.engine = audio.ctx.createOscillator();
  audio.engine.type = 'sawtooth';
  audio.engine.frequency.value = 60;
  const filt = audio.ctx.createBiquadFilter();
  filt.type = 'lowpass'; filt.frequency.value = 400;
  audio.engineGain = audio.ctx.createGain();
  audio.engineGain.gain.value = 0;
  audio.engine.connect(filt).connect(audio.engineGain).connect(audio.ctx.destination);
  audio.engine.start();
  // Wind: filtered noise.
  const len = audio.ctx.sampleRate;
  const buf = audio.ctx.createBuffer(1, len, audio.ctx.sampleRate);
  const data = buf.getChannelData(0);
  for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
  audio.wind = audio.ctx.createBufferSource();
  audio.wind.buffer = buf; audio.wind.loop = true;
  const wfilt = audio.ctx.createBiquadFilter();
  wfilt.type = 'bandpass'; wfilt.frequency.value = 600; wfilt.Q.value = 0.6;
  audio.windGain = audio.ctx.createGain();
  audio.windGain.gain.value = 0;
  audio.wind.connect(wfilt).connect(audio.windGain).connect(audio.ctx.destination);
  audio.wind.start();
  return audio.ctx;
}

export function startAudio(audio) {
  if (audio.started) return;
  const ctx = ensureCtx(audio);
  if (!ctx) return;
  audio.started = true;
  if (ctx.state === 'suspended') ctx.resume();
}

// Per-frame update: engine pitch/volume follow throttle, wind
// follows speed. Call with the plane + flying state.
export function updateAudio(audio, plane, flying) {
  if (!audio.ctx || audio.muted) return;
  const t = audio.ctx.currentTime;
  const thr = flying ? plane.throttle : 0;
  audio.engine.frequency.setTargetAtTime(55 + thr * 90, t, 0.1);
  audio.engineGain.gain.setTargetAtTime(flying ? 0.03 + thr * 0.05 : 0, t, 0.1);
  const spd = flying ? plane.speed : 0;
  audio.windGain.gain.setTargetAtTime(Math.min(0.09, spd / 185 * 0.09), t, 0.2);
}

function blip(audio, freq, dur, vol, type = 'sine') {
  if (!audio.ctx || audio.muted) return;
  const ctx = audio.ctx;
  const o = ctx.createOscillator();
  o.type = type; o.frequency.value = freq;
  const g = ctx.createGain();
  g.gain.setValueAtTime(vol, ctx.currentTime);
  g.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + dur);
  o.connect(g).connect(ctx.destination);
  o.start(); o.stop(ctx.currentTime + dur);
}

export function playRing(audio) { blip(audio, 880, 0.25, 0.12); setTimeout(() => blip(audio, 1320, 0.3, 0.1), 90); }
export function playLand(audio) { blip(audio, 180, 0.3, 0.2, 'triangle'); }
export function playCrash(audio) { blip(audio, 70, 0.6, 0.25, 'sawtooth'); }
export function playClick(audio) { blip(audio, 660, 0.08, 0.08); }
export function playTimeout(audio) { blip(audio, 220, 0.5, 0.15, 'square'); }
