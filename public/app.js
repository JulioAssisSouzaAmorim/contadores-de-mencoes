// Contadores de Menções: cliente.

const $ = (id) => document.getElementById(id);
const POLL_MS = 5000;
const TOKENS_KEY = 'contadores.tokens';
const GEMINI_KEY = 'geminiKey'; // mesmo nome usado pelo Corretor, para reaproveitar a chave
const CREATOR_KEY = 'contadores.creator';

const state = {
  max: 16,
  counters: [],
  tokens: loadTokens(),
  pending: new Map(), // id -> nº de cliques ainda sem resposta
  cards: new Map(), // id -> elemento
};

// ---------- armazenamento local ----------

function loadTokens() {
  try { return JSON.parse(localStorage.getItem(TOKENS_KEY)) || {}; } catch { return {}; }
}
function saveTokens() {
  localStorage.setItem(TOKENS_KEY, JSON.stringify(state.tokens));
}
function setToken(id, token) {
  if (token) state.tokens[id] = token; else delete state.tokens[id];
  saveTokens();
}

// ---------- API ----------

async function api(path, { method = 'GET', body, token } = {}) {
  const headers = {};
  if (body) headers['Content-Type'] = 'application/json';
  if (token) headers.Authorization = `Bearer ${token}`;
  let res;
  try {
    res = await fetch(`/api/${path}`, { method, headers, body: body ? JSON.stringify(body) : undefined });
  } catch {
    throw Object.assign(new Error('Sem conexão com o servidor.'), { status: 0 });
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(data.error || `Erro ${res.status}`), { status: res.status });
  return data;
}

// ---------- renderização ----------

