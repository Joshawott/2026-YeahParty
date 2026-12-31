import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { randomBytes, randomInt, timingSafeEqual } from 'node:crypto';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { WebSocketServer } from 'ws';
import QRCode from 'qrcode';
import { Game, GameError } from './lib/game.js';
import { defaultClues } from './lib/default-clues.js';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC = path.join(ROOT, 'public');
const DATA = process.env.DATA_DIR || path.join(ROOT, 'data');
const UPLOADS = path.join(DATA, 'uploads');
const PORT = Number(process.env.PORT) || 3000;
fs.mkdirSync(UPLOADS, { recursive: true });

const file = (n) => path.join(DATA, n);
const readJSON = (n) => { try { return JSON.parse(fs.readFileSync(file(n), 'utf8')); } catch (e) { if (e.code !== 'ENOENT') console.warn(`Could not read ${n}: ${e.message}`); return null; } };
const writeJSON = (n, v) => { fs.writeFileSync(file(n + '.tmp'), JSON.stringify(v)); fs.renameSync(file(n + '.tmp'), file(n)); };

const config = readJSON('config.json') ?? { pin: String(randomInt(100000, 1000000)) };
writeJSON('config.json', config);
const PIN = process.env.HOST_PIN || config.pin;
const game = new Game({ clues: readJSON('clues.json') ?? defaultClues, saved: readJSON('game.json') ?? undefined });

let joinUrl = process.env.PUBLIC_URL || process.env.RENDER_EXTERNAL_URL || `http://${lanIP()}:${PORT}`;
function lanIP() {
  const all = Object.values(os.networkInterfaces()).flat().filter((i) => i.family === 'IPv4' && !i.internal).map((i) => i.address);
  return all.find((a) => a.startsWith('192.168.')) || all.find((a) => a.startsWith('10.')) || all[0] || 'localhost';
}

// ---------- saving ----------
let saveTimer = null;
const saveSoon = () => { saveTimer ??= setTimeout(saveNow, 300); };
function saveNow() { clearTimeout(saveTimer); saveTimer = null; try { writeJSON('game.json', game); } catch (e) { console.error('Could not save the game:', e.message); } }
for (const s of ['SIGINT', 'SIGTERM']) process.on(s, () => { saveNow(); tunnel?.kill(); process.exit(0); });

// ---------- host PIN (the site is public while the tunnel is up, so slow guessing down) ----------
let misses = 0, blockedUntil = 0;
function checkPin(pin) {
  if (Date.now() < blockedUntil) return false;
  const a = Buffer.from(String(pin ?? '')), b = Buffer.from(PIN);
  if (a.length === b.length && timingSafeEqual(a, b)) { misses = 0; return true; }
  if (++misses >= 10) { misses = 0; blockedUntil = Date.now() + 60000; }
  return false;
}

// ---------- http ----------
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.gif': 'image/gif', '.woff2': 'font/woff2', '.mp3': 'audio/mpeg', '.wav': 'audio/wav', '.ogg': 'audio/ogg', '.m4a': 'audio/mp4', '.webm': 'audio/webm', '.txt': 'text/plain' };
const PAGES = { '/': 'play.html', '/tv': 'tv.html', '/host': 'host.html', '/editor': 'editor.html' };
const send = (res, code, body, type = 'text/plain', extra = {}) => { res.writeHead(code, { 'Content-Type': type, 'X-Content-Type-Options': 'nosniff', 'Cache-Control': 'no-cache', ...extra }); res.end(body); };
const json = (res, code, v) => send(res, code, JSON.stringify(v), 'application/json');
function body(req, limit) {
  return new Promise((ok, no) => {
    const parts = []; let n = 0;
    req.on('data', (d) => { n += d.length; if (n > limit) { no(new GameError('That file is too big.')); req.resume(); req.removeAllListeners('data'); } else parts.push(d); });
    req.on('end', () => ok(Buffer.concat(parts))); req.on('error', no);
  });
}
function serve(res, dir, name) {
  const full = path.resolve(dir, '.' + path.posix.normalize('/' + name));
  if (!full.startsWith(dir + path.sep)) return send(res, 404, 'Not found');
  fs.readFile(full, (e, buf) => (e ? send(res, 404, 'Not found') : send(res, 200, buf, TYPES[path.extname(full)] || 'application/octet-stream')));
}
const imageType = (b) => b.subarray(0, 3).toString('hex') === 'ffd8ff' ? '.jpg' : b.subarray(1, 4).toString() === 'PNG' ? '.png' : b.subarray(0, 4).toString() === 'GIF8' ? '.gif' : b.subarray(8, 12).toString() === 'WEBP' ? '.webp' : null;

