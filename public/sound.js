// Every sound is synthesized here: sleigh bells, celesta, tubular bells, plucked strings.
// The thinking tune is an original piece; the lobby plays traditional public-domain carols.
let ctx, master, wet, volume = .7, musicBus, musicName = null, musicTimer;
const hz = (m) => 440 * 2 ** ((m - 69) / 12);

export function initAudio() {
  if (ctx) return ctx.resume();
  ctx = new (window.AudioContext || window.webkitAudioContext)();
  const comp = ctx.createDynamicsCompressor(); comp.connect(ctx.destination);
  master = ctx.createGain(); master.gain.value = volume; master.connect(comp);
  const len = ctx.sampleRate * 1.8, ir = ctx.createBuffer(2, len, ctx.sampleRate);
  for (let ch = 0; ch < 2; ch++) { const d = ir.getChannelData(ch); for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / len) ** 3; }
  const rev = ctx.createConvolver(); rev.buffer = ir; wet = ctx.createGain(); wet.gain.value = .22; wet.connect(rev); rev.connect(master);
  return ctx.resume();
}
export function setVolume(v) { volume = v; if (master) master.gain.setTargetAtTime(v, ctx.currentTime, .05); }

function voice(freq, t, dur, vol, { type = 'sine', attack = .003, out = master, glide } = {}) {
  const o = ctx.createOscillator(), g = ctx.createGain(); o.type = type; o.frequency.setValueAtTime(freq, t);
  if (glide) o.frequency.exponentialRampToValueAtTime(glide, t + dur);
  g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(vol, t + attack); g.gain.exponentialRampToValueAtTime(.0001, t + dur);
  o.connect(g); g.connect(out); if (out === master) g.connect(wet); o.start(t); o.stop(t + dur + .05);
}
const celesta = (m, t, vol = .16, out) => { voice(hz(m), t, 1.1, vol, { out }); voice(hz(m) * 4, t, .35, vol * .3, { out }); };
const tubular = (m, t, vol = .2, dur = 2.4) => [[1, 1], [2, .6], [2.76, .35], [5.4, .18]].forEach(([r, a]) => voice(hz(m) * r, t, dur / r ** .4, vol * a));
const pluck = (m, t, vol = .2, out) => { voice(hz(m), t, .4, vol, { type: 'triangle', out }); voice(hz(m) * 2, t, .15, vol * .3, { out }); };
const horn = (m, t, dur, vol, glide) => { const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 700; f.connect(master); voice(hz(m), t, dur, vol, { type: 'sawtooth', attack: .04, out: f, glide: glide && hz(glide) }); };
let noise;
function sleigh(t, vol = .1, out = master, dur = .09) {
  if (!noise) { noise = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate); const d = noise.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1; }
  const s = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = ctx.createGain(); s.buffer = noise; f.type = 'bandpass'; f.frequency.value = 8200; f.Q.value = 3;
  g.gain.setValueAtTime(vol * 2, t); g.gain.exponentialRampToValueAtTime(.0001, t + dur); s.connect(f); f.connect(g); g.connect(out); s.start(t, Math.random() * .8, dur + .02);
  for (const r of [5200, 6700]) voice(r + Math.random() * 300, t, dur * 1.4, vol * .12, { out });
}
const block = (t, hi, out) => voice(hi ? 1250 : 940, t, .07, .11, { type: 'triangle', out });

