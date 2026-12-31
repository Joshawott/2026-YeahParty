import { h, $, toast } from './common.js';
const mem = { get: () => { try { return localStorage.getItem('jj-pin'); } catch { return null; } }, set: (v) => { try { localStorage.setItem('jj-pin', v); } catch { /* private mode */ } } };
let pin = decodeURIComponent(location.hash.slice(1)) || mem.get(), data = null, page = 0, dirty = false, saving = false;
if (location.hash) history.replaceState(null, '', location.pathname);
const VALUES = [[200, 400, 600, 800, 1000], [400, 800, 1200, 1600, 2000]];
async function api(path, opts = {}) {
  const r = await fetch('/api/' + path, { ...opts, headers: { 'X-Host-Pin': pin ?? '' } }), j = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error(j.error || 'Something went wrong.'), { status: r.status }); return j;
}
function status() { const el = $('#status'); if (el) el.textContent = saving ? 'Saving…' : dirty ? 'Unsaved changes' : 'All changes saved'; }
const touch = () => { dirty = true; status(); };
async function save() {
  if (saving) return; saving = true; dirty = false; status();
  try { const r = await api('clues', { method: 'PUT', body: JSON.stringify(data) }); toast(r.inProgress ? 'Saved. The game in progress keeps its old clues.' : 'Saved'); } catch (e) { dirty = true; toast(e.message); }
  saving = false; status();
}
async function shrink(f) { // phone photos are huge, so scale them to TV size first
  if (f.type === 'image/gif') return f;
  const b = await createImageBitmap(f), k = Math.min(1, 1600 / Math.max(b.width, b.height)), c = h('canvas', { width: Math.round(b.width * k), height: Math.round(b.height * k) }), x = c.getContext('2d');
  if (f.type !== 'image/png') { x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height); } x.drawImage(b, 0, 0, c.width, c.height);
  return new Promise((ok) => c.toBlob(ok, f.type === 'image/png' ? 'image/png' : 'image/jpeg', .88));
}
function attach(o, k, label, kind = 'image') {
  const box = h('div.pic');
  const view = () => (kind === 'image' ? h('img', { src: o[k], alt: label }) : h('audio', { src: o[k], controls: true }));
  const draw = () => box.replaceChildren(...(o[k] ? [view(), h('button', { onclick: () => { o[k] = ''; touch(); draw(); } }, `Remove ${label}`)] : [h('button', { onclick: () => inp.click() }, `Add ${label}`)]));
  const inp = h('input', { type: 'file', accept: kind + '/*', onchange: async () => {
    const f = inp.files[0]; inp.value = ''; if (!f) return;
    try { const b = kind === 'image' ? await shrink(f).catch(() => { throw new Error('That picture couldn\'t be opened. Try a JPG or PNG.'); }) : f; o[k] = await upload(b); touch(); draw(); } catch (e) { toast(e.message); }
  } });
  draw(); return box;
}
const upload = async (body) => (await api('upload', { method: 'POST', body })).url;
const everyClue = (d) => [...d.rounds.flatMap((r) => r.categories.flatMap((c) => c.clues)), d.final];
const MEDIA = ['img', 'aimg', 'snd'];
// A downloaded file carries its own pictures and sounds, so it can be loaded on another computer.
async function exportFile() {
  const media = {};
  for (const o of everyClue(data)) for (const k of MEDIA) if (o[k]?.startsWith('/uploads/') && !media[o[k]]) {
    const r = await fetch(o[k]); if (!r.ok) { toast('A picture or sound is missing, so it was left out.'); continue; }
    const b = await r.blob(); media[o[k]] = await new Promise((ok) => { const f = new FileReader(); f.onload = () => ok(f.result); f.readAsDataURL(b); });
  }
  h('a', { href: URL.createObjectURL(new Blob([JSON.stringify({ ...data, media })], { type: 'application/json' })), download: 'jingle-clues.json' }).click();
}
async function importFile(f) {
  let x; try { x = JSON.parse(await f.text()); if (x.rounds?.length !== 2 || !x.final || x.rounds.some((r) => r.categories?.length !== 6 || r.categories.some((c) => c.clues?.length !== 5))) throw 0; } catch { return toast('That isn\'t a clue file from this editor.'); }
  const { media = {}, ...rest } = x, urls = {}, all = Object.entries(media); let n = 0;
  try { for (const [k, v] of all) { toast(`Loading pictures and sounds: ${++n} of ${all.length}`); urls[k] = await upload(await (await fetch(v)).blob()); } } catch (e) { return toast(e.message); }
  for (const o of everyClue(rest)) for (const k of MEDIA) if (urls[o[k]]) o[k] = urls[o[k]];
  data = rest; touch(); draw(); toast('Loaded. Press Save to use these clues.');
}
const field = (o, k, tag, props) => h(tag, { ...props, value: o[k], class: o[k] ? '' : 'empty', oninput: (e) => { o[k] = e.target.value; e.target.classList.toggle('empty', !o[k].trim()); touch(); } });
const clueRow = (o, v, extras = true) => h('div.clue', {}, h('span.v', {}, v), field(o, 'q', 'textarea', { placeholder: 'Clue', maxLength: 400, 'aria-label': `Clue ${v}` }), field(o, 'a', 'textarea', { placeholder: 'Answer', maxLength: 200, 'aria-label': `Answer ${v}` }), h('div.att', {}, attach(o, 'img', 'picture'), extras && attach(o, 'snd', 'sound', 'audio'), extras && attach(o, 'aimg', 'answer picture')));
function draw() {
  $('header').replaceChildren(h('h1', {}, 'Clue editor'), h('span', { id: 'status', role: 'status' }), h('button', { onclick: exportFile }, 'Download'), h('button', { onclick: () => load.click() }, 'Load file'), h('button', { onclick: async () => { if (confirm('Replace everything here with the starter clues? Nothing is saved until you press Save.')) { data = await api('clues/default'); touch(); draw(); } } }, 'Starter clues'), h('button.gold', { onclick: save }, 'Save'));
  const load = h('input', { type: 'file', accept: '.json', onchange: () => { if (load.files[0]) importFile(load.files[0]); } });
  const tabs = h('div.tabs', {}, ['Board 1', 'Board 2', 'Final and title'].map((t, i) => h('button', { class: i === page ? 'on' : '', onclick: () => { page = i; draw(); scrollTo(0, 0); } }, t)));
  $('main').replaceChildren(tabs, ...(page < 2 ? data.rounds[page].categories.map((c, i) => h('section.cat', {}, field(c, 'name', 'input', { placeholder: 'Category name', maxLength: 50, 'aria-label': `Category ${i + 1}` }), c.clues.map((o, r) => clueRow(o, '$' + VALUES[page][r])))) : [h('section.cat', {}, h('label.t', {}, 'Game title', field(data, 'title', 'input', { maxLength: 40 }))), h('section.cat', {}, field(data.final, 'category', 'input', { placeholder: 'Final category', maxLength: 50, 'aria-label': 'Final category' }), clueRow(data.final, 'Final', false))]));
  status();
}
async function start() {
  try { if (!pin) throw Object.assign(new Error('Enter the host PIN to edit clues.'), { status: 401 }); data = await api('clues'); mem.set(pin); draw(); }
  catch (e) { const i = h('input', { inputMode: 'numeric', 'aria-label': 'Host PIN' }); $('main').replaceChildren(h('p', {}, e.message), h('form', { onsubmit: (ev) => { ev.preventDefault(); pin = i.value.trim(); start(); }, style: { display: 'grid', gap: '12px', 'max-width': '320px' } }, i, h('button.gold', {}, 'Open'))); }
}
addEventListener('beforeunload', (e) => { if (dirty) e.preventDefault(); });
addEventListener('keydown', (e) => { if ((e.metaKey || e.ctrlKey) && e.key === 's') { e.preventDefault(); if (data) save(); } });
start();
