import { h, $, money, avatar, sideById, sideMembers, sideIcon, Clock, connect, toast, keepAwake } from './common.js';

const saved = { get: () => { try { return localStorage.getItem('jj-pin'); } catch { return null; } }, set: (v) => { try { v ? localStorage.setItem('jj-pin', v) : localStorage.removeItem('jj-pin'); } catch { /* private mode */ } } };
let pin = decodeURIComponent(location.hash.slice(1)) || saved.get(), S = null, tab = 'game', bar = null;
const clock = new Clock();
if (location.hash) history.replaceState(null, '', location.pathname);

const net = connect({
  hello: () => (pin ? { t: 'host', pin } : null),
  onState: (s) => { if (!S) keepAwake(); saved.set(pin); S = s; clock.set(s); render(); },
  onMessage: (m) => { if (m.t === 'badpin') { pin = null; S = null; saved.set(null); login(m.msg); } if (m.t === 'err') toast(m.msg); },
});
const act = net.act;
// Taps right after a screen change were meant for the old button, so ignore them.
let changedAt = -1000, stageKey = '';
const btn = (label, cls, fn, props = {}) => h('button', { class: cls, onclick: () => { if (performance.now() - changedAt > 250) fn(); }, ...props }, label);

function login(msg) {
  const i = h('input', { inputMode: 'numeric', placeholder: '6-digit host PIN', 'aria-label': 'Host PIN' });
  $('#bar').replaceChildren(); $('#nav').replaceChildren();
  $('#main').replaceChildren(h('h2', {}, 'Host controls'), h('p', {}, msg || 'Enter the PIN shown in the window where the game is running.'), h('form', { style: { display: 'grid', gap: '12px' }, onsubmit: (e) => { e.preventDefault(); pin = i.value.trim(); net.send({ t: 'host', pin }); } }, i, h('button.gold', {}, 'Open controls')));
}
function ask(title, { value, note, ok = 'Save', danger, numeric } = {}, done) {
  const d = $('#dlg'), i = value === undefined ? null : h('input', { value, 'aria-label': title, inputMode: numeric ? 'text' : undefined });
  d.replaceChildren(h('form', { onsubmit: (e) => { e.preventDefault(); d.close(); done(i?.value); } }, h('h2', {}, title), note && h('p', {}, note), i, h('div.two', {}, h('button', { type: 'button', onclick: () => d.close() }, 'Cancel'), h('button', { class: danger ? 'bad' : 'gold' }, ok))));
  d.showModal(); i?.select();
}
const num = (v) => { const s = String(v).replace(/[$,\s]/g, '').replace('−', '-'); return /^-?\d+$/.test(s) ? Number(s) : null; };
const askBet = (sid, max, cur) => ask(`Bet for ${sideById(S, sid)?.name}`, { value: cur ?? '', numeric: true, note: `Up to ${money(max)}` }, (v) => act('wager', { side: sid, amount: num(v) }));
const timer = () => h('div.bar', {}, bar = h('i'));

