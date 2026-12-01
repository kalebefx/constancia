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
  fs.mkdirSync(path.join(dir, 'documentos'));
  fs.writeFileSync(path.join(dir, 'documentos', 'nota.md'), '# oi');
  srv = await criarServidor({ dataDir: dir, githubUser: 'x', nome: 'Fulana', port: 0, fetchFn: fetchFalso });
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
  assert.equal(fs.readFileSync(path.join(dir, 'documentos', 'nota.md'), 'utf8'), '# novo');
  const lista = await json(await fetch(base + '/api/docs'));
  assert.ok(lista.some((d) => d.caminho === 'nota.md'));
});

const PNG = Buffer.from('89504e470d0a1a0a0000000d49484452', 'hex');
const enviarFoto = (bytes, tipo = 'image/png') => fetch(base + '/api/foto', { method: 'POST', headers: { 'Content-Type': tipo }, body: bytes });
const apar = async () => (await json(await fetch(base + '/api/dados'))).dados.aparencia;

test('foto: adiciona à galeria, seleciona, /fundo/<nome> serve; tipo inválido 415; >15MB 413', async () => {
  assert.equal((await fetch(base + '/fundo')).status, 404); // rota antiga (sem nome) não existe mais
  const bytes = Buffer.from([0xff, 0xd8, 0xff, 0xd9]);
  const r = await enviarFoto(bytes, 'image/jpeg');
  assert.equal(r.status, 200);
  const a = await apar();
  assert.equal(a.fotos.length, 1);
  assert.match(a.fotos[0], /^fundo-[0-9a-f]{8}\.jpg$/);
  assert.equal(a.foto, a.fotos[0]);
  assert.ok(fs.existsSync(path.join(dir, 'fotos', a.foto)));
  assert.equal(fs.readdirSync(path.join(dir, 'fotos')).some((n) => n.endsWith('.tmp')), false);
  const f = await fetch(base + '/fundo/' + a.foto);
  assert.equal(f.status, 200);
  assert.equal(f.headers.get('content-type'), 'image/jpeg');
  assert.equal(f.headers.get('x-content-type-options'), 'nosniff');
  const ruim = await fetch(base + '/api/foto', { method: 'POST', headers: { 'Content-Type': 'text/plain' }, body: 'x' });
  assert.equal(ruim.status, 415);
  const grande = await enviarFoto(Buffer.alloc(15 * 1024 * 1024 + 1));
  assert.equal(grande.status, 413);
  assert.equal((await apar()).fotos.length, 1);
});

test('galeria: várias fotos, /fundo/:nome, troca, DELETE, /api/wallpaper e proteções', async () => {
  const antes = (await apar()).fotos.length;
  await enviarFoto(PNG);
  await enviarFoto(PNG, 'image/png');
  let a = await apar();
  assert.equal(a.fotos.length, antes + 2);
  assert.equal(a.foto, a.fotos.at(-1)); // a nova fica selecionada
  const [primeira, , ultima] = a.fotos.slice(-3);
  // nenhuma foto antiga foi apagada
  for (const n of a.fotos) assert.ok(fs.existsSync(path.join(dir, 'fotos', n)));
  // miniatura por nome: cacheável; nome fora da galeria / com caminho -> 404
  const m = await fetch(base + '/fundo/' + primeira);
  assert.equal(m.status, 200);
  assert.notEqual(m.headers.get('cache-control'), 'no-store');
  assert.equal((await fetch(base + '/fundo/nao-existe.png')).status, 404);
  assert.equal((await fetch(base + '/fundo/..%2Fdados.json')).status, 404);
  assert.equal((await fetch(base + '/fundo/%2e%2e%5cdados.json')).status, 404);
  // seleciona por op
  let o = await post('/api/op/definirAparencia', { foto: primeira });
  assert.equal(o.status, 200);
  assert.equal((await apar()).foto, primeira);
  assert.equal((await post('/api/op/definirAparencia', { foto: 'fundo-ffffffff.png' })).status, 400);
  // troca horária: /api/wallpaper reporta fotoAtual da galeria e /fundo/<fotoAtual> serve essa foto
  o = await post('/api/op/definirAparencia', { troca: 'horaria' });
  assert.equal(o.status, 200);
  const w = await json(await fetch(base + '/api/wallpaper'));
  assert.ok(a.fotos.includes(w.aparencia.fotoAtual));
  assert.equal(w.aparencia.troca, 'horaria');
  const f = await fetch(base + '/fundo/' + w.aparencia.fotoAtual);
  assert.equal(f.status, 200);
  assert.deepEqual(Buffer.from(await f.arrayBuffer()), fs.readFileSync(path.join(dir, 'fotos', w.aparencia.fotoAtual)));
  await post('/api/op/definirAparencia', { troca: 'desligada' });
  // DELETE: protegido como as demais rotas de escrita
  const del = (nome, h = {}) => fetch(base + '/api/foto?nome=' + encodeURIComponent(nome), { method: 'DELETE', headers: h });
  assert.equal((await del(primeira, { Origin: 'http://evil.example' })).status, 403);
  assert.equal((await del('../dados.json')).status, 400);
  assert.equal((await del('nao-existe.png')).status, 400);
  assert.equal((await fetch(base + '/api/foto', { method: 'DELETE' })).status, 400);
  assert.ok(fs.existsSync(path.join(dir, 'fotos', primeira)));
  assert.ok(fs.existsSync(path.join(dir, 'dados.json')));
  // remove a selecionada (primeira): passa para a próxima da lista
  const lista = (await apar()).fotos;
  const idx = lista.indexOf(primeira);
  assert.equal((await del(primeira)).status, 200);
  a = await apar();
  assert.equal(a.fotos.includes(primeira), false);
  assert.equal(fs.existsSync(path.join(dir, 'fotos', primeira)), false);
  assert.equal(a.foto, lista[idx + 1] ?? lista[idx - 1]);
  assert.ok(a.fotos.includes(ultima));
});

