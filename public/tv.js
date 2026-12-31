import { h, $, money, avatar, sideIcon, sideMembers, sideById, Clock, connect, snow, keepAwake } from './common.js';
import { initAudio, play, music, setVolume, loadClip, playClip, stopClip } from './sound.js';

const clock = new Clock();
let S = null, sound = false, lastFx = null, sceneKey = '', bodyKey = '';

// The garland is the clock: bulbs go dark from both ends inward.
const N = 25, COLORS = ['#ff4b4b', '#f6c453', '#4fd08b', '#6cc6ff', '#ff8a3c'];
const bulbs = [];
{
  const x = (i) => 20 + i * 40, y = (i) => 12 + 14 * Math.sin((i % 4) / 4 * Math.PI);
  let d = 'M-10 6'; for (let i = 0; i < N; i++) d += ` L${x(i)} ${y(i)}`; d += ' L1010 6';
  let s = `<svg viewBox="0 0 1000 50" preserveAspectRatio="none"><path d="${d}" fill="none" stroke="#0c4c36" stroke-width="3"/>`;
  for (let i = 0; i < N; i++) s += `<ellipse class="bulb" cx="${x(i)}" cy="${y(i) + 13}" rx="6" ry="10" fill="${COLORS[i % 5]}" style="filter:drop-shadow(0 0 7px ${COLORS[i % 5]})"/>`;
  $('#lights').innerHTML = s + '</svg>'; bulbs.push(...document.querySelectorAll('.bulb'));
}
setInterval(() => {
  const mid = (N - 1) / 2, lit = S?.timer ? clock.frac() * (mid + 1) : Infinity, tw = Math.floor(performance.now() / 600);
  bulbs.forEach((b, i) => { b.classList.toggle('off', Math.abs(i - mid) >= lit); b.style.opacity = S?.timer ? '' : (i + tw) % 3 ? 1 : .55; });
}, 80);

