import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { criarServidor, aoErroDeEscuta } from '../src/server.js';
import { dadosIniciais } from '../scripts/seed.js';
import { localDate } from '../src/dates.js';

let dir;
let srv;
let base;
const fetchFalso = async () => { throw new Error('offline'); };

before(async () => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'painel-srv-'));
  fs.writeFileSync(path.join(dir, 'dados.json'), JSON.stringify(dadosIniciais(), null, 2));
  fs.writeFileSync(path.join(dir, 'nota.md'), '# oi');
  srv = await criarServidor({ dataDir: dir, githubUser: 'x', port: 0, fetchFn: fetchFalso });
  base = srv.url.replace(/\/$/, '');
});
after(async () => {
  await srv.fechar();
  fs.rmSync(dir, { recursive: true, force: true });
});

const json = (r) => r.json();
const post = (rota, corpo) => fetch(base + rota, {
  method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(corpo),
});

test('saúde, redirects e estáticos', async () => {
  const s = await json(await fetch(base + '/api/saude'));
  assert.equal(s.ok, true);
  assert.match(s.versao, /^\d+\./);
  const r = await fetch(base + '/', { redirect: 'manual' });
  assert.equal(r.status, 302);
  assert.equal(r.headers.get('location'), '/painel/');
  const r2 = await fetch(base + '/wallpaper', { redirect: 'manual' });
  assert.equal(r2.headers.get('location'), '/wallpaper/');
  const h = await fetch(base + '/painel/');
  assert.equal(h.status, 200);
  assert.match(h.headers.get('content-type'), /text\/html/);
});

test('estático bloqueia path traversal e rota desconhecida dá 404 JSON', async () => {
  const r = await fetch(base + '/painel/%2e%2e/%2e%2e/package.json');
  assert.ok([400, 404].includes(r.status));
  const r2 = await fetch(base + '/painel/..%5c..%5cpackage.json');
  assert.ok([400, 404].includes(r2.status));
  const n = await fetch(base + '/api/nada');
  assert.equal(n.status, 404);
  assert.ok((await n.json()).erro);
});