test('galeria: limite de 30 fotos devolve 409', async () => {
  let a = await apar();
  let guarda = 0;
  while (a.fotos.length < 30 && guarda++ < 40) { await enviarFoto(PNG); a = await apar(); }
  assert.equal(a.fotos.length, 30);
  const r = await enviarFoto(PNG);
  assert.equal(r.status, 409);
  assert.match((await json(r)).erro, /30/);
  assert.equal((await apar()).fotos.length, 30);
  assert.equal(fs.readdirSync(path.join(dir, 'fotos')).length, 30);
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

test('inicialização: apaga fotos órfãs de fotos/ e mantém as da galeria', async () => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'painel-orf-'));
  try {
    const dados = dadosIniciais();
    dados.aparencia = { fotos: ['fundo-aaaaaaaa.png'], foto: 'fundo-aaaaaaaa.png', escurecer: 0.45, troca: 'desligada' };
    fs.writeFileSync(path.join(d, 'dados.json'), JSON.stringify(dados));
    const w = path.join(d, 'fotos');
    fs.mkdirSync(w);
    for (const n of ['fundo-aaaaaaaa.png', 'fundo-bbbbbbbb.jpg', 'fundo-cccccccc.webp', 'outro.txt']) fs.writeFileSync(path.join(w, n), 'x');
    const s = await criarServidor({ dataDir: d, githubUser: 'x', port: 0, fetchFn: fetchFalso });
    await s.fechar();
    assert.deepEqual(fs.readdirSync(w).sort(), ['fundo-aaaaaaaa.png', 'outro.txt']);
  } finally {
    fs.rmSync(d, { recursive: true, force: true });
  }
});

for (const [rotulo, escrever] of [
  ['dados.json corrompido', (d) => fs.writeFileSync(path.join(d, 'dados.json'), '{ quebrado')],
  ['dados.json ausente', () => {}],
]) {
  test(`inicialização: ${rotulo} não apaga fotos de fotos/`, async () => {
    const d = fs.mkdtempSync(path.join(os.tmpdir(), 'painel-orf2-'));
    try {
      escrever(d);
      const w = path.join(d, 'fotos');
      fs.mkdirSync(w);
      fs.writeFileSync(path.join(w, 'fundo-aaaaaaaa.png'), 'x');
      const s = await criarServidor({ dataDir: d, githubUser: 'x', port: 0, fetchFn: fetchFalso });
      await s.fechar();
      assert.deepEqual(fs.readdirSync(w), ['fundo-aaaaaaaa.png']);
    } finally {
      fs.rmSync(d, { recursive: true, force: true });
    }
  });
}

