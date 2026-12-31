// The rules engine. No network or timers in here: the server feeds it actions
// and calls tick(), so the whole game can be tested with a fake clock.
import { randomBytes } from 'node:crypto';

export const RULES = {
  buzzMs: 5000, answerMs: 10000, finalMs: 30000,
  earlyLockMs: 500, finalGraceMs: 1500,
  minDailyDouble: 5, finalFloor: 3000,
  values: [[200, 400, 600, 800, 1000], [400, 800, 1200, 1600, 2000]],
  dailyDoubles: [1, 2], maxPlayers: 40,
};
const TEAMS = [
  ['Reindeer', '🦌'], ['Snowmen', '⛄'], ['Elves', '🧝'], ['Gingerbread', '🍪'],
  ['Penguins', '🐧'], ['Polar Bears', '🐻‍❄️'], ['Candy Canes', '🍭'],
];
const clone = (x) => JSON.parse(JSON.stringify(x));
const id = (n = 6) => randomBytes(n).toString('hex');
const cleanText = (s, n) => String(s ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, n);
const money = (n) => (n < 0 ? '-$' : '$') + Math.abs(n).toLocaleString('en-US');

export class GameError extends Error {}
const fail = (m) => { throw new GameError(m); };

export class Game {
  constructor({ clues, now = Date.now, rng = Math.random, saved } = {}) {
    Object.assign(this, { clues, now, rng });
    this.players = saved?.players ?? {};
    this.g = saved?.g ?? this.freshState('teams', 4);
    this.undo = saved?.undo ?? [];
    for (const g of [this.g, ...this.undo.map((u) => u.g)]) for (const x of g.boards?.flatMap((b) => b.cells.flat()) ?? []) { x.log ??= []; x.n ??= 0; } // games saved before the board editor existed
    this.fxId = saved?.fxId ?? 0;
    this.fx = null;
    this.settings = saved?.settings ?? { volume: 0.7 };
    for (const p of Object.values(this.players)) p.connected = false;
    if (saved && this.g.timer && !this.g.timer.expired) this.holdTimer(); // a restart must not eat the clock
  }
  toJSON() { return { players: this.players, g: this.freezeState(), undo: this.undo.slice(-10), fxId: this.fxId, settings: this.settings }; }

  freshState(mode, teamCount) {
    const g = { phase: 'lobby', mode, teamCount, sides: {}, round: 0, boards: null, title: this.clues.title, control: null, clue: null, final: null, timer: null, paused: false };
    if (mode === 'teams') TEAMS.slice(0, teamCount).forEach(([name, emoji], i) => { g.sides['t' + i] = { id: 't' + i, name, emoji, score: 0 }; });
    return g;
  }

