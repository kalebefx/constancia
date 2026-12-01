// Rotas de "Tocando agora" com um midia falso injetado.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { criarServidor } from '../src/server.js';
import { dadosIniciais } from '../scripts/seed.js';

function midiaFalsa() {
  const f = {
    estado: { disponivel: true, tocando: true, titulo: 'Faixa', artista: 'Artista', capaVersao: 1, temCapa: true },
    bytes: { tipo: 'image/jpeg', bytes: Buffer.from([0xff, 0xd8, 0xff, 1, 2]) },
    chamadas: [],
    iniciou: 0,
    parou: 0,
    ouvintes: new Set(),
    resposta: { ok: true, msg: 'feito' },
    get: () => ({ ...f.estado }),
    capa: () => f.bytes,
    comando: async (n) => { f.chamadas.push(n); return f.resposta; },
    iniciar: () => { f.iniciou += 1; },
    parar: () => { f.parou += 1; },
    onMudou: (cb) => { f.ouvintes.add(cb); return () => f.ouvintes.delete(cb); },
    emitir: (e) => { f.estado = e; for (const cb of [...f.ouvintes]) cb({ ...e }); },
  };
  return f;
}

async function comServidor(midia, fn) {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'painel-midia-'));
  fs.writeFileSync(path.join(d, 'dados.json'), JSON.stringify(dadosIniciais()));
  const s = await criarServidor({ dataDir: d, port: 0, fetchFn: async () => { throw new Error('offline'); }, midia });
  const base = s.url.replace(/\/$/, '');
  try { await fn(base); } finally { await s.fechar(); fs.rmSync(d, { recursive: true, force: true }); }
}
const post = (base, rota, extra = {}) => fetch(base + rota, {
  method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}', ...extra,
});

test('liga o ajudante ao subir e desliga ao fechar', async () => {
  const m = midiaFalsa();
  await comServidor(m, async () => { assert.equal(m.iniciou, 1); assert.equal(m.parou, 0); });
  assert.ok(m.parou >= 1);
  assert.equal(m.ouvintes.size, 0);
});

test('GET /api/midia devolve o estado, sem cache e sem a capa embutida', async () => {
  await comServidor(midiaFalsa(), async (base) => {
    const r = await fetch(base + '/api/midia');
    assert.equal(r.status, 200);
    assert.equal(r.headers.get('cache-control'), 'no-store');
    const j = await r.json();
    assert.equal(j.disponivel, true);
    assert.equal(j.titulo, 'Faixa');
    assert.equal(j.capaVersao, 1);
    assert.equal('capa' in j, false);
  });
});

test('sem passar midia (padrão), a rota responde indisponível', async () => {
  await comServidor(undefined, async (base) => {
    const j = await (await fetch(base + '/api/midia')).json();
    assert.equal(j.disponivel, false);
    assert.equal((await fetch(base + '/api/midia/capa')).status, 404);
  });
});

test('GET /api/midia/capa entrega os bytes com o tipo certo e 404 sem capa', async () => {
  const m = midiaFalsa();
  await comServidor(m, async (base) => {
    const r = await fetch(base + '/api/midia/capa');
    assert.equal(r.status, 200);
    assert.equal(r.headers.get('content-type'), 'image/jpeg');
    assert.equal(r.headers.get('cache-control'), 'no-store');
    assert.deepEqual(Buffer.from(await r.arrayBuffer()), m.bytes.bytes);
    m.bytes = null;
    assert.equal((await fetch(base + '/api/midia/capa')).status, 404);
  });
});

test('POST /api/midia/:cmd aciona o comando; falha do player vira 409; desconhecido 404', async () => {
  const m = midiaFalsa();
  await comServidor(m, async (base) => {
    for (const c of ['tocarPausar', 'proxima', 'anterior']) {
      const r = await post(base, `/api/midia/${c}`);
      assert.equal(r.status, 200);
      assert.deepEqual(await r.json(), { ok: true });
    }
    assert.deepEqual(m.chamadas, ['tocarPausar', 'proxima', 'anterior']);
    m.resposta = { ok: false, msg: 'nada tocando' };
    const f = await post(base, '/api/midia/proxima');
    assert.equal(f.status, 409);
    assert.deepEqual(await f.json(), { ok: false, erro: 'nada tocando' });
    const d = await post(base, '/api/midia/apagarTudo');
    assert.equal(d.status, 404);
    assert.equal(m.chamadas.length, 4);
  });
});

test('POST /api/midia/:cmd exige JSON, Host e Origin válidos', async () => {
  const m = midiaFalsa();
  await comServidor(m, async (base) => {
    const semTipo = await fetch(base + '/api/midia/proxima', { method: 'POST', headers: { 'Content-Type': 'text/plain' }, body: 'x' });
    assert.equal(semTipo.status, 415);
    const estrangeira = await post(base, '/api/midia/proxima', { headers: { 'Content-Type': 'application/json', Origin: 'http://evil.example' } });
    assert.equal(estrangeira.status, 403);
    // Host falso (rebinding): fetch não deixa trocar o Host, então vai por http cru.
    const porta = new URL(base).port;
    const status = await new Promise((resolve, reject) => {
      const req = http.request({ host: '127.0.0.1', port: porta, path: '/api/midia/proxima', method: 'POST', headers: { Host: 'evil.example', 'Content-Type': 'application/json' } }, (res) => { res.resume(); resolve(res.statusCode); });
      req.on('error', reject);
      req.end('{}');
    });
    assert.equal(status, 403);
    assert.deepEqual(m.chamadas, []);
  });
});

test('SSE: mudança de mídia chega como event: midia (e não como mudou)', async () => {
  const m = midiaFalsa();
  await comServidor(m, async (base) => {
    const ac = new AbortController();
    const r = await fetch(base + '/api/eventos', { signal: ac.signal });
    const leitor = r.body.getReader();
    const dec = new TextDecoder();
    let buf = '';
    const ler = async (ate) => {
      const fim = Date.now() + 3000;
      while (!buf.includes(ate) && Date.now() < fim) {
        const { value, done } = await leitor.read();
        if (done) break;
        buf += dec.decode(value);
      }
    };
    await ler('retry:');
    m.emitir({ disponivel: true, tocando: false, titulo: 'Outra', capaVersao: 2 });
    await ler('event: midia');
    ac.abort();
    const bloco = buf.split('\n\n').find((b) => b.startsWith('event: midia'));
    assert.ok(bloco, buf);
    const dados = JSON.parse(bloco.split('\n').find((l) => l.startsWith('data: ')).slice(6));
    assert.equal(dados.titulo, 'Outra');
    assert.equal(dados.capaVersao, 2);
    assert.equal(buf.includes('event: mudou'), false);
  });
});