test('/api/config devolve só o nome, com as mesmas proteções de Host', async () => {
  const r = await fetch(base + '/api/config');
  assert.equal(r.status, 200);
  assert.deepEqual(await r.json(), { nome: 'Fulana', configurado: true });
  const porta = new URL(base).port;
  const status = await new Promise((resolve, reject) => {
    http.get({ host: '127.0.0.1', port: porta, path: '/api/config', headers: { Host: 'evil.example.com' } }, (res) => { res.resume(); resolve(res.statusCode); }).on('error', reject);
  });
  assert.equal(status, 403);
});

test('todas as respostas levam X-Content-Type-Options: nosniff', async () => {
  for (const rota of ['/api/saude', '/painel/', '/api/nada', '/wallpaper/wallpaper.js']) {
    assert.equal((await fetch(base + rota)).headers.get('x-content-type-options'), 'nosniff', rota);
  }
});

test('adicionarFoto/removerFoto pela rota genérica /api/op dão 400', async () => {
  for (const op of ['adicionarFoto', 'removerFoto']) {
    const r = await post('/api/op/' + op, { nome: 'fundo-12345678.png' });
    assert.equal(r.status, 400, op);
    assert.match((await r.json()).erro, /\/api\/foto/);
  }
});

test('githubUser vazio: o servidor não busca nada no GitHub', async () => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'painel-gh-'));
  try {
    fs.writeFileSync(path.join(d, 'dados.json'), JSON.stringify(dadosIniciais()));
    let chamadas = 0;
    const s = await criarServidor({ dataDir: d, githubUser: '', port: 0, fetchFn: async () => { chamadas++; throw new Error('não deveria buscar'); } });
    try {
      const w = await (await fetch(s.url + 'api/wallpaper')).json();
      assert.equal(w.github, null);
      await new Promise((r) => setTimeout(r, 50));
      assert.equal(chamadas, 0);
    } finally { await s.fechar(); }
  } finally {
    fs.rmSync(d, { recursive: true, force: true });
  }
});

test('avisos do store vão para .constancia/logs/constancia.log', async () => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'painel-log-'));
  try {
    fs.writeFileSync(path.join(d, 'dados.json'), '{ quebrado');
    const s = await criarServidor({ dataDir: d, githubUser: '', port: 0, fetchFn: fetchFalso });
    await s.fechar();
    assert.match(fs.readFileSync(path.join(d, '.constancia', 'logs', 'constancia.log'), 'utf8'), /\[store\] dados\.json com erro/);
  } finally {
    fs.rmSync(d, { recursive: true, force: true });
  }
});

test('inicialização com dados ok apaga *.tmp velhos da pasta de dados e de fotos/', async () => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'painel-tmp-'));
  try {
    fs.writeFileSync(path.join(d, 'dados.json'), JSON.stringify(dadosIniciais()));
    fs.writeFileSync(path.join(d, 'dados.json.tmp'), 'velho');
    
    fs.writeFileSync(path.join(d, 'nota.md'), '# fica');
    fs.mkdirSync(path.join(d, 'fotos'));
    fs.writeFileSync(path.join(d, 'fotos', 'fundo-aaaaaaaa.png.tmp'), 'velho');
    const s = await criarServidor({ dataDir: d, githubUser: '', port: 0, fetchFn: fetchFalso });
    await s.fechar();
    assert.deepEqual(fs.readdirSync(d).filter((n) => n.endsWith('.tmp')), []);
    assert.deepEqual(fs.readdirSync(path.join(d, 'fotos')), []);
    assert.ok(fs.existsSync(path.join(d, 'nota.md')));
  } finally {
    fs.rmSync(d, { recursive: true, force: true });
  }
});

test('inicialização com dados.json quebrado não apaga *.tmp', async () => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'painel-tmp2-'));
  try {
    fs.writeFileSync(path.join(d, 'dados.json'), '{ quebrado');
    fs.writeFileSync(path.join(d, 'dados.json.tmp'), 'talvez útil');
    const s = await criarServidor({ dataDir: d, githubUser: '', port: 0, fetchFn: fetchFalso });
    await s.fechar();
    assert.ok(fs.existsSync(path.join(d, 'dados.json.tmp')));
  } finally {
    fs.rmSync(d, { recursive: true, force: true });
  }
});