// Emojis viram imagens do Twemoji: o Windows 10 não tem os emojis mais novos e mostra quadradinhos.
const EMOJI_RE = /\p{RI}\p{RI}|[#*0-9]️?⃣|\p{Extended_Pictographic}(?:️|\p{EMod})?(?:‍\p{Extended_Pictographic}(?:️|\p{EMod})?)*/gu;
const TWEMOJI = 'https://cdn.jsdelivr.net/gh/jdecked/twemoji@15.1.0/assets/svg/';

function emojiFile(e) {
  const cps = [...(e.includes('‍') ? e : e.replace(/️/g, ''))].map((ch) => ch.codePointAt(0).toString(16));
  return `${TWEMOJI}${cps.join('-')}.svg`;
}

function setRichText(el, text) {
  el.dataset.raw = text;
  el.replaceChildren();
  let last = 0;
  for (const m of text.matchAll(EMOJI_RE)) {
    const e = m[0];
    // Símbolos antigos sem seletor de emoji (©, ®, ™, ↔...) ficam como texto.
    if ([...e].length === 1 && e.codePointAt(0) < 0x2190) continue;
    el.append(text.slice(last, m.index));
    const img = document.createElement('img');
    img.className = 'emoji';
    img.alt = e;
    img.draggable = false;
    img.src = emojiFile(e);
    img.addEventListener('error', () => img.replaceWith(e), { once: true });
    el.append(img);
    last = m.index + e.length;
  }
  el.append(text.slice(last));
}

function titleClass(title) {
  if (title.length > 90) return 'long';
  if (title.length > 40) return 'mid';
  return '';
}

const fmt = new Intl.NumberFormat('pt-BR');
const rtf = new Intl.RelativeTimeFormat('pt-BR', { numeric: 'auto' });

function relTime(ms) {
  const diff = (ms - Date.now()) / 1000;
  const abs = Math.abs(diff);
  if (abs < 60) return 'agora mesmo';
  if (abs < 3600) return rtf.format(Math.round(diff / 60), 'minute');
  if (abs < 86400) return rtf.format(Math.round(diff / 3600), 'hour');
  if (abs < 86400 * 30) return rtf.format(Math.round(diff / 86400), 'day');
  return new Date(ms).toLocaleDateString('pt-BR');
}

function buildCard(c) {
  const node = $('cardTpl').content.firstElementChild.cloneNode(true);
  node.dataset.id = c.id;
  node.querySelector('.plus').addEventListener('click', () => change(c.id, 1));
  node.querySelector('.minus').addEventListener('click', () => change(c.id, -1));
  node.querySelector('.lock-btn').addEventListener('click', () => {
    if (state.tokens[c.id]) {
      setToken(c.id, null);
      render();
      toast('Contador bloqueado neste navegador.');
    } else {
      askUnlock(c.id);
    }
  });
  node.querySelector('.delete-btn').addEventListener('click', () => askDelete(c.id));
  return node;
}

function updateCard(node, c) {
  const title = node.querySelector('.card-title');
  if (title.dataset.raw !== c.title) {
    setRichText(title, c.title);
    title.className = `card-title ${titleClass(c.title)}`;
  }
  const creator = node.querySelector('.creator');
  if (creator.dataset.raw !== c.creator) setRichText(creator, c.creator);
  creator.title = `Criado por ${c.creator}`;

  const out = node.querySelector('.count');
  const shown = fmt.format(c.count);
  if (out.textContent !== shown) {
    const had = out.textContent !== '';
    out.textContent = shown;
    out.style.setProperty('--len', shown.length);
    if (had) { out.classList.remove('bump'); void out.offsetWidth; out.classList.add('bump'); }
  }
  out.setAttribute('aria-label', `${c.count} menções`);

  node.querySelector('.updated').textContent = c.count ? relTime(c.updatedAt) : `criado ${relTime(c.createdAt)}`;
  node.querySelector('.updated').title = `Última mudança: ${new Date(c.updatedAt).toLocaleString('pt-BR')}`;

  const unlocked = Boolean(state.tokens[c.id]);
  node.classList.toggle('unlocked', unlocked);
  const lockBtn = node.querySelector('.lock-btn');
  lockBtn.title = unlocked ? 'Desbloqueado neste navegador (clique para bloquear)' : 'Digite a senha para editar';
  lockBtn.setAttribute('aria-label', lockBtn.title);
}

function render() {
  const grid = $('grid');
  const seen = new Set();
  state.counters.forEach((c, i) => {
    seen.add(c.id);
    let node = state.cards.get(c.id);
    if (!node) {
      node = buildCard(c);
      node.querySelector('.count').textContent = '';
      state.cards.set(c.id, node);
    }
    updateCard(node, c);
    if (grid.children[i] !== node) grid.insertBefore(node, grid.children[i] || null);
  });
  for (const [id, node] of state.cards) {
    if (!seen.has(id)) { node.remove(); state.cards.delete(id); }
  }

  const n = state.counters.length;
  $('empty').hidden = n > 0;
  const slots = $('slots');
  slots.textContent = `${n}/${state.max}`;
  slots.classList.toggle('full', n >= state.max);
  slots.title = n >= state.max ? 'Todas as vagas estão ocupadas' : `${state.max - n} vagas livres`;
}

// ---------- sincronização ----------

let pollTimer;
async function refresh() {
  try {
    const data = await api('counters');
    state.max = data.max;
    // Não sobrescreve contadores com cliques em voo (evita "pulos" na contagem).
    const local = new Map(state.counters.map((c) => [c.id, c]));
    state.counters = data.counters.map((c) => (state.pending.get(c.id) ? { ...c, count: local.get(c.id)?.count ?? c.count } : c));
    // Esquece tokens de contadores que não existem mais.
    let dirty = false;
    for (const id of Object.keys(state.tokens)) {
      if (!data.counters.some((c) => c.id === id)) { delete state.tokens[id]; dirty = true; }
    }
    if (dirty) saveTokens();
    $('status').hidden = true;
    render();
  } catch (err) {
    if (!state.counters.length) { $('status').textContent = err.message; $('status').hidden = false; }
  }
}

function schedulePoll() {
  clearTimeout(pollTimer);
  pollTimer = setTimeout(async () => {
    if (!document.hidden) await refresh();
    schedulePoll();
  }, POLL_MS);
}
document.addEventListener('visibilitychange', () => { if (!document.hidden) refresh(); });

// ---------- ações ----------

async function change(id, delta) {
  const token = state.tokens[id];
  if (!token) return askUnlock(id, () => change(id, delta));
  const c = state.counters.find((x) => x.id === id);
  if (!c) return;
  if (delta < 0 && c.count === 0) return;

  c.count = Math.max(0, c.count + delta);
  c.updatedAt = Date.now();
  state.pending.set(id, (state.pending.get(id) || 0) + 1);
  render();

  try {
    const res = await api(`counters/${id}/increment`, { method: 'POST', body: { delta }, token });
    const left = state.pending.get(id) - 1;
    state.pending.set(id, left);
    if (left === 0) {
      state.pending.delete(id);
      const cur = state.counters.find((x) => x.id === id);
      if (cur) { cur.count = res.count; cur.updatedAt = res.updatedAt; render(); }
    }
  } catch (err) {
    state.pending.delete(id);
    if (err.status === 401) {
      setToken(id, null);
      toast('A senha deste contador mudou ou expirou. Digite de novo.', 'warn');
    } else {
      toast(err.message, 'err');
    }
    refresh();
  }
}

// ---------- diálogos ----------

function openDialog(d) {
  if (!d.open) d.showModal();
}
document.querySelectorAll('dialog [data-close]').forEach((b) => b.addEventListener('click', () => b.closest('dialog').close()));
document.querySelectorAll('dialog').forEach((d) => d.addEventListener('click', (e) => { if (e.target === d) d.close(); }));

function setLoading(btn, on, label) {
  btn.disabled = on;
  btn.classList.toggle('loading', on);
  if (label) btn.querySelector('.label').textContent = label;
}
function showError(el, msg) {
  el.textContent = msg || '';
  el.hidden = !msg;
}

// Criar
const createForm = $('createForm');
function openCreate() {
  if (state.counters.length >= state.max) {
    toast(`Já existem ${state.max} contadores. Apague um para liberar vaga.`, 'warn');
    return;
  }
  showError($('createError'));
  $('fKey').value = localStorage.getItem(GEMINI_KEY) || '';
  if (!$('fCreator').textContent) $('fCreator').textContent = localStorage.getItem(CREATOR_KEY) || '';
  openDialog($('createDialog'));
  $('fTitle').focus();
}
$('newBtn').addEventListener('click', openCreate);
document.querySelectorAll('[data-open-create]').forEach((b) => b.addEventListener('click', openCreate));
$('fTitle').addEventListener('input', () => { $('titleCount').textContent = $('fTitle').value.length; });

// Campo "Quem está criando": caixa editável (sem autofill), uma linha, até 40 caracteres.
const creatorBox = $('fCreator');
creatorBox.addEventListener('keydown', (e) => {
  if (e.key === 'Enter') { e.preventDefault(); createForm.requestSubmit(); }
});
creatorBox.addEventListener('input', () => {
  const clean = creatorBox.textContent.replace(/[\r\n]+/g, ' ');
  if (clean.length > 40 || clean !== creatorBox.textContent) {
    creatorBox.textContent = clean.slice(0, 40);
    const sel = getSelection();
    sel.selectAllChildren(creatorBox);
    sel.collapseToEnd();
  }
});
creatorBox.addEventListener('paste', (e) => {
  e.preventDefault();
  const text = (e.clipboardData?.getData('text/plain') || '').replace(/\s+/g, ' ');
  document.execCommand('insertText', false, text);
});

createForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  const title = $('fTitle').value.trim();
  const creator = $('fCreator').textContent.replace(/\s+/g, ' ').trim();
  const password = $('fPassword').value;
  const geminiKey = $('fKey').value.trim();
  const err = $('createError');

  if (!title) return showError(err, 'Dê um título ao contador.');
  if (!creator) return showError(err, 'Diga quem está criando.');
  if (password.length < 4) return showError(err, 'A senha precisa ter pelo menos 4 caracteres.');
  if (!geminiKey) return showError(err, 'Cole sua chave de API do Gemini.');
  showError(err);

  localStorage.setItem(GEMINI_KEY, geminiKey);
  localStorage.setItem(CREATOR_KEY, creator);
  const btn = $('createSubmit');
  setLoading(btn, true, 'Gemini conferindo…');
  try {
    const res = await api('counters', { method: 'POST', body: { title, creator, password, geminiKey } });
    setToken(res.counter.id, res.token);
    state.counters.push(res.counter);
    render();
    $('createDialog').close();
    createForm.reset();
    $('titleCount').textContent = '0';
    if (res.moderation?.changed) {
      toast(`O Gemini suavizou o texto: “${res.counter.title}”${res.moderation.reason ? `. ${res.moderation.reason}` : ''}`, 'warn', 9000);
    } else {
      toast('Contador criado! Ele já está desbloqueado neste navegador.', 'ok');
    }
  } catch (ex) {
    showError(err, ex.message);
  } finally {
    setLoading(btn, false, 'Criar');
  }
});

