'use strict';
const $ = id => document.getElementById(id);

// ---- IndexedDB ----
let db;
const open = () => new Promise((res, rej) => {
  const r = indexedDB.open('buttonbox', 1);
  r.onupgradeneeded = () => {
    r.result.createObjectStore('collections', { keyPath: 'id', autoIncrement: true });
    r.result.createObjectStore('buttons', { keyPath: 'id', autoIncrement: true });
  };
  r.onsuccess = () => res(r.result);
  r.onerror = () => rej(r.error);
});
const tx = (store, mode, fn) => new Promise((res, rej) => {
  const t = db.transaction(store, mode);
  const req = fn(t.objectStore(store));
  t.oncomplete = () => res(req && req.result);
  t.onerror = () => rej(t.error);
});
const getAll = s => tx(s, 'readonly', o => o.getAll());
const put = (s, v) => tx(s, 'readwrite', o => o.put(v));
const del = (s, k) => tx(s, 'readwrite', o => o.delete(k));

// ---- State ----
let collections = [], buttons = [], current = null, editing = null, nowId = null, seeking = false;
let volume = Number(localStorage.getItem('vol') ?? 1);
const players = new Map(); // button id -> {audio, url}
let sinkId = localStorage.getItem('sink') || '';

async function load() {
  collections = await getAll('collections');
  if (!collections.length) {
    const id = await put('collections', { name: 'Geral' });
    collections = [{ id, name: 'Geral' }];
  }
  buttons = await getAll('buttons');
  if (!collections.some(c => c.id === current))
    current = Number(localStorage.getItem('col'));
  if (!collections.some(c => c.id === current)) current = collections[0].id;
  render();
}

const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

function render() {
  $('colSel').innerHTML = collections.map(c =>
    `<option value="${c.id}" ${c.id === current ? 'selected' : ''}>${esc(c.name)}</option>`).join('');
  const grid = $('grid');
  grid.innerHTML = '';
  const list = buttons.filter(b => b.collectionId === current);
  if (!list.length) grid.innerHTML = `<div class="empty">Sem botões.<br>Carrega em ＋ para adicionar um botão</div>`;
  for (const b of list) {
    const on = players.get(b.id)?.audio.paused === false;
    const el = document.createElement('div');
    el.className = 'pad' + (on ? ' playing' : '');
    el.style.background = b.color;
    el.innerHTML = `<span class="e">${esc(b.emoji || '🔊')}</span><span class="n">${esc(b.name)}</span>
      <div class="ctrls"><button class="c play" aria-label="${on ? 'Parar' : 'Iniciar'}">${on ? '⏹' : '▶'}</button><button class="c edit" aria-label="Editar">✎</button></div>`;
    const toggle = () => {
      const p = players.get(b.id);
      if (!p) play(b);
      else if (p.audio.paused) { nowId = b.id; p.audio.play(); }
      else stop(b.id);
    };
    el.onclick = () => play(b);
    el.querySelector('.play').onclick = e => { e.stopPropagation(); toggle(); };
    el.querySelector('.edit').onclick = e => { e.stopPropagation(); openBtn(b); };
    grid.appendChild(el);
  }
  $('bar').hidden = false;
  updatePlayer();
}

// ---- Playback ----
async function play(b) {
  if (!b.blob) return;
  if (players.has(b.id)) stop(b.id); // tap again restarts
  const url = URL.createObjectURL(b.blob);
  const audio = new Audio(url);
  audio.loop = !!b.loop;
  audio.volume = volume;
  if (sinkId && audio.setSinkId) { try { await audio.setSinkId(sinkId); } catch {} }
  const done = () => { if (players.get(b.id)?.audio === audio) stop(b.id); };
  audio.onended = done;
  audio.onplay = audio.onpause = render;
  audio.ontimeupdate = audio.onloadedmetadata = audio.ondurationchange = updatePlayer;
  players.set(b.id, { audio, url });
  nowId = b.id;
  render();
  try { await audio.play(); } catch { done(); }
}
function stop(id) {
  const p = players.get(id);
  if (!p) return;
  p.audio.onpause = null;
  p.audio.pause(); URL.revokeObjectURL(p.url);
  players.delete(id);
  render();
}
const fmt = t => `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}`;
function updatePlayer() {
  const b = buttons.find(x => x.id === nowId);
  const a = players.get(nowId)?.audio;
  const dur = a && isFinite(a.duration) ? a.duration : 0;
  $('pName').textContent = b ? `${b.emoji || '🔊'} ${b.name}` : 'Nenhum som selecionado';
  $('pTime').textContent = `${fmt(a?.currentTime || 0)} / ${fmt(dur)}`;
  if (!seeking) $('pSeek').value = dur ? (a.currentTime / dur) * 1000 : 0;
  $('pSeek').disabled = !a;
  $('pPlay').textContent = a && !a.paused ? '⏸' : '▶';
  $('pStop').disabled = !a;
  $('player').classList.toggle('active', !!a && !a.paused);
  if ('mediaSession' in navigator) navigator.mediaSession.metadata = b ? new MediaMetadata({ title: b.name, artist: 'Button Box' }) : null;
}
$('pPlay').onclick = () => {
  const a = players.get(nowId)?.audio;
  if (a) a.paused ? a.play() : a.pause();
  else { const b = buttons.find(x => x.id === nowId); if (b) play(b); }
};
$('pStop').onclick = () => nowId != null && stop(nowId);
$('pSeek').oninput = e => {
  const a = players.get(nowId)?.audio;
  if (a && isFinite(a.duration)) { seeking = true; a.currentTime = (e.target.value / 1000) * a.duration; }
};
$('pSeek').onchange = () => { seeking = false; };
$('pVol').value = volume;
$('pVol').oninput = e => {
  volume = Number(e.target.value); localStorage.setItem('vol', volume);
  players.forEach(p => { p.audio.volume = volume; });
};
if ('mediaSession' in navigator) {
  navigator.mediaSession.setActionHandler('play', () => $('pPlay').click());
  navigator.mediaSession.setActionHandler('pause', () => $('pPlay').click());
  navigator.mediaSession.setActionHandler('stop', () => $('pStop').click());
}
$('stopAll').onclick = () => [...players.keys()].forEach(stop);