test('pasta de dados inexistente: op e envio de foto dão 400 e a pasta não é criada', async () => {
  const pai = fs.mkdtempSync(path.join(os.tmpdir(), 'painel-sem-'));
  const d = path.join(pai, 'nao-existe');
  try {
    const s = await criarServidor({ dataDir: d, githubUser: '', port: 0, fetchFn: fetchFalso });
    try {
      const r = await fetch(s.url + 'api/op/adicionarTarefa', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ texto: 'a', data: localDate() }) });
      assert.equal(r.status, 400);
      assert.match((await r.json()).erro, /não encontrado/);
      const f = await fetch(s.url + 'api/foto', { method: 'POST', headers: { 'Content-Type': 'image/png' }, body: PNG });
      assert.equal(f.status, 400);
      assert.equal(fs.existsSync(d), false);
    } finally { await s.fechar(); }
  } finally {
    fs.rmSync(pai, { recursive: true, force: true });
  }
});

test('inicialização com dados ok migra o layout v1 e cria a estrutura nova', async () => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'painel-mig-'));
  try {
    fs.writeFileSync(path.join(d, 'dados.json'), JSON.stringify(dadosIniciais()));
    fs.writeFileSync(path.join(d, 'github-cache.json'), '{}');
    fs.writeFileSync(path.join(d, 'painel-dev.log'), 'antigo\n');
    const s = await criarServidor({ dataDir: d, githubUser: '', port: 0, fetchFn: fetchFalso });
    await s.fechar();
    assert.equal(fs.existsSync(path.join(d, 'github-cache.json')), false);
    assert.equal(fs.existsSync(path.join(d, 'painel-dev.log')), false);
    assert.ok(fs.existsSync(path.join(d, '.constancia', 'cache', 'github.json')));
    assert.match(fs.readFileSync(path.join(d, '.constancia', 'logs', 'constancia.log'), 'utf8'), /^antigo\n/);
    assert.ok(fs.existsSync(path.join(d, 'LEIA-ME.md')));
    assert.ok(fs.existsSync(path.join(d, 'documentos')));
  } finally {
    fs.rmSync(d, { recursive: true, force: true });
  }
});

test('inicialização com dados.json quebrado não migra nem cria estrutura', async () => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'painel-mig2-'));
  try {
    fs.writeFileSync(path.join(d, 'dados.json'), '{ quebrado');
    fs.writeFileSync(path.join(d, 'github-cache.json'), '{}');
    const s = await criarServidor({ dataDir: d, githubUser: '', port: 0, fetchFn: fetchFalso });
    await s.fechar();
    assert.ok(fs.existsSync(path.join(d, 'github-cache.json')));
    assert.equal(fs.existsSync(path.join(d, 'LEIA-ME.md')), false);
  } finally {
    fs.rmSync(d, { recursive: true, force: true });
  }
});

test('rotas de documentos usam documentos/ (ou docsDir)', async () => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'painel-docs-'));
  const outros = fs.mkdtempSync(path.join(os.tmpdir(), 'painel-docs2-'));
  try {
    fs.writeFileSync(path.join(d, 'dados.json'), JSON.stringify(dadosIniciais()));
    fs.mkdirSync(path.join(d, 'documentos'));
    fs.writeFileSync(path.join(d, 'documentos', 'a.md'), '# a');
    fs.writeFileSync(path.join(d, 'solto.md'), '# solto');
    fs.writeFileSync(path.join(outros, 'b.md'), '# b');
    const s = await criarServidor({ dataDir: d, githubUser: '', port: 0, fetchFn: fetchFalso });
    try {
      assert.equal(await (await fetch(s.url + 'api/doc?caminho=a.md')).text(), '# a');
      assert.equal((await fetch(s.url + 'api/doc?caminho=solto.md')).status, 400);
    } finally { await s.fechar(); }
    const s2 = await criarServidor({ dataDir: d, docsDir: outros, githubUser: '', port: 0, fetchFn: fetchFalso });
    try {
      assert.equal(await (await fetch(s2.url + 'api/doc?caminho=b.md')).text(), '# b');
    } finally { await s2.fechar(); }
  } finally {
    fs.rmSync(d, { recursive: true, force: true });
    fs.rmSync(outros, { recursive: true, force: true });
  }
});