// Desbloquear
let unlockTarget = null;
let afterUnlock = null;
function askUnlock(id, then) {
  const c = state.counters.find((x) => x.id === id);
  if (!c) return;
  unlockTarget = id;
  afterUnlock = then || null;
  setRichText($('unlockName'), c.title);
  $('uPassword').value = '';
  showError($('unlockError'));
  openDialog($('unlockDialog'));
  $('uPassword').focus();
}
$('unlockForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const password = $('uPassword').value;
  if (!password) return showError($('unlockError'), 'Digite a senha.');
  const btn = $('unlockSubmit');
  setLoading(btn, true);
  try {
    const res = await api(`counters/${unlockTarget}/unlock`, { method: 'POST', body: { password } });
    setToken(unlockTarget, res.token);
    $('unlockDialog').close();
    render();
    toast('Desbloqueado! Este navegador vai lembrar.', 'ok');
    const then = afterUnlock;
    afterUnlock = null;
    if (then) then();
  } catch (ex) {
    showError($('unlockError'), ex.message);
    $('uPassword').select();
  } finally {
    setLoading(btn, false);
  }
});
$('unlockDialog').addEventListener('close', () => { afterUnlock = null; });

// Apagar (sempre pede a senha)
let deleteTarget = null;
function askDelete(id) {
  const c = state.counters.find((x) => x.id === id);
  if (!c) return;
  deleteTarget = id;
  setRichText($('deleteName'), c.title);
  $('dPassword').value = '';
  showError($('deleteError'));
  openDialog($('deleteDialog'));
  $('dPassword').focus();
}
$('deleteForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const password = $('dPassword').value;
  if (!password) return showError($('deleteError'), 'Digite a senha do contador.');
  const id = deleteTarget;
  const btn = $('deleteSubmit');
  setLoading(btn, true);
  try {
    await api(`counters/${id}`, { method: 'DELETE', body: { password } });
    setToken(id, null);
    state.counters = state.counters.filter((c) => c.id !== id);
    render();
    $('deleteDialog').close();
    toast('Contador apagado.', 'ok');
  } catch (ex) {
    if (ex.status === 404) { $('deleteDialog').close(); toast('Esse contador já tinha sido apagado.', 'warn'); refresh(); }
    else { showError($('deleteError'), ex.message); $('dPassword').select(); }
  } finally {
    setLoading(btn, false);
  }
});