  // ---------- helpers ----------
  sound(name) { this.fx = { id: ++this.fxId, name }; }
  members(sideId) { return Object.values(this.players).filter((p) => p.sideId === sideId); }
  active() { return Object.values(this.g.sides).filter((s) => this.members(s.id).length); }
  sideName(sideId) { return this.g.mode === 'solo' ? this.players[sideId]?.name ?? '?' : this.g.sides[sideId]?.name ?? '?'; }
  side(sideId) { return (Object.hasOwn(this.g.sides, sideId) && this.g.sides[sideId]) || fail('That player or team is gone.'); }
  player(pid) { return (Object.hasOwn(this.players, pid) && this.players[pid]) || fail('That player is gone.'); }
  smallestTeam(except) {
    const pool = this.g.phase === 'lobby' || !this.active().length ? Object.values(this.g.sides) : this.active();
    return pool.map((s) => [this.members(s.id).filter((p) => p.id !== except).length, s.id]).sort((a, b) => a[0] - b[0])[0][1];
  }
  syncSides() {
    const { g } = this;
    for (const p of Object.values(this.players)) {
      if (g.mode === 'solo') { p.sideId = p.id; g.sides[p.id] ??= { id: p.id, score: 0 }; }
      else if (!g.sides[p.sideId]) { p.sideId = null; p.sideId = this.smallestTeam(); }
    }
    if (g.mode === 'solo') for (const sid of Object.keys(g.sides)) if (!this.players[sid]) delete g.sides[sid];
    this.dropDeadRefs();
  }
  // Someone or some team left: make sure the game isn't waiting on them.
  dropDeadRefs() {
    const { g } = this;
    if (g.phase === 'lobby') return;
    const live = new Set(this.active().map((s) => s.id));
    if (!live.size) return;
    if (!live.has(g.control)) g.control = [...live][0];
    if (g.clue?.side && !live.has(g.clue.side) && g.clue.stage !== 'revealed') {
      if (g.clue.dd) { g.clue.side = g.control; g.clue.wager = null; g.clue.stage = 'wager'; g.timer = null; }
      else { g.clue.side = null; g.clue.player = null; g.clue.stage = 'reading'; g.timer = null; }
    }
    if (g.final?.stage === 'judge') {
      const before = g.final.order[g.final.idx];
      g.final.order = g.final.order.filter((s) => live.has(s));
      const at = g.final.order.indexOf(before);
      if (at >= 0) g.final.idx = at; else { g.final.shown = false; g.final.result = null; if (g.final.idx >= g.final.order.length) this.finish(); }
    }
  }
  startTimer(ms) { this.g.timer = { duration: ms, endsAt: this.now() + ms, remaining: ms, expired: false }; this.g.paused = false; }
  remaining() { const t = this.g.timer; return !t ? 0 : t.expired ? 0 : this.g.paused ? t.remaining : Math.max(0, t.endsAt - this.now()); }
  holdTimer() { const t = this.g.timer; if (t) { t.remaining = Math.max(0, t.endsAt - this.now()); } this.g.paused = true; }
  freezeState() { const g = clone(this.g); if (g.timer && !g.timer.expired) g.timer.remaining = this.remaining(); return g; }
  remember(label) { this.undo.push({ label, g: this.freezeState() }); if (this.undo.length > 40) this.undo.shift(); }

  // ---------- players ----------
  join({ name, avatar }) {
    name = cleanText(name, 14) || fail('Enter a name first.');
    const same = Object.values(this.players).find((p) => p.name.toLowerCase() === name.toLowerCase());
    if (same?.connected) fail('Someone is already using that name.');
    if (same) { same.token = id(16); return same; } // new phone, same person
    if (Object.keys(this.players).length >= RULES.maxPlayers) fail('The game is full.');
    const p = { id: id(), token: id(16), name, avatar: this.cleanAvatar(avatar), avatarV: 1, connected: false, sideId: null, lockedUntil: 0 };
    this.players[p.id] = p;
    if (this.g.mode === 'teams') p.sideId = this.smallestTeam(p.id);
    this.syncSides();
    return p;
  }
  resume(pid, token) { const p = Object.hasOwn(this.players, pid) ? this.players[pid] : null; return p && p.token === token ? p : null; }
  cleanAvatar(a) {
    if (a?.type === 'draw' && typeof a.data === 'string' && a.data.length < 90000 && /^data:image\/png;base64,[A-Za-z0-9+/=]+$/.test(a.data)) return { type: 'draw', data: a.data };
    return { type: 'emoji', emoji: cleanText(a?.emoji, 12) || '🎅' };
  }
  playerAction(pid, m) {
    const { g } = this, p = this.player(pid);
    switch (m.type) {
      case 'buzz': return this.buzz(p);
      case 'avatar': p.avatar = this.cleanAvatar(m.avatar); p.avatarV++; return true;
      case 'team':
        if (g.phase !== 'lobby' || g.mode !== 'teams') fail('Ask the host to move you now that the game has started.');
        this.side(m.side); p.sideId = m.side; return true;
      case 'wager': return this.wager(p.sideId, m.amount);
      case 'answer': {
        const f = g.final;
        const late = f?.stage === 'judge' && f.idx === 0 && !f.shown && this.now() - f.lockedAt < RULES.finalGraceMs;
        if (f?.stage !== 'think' && !late) return false;
        f.answers[p.sideId] = cleanText(m.text, 80);
        return true;
      }
      default: fail('Unknown action.');
    }
  }
  buzz(p) {
    const { g } = this, c = g.clue, now = this.now();
    if (g.phase !== 'clue' || c.dd || g.paused || c.attempted.includes(p.sideId)) return false;
    if (c.stage === 'reading') { p.lockedUntil = now + RULES.earlyLockMs; return true; }
    if (c.stage !== 'open' || now < p.lockedUntil) return false;
    Object.assign(c, { stage: 'answering', side: p.sideId, player: p.id });
    this.startTimer(RULES.answerMs);
    this.sound('buzz');
    return true;
  }
  maxWager(sideId) {
    const { g } = this, score = g.sides[sideId]?.score ?? 0;
    return Math.max(score, g.phase === 'final' ? RULES.finalFloor : RULES.values[g.round][4]);
  }
  wager(sideId, raw) {
    const { g } = this, amount = Number(raw), min = g.phase === 'final' ? 0 : RULES.minDailyDouble, max = this.maxWager(sideId);
    const dd = g.phase === 'clue' && g.clue.stage === 'wager' && g.clue.side === sideId;
    const fin = g.phase === 'final' && g.final.stage === 'wager';
    if (!dd && !fin) fail('Betting is closed.');
    if (raw === '' || raw === null || !Number.isInteger(amount) || amount < min || amount > max) fail(`Bet a whole number from ${money(min)} to ${money(max)}.`);
    if (dd) g.clue.wager = amount; else g.final.wagers[sideId] = amount;
    return true;
  }

