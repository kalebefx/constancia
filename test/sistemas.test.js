import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createSistemas } from '../src/sistemas.js';

const criados = [];
const ativos = [];
after(() => {
  for (const s of ativos) s.parar();
  for (const d of criados) fs.rmSync(d, { recursive: true, force: true });
});
function tmpCache() {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'sis-'));
  criados.push(d);
  return path.join(d, 'sistemas-cache.json');
}
const ok = (status = 200, corpo = '') => ({ ok: status >= 200 && status < 300, status, json: async () => corpo });
const commit = (data) => ok(200, [{ commit: { committer: { date: data } } }]);

function criar(fetchFn, extra = {}) {
  let t = 1_000;
  const relogio = { avanca: (ms) => { t += ms; } };
  const s = createSistemas({ cacheFile: tmpCache(), fetchFn, log: () => {}, timeoutMs: 50, agora: () => t, ...extra });
  ativos.push(s);
  return { s, relogio };
}

test('todas as urls ok: online com o maior tempo de resposta', async () => {
  const atrasos = { 'https://a.exemplo/': 5, 'https://b.exemplo/': 40 };
  const fetchFn = async (url) => { await new Promise((r) => setTimeout(r, atrasos[url])); return ok(); };
  let t = 0;
  const { s } = criar(fetchFn, { agora: () => (t += 10) }); // cada leitura do relógio avança 10 ms
  s.definir([{ projetoId: 'p1', urls: Object.keys(atrasos) }]);
  assert.equal(s.get().p1.estado, 'verificando');
  await s.atualizar();
  const r = s.get().p1;
  assert.equal(r.estado, 'online');
  assert.ok(Number.isFinite(r.ms) && r.ms > 0);
  assert.ok(r.verificadoEm);
});

test('ms é o maior entre as urls (a mais lenta vem primeiro)', async () => {
  const fetchFn = async (url) => { await new Promise((r) => setTimeout(r, url.includes('lenta') ? 60 : 2)); return ok(); };
  const { s } = criar(fetchFn, { agora: () => Date.now(), timeoutMs: 1000 });
  s.definir([{ projetoId: 'p1', urls: ['https://lenta.exemplo/', 'https://rapida.exemplo/'] }]);
  await s.atualizar();
  assert.ok(s.get().p1.ms >= 50, 'ms=' + s.get().p1.ms);
});

test('4xx conta como online (servidor respondeu)', async () => {
  const { s } = criar(async () => ok(404));
  s.definir([{ projetoId: 'p1', urls: ['https://api.exemplo/'] }]);
  await s.atualizar();
  assert.equal(s.get().p1.estado, 'online');
});

test('GitHub travado (fetch ou json) não trava as rodadas seguintes', async () => {
  let modo = 'fetch';
  const fetchFn = async () => {
    if (modo === 'fetch') return new Promise(() => {});
    if (modo === 'json') return { ok: true, status: 200, json: () => new Promise(() => {}) };
    return commit('2026-11-30T10:00:00Z');
  };
  const { s } = criar(fetchFn, { timeoutMs: 20 });
  s.definir([{ projetoId: 'p1', repo: 'dono/nome' }]);
  await s.atualizar();
  assert.equal(s.get().p1.commitEm, undefined);
  modo = 'json';
  await s.atualizar();
  modo = 'ok';
  await s.atualizar();
  assert.equal(s.get().p1.commitEm, '2026-11-30T10:00:00Z');
});

test('commit recente no cache não é buscado de novo; forcar ignora; expira no intervalo', async () => {
  let chamadas = 0;
  const { s, relogio } = criar(async () => { chamadas++; return commit('2026-11-30T10:00:00Z'); }, { intervaloRepoMs: 1000 });
  s.definir([{ projetoId: 'p1', repo: 'dono/nome' }]);
  await s.atualizar();
  await s.atualizar();
  assert.equal(chamadas, 1);
  await s.atualizar({ forcar: true });
  assert.equal(chamadas, 2);
  relogio.avanca(1001);
  await s.atualizar();
  assert.equal(chamadas, 3);
});

