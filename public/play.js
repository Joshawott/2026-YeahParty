import { h, $, money, avatar, sideById, sideMembers, sideIcon, Clock, connect, toast, keepAwake, snow } from './common.js';

const store = { get: (k) => { try { return JSON.parse(localStorage.getItem('jj-' + k)); } catch { return null; } }, set: (k, v) => { try { localStorage.setItem('jj-' + k, JSON.stringify(v)); } catch { /* private mode */ } } };
const EMOJIS = ['🎅', '🤶', '🧝', '🦌', '⛄', '🐧', '🎄', '🍪', '🎁', '⭐', '🔔', '🧦', '🐻‍❄️', '🦉', '🐿️', '🦊', '🐈', '🐕', '🦖', '🦄', '🐸', '🥸', '👽', '🤖', '👻', '💩', '🔥', '🌶️', '🍕', '🥨'];
const INKS = ['#24040a', '#c4182b', '#12694a', '#2d7dd2', '#f6a821', '#8b5a2b', '#ff8fb1', '#ffffff'];
const clock = new Clock();
let me = store.get('me'), S = null, key = '', parts = {}, early = 0;
let pick = store.get('avatar') ?? { type: 'emoji', emoji: EMOJIS[Math.floor(Math.random() * 12)] };

const net = connect({
  hello: () => (me ? { t: 'resume', ...me } : null),
  onState: (s) => { S = s; clock.set(s); if (s.me.lock) early = performance.now() + s.me.lock; render(); },
  onMessage: (m) => {
    if (m.t === 'joined') { me = { id: m.id, token: m.token }; store.set('me', me); keepAwake(); }
    if (m.t === 'gone') { me = null; S = null; store.set('me', null); joinScreen(); }
    if (m.t === 'err') toast(m.msg);
  },
});
const show = (...kids) => $('#main').replaceChildren(...kids.flat().filter(Boolean));

// ---------- avatar maker ----------
function avatarMaker() {
  const box = h('div', { style: { display: 'flex', 'flex-direction': 'column', gap: '12px' } });
  let ink = INKS[0], size = 14, canvas = null, strokes = [];
  const c2 = () => canvas.getContext('2d');
  const read = () => { if (canvas) pick = { type: 'draw', data: canvas.toDataURL('image/png') }; return pick; };
  function redraw(base) { const x = c2(); x.clearRect(0, 0, 256, 256); if (base) x.drawImage(base, 0, 0, 256, 256); x.lineCap = x.lineJoin = 'round';
    for (const s of strokes) { x.strokeStyle = s.ink; x.lineWidth = s.size; x.beginPath(); s.pts.forEach(([a, b], i) => (i ? x.lineTo(a, b) : x.moveTo(a, b))); if (s.pts.length === 1) x.lineTo(s.pts[0][0] + .1, s.pts[0][1]); x.stroke(); } }
  function drawPane() {
    let base = null; strokes = [];
    canvas = h('canvas.pad', { width: 256, height: 256, 'aria-label': 'Draw your character here' });
    if (pick.type === 'draw') { const i = new Image(); i.onload = () => { base = i; redraw(base); }; i.src = pick.data; }
    let cur = null;
    const at = (e) => { const r = canvas.getBoundingClientRect(); return [(e.clientX - r.left) / r.width * 256, (e.clientY - r.top) / r.height * 256]; };
    canvas.onpointerdown = (e) => { canvas.setPointerCapture(e.pointerId); cur = { ink, size, pts: [at(e)] }; strokes.push(cur); redraw(base); };
    canvas.onpointermove = (e) => { if (cur) { cur.pts.push(at(e)); redraw(base); } };
    canvas.onpointerup = canvas.onpointercancel = () => { cur = null; };
    const tools = h('div.tools', {}, INKS.map((c) => h('button', { type: 'button', 'aria-label': 'Color ' + c, class: c === ink ? 'on' : '', style: { background: c }, onclick: (e) => { ink = c; [...tools.children].forEach((b) => b.classList.toggle('on', b === e.currentTarget)); } })));
    const more = h('div.tools', {}, h('button.word', { type: 'button', onclick: (e) => { size = size === 14 ? 34 : size === 34 ? 5 : 14; e.currentTarget.textContent = { 5: 'Thin pen', 14: 'Medium pen', 34: 'Fat pen' }[size]; } }, 'Medium pen'), h('button.word', { type: 'button', onclick: () => { strokes.pop(); redraw(base); } }, 'Undo'), h('button.word', { type: 'button', onclick: () => { strokes = []; base = null; redraw(); } }, 'Clear'));
    return [canvas, tools, more];
  }
  function draw(mode) {
    if (mode === 'emoji') canvas = null;
    box.replaceChildren(h('div.tabs', {}, h('button', { type: 'button', class: mode === 'emoji' ? 'on' : '', onclick: () => { read(); draw('emoji'); } }, 'Pick an emoji'), h('button', { type: 'button', class: mode === 'draw' ? 'on' : '', onclick: () => draw('draw') }, 'Draw yourself')),
      ...(mode === 'draw' ? drawPane() : [h('div.emojis', {}, EMOJIS.map((e) => h('button', { type: 'button', class: pick.emoji === e ? 'on' : '', onclick: (ev) => { pick = { type: 'emoji', emoji: e }; [...ev.currentTarget.parentNode.children].forEach((b) => b.classList.toggle('on', b === ev.currentTarget)); } }, e)))]));
  }
  draw(pick.type === 'draw' ? 'draw' : 'emoji');
  return { box, done: () => { read(); store.set('avatar', pick); return pick; } };
}
function joinScreen() {
  key = 'join';
  const maker = avatarMaker(), name = h('input', { maxLength: 14, placeholder: 'Your name', 'aria-label': 'Your name', autocomplete: 'given-name', value: store.get('name') ?? '' });
  show(h('h1', {}, 'Join the game'), h('form', { style: { display: 'flex', 'flex-direction': 'column', gap: '14px' }, onsubmit: (e) => { e.preventDefault(); if (!name.value.trim()) return toast('Enter your name first.'); store.set('name', name.value.trim()); if (!net.send({ t: 'join', name: name.value, avatar: maker.done() })) toast('Not connected yet. Try again.'); } }, name, maker.box, h('button.gold', {}, 'Join')));
}
function editAvatar() {
  key = 'avatar'; const maker = avatarMaker();
  show(h('h1', {}, 'Change your look'), maker.box, h('button.gold', { onclick: () => { net.act('avatar', { avatar: maker.done() }); key = ''; render(); } }, 'Save'));
}