  // ---------- clock ----------
  tick() {
    const { g } = this, t = g.timer;
    if (!t || t.expired || g.paused || this.now() < t.endsAt) return false;
    t.expired = true;
    if (g.phase === 'clue' && g.clue.stage === 'open') { this.revealAnswer(); this.sound('timeout'); }
    else if (g.phase === 'final' && g.final.stage === 'think') this.lockFinal();
    else this.sound('timeout'); // the host still decides whether the answer made it
    return true;
  }
  revealAnswer() { this.g.clue.stage = 'revealed'; this.g.timer = null; this.g.paused = false; }
  toBoard() { const { g } = this; g.phase = 'board'; g.clue = null; g.timer = null; g.paused = false; }
  lockFinal() {
    const { g } = this, f = g.final;
    g.timer = null; g.paused = false;
    f.order = this.active().sort((a, b) => a.score - b.score).map((s) => s.id);
    Object.assign(f, { stage: 'judge', idx: 0, shown: false, result: null, lockedAt: this.now() });
  }
  // Every box remembers the points it moved and who was picking, so it can be undone much later.
  undoBoxes(round, picks) {
    const { g } = this, cells = g.boards[round].cells, c = g.clue;
    const last = cells.flat().filter((x) => x.used).sort((a, b) => b.n - a.n);
    let pick = null;
    if (round === g.round && last[0]?.ctlAfter === g.control) for (const x of last) { if (!picks.has(x)) break; pick = x.ctlBefore; }
    if (c && round === g.round && picks.has(cells[c.c][c.r])) this.toBoard();
    for (const x of picks) {
      for (const { side, delta } of x.log) if (g.sides[side]) g.sides[side].score -= delta;
      Object.assign(x, { used: false, log: [], n: 0 });
    }
    if (pick && this.active().some((s) => s.id === pick)) g.control = pick;
  }
  finish() { const { g } = this; g.phase = 'over'; g.timer = null; this.sound('win'); }

  buildBoards() {
    return this.clues.rounds.map((r, ri) => {
      const cells = r.categories.map((c) => c.clues.map((q) => ({ ...q, used: false, dd: false, log: [], n: 0 })));
      // Like the show, Daily Doubles favor the bottom rows and never share a category.
      const weights = [0, 1, 3, 4, 3], taken = new Set();
      while (taken.size < RULES.dailyDoubles[ri]) {
        const c = Math.floor(this.rng() * 6);
        if (taken.has(c)) continue;
        taken.add(c);
        let roll = this.rng() * 11, row = 0;
        while (row < 4 && (roll -= weights[row]) >= 0) row++;
        cells[c][row].dd = true;
      }
      return { categories: r.categories.map((c) => c.name), cells };
    });
  }

