import test from 'node:test';
import assert from 'node:assert/strict';
import { Game } from '../lib/game.js';
import { defaultClues } from '../lib/default-clues.js';

function setup(names = ['Ann', 'Bo', 'Cy'], mode = 'solo') {
  let t = 1e6;
  const game = new Game({ clues: defaultClues, now: () => t, rng: (() => { let s = 7; return () => (s = (s * 16807) % 2147483647) / 2147483647; })() });
  const h = (type, x = {}) => game.hostAction({ type, ...x });
  h('mode', { mode });
  const ps = names.map((name) => game.join({ name, avatar: { emoji: '🎄' } }));
  ps.forEach((p) => { p.connected = true; });
  const wait = (ms) => { t += ms; return game.tick(); };
  const find = (dd) => { for (let c = 0; c < 6; c++) for (let r = 4; r >= 0; r--) { const x = game.g.boards[game.g.round].cells[c][r]; if (!x.used && x.dd === dd) return { c, r }; } };
  const buzz = (p) => game.playerAction(p.id, { type: 'buzz' });
  const score = (p) => game.g.sides[p.sideId].score;
  return { game, h, ps, wait, find, buzz, score };
}

test('clue set is complete', () => {
  for (const r of defaultClues.rounds) { assert.equal(r.categories.length, 6); for (const c of r.categories) { assert.equal(c.clues.length, 5); assert.ok(c.clues.every((x) => x.q && x.a)); } }
});
test('boards get 1 and 2 daily doubles', () => {
  const { game, h } = setup(); h('start');
  assert.deepEqual(game.g.boards.map((b) => b.cells.flat().filter((x) => x.dd).length), [1, 2]);
});
test('early buzz locks out, rebound works, wrong loses points, winner gets control', () => {
  const { game, h, ps: [a, b], wait, find, buzz, score } = setup(); h('start');
  const pos = find(false); h('pick', pos); const val = (pos.r + 1) * 200;
  buzz(a); h('open');
  assert.equal(buzz(a), false);
  assert.equal(buzz(b), true);
  assert.equal(game.remaining(), 10000);
  h('judge', { ok: false }); assert.equal(score(b), -val);
  assert.equal(buzz(b), false);
  wait(600); assert.equal(buzz(a), true);
  h('judge', { ok: true }); assert.equal(score(a), val);
  assert.equal(game.g.control, a.id); assert.equal(game.g.clue.stage, 'revealed');
});
test('nobody buzzing for 5s reveals the answer; 10s answer expiry leaves it to the host', () => {
  const { game, h, ps: [a], wait, find, buzz } = setup(); h('start');
  h('pick', find(false)); h('open'); wait(4999); assert.equal(game.g.clue.stage, 'open'); wait(1); assert.equal(game.g.clue.stage, 'revealed');
  h('back'); h('pick', find(false)); h('open'); buzz(a); wait(10000);
  assert.equal(game.g.clue.stage, 'answering'); h('judge', { ok: true });
});
test('pause stops clock and buzzers', () => {
  const { game, h, ps: [a], wait, find, buzz } = setup(); h('start'); h('pick', find(false)); h('open'); wait(2000); h('pause');
  wait(60000); assert.equal(game.remaining(), 3000); assert.equal(buzz(a), false); h('resume'); assert.equal(buzz(a), true);
});
test('daily double: only that side bets, within limits', () => {
  const { game, h, ps, find, score } = setup(); h('start'); h('pick', find(true));
  const own = game.players[game.g.control], other = ps.find((p) => p !== own);
  assert.throws(() => game.playerAction(other.id, { type: 'wager', amount: 100 }));
  assert.throws(() => game.playerAction(own.id, { type: 'wager', amount: 1001 }));
  assert.throws(() => game.playerAction(own.id, { type: 'wager', amount: 4 }));
  assert.throws(() => h('ddShow'));
  game.playerAction(own.id, { type: 'wager', amount: 1000 });
  assert.equal(game.publicView().clue.q, null);
  h('ddShow'); h('ddClock'); h('judge', { ok: false }); assert.equal(score(own), -1000);
});
test('undo restores scores and keeps people who joined since', () => {
  const { game, h, ps: [a], find, buzz, score } = setup(); h('start'); h('pick', find(false)); h('open'); buzz(a); h('judge', { ok: false });
  const d = game.join({ name: 'Dee' }); h('undo');
  assert.equal(score(a), 0); assert.equal(score(d), 0); assert.equal(game.g.clue.stage, 'answering'); h('judge', { ok: true }); assert.ok(score(a) > 0);
});
test('final: broke players may bet 3000, judged lowest first, late text accepted briefly', () => {
  const { game, h, ps: [a, b, c], wait, score } = setup(); h('start'); h('nextRound'); h('nextRound');
  h('score', { side: a.id, value: 5000 }); h('score', { side: b.id, value: -400 });
  const act = (p, m) => game.playerAction(p.id, m);
  act(a, { type: 'wager', amount: 5000 }); act(b, { type: 'wager', amount: 3000 });
  assert.throws(() => act(b, { type: 'wager', amount: 3001 }));
  h('finalShow'); h('finalClock'); act(a, { type: 'answer', text: 'Jingle Bells' }); wait(30000);
  assert.equal(game.g.final.stage, 'judge'); act(b, { type: 'answer', text: 'late' }); assert.equal(game.g.final.answers[b.id], 'late');
  assert.deepEqual(game.g.final.order, [b.id, c.id, a.id]);
  for (const ok of [true, false, true]) { h('finalAnswer'); h('judge', { ok }); h('finalNext'); }
  assert.equal(game.g.phase, 'over'); assert.deepEqual([a, b, c].map(score), [10000, 2600, 0]);
});
test('14 players in teams: balanced, whole team locked after a miss', () => {
  const { game, h, ps, find, buzz } = setup(Array.from({ length: 14 }, (_, i) => 'P' + i), 'teams');
  assert.deepEqual(Object.keys(game.g.sides).map((s) => game.members(s).length), [4, 4, 3, 3]);
  h('start'); h('pick', find(false)); h('open'); buzz(ps[0]); h('judge', { ok: false });
  assert.equal(buzz(ps[4]), false); assert.equal(buzz(ps[1]), true);
});
test('secrets never reach players', () => {
  const { game, h, ps: [a], find } = setup(); h('start');
  assert.ok(!JSON.stringify(game.playerView(a.id)).includes('"dd":true'));
  const pos = find(false); h('pick', pos); const answer = game.g.clue.a;
  assert.equal(game.playerView(a.id).clue.a, null);
  const s = JSON.stringify(game.playerView(a.id)); assert.ok(!s.includes(a.token)); assert.ok(!s.includes(`"${answer}"`));
});
test('returning by name on a new phone keeps the score; removal frees the clue', () => {
  const { game, h, ps: [a], find, buzz, score } = setup(); h('start'); h('score', { side: a.id, value: 800 });
  assert.throws(() => game.join({ name: 'ann' })); a.connected = false; assert.equal(game.join({ name: 'ann' }).id, a.id); assert.equal(score(a), 800);
  h('pick', find(false)); h('open'); buzz(a); h('remove', { id: a.id }); assert.equal(game.g.clue.stage, 'reading');
});
test('survives a server restart', () => {
  const { game, h, ps: [a] } = setup(); h('start'); h('score', { side: a.id, value: 600 });
  const g2 = new Game({ clues: defaultClues, saved: JSON.parse(JSON.stringify(game)) });
  assert.equal(g2.g.sides[a.id].score, 600); assert.ok(g2.resume(a.id, a.token)); assert.equal(g2.resume('__proto__', undefined), null);
});