// ---------- game ----------
const mine = () => S.players.find((p) => p.id === S.me.id);
const header = () => { const s = sideById(S, S.me.side); return h('header.me', {}, avatar(mine()), h('div.nm', {}, mine().name, S.mode === 'teams' && h('small', {}, `${s?.emoji ?? ''} ${s?.name ?? ''}`)), S.phase !== 'lobby' && h('span.num', {}, money(s?.score ?? 0))); };
const bar = () => (parts.bar = h('i'), h('div.bar', {}, parts.bar));
function wagerForm(min) {
  const inp = h('input.wager', { type: 'text', inputMode: 'numeric', 'aria-label': 'Your bet', placeholder: '$', value: S.me.wager ?? '' });
  const go = (v) => { inp.value = v; net.act('wager', { amount: v === '' ? null : Number(v) }); };
  parts.saved = h('p.dim');
  return [h('p', {}, `You can bet ${money(min)} to ${money(S.me.maxWager)}.`), h('form', { style: { display: 'grid', gap: '10px' }, onsubmit: (e) => { e.preventDefault(); inp.blur(); go(inp.value.replace(/[$,\s]/g, '')); } }, inp, h('div.tabs', {}, h('button.gold', {}, 'Lock in bet'), h('button.bad', { type: 'button', onclick: () => go(S.me.maxWager) }, `All in: ${money(S.me.maxWager)}`))), parts.saved];
}
function build() {
  parts = {}; const c = S.clue, f = S.final, head = (parts.head = h('div', {}, header()));
  if (S.phase === 'lobby') return [head, h('div.fill', {}, h('h1', {}, 'You\'re in!'), h('p', {}, 'Look for yourself on the big screen. The host will start soon.'), S.mode === 'teams' && (parts.teams = h('div.teampick')), h('button', { onclick: editAvatar }, 'Change your look'))];
  if (S.phase === 'over') { const order = [...S.sides].sort((a, b) => b.score - a.score), n = order.findIndex((s) => s.score === sideById(S, S.me.side)?.score) + 1; return [head, h('div.fill', {}, h('h1', { style: { 'font-size': '64px' } }, n === 1 ? 'You win! 🏆' : `#${n}`), h('p', {}, 'Thanks for playing. Merry Christmas!'))]; }
  if (S.phase === 'final') {
    if (f.stage === 'wager') return [head, h('div.fill', {}, h('h2', {}, 'Final Jeopardy'), h('h1', {}, f.category), wagerForm(0), S.mode === 'teams' && h('p.dim', {}, 'One bet per team. Anyone on the team can change it.'))];
    const q = h('div.cluebox', {}, h('b', {}, f.category), f.q, f.img && h('img', { src: f.img, alt: '' }));
    if (f.stage === 'clue') return [head, q, h('div.fill', {}, h('h2', {}, 'Get ready to type'))];
    if (f.stage === 'think') { let t; const inp = h('input', { maxLength: 80, placeholder: 'What is…', 'aria-label': 'Your answer', value: S.me.answer, oninput: () => { clearTimeout(t); t = setTimeout(() => net.act('answer', { text: inp.value }), 200); } }); parts.saved = h('p.dim'); parts.answer = inp; return [head, bar(), q, h('div.fill', {}, inp, parts.saved)]; }
    return [head, h('div.fill', {}, h('h1', {}, 'Pencils down'), h('p', {}, 'Watch the big screen.'))];
  }
  if (S.phase === 'clue' && c.stage === 'wager' && c.side === S.me.side) return [head, h('div.fill', {}, h('h1', {}, 'Daily Double!'), wagerForm(5))];
  parts.top = h('div'); parts.buzz = h('button', { id: 'buzz', onpointerdown: (e) => { e.preventDefault(); buzz(); }, onkeydown: (e) => { if (!e.repeat && (e.key === ' ' || e.key === 'Enter')) buzz(); }, oncontextmenu: (e) => e.preventDefault() });
  return [head, parts.top, bar(), parts.buzz];
}
function buzz() { if (S.phase === 'clue' && ['reading', 'open'].includes(S.clue.stage)) { net.act('buzz'); navigator.vibrate?.(30); } }
function patch() {
  const c = S.clue; parts.head?.replaceChildren(header());
  parts.teams?.replaceChildren(...S.sides.map((t) => h('button', { class: t.id === S.me.side ? 'on' : '', onclick: () => net.act('team', { side: t.id }) }, `${t.emoji} ${t.name} (${sideMembers(S, t.id).length})`)));
  if (parts.saved) parts.saved.textContent = S.phase === 'final' && S.final.stage === 'think' ? (S.me.answer ? `Saved: ${S.me.answer}` : 'Your answer saves as you type.') : S.me.wager !== null ? `Bet locked in: ${money(S.me.wager)}` : 'No bet yet.';
  if (!parts.buzz) return;
  parts.top.replaceChildren(...(c?.q || c?.img ? [h('div.cluebox', {}, h('b', {}, `${c.category} · ${money(c.dd ? c.wager : c.value)}`), c.q, c.img && h('img', { src: c.img, alt: '' }))] : []));
  const b = parts.buzz, set = (cls, big, small = '') => { b.className = cls; b.replaceChildren(big, h('small', {}, small)); };
  const who = c && sideById(S, c.side)?.name, my = c?.side === S.me.side;
  if (!c) return S.control === S.me.side ? set('mine', 'Your pick!', 'Tell the host a category and amount.') : set('', 'Buzzer', `${sideById(S, S.control)?.name} picks the next clue.`);
  if (S.paused) return set('', 'Paused');
  if (performance.now() < early && ['reading', 'open'].includes(c.stage)) { setTimeout(patch, early - performance.now() + 10); return set('early', 'Too early!', 'Wait for the green light.'); }
  if (c.stage === 'revealed') return set(c.last?.ok && c.last.side === S.me.side ? 'mine' : 'told', c.last?.ok && c.last.side === S.me.side ? `+${money(c.last.amount)}` : 'Answer:', c.last?.ok && c.last.side === S.me.side ? `Answer: ${c.a}` : c.a);
  if (c.dd) return my ? set('mine', 'You\'re up!', c.stage === 'answering' ? 'Say your answer out loud.' : 'Listen to the clue.') : set('', 'Daily Double', `${who} is playing this one alone.`);
  if (c.stage === 'answering') return my ? set('mine', S.mode === 'teams' && c.player !== S.me.id ? 'Your team!' : 'Answer!', 'Say it out loud.') : set('', who, 'buzzed in first.');
  if (c.attempted.includes(S.me.side)) return set('', 'Locked out', 'You already tried this one.');
  c.stage === 'open' ? set('open', 'BUZZ!') : set('', 'Wait…', 'Buzz when this turns green.');
}
function render() {
  if (!S || key === 'avatar' && S.phase === 'lobby') return;
  const f = S.final, c = S.clue;
  const k = [S.phase === 'board' || S.phase === 'clue' ? 'play' : S.phase, S.phase === 'final' && f.stage, c?.stage === 'wager' && c.side === S.me.side && c.c + '-' + c.r].join('|');
  if (k !== key) { if (parts.answer && document.contains(parts.answer) && S.phase === 'final') net.act('answer', { text: parts.answer.value }); key = k; show(build()); }
  patch();
}
(function frame() { requestAnimationFrame(frame); if (parts.bar) parts.bar.style.transform = `scaleX(${S?.timer ? clock.frac() : 0})`; })();
snow(25);
joinScreen();