// Escolha de saída (Chrome); no telemóvel o Bluetooth é normalmente gerido pelo sistema
async function loadSinks() {
  const sel = $('sink');
  sel.innerHTML = '<option value="">Predefinida (sistema / Bluetooth)</option>';
  if (!('setSinkId' in Audio.prototype) || !navigator.mediaDevices?.enumerateDevices) return;
  const devs = (await navigator.mediaDevices.enumerateDevices()).filter(d => d.kind === 'audiooutput' && d.deviceId !== 'default');
  for (const d of devs) sel.insertAdjacentHTML('beforeend', `<option value="${esc(d.deviceId)}">${esc(d.label || 'Saída ' + d.deviceId.slice(0, 5))}</option>`);
  sel.value = sinkId;
}
$('sink').onchange = e => { sinkId = e.target.value; localStorage.setItem('sink', sinkId); };

// ---- Buttons CRUD ----
function openBtn(b) {
  editing = b || { collectionId: current };
  $('btnTitle').textContent = b ? 'Editar botão' : 'Novo botão';
  $('bName').value = editing.name || '';
  $('bEmoji').value = editing.emoji || '';
  $('bColor').value = editing.color || '#2563eb';
  $('bLoop').checked = !!editing.loop;
  $('bFile').value = '';
  $('bFileName').textContent = editing.fileName ? 'Atual: ' + editing.fileName : '';
  $('bFile').required = !editing.blob;
  $('bDelete').hidden = !b;
  $('btnDlg').showModal();
}
$('fab').onclick = () => openBtn(null);
$('bCancel').onclick = () => $('btnDlg').close();
$('btnForm').onsubmit = async () => {
  const f = $('bFile').files[0];
  const b = { ...editing, name: $('bName').value.trim(), emoji: $('bEmoji').value.trim(),
    color: $('bColor').value, loop: $('bLoop').checked };
  if (f) { b.blob = f; b.fileName = f.name; }
  if (b.id) stop(b.id);
  await put('buttons', b);
  await load();
};
$('bDelete').onclick = async () => {
  if (!confirm('Apagar este botão?')) return;
  stop(editing.id);
  await del('buttons', editing.id);
  $('btnDlg').close();
  await load();
};

// ---- Collections CRUD ----
$('colSel').onchange = e => { current = Number(e.target.value); localStorage.setItem('col', current); render(); };
$('colMenu').onclick = () => {
  $('cName').value = collections.find(c => c.id === current).name;
  $('colDlg').showModal();
};
$('cClose').onclick = () => $('colDlg').close();
$('cNew').onclick = async () => {
  const name = $('cName').value.trim();
  if (!name) return;
  current = await put('collections', { name });
  localStorage.setItem('col', current);
  $('colDlg').close(); await load();
};
$('cRename').onclick = async () => {
  const name = $('cName').value.trim();
  if (!name) return;
  await put('collections', { id: current, name });
  $('colDlg').close(); await load();
};
$('cDelete').onclick = async () => {
  if (collections.length < 2) return alert('Tem de existir pelo menos uma coleção.');
  if (!confirm('Apagar esta coleção e todos os seus botões?')) return;
  for (const b of buttons.filter(b => b.collectionId === current)) { stop(b.id); await del('buttons', b.id); }
  await del('collections', current);
  current = null;
  $('colDlg').close(); await load();
};

(async () => {
  db = await open();
  await load();
  loadSinks();
  if (navigator.storage?.persist) navigator.storage.persist();
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js',{updateViaCache:'none'}).then(r=>r.update());
})();
