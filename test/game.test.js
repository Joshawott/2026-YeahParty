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
test('board editor: reopens chosen boxes, reverses only their points, and can itself be undone', () => {
  const { game, h, ps: [a, b], wait, find, buzz, score } = setup(); h('start');
  const first = game.g.control, p1 = find(false); h('pick', p1); h('open'); buzz(a); h('judge', { ok: false }); buzz(b); h('judge', { ok: true }); h('back');
  const p2 = find(false); h('pick', p2); h('open'); buzz(a); h('judge', { ok: true }); h('back');
  h('score', { side: b.id, value: score(b) + 50 });
  const v1 = (p1.r + 1) * 200, v2 = (p2.r + 1) * 200, cells = game.g.boards[0].cells;
  assert.deepEqual([score(a), score(b), game.g.control], [v2 - v1, v1 + 50, a.id]);
  h('undoBoxes', { round: 0, boxes: [p1] });
  assert.deepEqual([score(a), score(b), game.g.control], [v2, 50, a.id]);
  assert.equal(cells[p1.c][p1.r].used, false); assert.equal(cells[p2.c][p2.r].used, true);
  h('undo'); assert.deepEqual([score(a), score(b)], [v2 - v1, v1 + 50]);
  h('undoBoxes', { round: 0, boxes: [p1, p2] });
  assert.deepEqual([score(a), score(b), game.g.control], [0, 50, first]);
  assert.throws(() => h('undoBoxes', { round: 0, boxes: [p1] })); assert.throws(() => h('undoBoxes', { round: 1, boxes: [p1] }));
  h('pick', p1); wait(600); h('open'); buzz(a); h('judge', { ok: true }); assert.equal(score(a), v1);
});
test('board editor: daily double bets, the clue being played, and an earlier board', () => {
  const { game, h, find, score } = setup(); h('start');
  const dd = find(true), own = game.players[game.g.control]; h('pick', dd); h('wager', { side: own.id, amount: 700 }); h('ddShow'); h('ddClock'); h('judge', { ok: false }); assert.equal(score(own), -700);
  h('undoBoxes', { round: 0, boxes: [dd] }); assert.equal(score(own), 0); assert.equal(game.g.phase, 'board'); assert.ok(game.g.boards[0].cells[dd.c][dd.r].dd);
  h('pick', dd); h('wager', { side: own.id, amount: 300 }); h('ddShow'); h('ddClock'); h('judge', { ok: true }); h('nextRound');
  const ctl = game.g.control; h('undoBoxes', { round: 0, boxes: [dd] }); assert.equal(score(own), 0); assert.equal(game.g.control, ctl); assert.equal(game.g.round, 1);
});
test('sound clues and answer pictures: host controls the sound, the picture stays hidden until reveal', () => {
  const { game, h, find } = setup(); h('start'); const p = find(false);
  Object.assign(game.g.boards[0].cells[p.c][p.r], { snd: '/uploads/x.mp3', aimg: '/uploads/a.png' });
  h('pick', p); assert.equal(game.publicView().clue.aimg, ''); assert.equal(game.publicView().clue.plays, 0);
  h('playSound'); h('open'); h('playSound'); assert.equal(game.publicView().clue.plays, 2);
  h('reveal'); assert.equal(game.publicView().clue.aimg, '/uploads/a.png');
  h('back'); h('pick', find(false)); assert.throws(() => h('playSound'));
});