  // ---------- host ----------
  hostAction(m) {
    const { g } = this, c = g.clue, f = g.final;
    const need = (ok, msg = 'That button no longer applies.') => ok || fail(msg);
    const inClue = (...stages) => need(g.phase === 'clue' && stages.includes(c.stage));
    const inFinal = (...stages) => need(g.phase === 'final' && stages.includes(f.stage));
    switch (m.type) {
      case 'mode': {
        need(g.phase === 'lobby');
        const mode = m.mode === 'solo' ? 'solo' : 'teams';
        const count = Math.min(TEAMS.length, Math.max(2, Math.trunc(Number(m.count)) || g.teamCount));
        const reset = mode !== g.mode;
        this.g = this.freshState(mode, count);
        if (reset) for (const p of Object.values(this.players)) p.sideId = null;
        this.undo = []; this.syncSides(); return;
      }
      case 'shuffle': {
        need(g.phase === 'lobby' && g.mode === 'teams');
        const ps = Object.values(this.players), ids = Object.keys(g.sides);
        for (let i = ps.length - 1; i > 0; i--) { const j = Math.floor(this.rng() * (i + 1)); [ps[i], ps[j]] = [ps[j], ps[i]]; }
        ps.forEach((p, i) => { p.sideId = ids[i % ids.length]; }); return;
      }
      case 'start': {
        need(g.phase === 'lobby');
        const sides = this.active();
        need(sides.length, 'Wait for at least one player to join.');
        this.remember('Start game');
        Object.assign(g, { phase: 'board', round: 0, boards: this.buildBoards(), title: this.clues.title, finalClue: clone(this.clues.final), control: sides[Math.floor(this.rng() * sides.length)].id });
        this.sound('board'); return;
      }
      case 'pick': {
        need(g.phase === 'board');
        const cell = g.boards[g.round].cells[m.c]?.[m.r];
        need(cell && !cell.used, 'That clue is already gone.');
        this.remember('Pick clue');
        Object.assign(cell, { used: true, log: [], n: Math.max(...g.boards[g.round].cells.flat().map((x) => x.n)) + 1, ctlBefore: g.control, ctlAfter: g.control });
        g.clue = { c: m.c, r: m.r, value: RULES.values[g.round][m.r], category: g.boards[g.round].categories[m.c], q: cell.q, a: cell.a, img: cell.img, aimg: cell.aimg || '', snd: cell.snd || '', plays: 0, dd: cell.dd, stage: cell.dd ? 'wager' : 'reading', side: cell.dd ? g.control : null, player: null, wager: null, attempted: [], last: null };
        g.phase = 'clue'; g.timer = null; g.paused = false;
        this.sound(cell.dd ? 'daily' : 'pick'); return;
      }
      case 'open': inClue('reading'); need(!c.dd); this.remember('Open buzzers'); c.stage = 'open'; this.startTimer(RULES.buzzMs); return;
      case 'lock': inClue('open'); this.remember('Lock buzzers'); c.stage = 'reading'; g.timer = null; g.paused = false; return;
      case 'ddShow': inClue('wager'); need(c.wager !== null, 'Enter the bet first.'); this.remember('Show Daily Double'); c.stage = 'reading'; this.sound('pick'); return;
      case 'ddClock': inClue('reading'); need(c.dd); this.remember('Start clock'); c.stage = 'answering'; this.startTimer(RULES.answerMs); return;
      case 'wager': this.side(m.side); this.wager(m.side, m.amount); return;
      case 'judge': {
        if (g.phase === 'final') {
          inFinal('judge'); need(f.shown && !f.result);
          const sid = f.order[f.idx], amt = f.wagers[sid] ?? 0;
          this.remember(`${m.ok ? 'Right' : 'Wrong'}: ${this.sideName(sid)}`);
          g.sides[sid].score += m.ok ? amt : -amt; f.result = m.ok ? 'right' : 'wrong'; this.sound(f.result); return;
        }
        inClue('answering');
        this.remember(`${m.ok ? 'Right' : 'Wrong'}: ${this.sideName(c.side)}`);
        const amt = c.dd ? c.wager : c.value, sid = c.side;
        g.sides[sid].score += m.ok ? amt : -amt;
        c.last = { side: sid, ok: !!m.ok, amount: amt };
        const box = g.boards[g.round].cells[c.c][c.r];
        box.log.push({ side: sid, delta: m.ok ? amt : -amt });
        if (m.ok) box.ctlAfter = sid;
        this.sound(m.ok ? 'right' : 'wrong');
        if (m.ok) { g.control = sid; return this.revealAnswer(); }
        c.attempted.push(sid);
        if (c.dd || this.active().every((s) => c.attempted.includes(s.id))) return this.revealAnswer();
        Object.assign(c, { stage: 'open', side: null, player: null }); this.startTimer(RULES.buzzMs); return;
      }
      case 'playSound': inClue('reading', 'open', 'answering', 'revealed'); need(c.snd, 'This clue has no sound.'); c.plays++; return;
      case 'reveal': inClue('reading', 'open', 'answering'); this.remember('Reveal answer'); this.revealAnswer(); return;
      case 'back': need(g.phase === 'clue'); this.remember('Back to board'); this.toBoard(); return;
      case 'pause': need(g.timer && !g.timer.expired && !g.paused); this.holdTimer(); return;
      case 'resume': need(g.paused); g.paused = false; if (g.timer) g.timer.endsAt = this.now() + g.timer.remaining; return;
      case 'nextRound':
        need(g.phase === 'board' || g.phase === 'clue');
        this.remember(g.round === 0 ? 'Go to second board' : 'Go to Final');
        this.toBoard();
        if (g.round === 0) { g.round = 1; g.control = this.active().sort((a, b) => a.score - b.score)[0]?.id ?? g.control; this.sound('board'); }
        else { g.phase = 'final'; g.final = { stage: 'wager', ...g.finalClue, wagers: {}, answers: {}, order: [], idx: 0, shown: false, result: null }; this.sound('daily'); }
        return;
      case 'finalShow': inFinal('wager'); this.remember('Show Final clue'); f.stage = 'clue'; this.sound('pick'); return;
      case 'finalClock': inFinal('clue'); this.remember('Start Final clock'); f.stage = 'think'; this.startTimer(RULES.finalMs); return;
      case 'finalLock': inFinal('think'); this.remember('End Final early'); this.lockFinal(); return;
      case 'finalAnswer': inFinal('judge'); need(!f.shown); this.remember('Show Final answer'); f.shown = true; this.sound('pick'); return;
      case 'finalNext':
        inFinal('judge'); need(f.result); this.remember('Next Final answer');
        if (++f.idx >= f.order.length) this.finish(); else { f.shown = false; f.result = null; }
        return;
      case 'undo': {
        const last = this.undo.pop() ?? fail('Nothing to undo.');
        this.g = last.g;
        if (this.g.timer && !this.g.timer.expired) this.g.paused = true; // resume when ready
        this.syncSides(); return;
      }
      case 'undoBoxes': {
        need(g.boards && (m.round === 0 || m.round === 1) && m.round <= g.round, 'That board hasn\'t been played yet.');
        const picks = new Set((Array.isArray(m.boxes) ? m.boxes : []).map((b) => g.boards[m.round].cells[b?.c]?.[b?.r]).filter((x) => x?.used));
        need(picks.size, 'Pick at least one played box.');
        this.remember(picks.size === 1 ? 'Reopen 1 box' : `Reopen ${picks.size} boxes`);
        this.undoBoxes(m.round, picks); return;
      }
      case 'score': {
        const s = this.side(m.side), v = Number(m.value);
        need(Number.isInteger(v) && Math.abs(v) <= 1e6, 'Enter a whole number.');
        this.remember(`Score edit: ${this.sideName(s.id)}`); s.score = v; return;
      }
      case 'control': this.side(m.side); need(g.phase !== 'lobby' && !(g.phase === 'clue' && c.dd), 'Finish the Daily Double first.'); this.remember('Change who picks'); g.control = m.side; return;
      case 'renamePlayer': {
        const p = this.player(m.id), name = cleanText(m.name, 14); need(name, 'Enter a name.');
        need(!Object.values(this.players).some((o) => o !== p && o.name.toLowerCase() === name.toLowerCase()), 'That name is taken.');
        p.name = name; return;
      }
      case 'renameTeam': { need(g.mode === 'teams'); const n = cleanText(m.name, 14); need(n, 'Enter a name.'); this.side(m.side).name = n; return; }
      case 'move': need(g.mode === 'teams'); this.side(m.side); this.player(m.id).sideId = m.side; this.dropDeadRefs(); return;
      case 'remove': this.player(m.id); delete this.players[m.id]; this.syncSides(); return;
      case 'volume': this.settings.volume = Math.min(1, Math.max(0, Number(m.value) || 0)); return;
      case 'newGame': this.remember('New game'); this.g = this.freshState(g.mode, g.teamCount); this.syncSides(); return;
      default: fail('Unknown action.');
    }
  }