const kid = (p, i) => h('div.kid', { class: p.connected ? '' : 'off-line', style: { '--d': `${-i * .37}s` } }, avatar(p), p.name);
function lobby() {
  const join = h('section', {}, h('h1', {}, S.title), h('div.join', {}, h('img', { src: '/qr.svg?' + encodeURIComponent(S.joinUrl), alt: 'QR code to join' }), 'Scan to join'), h('p.url', {}, S.joinUrl.replace(/^https?:\/\//, S.joinUrl.startsWith('https') ? '' : 'http://')));
  const crowd = !S.players.length ? h('div.crowd', {}, h('p.waiting', {}, 'Waiting for the first guest…'))
    : S.mode === 'solo' ? h('div.crowd', {}, S.players.map(kid))
    : h('div.teams', { style: { '--cols': S.sides.length > 4 ? 3 : 2 } }, S.sides.map((t) => h('section.team', {}, h('h2', {}, `${t.emoji} ${t.name}`), h('div.crowd', {}, sideMembers(S, t.id).map(kid)))));
  return h('div.lobby', {}, join, crowd);
}
function board(fresh) {
  const b = S.board, cells = b.categories.map((c) => h('div.cat', { class: c.length > 24 ? 'long' : '' }, c));
  b.values.forEach((v, r) => b.categories.forEach((_, c) => cells.push(h('div', { class: b.used[c][r] ? 'used' : '' }, b.used[c][r] ? '' : h('span.val', { style: { '--d': `${((c * 5 + r) * 7 % 30) * 50}ms` } }, '$' + v)))));
  return h('div.board', { class: fresh ? 'fresh' : '' }, cells);
}
const tag = (sid, pid) => h('div.who', {}, pid && S.mode === 'teams' ? avatar(S.players.find((p) => p.id === pid)) : sideIcon(S, sid), sideById(S, sid)?.name, pid && S.mode === 'teams' ? ` · ${S.players.find((p) => p.id === pid)?.name ?? ''}` : '');
const card = (q, img) => h('div.mid', {}, img && h('img.pic', { src: img, alt: '' }), q && h('p.q', { style: { '--fs': `${(q.length > 260 ? 2.8 : q.length > 170 ? 3.4 : q.length > 100 ? 4.2 : 5) * (img ? .82 : 1)}rem` } }, q));
function clue(enter) {
  const c = S.clue, name = sideById(S, c.side)?.name;
  if (c.stage === 'wager') return h('div.clue.big.dd', { class: enter }, h('h1', {}, 'Daily Double'), tag(c.side), h('p.note', {}, c.betIn ? 'Bet is in!' : `${name}, enter your bet on your phone`));
  const low = c.stage === 'revealed' ? h('div.ans', {}, c.a) : c.stage === 'answering' ? tag(c.side, c.player) : c.last && !c.last.ok ? h('p.note', {}, `Not ${sideById(S, c.last.side)?.name ?? 'them'}. Anyone else?`) : c.dd ? h('p.note', {}, `${name} bet ${money(c.wager)}`) : c.stage === 'open' ? h('p.note', {}, 'Buzz now!') : null;
  return h('div.clue', { class: enter, style: { '--ox': `${(c.c + .5) / 6 * 100}%`, '--oy': `${(c.r + 1.5) / 6 * 100}%` } }, h('div.top', {}, `${c.category} · ${c.dd ? 'Daily Double' : money(c.value)}`), card(c.q, c.aimg || c.img), h('div.low', {}, low));
}
function final(enter) {
  const f = S.final, cur = f.current;
  if (f.stage === 'wager') return h('div.clue.big.dd', { class: enter }, h('h2', {}, 'Final Jeopardy'), h('h1', {}, f.category), h('p.note', {}, `Place your bets: ${f.bets.length} of ${S.sides.length} in`));
  if (!cur) return h('div.clue', { class: enter }, h('div.top', {}, `Final Jeopardy · ${f.category}`), card(f.q, f.img), h('div.low', {}, h('p.note', {}, f.stage === 'think' ? 'Type your answer on your phone' : '')));
  return h('div.clue.big', { class: enter }, h('p.note', {}, f.q), tag(cur.side), h('h1', { style: { 'font-size': '8rem' } }, cur.shown ? cur.answer || '(no answer)' : '…'), h('h2', { style: { color: cur.result === 'wrong' ? '#ffb3a8' : 'var(--gold)' } }, cur.result ? `${cur.result === 'right' ? '+' : '−'}$${cur.wager.toLocaleString('en-US')}` : '\u00a0'));
}
function over() {
  const order = [...S.sides].sort((a, b) => b.score - a.score), top = order[0]?.score, wins = order.filter((s) => s.score === top);
  const place = (s) => order.findIndex((o) => o.score === s.score), show = [order[1], order[0], order[2]].filter(Boolean);
  return h('div.over', {}, h('h1', {}, wins.length > 1 ? 'It\'s a tie!' : `${wins[0]?.name} ${S.mode === 'teams' ? 'win' : 'wins'}!`),
    S.final && h('p.note', {}, `Final answer: ${S.final.a}`),
    h('div.ranks', {}, show.map((s) => h('div.rank', { style: { '--h': `${[25, 21, 18][place(s)]}rem`, '--d': `${place(s) * .25}s` } }, sideIcon(S, s.id), h('h2', {}, s.name), h('div.num', {}, money(s.score))))));
}
function podiums() {
  const c = S.clue, el = $('#podiums'); el.hidden = S.phase === 'lobby'; if (el.hidden) return el.replaceChildren();
  el.className = S.sides.length > 8 ? 'many' : '';
  const hot = c && c.stage !== 'revealed' ? c.side : S.final?.current?.side;
  el.replaceChildren(...S.sides.map((s) => h('div.pod', { class: [s.id === S.control && ['board', 'clue'].includes(S.phase) && 'ctl', s.id === hot && S.phase !== 'over' && 'hot', c?.attempted.includes(s.id) && 'out'].filter(Boolean).join(' ') }, sideIcon(S, s.id), h('div.nm', {}, s.name), h('div.sc', { class: s.score < 0 ? 'neg' : '' }, money(s.score)))));
}
function render(s) {
  S = s; clock.set(s); document.title = s.title;
  const scene = [s.phase, s.round, s.clue && `${s.clue.c}${s.clue.r}${s.clue.stage === 'wager'}`, s.phase === 'final' && [s.final.stage, s.final.current?.side]].join('|');
  const { fx, timer, volume, paused, ...rest } = s, key = JSON.stringify(rest);
  if (key !== bodyKey) {
    const fresh = scene !== sceneKey, wasRound = sceneKey.split('|')[1], cameFromClue = sceneKey.startsWith('clue') && wasRound === String(s.round);
    bodyKey = key; sceneKey = scene;
    $('#main').replaceChildren({ lobby, board: () => board(fresh && !cameFromClue), clue: () => clue(fresh ? 'enter' : ''), final: () => final(fresh ? 'enter' : ''), over }[s.phase]());
    podiums();
  }
  $('#paused').hidden = !s.paused;
  setVolume(s.volume);
  if (lastFx === null) lastFx = s.fx?.id ?? 0;
  if (s.fx && s.fx.id !== lastFx) { lastFx = s.fx.id; if (sound) play(s.fx.name); }
  tunes(); clips();
}
let lastPlay = { key: '', n: 0 };
function clips() {
  const c = S.clue, key = c?.snd ? `${S.round}-${c.c}-${c.r}` : '';
  if (key !== lastPlay.key) { lastPlay = { key, n: 0 }; loadClip(c?.snd ?? ''); }
  if (!key) return;
  if (c.plays > lastPlay.n && sound) playClip(c.snd); else if (c.stage === 'answering' && c.plays === lastPlay.n) stopClip();
  lastPlay.n = c.plays;
}
function tunes() {
  if (!sound || !S) return;
  const think = S.phase === 'final' && S.final.stage === 'think' && !S.paused;
  music(S.phase === 'lobby' ? 'lobby' : think ? 'think' : null, think ? (S.timer.duration - clock.left()) / 1000 : 0);
}
$('#begin').onclick = async () => { $('#begin').hidden = true; await initAudio(); sound = true; if (S) setVolume(S.volume); tunes(); keepAwake(); };
addEventListener('keydown', (e) => { if (e.key.toLowerCase() === 'f') document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen().catch(() => {}); });
snow(90);
connect({ hello: () => ({ t: 'tv' }), onState: render });
