export function h(tag, props = {}, ...kids) {
  const [name, ...cls] = tag.split('.');
  const e = document.createElement(name || 'div');
  if (cls.length) e.className = cls.join(' ');
  for (const [k, v] of Object.entries(props ?? {})) {
    if (v === undefined || v === null || v === false) continue;
    if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
    else if (k === 'class') e.className += ' ' + v;
    else if (k === 'style') { for (const [a, b] of Object.entries(v)) e.style.setProperty(a, b); }
    else if (k in e && k !== 'list') e[k] = v; else e.setAttribute(k, v === true ? '' : v);
  }
  e.append(...kids.flat(9).filter((x) => x !== null && x !== undefined && x !== false));
  return e;
}
export const $ = (s) => document.querySelector(s);
export const money = (n) => (n < 0 ? '−$' : '$') + Math.abs(n).toLocaleString('en-US');
export const avatar = (p, cls = '') => h('span.avatar', { class: cls }, p?.avatar.url ? h('img', { src: p.avatar.url, alt: '' }) : p?.avatar.emoji ?? '🎁');
export const sideMembers = (s, sid) => s.players.filter((p) => p.sideId === sid);
export const sideById = (s, sid) => s.sides.find((x) => x.id === sid);
export function sideIcon(s, sid) {
  return s.mode === 'solo' ? avatar(s.players.find((p) => p.id === sid)) : h('span.avatar', {}, sideById(s, sid)?.emoji ?? '🎁');
}
// Local countdown between server updates.
export class Clock {
  set(s) { this.t = s.timer; this.paused = s.paused; this.at = performance.now(); }
  left() { return !this.t ? 0 : this.t.expired ? 0 : Math.max(0, this.t.remaining - (this.paused ? 0 : performance.now() - this.at)); }
  frac() { return this.t ? this.left() / this.t.duration : 0; }
}
export function connect({ hello, onState, onMessage }) {
  let ws, wait = 400;
  const net = h('div', { hidden: true, role: 'status' }, 'Reconnecting…'); net.id = 'net'; document.body.append(net);
  const send = (m) => { if (ws?.readyState === 1) { ws.send(JSON.stringify(m)); return true; } return false; };
  const open = () => {
    ws = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws`);
    ws.onopen = () => { wait = 400; net.hidden = true; const m = hello(); if (m) send(m); };
    ws.onmessage = (e) => { const m = JSON.parse(e.data); if (m.t === 'state') onState(m.s); else onMessage?.(m); };
    ws.onclose = () => { net.hidden = false; setTimeout(open, wait); wait = Math.min(wait * 1.6, 4000); };
  };
  open();
  document.addEventListener('visibilitychange', () => { if (!document.hidden && ws.readyState > 1) wait = 100; });
  return { send, act: (type, x = {}) => send({ t: 'act', a: { type, ...x } }) || toast('Not connected. Trying again…') };
}
let toastTimer;
export function toast(msg) {
  let t = document.getElementById('toast');
  if (!t) { t = h('div', { role: 'alert' }); t.id = 'toast'; document.body.append(t); }
  t.textContent = msg; t.classList.add('on'); clearTimeout(toastTimer); toastTimer = setTimeout(() => t.classList.remove('on'), 2800);
}
export async function keepAwake() {
  const go = async () => { try { await navigator.wakeLock?.request('screen'); } catch { /* not allowed on this device */ } };
  go(); document.addEventListener('visibilitychange', () => { if (!document.hidden) go(); });
}
export function snow(count) {
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const c = h('canvas', { 'aria-hidden': 'true' }); c.id = 'snow'; document.body.prepend(c);
  const x = c.getContext('2d'); let W, H, flakes = [];
  const size = () => { W = c.width = innerWidth; H = c.height = innerHeight; }; size(); addEventListener('resize', size);
  for (let i = 0; i < count; i++) flakes.push({ x: Math.random(), y: Math.random(), r: 1 + Math.random() * 3, v: .02 + Math.random() * .05, p: Math.random() * 7 });
  let last = 0;
  const draw = (t) => {
    requestAnimationFrame(draw); if (t - last < 32) return; const dt = Math.min(.1, (t - last) / 1000); last = t;
    x.clearRect(0, 0, W, H); x.fillStyle = 'rgba(255,255,255,.55)'; x.beginPath();
    for (const f of flakes) { f.y += f.v * dt; if (f.y > 1.02) { f.y = -.02; f.x = Math.random(); } const px = f.x * W + Math.sin(t / 1500 + f.p) * 14, py = f.y * H; x.moveTo(px + f.r, py); x.arc(px, py, f.r, 0, 7); }
    x.fill();
  }; requestAnimationFrame(draw);
}