test('pedido durante uma rodada em andamento vira rodada seguinte', async () => {
  let libera;
  const portao = new Promise((r) => { libera = r; });
  let chamadas = 0;
  const { s } = criar(async () => { chamadas++; if (chamadas === 1) await portao; return ok(); });
  s.definir([{ projetoId: 'p1', urls: ['https://a.exemplo/'] }]);
  const a = s.atualizar();
  const b = s.atualizar({ forcar: true });
  libera();
  await Promise.all([a, b]);
  assert.equal(chamadas, 2);
});

test('mudar as urls em definir() volta para verificando', async () => {
  const { s } = criar(async () => ok());
  s.definir([{ projetoId: 'p1', urls: ['https://a.exemplo/'] }]);
  await s.atualizar();
  assert.equal(s.get().p1.estado, 'online');
  s.definir([{ projetoId: 'p1', urls: ['https://b.exemplo/'] }]);
  assert.equal(s.get().p1.estado, 'verificando');
  s.definir([{ projetoId: 'p1' }]);
  assert.equal(s.get().p1.estado, 'verificando');
});

test('cache salvo só contém projetos da lista', async () => {
  const cacheFile = tmpCache();
  const s = createSistemas({ cacheFile, fetchFn: async () => ok(), log: () => {} });
  s.definir([{ projetoId: 'a', urls: ['https://a.exemplo/'] }, { projetoId: 'b', urls: ['https://b.exemplo/'] }]);
  await s.atualizar();
  s.definir([{ projetoId: 'b', urls: ['https://b.exemplo/'] }]);
  await s.atualizar();
  assert.deepEqual(Object.keys(JSON.parse(fs.readFileSync(cacheFile, 'utf8'))), ['b']);
});

test('url local alcançável: estado local', async () => {
  const { s } = criar(async () => ok());
  s.definir([
    { projetoId: 'p1', urls: ['http://127.0.0.1:3000/'] },
    { projetoId: 'p2', urls: ['https://a.exemplo/', 'http://localhost:1/'] },
  ]);
  await s.atualizar();
  assert.equal(s.get().p1.estado, 'local');
  assert.equal(s.get().p2.estado, 'local');
});

test('uma falha mantém o estado anterior; duas seguidas viram fora com falhaEm', async () => {
  let api = true;
  const fetchFn = async (url) => (url.includes('api') && !api ? ok(500) : ok());
  const { s } = criar(fetchFn);
  s.definir([{ projetoId: 'p1', urls: ['https://site.exemplo/', 'https://api.exemplo/'] }]);
  await s.atualizar();
  assert.equal(s.get().p1.estado, 'online');
  api = false;
  await s.atualizar();
  assert.equal(s.get().p1.estado, 'online');
  await s.atualizar();
  assert.equal(s.get().p1.estado, 'fora');
  assert.equal(s.get().p1.falhaEm, 'https://api.exemplo/');
  api = true;
  await s.atualizar();
  assert.equal(s.get().p1.estado, 'online');
  assert.equal(s.get().p1.falhaEm, undefined);
  api = false;
  await s.atualizar(); // contador zerou: uma falha só não derruba
  assert.equal(s.get().p1.estado, 'online');
});

test('falha de DNS sem resultado anterior: continua verificando, depois fora', async () => {
  const { s } = criar(async () => { throw new Error('getaddrinfo ENOTFOUND'); });
  s.definir([{ projetoId: 'p1', urls: ['https://x.exemplo/'] }]);
  await s.atualizar();
  assert.equal(s.get().p1.estado, 'verificando');
  await s.atualizar();
  assert.equal(s.get().p1.estado, 'fora');
});

test('timeout: fetch que nunca responde conta como falha e não trava', async () => {
  const { s } = criar(() => new Promise(() => {}), { timeoutMs: 20 });
  s.definir([{ projetoId: 'p1', urls: ['https://lento.exemplo/'] }]);
  await s.atualizar();
  await s.atualizar();
  assert.equal(s.get().p1.estado, 'fora');
  assert.equal(s.get().p1.falhaEm, 'https://lento.exemplo/');
});

test('commit: lê committer.date e envia User-Agent', async () => {
  let visto;
  const fetchFn = async (url, opts) => { visto = { url, opts }; return commit('2026-11-30T10:00:00Z'); };
  const { s } = criar(fetchFn);
  s.definir([{ projetoId: 'p1', repo: 'dono/nome' }]);
  await s.atualizar();
  assert.equal(visto.url, 'https://api.github.com/repos/dono/nome/commits?per_page=1');
  assert.equal(visto.opts.headers['User-Agent'], 'constancia');
  assert.equal(s.get().p1.commitEm, '2026-11-30T10:00:00Z');
});

