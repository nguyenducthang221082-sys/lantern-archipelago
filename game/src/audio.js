// Lantern Archipelago — synthesized WebAudio: soft plucked notes, waves,
// a meow, a splash and festival chimes. No audio files, no network.
let ctx = null;
let master = null;
let musicTimer = 0;
let noteIndex = 0;

export function initAudio() {
  if (ctx) { if (ctx.state === 'suspended') ctx.resume(); return; }
  try {
    ctx = new (window.AudioContext || window.webkitAudioContext)();
    master = ctx.createGain();
    master.gain.value = 0.5;
    master.connect(ctx.destination);
    startWaves();
  } catch { ctx = null; }
}

function tone(freq, dur, type = 'sine', vol = 0.2, slideTo = null, delay = 0) {
  if (!ctx) return;
  const t = ctx.currentTime + delay;
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, t);
  if (slideTo) osc.frequency.exponentialRampToValueAtTime(slideTo, t + dur);
  gain.gain.setValueAtTime(0, t);
  gain.gain.linearRampToValueAtTime(vol, t + 0.02);
  gain.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  osc.connect(gain).connect(master);
  osc.start(t); osc.stop(t + dur + 0.05);
}

function startWaves() {
  const len = ctx.sampleRate * 2;
  const buffer = ctx.createBuffer(1, len, ctx.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
  const src = ctx.createBufferSource();
  src.buffer = buffer; src.loop = true;
  const filter = ctx.createBiquadFilter();
  filter.type = 'lowpass'; filter.frequency.value = 420;
  const gain = ctx.createGain(); gain.gain.value = 0.035;
  const lfo = ctx.createOscillator(); lfo.frequency.value = 0.11;
  const lfoGain = ctx.createGain(); lfoGain.gain.value = 0.02;
  lfo.connect(lfoGain).connect(gain.gain);
  src.connect(filter).connect(gain).connect(master);
  src.start(); lfo.start();
}

// A gentle pentatonic music-box loop, one note every beat or so.
const SCALE = [523.25, 587.33, 659.25, 783.99, 880, 783.99, 659.25, 587.33,
               523.25, 659.25, 783.99, 1046.5, 880, 783.99, 659.25, 587.33];
export function updateMusic(dt, night) {
  if (!ctx) return;
  musicTimer -= dt;
  if (musicTimer <= 0) {
    musicTimer = night ? 0.62 : 0.46;
    tone(SCALE[noteIndex % SCALE.length], 0.9, 'triangle', 0.055);
    if (noteIndex % 4 === 0) tone(SCALE[noteIndex % SCALE.length] / 2, 1.6, 'sine', 0.05);
    noteIndex++;
  }
}

export const sfx = {
  pickup() { tone(880, 0.35, 'sine', 0.16); tone(1318, 0.5, 'sine', 0.14, null, 0.09); },
  fish() { tone(392, 0.25, 'triangle', 0.18, 587); tone(784, 0.4, 'sine', 0.14, null, 0.12); },
  meow() { tone(720, 0.32, 'sawtooth', 0.045, 480); },
  splash() { tone(300, 0.3, 'sine', 0.1, 140); },
  quest() { [523, 659, 784, 1046].forEach((f, i) => tone(f, 0.6, 'triangle', 0.14, null, i * 0.13)); },
  thunder() { tone(70, 1.1, 'sawtooth', 0.12, 38); },
  win() { [523, 659, 784, 1046, 1318, 1568].forEach((f, i) => tone(f, 0.9, 'triangle', 0.15, null, i * 0.16)); },
};
