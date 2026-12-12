// Testes de ponta a ponta da API: sobe um Gemini falso e o Worker real (wrangler dev + D1 local).
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { spawn, execSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

const WORKER_PORT = 8788;
const MOCK_PORT = 8790;
const BASE = `http://127.0.0.1:${WORKER_PORT}`;
const GOOD_KEY = 'AIza-test-key';

let mock, worker, persistDir;
const geminiCalls = [];

function startMockGemini() {
  return new Promise((resolve) => {
    mock = http.createServer((req, res) => {
      let body = '';
      req.on('data', (c) => (body += c));
      req.on('end', () => {
        const model = /models\/([^:]+):/.exec(req.url)?.[1];
        const key = req.headers['x-goog-api-key'];
        const payload = JSON.parse(body);
        const input = JSON.parse(payload.contents[0].parts[0].text);
        geminiCalls.push({ model, key, input, payload });
        const send = (status, data) => { res.writeHead(status, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(data)); };

        if (key !== GOOD_KEY) return send(400, { error: { message: 'API key not valid. Please pass a valid API key.' } });
        if (input.titulo.includes('FALLBACK') && model === 'gemini-flash-latest') return send(503, { error: { message: 'overloaded' } });
        if (input.titulo.includes('QUOTA')) return send(429, { error: { message: 'quota' } });

        const bad = /PALAVRÃO/.test(input.titulo) || /PALAVRÃO/.test(input.criador);
        const verdict = bad
          ? { aceitavel: false, titulo: input.titulo.replace(/PALAVRÃO/g, 'coisa feia'), criador: input.criador.replace(/PALAVRÃO/g, 'Fulano'), motivo: 'Troquei um termo pesado.' }
          : { aceitavel: true, titulo: input.titulo, criador: input.criador, motivo: '' };
        send(200, { candidates: [{ content: { parts: [{ text: JSON.stringify(verdict) }] } }] });
      });
    });
    mock.listen(MOCK_PORT, '127.0.0.1', resolve);
  });
}

async function waitForWorker() {
  for (let i = 0; i < 120; i++) {
    try {
      const r = await fetch(`${BASE}/api/counters`);
      if (r.ok) return;
    } catch {}
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error('wrangler dev não subiu');
}

before(async () => {
  await startMockGemini();
  persistDir = mkdtempSync(path.join(tmpdir(), 'contadores-test-'));
  execSync(`npx wrangler d1 migrations apply contadores --local --persist-to "${persistDir}"`, { stdio: 'ignore' });
  worker = spawn(
    'npx',
    ['wrangler', 'dev', '--port', String(WORKER_PORT), '--ip', '127.0.0.1', '--persist-to', persistDir,
     '--var', `GEMINI_API_BASE:http://127.0.0.1:${MOCK_PORT}`, 'ADMIN_PASSWORD:chave-admin', '--show-interactive-dev-session=false'],
    { shell: true, stdio: 'ignore' }
  );
  await waitForWorker();
});

after(() => {
  mock?.close();
  if (worker) {
    if (process.platform === "win32") { try { execSync(`taskkill /pid ${worker.pid} /T /F`, { stdio: "ignore" }); } catch {} }
    else worker.kill();
  }
  try { rmSync(persistDir, { recursive: true, force: true }); } catch {}
});

async function call(pathname, { method = 'GET', body, token, headers = {} } = {}) {
  const h = { ...headers };
  if (body !== undefined) h['Content-Type'] = 'application/json';
  if (token) h.Authorization = `Bearer ${token}`;
  const res = await fetch(BASE + pathname, { method, headers: h, body: body === undefined ? undefined : JSON.stringify(body) });
  const text = await res.text();
  let data; try { data = JSON.parse(text); } catch { data = text; }
  return { status: res.status, data, headers: res.headers };
}

const create = (over = {}) =>
  call('/api/counters', { method: 'POST', body: { title: 'Menções ao café', creator: 'Ana', password: 'segredo', geminiKey: GOOD_KEY, ...over } });

test('página inicial é servida com CSP', async () => {
  const r = await call('/');
  assert.equal(r.status, 200);
  assert.match(r.data, /Contadores de Menções/);
  assert.match(r.headers.get('content-security-policy') || '', /default-src 'self'/);
});

test('lista começa vazia e informa o máximo', async () => {
  const r = await call('/api/counters');
  assert.equal(r.status, 200);
  assert.deepEqual(r.data, { max: 16, counters: [] });
  assert.equal(r.headers.get('cache-control'), 'no-store');
});

test('validação na criação', async () => {
  assert.equal((await create({ title: '   ' })).status, 400);
  assert.equal((await create({ creator: '' })).status, 400);
  assert.equal((await create({ password: '123' })).status, 400);
  assert.equal((await create({ title: 'x'.repeat(201) })).status, 400);
  assert.equal((await create({ creator: 'x'.repeat(41) })).status, 400);
  const noKey = await create({ geminiKey: '' });
  assert.equal(noKey.status, 400);
  assert.match(noKey.data.error, /Gemini/);
  assert.equal((await call('/api/counters', { method: 'POST', body: 'não é objeto' })).status, 400);
});

test('chave do Gemini inválida é rejeitada e nada é criado', async () => {
  const r = await create({ geminiKey: 'chave-errada' });
  assert.equal(r.status, 400);
  assert.equal(r.data.error, 'Chave do Gemini inválida.');
  assert.equal((await call('/api/counters')).data.counters.length, 0);
});

test('cota esgotada vira 429 amigável', async () => {
  const r = await create({ title: 'QUOTA' });
  assert.equal(r.status, 429);
});

let main; // contador principal dos testes seguintes

test('cria contador, devolve token e não vaza senha', async () => {
  const r = await create({ title: '  Quantas   vezes\nfalaram de café  ' });
  assert.equal(r.status, 201);
  assert.match(r.data.token, /^[a-f0-9]{64}$/);
  assert.equal(r.data.counter.title, 'Quantas vezes falaram de café');
  assert.equal(r.data.counter.creator, 'Ana');
  assert.equal(r.data.counter.count, 0);
  assert.equal(r.data.moderation.changed, false);
  main = r.data;

  const call0 = geminiCalls.at(-1);
  assert.equal(call0.key, GOOD_KEY);
  assert.equal(call0.payload.generationConfig.responseMimeType, 'application/json');

  const list = await call('/api/counters');
  const text = JSON.stringify(list.data);
  assert.ok(!/pw_|hash|salt|token|segredo/.test(text), 'lista pública não pode expor segredos');
});

test('Gemini troca títulos escabrosos', async () => {
  const r = await create({ title: 'Que PALAVRÃO!', creator: 'PALAVRÃO da Silva' });
  assert.equal(r.status, 201);
  assert.equal(r.data.counter.title, 'Que coisa feia!');
  assert.equal(r.data.counter.creator, 'Fulano da Silva');
  assert.equal(r.data.moderation.changed, true);
  assert.equal(r.data.moderation.originalTitle, 'Que PALAVRÃO!');
  await call(`/api/counters/${r.data.counter.id}`, { method: 'DELETE', body: { password: 'segredo' } });
});

test('cai para o próximo modelo quando o primeiro está sobrecarregado', async () => {
  const before = geminiCalls.length;
  const r = await create({ title: 'FALLBACK ok' });
  assert.equal(r.status, 201);
  const models = geminiCalls.slice(before).map((c) => c.model);
  assert.deepEqual(models, ['gemini-flash-latest', 'gemini-2.5-flash']);
  await call(`/api/counters/${r.data.counter.id}`, { method: 'DELETE', body: { password: 'segredo' } });
});

test('incrementar exige token válido', async () => {
  const id = main.counter.id;
  assert.equal((await call(`/api/counters/${id}/increment`, { method: 'POST', body: { delta: 1 } })).status, 401);
  assert.equal((await call(`/api/counters/${id}/increment`, { method: 'POST', body: { delta: 1 }, token: 'a'.repeat(64) })).status, 401);
  assert.equal((await call(`/api/counters/naoexiste1/increment`, { method: 'POST', body: { delta: 1 }, token: main.token })).status, 404);
});

test('incrementa, decrementa e não fica negativo', async () => {
  const id = main.counter.id;
  const inc = (delta) => call(`/api/counters/${id}/increment`, { method: 'POST', body: { delta }, token: main.token });
  assert.equal((await inc(1)).data.count, 1);
  assert.equal((await inc(1)).data.count, 2);
  assert.equal((await inc(-1)).data.count, 1);
  assert.equal((await inc(-1)).data.count, 0);
  assert.equal((await inc(-1)).data.count, 0);
  assert.equal((await inc(5)).status, 400);
  assert.equal((await inc('1')).status, 400);
});

test('incrementos simultâneos não se perdem', async () => {
  const id = main.counter.id;
  await Promise.all(Array.from({ length: 20 }, () =>
    call(`/api/counters/${id}/increment`, { method: 'POST', body: { delta: 1 }, token: main.token })));
  const c = (await call('/api/counters')).data.counters.find((x) => x.id === id);
  assert.equal(c.count, 20);
});

test('desbloqueio com senha devolve o token; senha errada não', async () => {
  const id = main.counter.id;
  const wrong = await call(`/api/counters/${id}/unlock`, { method: 'POST', body: { password: 'errada' }, headers: { 'CF-Connecting-IP': '10.0.0.1' } });
  assert.equal(wrong.status, 401);
  assert.equal(wrong.data.token, undefined);
  const ok = await call(`/api/counters/${id}/unlock`, { method: 'POST', body: { password: 'segredo' }, headers: { 'CF-Connecting-IP': '10.0.0.1' } });
  assert.equal(ok.status, 200);
  assert.equal(ok.data.token, main.token);
  assert.equal((await call(`/api/counters/${id}/verify`, { method: 'POST', token: ok.data.token })).data.valid, true);
});

test('muitas senhas erradas bloqueiam temporariamente', async () => {
  const id = main.counter.id;
  const headers = { 'CF-Connecting-IP': '10.0.0.99' };
  for (let i = 0; i < 8; i++) {
    assert.equal((await call(`/api/counters/${id}/unlock`, { method: 'POST', body: { password: `x${i}` }, headers })).status, 401);
  }
  const blocked = await call(`/api/counters/${id}/unlock`, { method: 'POST', body: { password: 'segredo' }, headers });
  assert.equal(blocked.status, 429);
  // Outro IP continua podendo entrar.
  const other = await call(`/api/counters/${id}/unlock`, { method: 'POST', body: { password: 'segredo' }, headers: { 'CF-Connecting-IP': '10.0.0.100' } });
  assert.equal(other.status, 200);
});

test('limite de 16 contadores', async () => {
  const made = [];
  const current = (await call('/api/counters')).data.counters.length;
  for (let i = current; i < 16; i++) {
    const r = await create({ title: `Contador ${i}` });
    assert.equal(r.status, 201);
    made.push(r.data);
  }
  const over = await create({ title: 'Um a mais' });
  assert.equal(over.status, 409);
  assert.equal((await call('/api/counters')).data.counters.length, 16);
  for (const m of made) await call(`/api/counters/${m.counter.id}`, { method: 'DELETE', body: { password: 'segredo' } });
});

test('apagar exige a senha (token não basta) e libera a vaga', async () => {
  const id = main.counter.id;
  const headers = { 'CF-Connecting-IP': '10.0.0.7' };
  assert.equal((await call(`/api/counters/${id}`, { method: 'DELETE', token: main.token, body: {}, headers })).status, 400);
  assert.equal((await call(`/api/counters/${id}`, { method: 'DELETE', body: { password: 'errada' }, headers })).status, 401);
  assert.equal((await call('/api/counters')).data.counters.length, 1);
  assert.equal((await call(`/api/counters/${id}`, { method: 'DELETE', body: { password: 'segredo' }, headers })).status, 200);
  assert.equal((await call('/api/counters')).data.counters.length, 0);
  assert.equal((await call(`/api/counters/${id}`, { method: 'DELETE', body: { password: 'segredo' }, headers })).status, 404);
});

test('senha de admin apaga qualquer contador; emoji composto sobrevive', async () => {
  const r = await create({ title: 'Família 👨‍👩‍👧 e 🫵🏻', password: 'outra-senha' });
  assert.equal(r.status, 201);
  assert.equal(r.data.counter.title, 'Família 👨‍👩‍👧 e 🫵🏻');
  const id = r.data.counter.id;
  const headers = { 'CF-Connecting-IP': '10.0.0.8' };
  assert.equal((await call(`/api/counters/${id}`, { method: 'DELETE', body: { password: 'chave-errada' }, headers })).status, 401);
  const ok = await call(`/api/counters/${id}`, { method: 'DELETE', body: { password: 'chave-admin' }, headers });
  assert.equal(ok.status, 200);
  assert.equal(ok.data.admin, true);
  assert.equal((await call(`/api/counters/${id}`, { method: 'DELETE', body: { password: 'chave-admin' }, headers })).status, 404);
  // A senha de admin só apaga: não destrava a edição.
  const r2 = await create({ password: 'mais-uma' });
  assert.equal((await call(`/api/counters/${r2.data.counter.id}/unlock`, { method: 'POST', body: { password: 'chave-admin' }, headers })).status, 401);
  await call(`/api/counters/${r2.data.counter.id}`, { method: 'DELETE', body: { password: 'chave-admin' }, headers });
});

test('rotas desconhecidas', async () => {
  assert.equal((await call('/api/nada')).status, 404);
  assert.equal((await call('/api/counters', { method: 'PUT' })).status, 405);
  assert.equal((await call('/api/counters/../x')).status, 404);
});