  // ---------- what each screen may see ----------
  publicView() {
    const { g } = this, c = g.clue, f = g.final;
    const v = {
      phase: g.phase, mode: g.mode, teamCount: g.teamCount, title: g.phase === 'lobby' ? this.clues.title : g.title, round: g.round, control: g.control, paused: g.paused, fx: this.fx, volume: this.settings.volume,
      players: Object.values(this.players).map((p) => ({ id: p.id, name: p.name, sideId: p.sideId, connected: p.connected, avatar: p.avatar.type === 'draw' ? { url: `/avatar/${p.id}?v=${p.avatarV}` } : { emoji: p.avatar.emoji } })),
      sides: (g.phase === 'lobby' ? Object.values(g.sides) : this.active()).map((s) => ({ id: s.id, name: this.sideName(s.id), emoji: s.emoji, score: s.score })),
      timer: g.timer && { duration: g.timer.duration, remaining: this.remaining(), expired: g.timer.expired },
    };
    if (g.boards) v.board = { categories: g.boards[g.round].categories, values: RULES.values[g.round], used: g.boards[g.round].cells.map((col) => col.map((x) => x.used)) };
    if (c) {
      const hidden = c.stage === 'wager';
      v.clue = { c: c.c, r: c.r, value: c.value, category: c.category, dd: c.dd, stage: c.stage, side: c.side, player: c.player, attempted: c.attempted, last: c.last, betIn: c.wager !== null, wager: hidden ? null : c.wager, q: hidden ? null : c.q, img: hidden ? '' : c.img, a: c.stage === 'revealed' ? c.a : null, aimg: c.stage === 'revealed' ? c.aimg : '', snd: hidden ? '' : c.snd, plays: c.plays };
    }
    if (f && (g.phase === 'final' || g.phase === 'over')) {
      const sid = f.order[f.idx], over = g.phase === 'over';
      v.final = { stage: f.stage, category: f.category, q: f.stage === 'wager' ? null : f.q, img: f.stage === 'wager' ? '' : f.img, bets: Object.keys(f.wagers), a: over ? f.a : null,
        current: f.stage === 'judge' && !over ? { side: sid, shown: f.shown, answer: f.shown ? f.answers[sid] || '' : null, result: f.result, wager: f.result ? f.wagers[sid] ?? 0 : null } : null };
    }
    return v;
  }
  playerView(pid, base = this.publicView()) {
    const p = this.players[pid], { g } = this;
    return { ...base, me: { id: p.id, side: p.sideId, lock: Math.max(0, p.lockedUntil - this.now()), maxWager: this.maxWager(p.sideId),
      wager: g.phase === 'final' ? g.final.wagers[p.sideId] ?? null : g.clue?.side === p.sideId ? g.clue.wager : null, answer: g.final?.answers[p.sideId] ?? '' } };
  }
  hostView(base = this.publicView()) {
    const { g } = this, c = g.clue, f = g.final;
    return { ...base, undoLabel: this.undo.at(-1)?.label ?? null, host: {
      cells: g.boards && g.boards[g.round].cells.map((col) => col.map((x) => ({ dd: x.dd }))),
      boards: g.boards && g.boards.slice(0, g.round + 1).map((b) => ({ categories: b.categories, cells: b.cells.map((col) => col.map((x) => ({ used: x.used, log: x.log }))) })),
      clue: c && { q: c.q, a: c.a, aimg: c.aimg, wager: c.wager, max: c.dd ? this.maxWager(c.side) : null },
      final: f && { q: f.q, a: f.a, wagers: f.wagers, answers: f.answers, max: Object.fromEntries(this.active().map((s) => [s.id, this.maxWager(s.id)])) },
    } };
  }
}