const FX = {
  buzz(t) { [0, .07, .14].forEach((d) => sleigh(t + d, .22)); celesta(84, t, .2); celesta(91, t + .08, .2); },
  right(t) { [72, 76, 79, 84].forEach((m, i) => celesta(m, t + i * .08, .2)); [0, .1, .2, .3, .4].forEach((d) => sleigh(t + d, .1)); tubular(84, t + .34, .1, 1.6); },
  wrong(t) { horn(55, t, .32, .3); horn(54, t + .3, .32, .3); horn(53, t + .6, .9, .32, 48); sleigh(t + .62, .12, master, .25); },
  timeout(t) { [0, .22, .44].forEach((d) => { tubular(67, t + d, .16, .5); sleigh(t + d, .16); }); },
  pick(t) { [79, 84, 91].forEach((m, i) => celesta(m, t + i * .045, .13)); },
  daily(t) { for (let i = 0; i < 16; i++) { celesta(60 + [0, 4, 7, 11][i % 4] + 12 * Math.floor(i / 4), t + i * .055, .12); sleigh(t + i * .055, .05 + i * .01); } [72, 76, 79, 84].forEach((m) => tubular(m, t + .95, .12)); },
  board(t) { for (let i = 0; i < 30; i++) celesta(60 + [0, 2, 4, 7, 9][(i * 7) % 5] + 12 * ((i * 3) % 3), t + i * .05, .07); tubular(72, t + 1.55, .15); },
  win(t) { [[60, 64, 67], [65, 69, 72], [67, 71, 74], [72, 76, 79, 84]].forEach((ch, i) => { ch.forEach((m) => { tubular(m, t + i * .5, .1); celesta(m + 12, t + i * .5, .1); }); for (let k = 0; k < 5; k++) sleigh(t + i * .5 + k * .1, .12); }); },
};
export function play(name) { if (ctx && FX[name]) FX[name](ctx.currentTime + .02); }

// ---------- sound clues ----------
let clip, clipUrl, clipSrc;
export async function loadClip(src) {
  if (src === clipSrc) return;
  stopClip(); clipSrc = src; if (clipUrl) URL.revokeObjectURL(clipUrl); clipUrl = null;
  if (!src) return;
  const blob = await fetch(src).then((r) => (r.ok ? r.blob() : null)).catch(() => null);
  if (blob && clipSrc === src) clipUrl = URL.createObjectURL(blob);
}
export async function playClip(src) {
  await loadClip(src); for (let i = 0; !clipUrl && i < 30 && clipSrc === src; i++) await new Promise((ok) => setTimeout(ok, 100));
  if (!clipUrl || clipSrc !== src) return false;
  stopClip(); clip = new Audio(clipUrl); clip.volume = volume; return clip.play().then(() => true, () => false);
}
export function stopClip() { clip?.pause(); clip = null; }