// ---------- toasts ----------

function toast(msg, kind = '', ms = 4000) {
  const el = document.createElement('div');
  el.className = `toast ${kind}`;
  el.textContent = msg;
  $('toasts').append(el);
  setTimeout(() => { el.classList.add('out'); setTimeout(() => el.remove(), 350); }, ms);
}

// ---------- bolhas ----------

function makeBubbles() {
  const box = $('bubbles');
  const n = window.innerWidth < 600 ? 9 : 16;
  for (let i = 0; i < n; i++) {
    const b = document.createElement('span');
    const size = 14 + Math.random() * 70;
    b.style.width = b.style.height = `${size}px`;
    b.style.left = `${Math.random() * 100}%`;
    b.style.animationDuration = `${18 + Math.random() * 26}s`;
    b.style.animationDelay = `${-Math.random() * 40}s`;
    b.style.setProperty('--sway', `${(Math.random() - 0.5) * 120}px`);
    box.append(b);
  }
}

makeBubbles();

// De vez em quando (a cada 2 a 5 minutos), uma bolha sobe com um peixe-palhaço dentro.
const FISH_SVG = `<svg viewBox="0 0 100 60" aria-hidden="true">
  <defs>
    <linearGradient id="fishBody" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#ffb04a"/><stop offset=".55" stop-color="#ff7417"/><stop offset="1" stop-color="#e2520a"/></linearGradient>
    <clipPath id="fishClip"><ellipse cx="52" cy="30" rx="31" ry="17"/></clipPath>
  </defs>
  <g class="tail"><path d="M24 30 L5 14 Q10 30 5 46 Z" fill="url(#fishBody)" stroke="#1d1d1d" stroke-width="2" stroke-linejoin="round"/><path d="M8 18 Q12 30 8 42" fill="none" stroke="#1d1d1d" stroke-width="2.4"/></g>
  <path d="M40 15 Q50 1 66 14" fill="url(#fishBody)" stroke="#1d1d1d" stroke-width="2" stroke-linejoin="round"/>
  <path d="M42 45 Q50 56 60 46" fill="url(#fishBody)" stroke="#1d1d1d" stroke-width="2" stroke-linejoin="round"/>
  <ellipse cx="52" cy="30" rx="31" ry="17" fill="url(#fishBody)"/>
  <g clip-path="url(#fishClip)" stroke="#1d1d1d" stroke-width="2" fill="#fff">
    <path d="M64 10 Q58 30 64 50 L72 50 Q66 30 72 10 Z"/>
    <path d="M44 10 Q50 30 44 50 L53 50 Q59 30 53 10 Z"/>
    <path d="M24 10 Q29 30 24 50 L31 50 Q35 30 31 10 Z"/>
  </g>
  <ellipse cx="52" cy="30" rx="31" ry="17" fill="none" stroke="#1d1d1d" stroke-width="2"/>
  <path d="M58 37 Q64 42 70 36" fill="#ff9636" stroke="#1d1d1d" stroke-width="1.6" stroke-linejoin="round"/>
  <circle cx="74" cy="25" r="4.6" fill="#fff" stroke="#1d1d1d" stroke-width="1.4"/>
  <circle cx="75.4" cy="25" r="2.6" fill="#111"/><circle cx="76.2" cy="24" r=".9" fill="#fff"/>
  <path d="M81 31 Q83 33 81.5 34.5" fill="none" stroke="#1d1d1d" stroke-width="1.6" stroke-linecap="round"/>
  <ellipse cx="60" cy="20" rx="14" ry="4" fill="#fff" opacity=".28"/>
</svg>`;

function releaseFish() {
  if (document.hidden || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const b = document.createElement('span');
  b.className = `fish-bubble${Math.random() < 0.5 ? ' left' : ''}`;
  b.innerHTML = FISH_SVG;
  b.style.left = `${8 + Math.random() * 80}%`;
  b.style.animationDuration = `${26 + Math.random() * 10}s`;
  b.style.setProperty('--sway', `${(Math.random() - 0.5) * 160}px`);
  b.addEventListener('animationend', (e) => { if (e.target === b) b.remove(); });
  $('bubbles').append(b);
}

function scheduleFish() {
  setTimeout(() => { releaseFish(); scheduleFish(); }, (120 + Math.random() * 180) * 1000);
}
setTimeout(releaseFish, (25 + Math.random() * 35) * 1000); // o primeiro aparece logo, para alguém ver
scheduleFish();
window.__fish = releaseFish;
refresh().then(schedulePoll);
setInterval(() => render(), 30000); // atualiza os "há X minutos"