test('GitHub 403/429/500, falha de rede e resposta vazia mantêm o commitEm antigo', async () => {
  let resposta = commit('2026-11-30T10:00:00Z');
  const { s, relogio } = criar(async () => { if (resposta instanceof Error) throw resposta; return resposta; }, { intervaloRepoMs: 1000 });
  s.definir([{ projetoId: 'p1', repo: 'dono/nome' }]);
  await s.atualizar();
  for (const r of [ok(403), ok(429), ok(500), new Error('rede'), ok(200, [])]) {
    resposta = r;
    relogio.avanca(1_000_000);
    await s.atualizar();
    assert.equal(s.get().p1.commitEm, '2026-11-30T10:00:00Z');
  }
});

test('403 do GitHub adia a próxima consulta ao repo até o intervalo', async () => {
  let chamadas = 0;
  const { s, relogio } = criar(async () => { chamadas++; return ok(403); }, { intervaloRepoMs: 1000 });
  s.definir([{ projetoId: 'p1', repo: 'dono/nome' }]);
  await s.atualizar();
  await s.atualizar();
  assert.equal(chamadas, 1);
  relogio.avanca(1001);
  await s.atualizar();
  assert.equal(chamadas, 2);
});

test('cache: grava e é carregado em iniciar() antes de qualquer checagem', async () => {
  const cacheFile = tmpCache();
  const a = createSistemas({ cacheFile, fetchFn: async (u) => (u.includes('github') ? commit('2026-11-30T10:00:00Z') : ok()), log: () => {} });
  a.definir([{ projetoId: 'p1', urls: ['https://a.exemplo/'], repo: 'dono/nome' }]);
  await a.atualizar();
  assert.ok(fs.existsSync(cacheFile));
  assert.ok(!fs.existsSync(`${cacheFile}.tmp`));
  const b = createSistemas({ cacheFile, fetchFn: () => new Promise(() => {}), log: () => {}, timeoutMs: 20 });
  ativos.push(b);
  b.definir([{ projetoId: 'p1', urls: ['https://a.exemplo/'], repo: 'dono/nome' }]);
  b.iniciar();
  assert.equal(b.get().p1.estado, 'online');
  assert.equal(b.get().p1.commitEm, '2026-11-30T10:00:00Z');
  b.parar();
});

test('definir remove projetos que saíram da lista', async () => {
  const { s } = criar(async () => ok());
  s.definir([{ projetoId: 'a', urls: ['https://a.exemplo/'] }, { projetoId: 'b', urls: ['https://b.exemplo/'] }]);
  await s.atualizar();
  s.definir([{ projetoId: 'b', urls: ['https://b.exemplo/'] }]);
  assert.deepEqual(Object.keys(s.get()), ['b']);
});

test('onAtualizado dispara; ouvinte que lança não quebra', async () => {
  const { s } = criar(async () => ok());
  let n = 0;
  s.onAtualizado(() => { throw new Error('x'); });
  s.onAtualizado((g) => { n++; assert.ok(g.p1); });
  s.definir([{ projetoId: 'p1', urls: ['https://a.exemplo/'] }]);
  await s.atualizar();
  assert.equal(n, 1);
});

test('iniciar/parar: com erro de rede nada propaga e os timers são limpos', async () => {
  let chamadas = 0;
  const { s } = criar(async () => { chamadas++; throw new Error('getaddrinfo ENOTFOUND'); }, { intervaloUrlMs: 10, intervaloRepoMs: 10 });
  s.definir([{ projetoId: 'p1', urls: ['https://x.exemplo/'], repo: 'a/b' }]);
  s.iniciar();
  s.iniciar();
  await new Promise((r) => setTimeout(r, 60));
  s.parar();
  assert.ok(['verificando', 'fora'].includes(s.get().p1.estado));
  await new Promise((r) => setTimeout(r, 30)); // deixa uma rodada em voo terminar
  const depois = chamadas;
  await new Promise((r) => setTimeout(r, 50));
  assert.equal(chamadas, depois, 'nenhum timer rodou depois de parar()');
});