function gameTab() {
  const c = S.clue, H = S.host, f = S.final; bar = null;
  if (S.phase === 'lobby') return [
    h('div.card', {}, h('h2', {}, `${S.players.length} joined`), h('p.dim', {}, `Players go to ${S.joinUrl}`), btn('Start the game', 'gold huge', () => act('start'), { disabled: !S.players.length })),
    h('div.card', {}, h('h2', {}, 'How to play'), h('div.two', {}, btn('Teams', S.mode === 'teams' ? 'good' : '', () => act('mode', { mode: 'teams' })), btn('Solo', S.mode === 'solo' ? 'good' : '', () => act('mode', { mode: 'solo' }))),
      S.mode === 'teams' && [h('div.row', {}, h('span.grow', {}, `${S.teamCount} teams`), btn('−', '', () => act('mode', { mode: 'teams', count: S.teamCount - 1 }), { 'aria-label': 'Fewer teams', disabled: S.teamCount <= 2 }), btn('+', '', () => act('mode', { mode: 'teams', count: S.teamCount + 1 }), { 'aria-label': 'More teams', disabled: S.teamCount >= 7 })), btn('Shuffle teams', '', () => act('shuffle'))])];
  if (S.phase === 'board') {
    const left = S.board.used.flat().filter((x) => !x).length, next = S.round === 0 ? 'Go to the second board' : 'Go to Final Jeopardy';
    return [h('p', {}, left ? [h('b', { style: { color: 'var(--gold)' } }, sideById(S, S.control)?.name), ' picks. Tap their clue.'] : 'Board finished!'),
      !left && btn(next, 'gold huge', () => act('nextRound')),
      h('div.grid', {}, S.board.categories.map((x) => h('div.cat', {}, x)), S.board.values.map((v, r) => S.board.categories.map((x, ci) => btn(v, H.cells[ci][r].dd && !S.board.used[ci][r] ? 'dd' : '', () => act('pick', { c: ci, r }), { disabled: S.board.used[ci][r], 'aria-label': `${x} for ${v}` })))),
      h('p.dim', {}, '★ marks a Daily Double. Keep your screen to yourself.'),
      !!left && btn(`${next} now`, '', () => ask(next + '?', { note: `${left} clues are still on the board.`, ok: 'Go' }, () => act('nextRound')))];
  }
  if (S.phase === 'clue') {
    const card = h('div.card', {}, h('p.dim', {}, `${c.category} · ${c.dd ? 'Daily Double' + (H.clue.wager !== null ? ' · bet ' + money(H.clue.wager) : '') : money(c.value)}`), h('p.q', {}, H.clue.q), c.img && h('img', { src: c.img, alt: '' }), h('div.key', {}, h('small', {}, 'Answer'), H.clue.a, H.clue.aimg && h('img', { src: H.clue.aimg, alt: '' })), c.snd && btn(c.plays ? 'Play sound again' : 'Play sound', 'good', () => act('playSound')));
    const name = sideById(S, c.side)?.name, who = S.players.find((p) => p.id === c.player)?.name;
    const pause = S.paused ? btn('Resume', 'good', () => act('resume')) : btn('Pause', '', () => act('pause'), { disabled: !S.timer || S.timer.expired });
    const reveal = btn('Show answer', '', () => act('reveal'));
    if (c.stage === 'wager') return [h('h2', {}, `Daily Double: ${name}`), h('p', {}, H.clue.wager === null ? 'Waiting for their bet.' : `They bet ${money(H.clue.wager)}.`), btn('Show the clue', 'gold huge', () => act('ddShow'), { disabled: H.clue.wager === null }), btn('Enter the bet for them', '', () => askBet(c.side, H.clue.max, H.clue.wager)), btn('Cancel and go back', '', () => act('back')), card];
    if (c.stage === 'reading') return [card, c.dd ? btn('Start their 10 seconds', 'gold huge', () => act('ddClock')) : btn('Open the buzzers', 'gold huge', () => act('open')), h('p.dim', {}, c.dd ? `${name} answers alone.` : 'Read the clue out loud first.'), h('div.two', {}, reveal, btn('Back to board', '', () => act('back')))];
    if (c.stage === 'open') return [card, timer(), h('h2', { style: { 'text-align': 'center' } }, S.paused ? 'Paused' : 'Buzzers are open'), h('div.two', {}, pause, btn('Lock buzzers', '', () => act('lock'))), reveal];
    if (c.stage === 'answering') return [h('div.row', {}, sideIcon(S, c.side), h('h2.grow', {}, S.mode === 'teams' && who ? `${name}: ${who}` : name)), timer(), S.timer?.expired && h('p.late', {}, 'Time\'s up. Your call.'), h('div.two', {}, btn('Wrong', 'bad huge', () => act('judge', { ok: false })), btn('Right', 'good huge', () => act('judge', { ok: true }))), card, h('div.two', {}, pause, reveal)];
    return [card, btn('Back to board', 'gold huge', () => act('back')), c.last && h('p.dim', {}, `${sideById(S, c.last.side)?.name ?? ''} ${c.last.ok ? 'got it' : 'missed it'}.`)];
  }
  if (S.phase === 'final') {
    const card = h('div.card', {}, h('p.dim', {}, `Final Jeopardy · ${f.category}`), h('p.q', {}, H.final.q), h('div.key', {}, h('small', {}, 'Answer'), H.final.a));
    const list = h('div.card', {}, h('h2', {}, 'Bets'), S.sides.map((s) => h('div.row', {}, h('span.grow', {}, s.name), h('span', {}, H.final.wagers[s.id] === undefined ? '—' : money(H.final.wagers[s.id])), f.stage === 'wager' && btn('Edit', '', () => askBet(s.id, H.final.max[s.id], H.final.wagers[s.id])))));
    if (f.stage === 'wager') { const miss = S.sides.length - f.bets.length, go = () => act('finalShow'); return [btn('Show the Final clue', 'gold huge', () => (miss ? ask('Show the clue now?', { note: `${miss} still haven't bet. They'll bet $0.`, ok: 'Show it' }, go) : go())), list, card]; }
    if (f.stage === 'clue') return [card, btn('Start 30 seconds', 'gold huge', () => act('finalClock')), h('p.dim', {}, 'Read the clue out loud first.')];
    if (f.stage === 'think') return [timer(), card, h('div.two', {}, S.paused ? btn('Resume', 'good', () => act('resume')) : btn('Pause', '', () => act('pause')), btn('End early', '', () => act('finalLock')))];
    const cur = f.current, name = sideById(S, cur.side)?.name;
    return [h('h2', {}, name), h('div.card', {}, h('p.dim', {}, `Their answer · bet ${money(H.final.wagers[cur.side] ?? 0)}`), h('p.q', {}, H.final.answers[cur.side] || '(no answer)')),
      !cur.shown ? btn('Show it on the TV', 'gold huge', () => act('finalAnswer')) : !cur.result ? h('div.two', {}, btn('Wrong', 'bad huge', () => act('judge', { ok: false })), btn('Right', 'good huge', () => act('judge', { ok: true }))) : btn('Next', 'gold huge', () => act('finalNext')), card];
  }
  return [h('h2', {}, 'Game over'), h('div.card', {}, [...S.sides].sort((a, b) => b.score - a.score).map((s) => h('div.row', {}, h('span.grow', {}, s.name), h('span.score', {}, money(s.score))))), btn('Back to the lobby', 'gold huge', () => act('newGame'))];
}
function peopleTab() {
  const sides = S.sides.map((s) => h('div.card', {}, h('div.row', {}, sideIcon(S, s.id), h('span.grow', {}, s.name), S.phase !== 'lobby' && h('span.score', {}, money(s.score))),
    S.phase !== 'lobby' && h('div.row', { style: { 'flex-wrap': 'wrap' } }, [-200, 200].map((d) => btn(d < 0 ? '−200' : '+200', '', () => act('score', { side: s.id, value: s.score + d }))), btn('Set score', '', () => ask(`Score for ${s.name}`, { value: s.score, numeric: true }, (v) => act('score', { side: s.id, value: num(v) ?? 'x' }))), ['board', 'clue'].includes(S.phase) && btn(S.control === s.id ? 'Picking' : 'Give the pick', S.control === s.id ? 'good' : '', () => act('control', { side: s.id }), { disabled: S.control === s.id })),
    S.mode === 'teams' && btn('Rename team', '', () => ask('Team name', { value: s.name }, (name) => act('renameTeam', { side: s.id, name }))),
    sideMembers(S, s.id).map((p) => h('div.row', {}, S.mode === 'teams' && avatar(p), h('span.grow', { class: p.connected ? '' : 'off-line' }, p.name + (p.connected ? '' : ' (away)')), btn('Edit', '', () => person(p))))));
  return sides.length ? sides : [h('p', {}, 'Nobody has joined yet.')];
}
function person(p) {
  const d = $('#dlg'), close = (fn) => () => { d.close(); fn(); };
  d.replaceChildren(h('div', { style: { display: 'grid', gap: '10px' } }, h('h2', {}, p.name), h('button', { onclick: close(() => ask('Player name', { value: p.name }, (name) => act('renamePlayer', { id: p.id, name }))) }, 'Rename'),
    S.mode === 'teams' && S.sides.filter((s) => s.id !== p.sideId).map((s) => h('button', { onclick: close(() => act('move', { id: p.id, side: s.id })) }, `Move to ${s.name}`)),
    h('button.bad', { onclick: close(() => ask(`Remove ${p.name}?`, { note: S.mode === 'solo' ? 'Their score goes too. This can\'t be undone.' : 'They can join again with the same link.', ok: 'Remove', danger: true }, () => act('remove', { id: p.id }))) }, 'Remove from game'), h('button', { onclick: () => d.close() }, 'Close')));
  d.showModal();
}
// ---------- contingency board editor ----------
let fixing = false, fixRound = 0, fixPicks = new Set();
const VALUES = [[200, 400, 600, 800, 1000], [400, 800, 1200, 1600, 2000]];
function fixTab() {
  const boards = S.host.boards; fixRound = Math.min(fixRound, boards.length - 1);
  const b = boards[fixRound], box = (k) => { const [c, r] = k.split('-'); return b.cells[c][r]; };
  for (const k of fixPicks) if (!box(k).used) fixPicks.delete(k);
  const change = {}; for (const k of fixPicks) for (const l of box(k).log) change[l.side] = (change[l.side] ?? 0) - l.delta;
  const moved = S.sides.filter((s) => change[s.id]), n = fixPicks.size, some = b.cells.flat().some((x) => x.used);
  const swap = (i) => { fixRound = i; fixPicks.clear(); render(); };
  return [h('div.row', {}, h('h2.grow', {}, 'Contingency board editor'), h('button', { onclick: () => { fixing = false; render(); } }, 'Close')),
    h('p.dim', {}, some ? 'Tap the boxes to undo. They go back on the board and every point they gave or took is reversed.' : 'No boxes have been played on this board yet.'),
    boards.length > 1 && h('div.two', {}, [0, 1].map((i) => h('button', { class: fixRound === i ? 'good' : '', onclick: () => swap(i) }, `Board ${i + 1}`))),
    h('div.grid.fix', {}, b.categories.map((x) => h('div.cat', {}, x)), VALUES[fixRound].map((v, r) => b.categories.map((x, c) => { const k = `${c}-${r}`, on = fixPicks.has(k); return h('button', { class: on ? 'on' : '', disabled: !b.cells[c][r].used, 'aria-pressed': String(on), 'aria-label': `${x} for ${v}`, onclick: () => { on ? fixPicks.delete(k) : fixPicks.add(k); render(); } }, v); }))),
    n > 0 && h('div.card', {}, h('h2', {}, 'Score changes'), moved.length ? moved.map((s) => h('div.row', {}, h('span.grow', {}, s.name), h('span', {}, `${money(s.score)} → `, h('b', {}, money(s.score + change[s.id]))))) : h('p', {}, 'None. Nobody won or lost points on these.')),
    n > 0 && fixRound < S.round && h('p.dim', {}, 'The game has moved on from this board, so this only fixes the scores.'),
    h('button.gold', { class: 'huge stick', disabled: !n, onclick: () => { const boxes = [...fixPicks].map((k) => { const [c, r] = k.split('-').map(Number); return { c, r }; }); fixPicks.clear(); act('undoBoxes', { round: fixRound, boxes }); } }, n ? `Undo ${n} ${n === 1 ? 'box' : 'boxes'}` : 'Undo boxes')];
}
function moreTab() {
  if (fixing && S.host.boards) return fixTab();
  fixing = false;
  return [S.host.boards && h('div.card', {}, h('h2', {}, 'Contingency board editor'), h('p.dim', {}, 'Put played boxes back and reverse their points.'), h('button', { onclick: () => { fixing = true; fixRound = S.round; fixPicks.clear(); render(); scrollTo(0, 0); } }, 'Open board editor')),
    h('div.card', {}, h('h2', {}, 'TV volume'), h('input', { type: 'range', min: 0, max: 1, step: .05, value: S.volume, 'aria-label': 'TV volume', onchange: (e) => act('volume', { value: Number(e.target.value) }) })),
    h('div.card', {}, h('h2', {}, 'Invite'), h('p', {}, S.joinUrl), h('img', { src: '/qr.svg?' + encodeURIComponent(S.joinUrl), alt: 'QR code to join', style: { width: '200px' } })),
    h('div.card', {}, h('h2', {}, 'Clues'), h('p.dim', {}, 'Changes apply to the next game you start.'), h('a', { href: '/editor#' + pin }, 'Open the clue editor')),
    S.phase !== 'lobby' && h('div.card', {}, h('h2', {}, 'Start over'), btn('End this game', 'bad', () => ask('End this game?', { note: 'Everyone goes back to the lobby and scores reset. Undo can bring it back.', ok: 'End game', danger: true }, () => { act('newGame'); tab = 'game'; })))];
}
function render() {
  const label = { lobby: 'Lobby', board: S.round ? 'Board 2' : 'Board 1', clue: S.paused ? 'Paused' : 'Clue', final: 'Final', over: 'Results' }[S.phase];
  const k = [tab, S.phase, S.clue?.stage, S.clue?.side, S.final?.stage, S.final?.current?.shown, S.final?.current?.result].join(); if (k !== stageKey) { if (stageKey) changedAt = performance.now(); if (!stageKey.startsWith(tab + ',' + S.phase)) scrollTo(0, 0); stageKey = k; }
  $('#bar').replaceChildren(h('span.lbl', {}, label), h('button', { disabled: !S.undoLabel, onclick: () => act('undo') }, S.undoLabel ? `Undo: ${S.undoLabel}` : 'Undo'));
  bar = null; $('#main').replaceChildren(...{ game: gameTab, people: peopleTab, more: moreTab }[tab]().flat().filter(Boolean));
  $('#nav').replaceChildren(...[['game', 'Game'], ['people', S.mode === 'teams' ? 'Teams' : 'Players'], ['more', 'More']].map(([id, l]) => h('button', { class: tab === id ? 'on' : '', onclick: () => { tab = id; render(); } }, l)));
}
(function frame() { requestAnimationFrame(frame); if (bar) bar.style.transform = `scaleX(${clock.frac()})`; })();
if (!pin) login();