const soundType = (b) => b.subarray(0, 3).toString() === 'ID3' || (b[0] === 0xff && (b[1] & 0xe0) === 0xe0) ? '.mp3' : b.subarray(8, 12).toString() === 'WAVE' ? '.wav' : b.subarray(0, 4).toString() === 'OggS' ? '.ogg' : b.subarray(4, 8).toString() === 'ftyp' ? '.m4a' : b.subarray(0, 4).toString('hex') === '1a45dfa3' ? '.webm' : null;

function cleanClues(x) {
  const str = (v, n) => String(v ?? '').trim().slice(0, n);
  const media = (v) => (/^\/(clues|uploads)\/[\w.-]+$/.test(v) ? v : '');
  const clue = (c) => ({ q: str(c?.q, 400), a: str(c?.a, 200), img: media(c?.img), aimg: media(c?.aimg), snd: media(c?.snd) });
  if (x?.rounds?.length !== 2 || x.rounds.some((r) => r?.categories?.length !== 6 || r.categories.some((c) => c?.clues?.length !== 5))) throw new GameError('That file isn\'t a full game: it needs 2 boards of 6 categories with 5 clues each.');
  return { title: str(x.title, 40) || 'Jingle Jeopardy', rounds: x.rounds.map((r) => ({ categories: r.categories.map((c) => ({ name: str(c.name, 50), clues: c.clues.map(clue) })) })), final: { category: str(x.final?.category, 50), ...clue(x.final) } };
}

const server = http.createServer(async (req, res) => {
  try {
    const p = decodeURIComponent(new URL(req.url, 'http://x').pathname);
    if (p.startsWith('/api/')) {
      if (!checkPin(req.headers['x-host-pin'])) return json(res, 401, { error: 'Wrong host PIN.' });
      if (p === '/api/clues' && req.method === 'GET') return json(res, 200, game.clues);
      if (p === '/api/clues/default' && req.method === 'GET') return json(res, 200, defaultClues);
      if (p === '/api/clues' && req.method === 'PUT') {
        let data; try { data = JSON.parse(await body(req, 1e6)); } catch (e) { throw e instanceof GameError ? e : new GameError('That file isn\'t valid.'); }
        game.clues = cleanClues(data); writeJSON('clues.json', game.clues); broadcast();
        return json(res, 200, { ok: true, inProgress: game.g.phase !== 'lobby' });
      }
      if (p === '/api/upload' && req.method === 'POST') {
        const buf = await body(req, 8e6), ext = imageType(buf) || soundType(buf);
        if (!ext) throw new GameError('Use a JPG, PNG, GIF or WebP picture, or an MP3, WAV, OGG or M4A sound.');
        const name = randomBytes(8).toString('hex') + ext;
        fs.writeFileSync(path.join(UPLOADS, name), buf);
        return json(res, 200, { url: '/uploads/' + name });
      }
      return json(res, 404, { error: 'Not found' });
    }
    if (req.method !== 'GET' && req.method !== 'HEAD') return send(res, 405, 'Method not allowed');
    if (PAGES[p]) return serve(res, PUBLIC, PAGES[p]);
    if (p === '/healthz') return send(res, 200, 'ok');
    if (p === '/qr.svg') return send(res, 200, await QRCode.toString(joinUrl, { type: 'svg', margin: 1, color: { dark: '#4a0710', light: '#ffffff' } }), TYPES['.svg']);
    if (p.startsWith('/avatar/')) {
      const pid = p.slice(8), a = Object.hasOwn(game.players, pid) ? game.players[pid].avatar : null;
      return a?.type === 'draw' ? send(res, 200, Buffer.from(a.data.split(',')[1], 'base64'), 'image/png', { 'Cache-Control': 'max-age=86400' }) : send(res, 404, 'Not found');
    }
    if (p.startsWith('/uploads/')) return serve(res, UPLOADS, p.slice(9));
    return serve(res, PUBLIC, p.slice(1));
  } catch (e) {
    if (e instanceof GameError) return json(res, 400, { error: e.message });
    if (e instanceof URIError) return send(res, 400, 'Bad address');
    console.error(e); if (!res.headersSent) send(res, 500, 'Something went wrong');
  }
});

// ---------- live connections ----------
const wss = new WebSocketServer({ server, path: '/ws', maxPayload: 150000 });
const tell = (ws, m) => { if (ws.readyState === 1) ws.send(JSON.stringify(m)); };
function broadcast() {
  const base = { ...game.publicView(), joinUrl };
  for (const ws of wss.clients) sendState(ws, base);
  saveSoon();
}
function sendState(ws, base = { ...game.publicView(), joinUrl }) {
  if (ws.role === 'tv') tell(ws, { t: 'state', s: base });
  if (ws.role === 'host') tell(ws, { t: 'state', s: game.hostView(base) });
  if (ws.role === 'player') {
    if (game.players[ws.pid]) tell(ws, { t: 'state', s: game.playerView(ws.pid, base) });
    else { ws.role = 'guest'; ws.pid = null; tell(ws, { t: 'gone' }); }
  }
}
const attach = (ws, p) => { ws.role = 'player'; ws.pid = p.id; p.connected = true; tell(ws, { t: 'joined', id: p.id, token: p.token }); };