test('marcarTarefa muda /api/dados; op desconhecida 400; JSON inválido 400', async () => {
  const antes = (await json(await fetch(base + '/api/dados'))).dados;
  const t = antes.tarefas[0];
  const r = await post('/api/op/marcarTarefa', { id: t.id, feita: !t.feita });
  assert.equal(r.status, 200);
  const depois = (await json(await fetch(base + '/api/dados'))).dados;
  assert.equal(depois.tarefas.find((x) => x.id === t.id).feita, !t.feita);
  const ruim = await post('/api/op/nada', {});
  assert.equal(ruim.status, 400);
  assert.ok((await ruim.json()).erro);
  const inv = await fetch(base + '/api/op/marcarTarefa', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{nope' });
  assert.equal(inv.status, 400);
});

test('/api/hoje e /api/wallpaper', async () => {
  const h = await json(await fetch(base + '/api/hoje'));
  assert.equal(h.dia, localDate());
  assert.ok(Array.isArray(h.tarefas) && Array.isArray(h.proximos));
  const w = await json(await fetch(base + '/api/wallpaper'));
  assert.equal(w.projetos.length, 4);
  assert.ok('github' in w && 'erro' in w);
});

test('docs: traversal 400, leitura, gravação 204', async () => {
  assert.equal((await fetch(base + '/api/doc?caminho=../x.md')).status, 400);
  const l = await fetch(base + '/api/doc?caminho=nota.md');
  assert.match(l.headers.get('content-type'), /text\/plain; charset=utf-8/);
  assert.equal(await l.text(), '# oi');
  const p = await fetch(base + '/api/doc?caminho=nota.md', { method: 'PUT', body: '# novo' });
  assert.equal(p.status, 204);
  assert.equal(fs.readFileSync(path.join(dir, 'nota.md'), 'utf8'), '# novo');
  const lista = await json(await fetch(base + '/api/docs'));
  assert.ok(lista.some((d) => d.caminho === 'nota.md'));
});

test('foto: salva, aplica op, /fundo serve; tipo inválido 415; >15MB 413', async () => {
  assert.equal((await fetch(base + '/fundo')).status, 404);
  const bytes = Buffer.from([0xff, 0xd8, 0xff, 0xd9]);
  const r = await fetch(base + '/api/foto', { method: 'POST', headers: { 'Content-Type': 'image/jpeg' }, body: bytes });
  assert.equal(r.status, 200);
  assert.ok(fs.existsSync(path.join(dir, 'wallpaper', 'fundo.jpg')));
  const d = (await json(await fetch(base + '/api/dados'))).dados;
  assert.equal(d.aparencia.foto, 'fundo.jpg');
  const f = await fetch(base + '/fundo');
  assert.equal(f.status, 200);
  assert.equal(f.headers.get('content-type'), 'image/jpeg');
  const ruim = await fetch(base + '/api/foto', { method: 'POST', headers: { 'Content-Type': 'text/plain' }, body: 'x' });
  assert.equal(ruim.status, 415);
  const grande = await fetch(base + '/api/foto', {
    method: 'POST', headers: { 'Content-Type': 'image/png' }, body: Buffer.alloc(15 * 1024 * 1024 + 1),
  });
  assert.equal(grande.status, 413);
});

test('SSE envia retry e "mudou" após uma operação', async () => {
  const recebido = await new Promise((resolve, reject) => {
    const req = http.get(base + '/api/eventos', (res) => {
      assert.match(res.headers['content-type'], /text\/event-stream/);
      let buf = '';
      res.setEncoding('utf8');
      res.on('data', (c) => {
        buf += c;
        if (buf.includes('retry: 3000') && !buf.includes('__pedido')) {
          buf += '__pedido';
          post('/api/op/adicionarTarefa', { texto: 'sse', data: localDate() }).catch(reject);
        }
        if (buf.includes('event: mudou')) { req.destroy(); resolve(buf); }
      });
    });
    req.on('error', (e) => { if (e.code !== 'ECONNRESET') reject(e); });
    setTimeout(() => reject(new Error('timeout SSE')), 4000).unref();
  });
  assert.match(recebido, /event: mudou\ndata: \{\}/);
});

test('aoErroDeEscuta: EADDRINUSE => ja-rodando', () => {
  assert.equal(aoErroDeEscuta({ code: 'EADDRINUSE' }), 'ja-rodando');
  assert.equal(aoErroDeEscuta({ code: 'EACCES' }), 'outro');
});

test('segundo servidor na mesma porta rejeita com EADDRINUSE', async () => {
  const porta = Number(new URL(srv.url).port);
  await assert.rejects(
    criarServidor({ dataDir: dir, githubUser: 'x', port: porta, fetchFn: fetchFalso }),
    (e) => aoErroDeEscuta(e) === 'ja-rodando',
  );
});

test('/api/inicio devolve resumoInicio', async () => {
  const r = await json(await fetch(base + '/api/inicio'));
  assert.deepEqual(Object.keys(r).sort(), ['adiadasMuito', 'projetosAtivos', 'proximasMetas', 'sequenciaDias', 'tarefasHoje']);
  assert.equal(typeof r.tarefasHoje.total, 'number');
  assert.ok(Array.isArray(r.proximasMetas) && r.proximasMetas.length <= 5);
  const antes = r.tarefasHoje.total;
  assert.equal((await post('/api/op/adicionarTarefa', { texto: 'inicio', data: localDate() })).status, 200);
  assert.equal((await json(await fetch(base + '/api/inicio'))).tarefasHoje.total, antes + 1);
});

test('segurança: text/plain 415, Host 403, Origin 403, mesma origem ok, URL ruim 400', async () => {
  const tp = await fetch(base + '/api/op/adicionarTarefa', { method: 'POST', headers: { 'Content-Type': 'text/plain' }, body: '{}' });
  assert.equal(tp.status, 415);
  const porta = new URL(base).port;
  const bruto = (opts) => new Promise((resolve, reject) => {
    const req = http.request({ host: '127.0.0.1', port: porta, ...opts }, (res) => {
      res.resume();
      res.on('end', () => resolve(res.statusCode));
    });
    req.on('error', reject);
    req.end(opts.corpo);
  });
  assert.equal(await bruto({ path: '/api/dados', headers: { Host: 'evil.example.com' } }), 403);
  assert.equal(await bruto({ path: '/api/dados', headers: { Host: `localhost:${porta}` } }), 200);
  const op = { method: 'POST', path: '/api/op/adicionarTarefa', corpo: JSON.stringify({ texto: 'o', data: localDate() }) };
  assert.equal(await bruto({ ...op, headers: { Host: `127.0.0.1:${porta}`, 'Content-Type': 'application/json', Origin: 'https://evil.example.com' } }), 403);
  assert.equal(await bruto({ ...op, headers: { Host: `127.0.0.1:${porta}`, 'Content-Type': 'application/json', Origin: `http://127.0.0.1:${porta}` } }), 200);
  assert.equal((await fetch(base + '/painel/%E0%A4%A')).status, 400);
  assert.equal((await fetch(base + '/api/op/%E0%A4%A', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' })).status, 400);
});