// ---------- music ----------
// 15 bars of 4/4 at 120 bpm = exactly 30 seconds. One symbol per eighth note.
const THINK_TUNE = `A5 .  F5 .  D5 E5 F5 .  | E5 .  .  D5 A4 .  .  .  | B4 .  D5 .  G5 F5 D5 .  | E5 .  .  .  .  G5 E5 C5
| A5 .  C6 .  A5 G5 E5 .  | F5 .  .  E5 D5 .  .  .  | B4 D5 F5 .  A5 .  G5 .  | E5 .  .  .  .  .  .  .
| C6 .  A5 .  F5 .  A5 .  | B5 .  G5 .  D5 .  G5 .  | G5 .  B5 .  E5 .  G5 .  | A5 .  .  G5 E5 .  C5 .
| D5 F5 A5 .  C6 .  A5 .  | B5 .  A5 .  G5 F5 D5 B4 | C5 .  E5 .  C6 .  .  .`.split('|').map((b) => b.trim().split(/\s+/));
const THINK_BASS = [38, 38, 43, 36, 45, 38, 43, 36, 41, 43, 40, 45, 38, 43, 36];
const N = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
const note = (s) => N[s[0]] + (s.includes('#') ? 1 : 0) + 12 * (Number(s.at(-1)) + 1);
const CAROLS = [
  [.42, 'G5 1.5 F5 .5 E5 1 D5 1 C5 1 D5 1 E5 1 C5 1 D5 .5 E5 .5 F5 .5 D5 .5 E5 1.5 D5 .5 C5 1 B4 1 C5 2 G5 1.5 F5 .5 E5 1 D5 1 C5 1 D5 1 E5 1 C5 1 D5 .5 E5 .5 F5 .5 D5 .5 E5 1.5 D5 .5 C5 1 B4 1 C5 2 D5 1.5 E5 .5 F5 1 D5 1 E5 1.5 F5 .5 G5 1 D5 1 E5 .5 F#5 .5 G5 1 A5 .5 B5 .5 C6 1 B5 1 A5 1 G5 2 G5 1.5 F5 .5 E5 1 D5 1 C5 1 D5 1 E5 1 C5 1 A5 .5 A5 .5 A5 .5 A5 .5 G5 1.5 F5 .5 E5 1 D5 1 C5 2'],
  [.34, 'E5 1 E5 1 E5 2 E5 1 E5 1 E5 2 E5 1 G5 1 C5 1.5 D5 .5 E5 4 F5 1 F5 1 F5 1.5 F5 .5 F5 1 E5 1 E5 1 E5 .5 E5 .5 E5 1 D5 1 D5 1 E5 1 D5 2 G5 2 E5 1 E5 1 E5 2 E5 1 E5 1 E5 2 E5 1 G5 1 C5 1.5 D5 .5 E5 4 F5 1 F5 1 F5 1.5 F5 .5 F5 1 E5 1 E5 1 E5 .5 E5 .5 G5 1 G5 1 F5 1 D5 1 C5 4'],
];
function thinkNotes(at, out) {
  const on = (t, f) => { if (t >= ctx.currentTime) f(t); }; // when resuming midway, skip what already played
  THINK_TUNE.forEach((bar, b) => {
    const t0 = at + b * 2;
    bar.forEach((s, i) => { on(t0 + i * .25, (t) => { if (s !== '.') celesta(note(s), t, .15, out); if (i % 2) sleigh(t, .035, out); }); });
    const root = THINK_BASS[b];
    [root, root + 12, root + 7, root + 12].forEach((m, i) => on(t0 + i * .5, (t) => { pluck(m + 12, t, .17, out); block(t, i % 2 === 0, out); }));
  });
}
const customThink = fetch('/audio/think.mp3').then((r) => (r.ok ? r.blob() : null)).then((b) => b && URL.createObjectURL(b)).catch(() => null);
let audioEl;
// name: 'lobby' | 'think' | null. offset: seconds already elapsed, so pause/resume and refresh stay in step.
export async function music(name, offset = 0) {
  if (!ctx || name === musicName) return;
  musicName = name; clearTimeout(musicTimer); audioEl?.pause(); audioEl = null;
  if (musicBus) { const old = musicBus; old.gain.cancelScheduledValues(ctx.currentTime); old.gain.setTargetAtTime(0, ctx.currentTime, .06); setTimeout(() => old.disconnect(), 600); musicBus = null; }
  if (!name) return;
  if (name === 'think') {
    const url = await customThink; if (musicName !== 'think') return;
    if (url) { audioEl = new Audio(url); audioEl.volume = volume; audioEl.currentTime = offset; audioEl.play().catch(() => {}); return; }
  }
  const bus = musicBus = ctx.createGain(); bus.gain.value = name === 'lobby' ? .55 : 1; bus.connect(master); bus.connect(wet);
  if (name === 'think') return thinkNotes(ctx.currentTime + .05 - offset, bus);
  let i = 0;
  const next = () => {
    if (musicBus !== bus) return;
    const [beat, tune] = CAROLS[i++ % CAROLS.length], x = tune.split(' '); let t = ctx.currentTime + .1, total = 0;
    for (let k = 0; k < x.length; k += 2) { const m = note(x[k]), d = Number(x[k + 1]) * beat; celesta(m + 12, t, .1, bus); if (total % (2 * beat) < .01) pluck(m - 12, t, .1, bus); t += d; total += d; }
    for (let b = 0; b < total / beat; b++) sleigh(ctx.currentTime + .1 + b * beat, b % 2 ? .02 : .035, bus);
    musicTimer = setTimeout(next, (total + 1.2) * 1000);
  };
  next();
}