wss.on('connection', (ws) => {
  ws.alive = true; ws.role = 'guest'; ws.count = 0;
  ws.on('pong', () => { ws.alive = true; });
  ws.on('error', () => {});
  ws.on('message', (raw) => {
    if (++ws.count > 200) return; // reset every 5s below
    let m; try { m = JSON.parse(raw); } catch { return; }
    if (!m || typeof m !== 'object') return;
    try {
      if (m.t === 'tv') { ws.role = 'tv'; return sendState(ws); }
      if (m.t === 'host') {
        if (!checkPin(m.pin)) return tell(ws, { t: 'badpin', msg: Date.now() < blockedUntil ? 'Too many wrong tries. Wait a minute.' : 'That PIN isn\'t right.' });
        ws.role = 'host'; return sendState(ws);
      }
      if (m.t === 'resume') {
        const p = game.resume(m.id, m.token);
        if (!p) return tell(ws, { t: 'gone' });
        attach(ws, p); return broadcast();
      }
      if (m.t === 'join') { attach(ws, game.join(m)); return broadcast(); }
      if (m.t === 'act' && ws.role === 'host') { game.hostAction(m.a ?? {}); return broadcast(); }
      if (m.t === 'act' && ws.role === 'player' && game.players[ws.pid]) { if (game.playerAction(ws.pid, m.a ?? {}) !== false) broadcast(); }
    } catch (e) {
      if (!(e instanceof GameError)) console.error(e);
      tell(ws, { t: 'err', msg: e instanceof GameError ? e.message : 'Something went wrong.' });
    }
  });
  ws.on('close', () => {
    const p = ws.role === 'player' && game.players[ws.pid];
    if (p && ![...wss.clients].some((o) => o !== ws && o.pid === p.id && o.readyState === 1)) { p.connected = false; broadcast(); }
  });
});
setInterval(() => { if (game.tick()) broadcast(); }, 50);
setInterval(() => { for (const ws of wss.clients) { ws.count = 0; if (!ws.alive) { ws.terminate(); continue; } ws.alive = false; ws.ping(); } }, 5000);

// ---------- start ----------
let tunnel = null;
async function openTunnel() {
  let cf;
  try { cf = await import('cloudflared'); if (!fs.existsSync(cf.bin)) { console.log('\n  Getting the tunnel tool (first run only)...'); await cf.install(cf.bin, {}); } }
  catch (e) { return console.log(`\n  No public link (${e.message.split('\n')[0]}). Phones can still join on the same Wi-Fi.`); }
  tunnel = spawn(cf.bin, ['tunnel', '--no-autoupdate', '--url', `http://localhost:${PORT}`], { stdio: ['ignore', 'ignore', 'pipe'] });
  let found = false, log = '';
  tunnel.stderr.on('data', (d) => {
    if (found) return;
    log = (log + d).slice(-20000);
    const u = log.match(/https:\/\/(?!api\.)[a-z0-9-]+\.trycloudflare\.com/)?.[0];
    if (u) { found = true; setTimeout(() => { joinUrl = u; banner('Public link is ready'); broadcast(); }, 3000); }
  });
  tunnel.on('error', (e) => console.log(`\n  No public link (${e.message}). Phones can still join on the same Wi-Fi.`));
  tunnel.on('exit', () => { joinUrl = `http://${lanIP()}:${PORT}`; banner(found ? 'The public link closed. Using Wi-Fi only' : 'No public link. Using Wi-Fi only'); broadcast(); });
}
async function banner(title) {
  const hostUrl = `${joinUrl}/host#${PIN}`;
  console.log(`\n  🎄 ${title}\n\n  TV screen (open on this computer):  http://localhost:${PORT}/tv\n  Clue editor:                        http://localhost:${PORT}/editor#${PIN}\n  Players join at:                    ${joinUrl}\n  Host phone (keep this private):     ${hostUrl}\n  Host PIN:                           ${PIN}\n\n  Scan with the HOST's phone:\n`);
  console.log(await QRCode.toString(hostUrl, { type: 'terminal', small: true }));
}
server.on('error', (e) => { console.error(e.code === 'EADDRINUSE' ? `\n  Port ${PORT} is already in use. Is the game already running in another window?` : e.message); process.exit(1); });
server.listen(PORT, () => {
  banner('Jingle Jeopardy is running');
  if (!process.argv.includes('--no-tunnel') && !process.env.PUBLIC_URL && !process.env.RENDER) openTunnel();
});
