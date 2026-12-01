// Rotas novas da v2: captura, sistemas no wallpaper, semana e modo configuração.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { criarServidor } from '../src/server.js';
import { dadosIniciais } from '../scripts/seed.js';
import { localDate } from '../src/dates.js';

const fetchFalso = async () => { throw new Error('offline'); };
const tmp = (p) => fs.mkdtempSync(path.join(os.tmpdir(), p));
const limpar = (...ds) => { for (const d of ds) fs.rmSync(d, { recursive: true, force: true }); };
const postar = (base, rota, corpo) => fetch(base + rota, {
  method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(corpo),
});
const esperar = async (fn, ms = 3000) => {
  const fim = Date.now() + ms;
  for (;;) {
    const v = await fn();
    if (v) return v;
    if (Date.now() > fim) throw new Error('timeout esperando condição');
    await new Promise((r) => setTimeout(r, 25));
  }
};

async function comServidor(opts, fn) {
  const d = opts.dataDir ?? tmp('painel-v2-');
  fs.writeFileSync(path.join(d, 'dados.json'), JSON.stringify(opts.dados ?? dadosIniciais()));
  const s = await criarServidor({ githubUser: '', port: 0, fetchFn: fetchFalso, ...opts, dataDir: d });
  const base = s.url.replace(/\/$/, '');
  try { await fn(base, d); } finally { await s.fechar(); limpar(d); }
}

test('captura: prévia não grava; confirmar grava; ok:false + confirmar dá 400', async () => {
  await comServidor({}, async (base) => {
    const antes = (await (await fetch(base + '/api/dados')).json()).dados.tarefas.length;
    const p = await postar(base, '/api/captura', { texto: 'ligar para o banco !' });
    assert.equal(p.status, 200);
    const corpo = await p.json();
    assert.equal(corpo.interpretacao.ok, true);
    assert.equal(corpo.interpretacao.op, 'adicionarTarefa');
    assert.equal(corpo.dados, undefined);
    assert.equal((await (await fetch(base + '/api/dados')).json()).dados.tarefas.length, antes);

    const c = await postar(base, '/api/captura', { texto: 'ligar para o banco !', confirmar: true });
    assert.equal(c.status, 200);
    const cc = await c.json();
    assert.equal(cc.interpretacao.ok, true);
    assert.equal(cc.dados.tarefas.length, antes + 1);
    assert.equal(cc.dados.tarefas.at(-1).texto, 'ligar para o banco');
    assert.equal(cc.dados.tarefas.at(-1).data, localDate());

    // prévia ruim: 200 com ok:false; confirmar: 400 com o motivo
    const ruimP = await postar(base, '/api/captura', { texto: 'prazo: sem data nem projeto' });
    assert.equal(ruimP.status, 200);
    const rp = await ruimP.json();
    assert.equal(rp.interpretacao.ok, false);
    const ruimC = await postar(base, '/api/captura', { texto: 'prazo: sem data nem projeto', confirmar: true });
    assert.equal(ruimC.status, 400);
    assert.equal((await ruimC.json()).erro, rp.interpretacao.motivo);
    // entrada estranha nunca derruba
    for (const texto of [undefined, '', '#', 42]) {
      const r = await postar(base, '/api/captura', { texto });
      assert.equal(r.status, 200);
      assert.equal((await r.json()).interpretacao.ok, false);
    }
    // proteções herdadas
    const tp = await fetch(base + '/api/captura', { method: 'POST', headers: { 'Content-Type': 'text/plain' }, body: '{}' });
    assert.equal(tp.status, 415);
    const og = await fetch(base + '/api/captura', { method: 'POST', headers: { 'Content-Type': 'application/json', Origin: 'http://evil.example' }, body: '{}' });
    assert.equal(og.status, 403);
  });
});

test('captura: "#projeto" usa os projetos reais', async () => {
  await comServidor({}, async (base) => {
    const r = await postar(base, '/api/captura', { texto: 'etapa: revisar #exemplo', confirmar: true });
    assert.equal(r.status, 200);
    const p = (await r.json()).dados.projetos.find((x) => x.id === 'exemplo');
    assert.ok(p.etapas.some((e) => e.texto === 'revisar'));
  });
});

test('fecheiPorHoje funciona pela rota genérica', async () => {
  await comServidor({}, async (base) => {
    const r = await postar(base, '/api/op/fecheiPorHoje', { projetoId: 'estudos', resumo: 'estudei', progresso: 5, nota: 'feito' });
    assert.equal(r.status, 200);
    const p = (await r.json()).dados.projetos.find((x) => x.id === 'estudos');
    assert.equal(p.progresso.feitos, 5);
    assert.equal(p.nota, 'feito');
    const ruim = await postar(base, '/api/op/fecheiPorHoje', { projetoId: 'nao-existe', resumo: 'x' });
    assert.equal(ruim.status, 400);
  });
});

test('wallpaper: sistemas com ao_vivo (fetch falso), temUrl, blocos; lista re-definida a cada mudança', async () => {
  const pedidos = [];
  const fetchOk = async (url) => {
    pedidos.push(String(url));
    return new Response('ok', { status: 200 });
  };
  await comServidor({ fetchFn: fetchOk }, async (base) => {
    const w0 = await (await fetch(base + '/api/wallpaper')).json();
    assert.deepEqual(w0.sistemas, []);
    assert.equal(w0.sistemasExtras, 0);
    assert.equal(w0.blocos.relogio, true);

    const e1 = await postar(base, '/api/op/editarProjeto', { id: 'exemplo', campos: { sistema: { descricao: 'com endereço', fase: 'producao', urls: ['https://exemplo.test/'], noWallpaper: true } } });
    assert.equal(e1.status, 200);
    const e2 = await postar(base, '/api/op/editarProjeto', { id: 'estudos', campos: { sistema: { descricao: 'sem endereço', fase: 'dev', noWallpaper: true } } });
    assert.equal(e2.status, 200);

    const w = await esperar(async () => {
      const j = await (await fetch(base + '/api/wallpaper')).json();
      return j.sistemas.find((s) => s.projetoId === 'exemplo')?.ao_vivo?.estado === 'online' ? j : null;
    });
    const com = w.sistemas.find((s) => s.projetoId === 'exemplo');
    assert.equal(com.temUrl, true);
    assert.equal(typeof com.ao_vivo.ms, 'number');
    assert.ok(pedidos.includes('https://exemplo.test/'));
    // sem endereço: o objeto mesclado ainda deixa a tela mostrar fase/sprint
    const sem = w.sistemas.find((s) => s.projetoId === 'estudos');
    assert.equal(sem.temUrl, false);
    assert.equal(sem.fase, 'dev');
    assert.equal(sem.sprint, 'S04');
    assert.equal(sem.ao_vivo.estado, 'verificando');
    assert.ok('github' in w && 'erro' in w);

    // /api/sistemas devolve o estado ao vivo de todos os sistemas
    const todos = await (await fetch(base + '/api/sistemas')).json();
    assert.equal(todos.sistemas.exemplo.estado, 'online');

    // remover o sistema tira o item (lista re-definida)
    await postar(base, '/api/op/editarProjeto', { id: 'exemplo', campos: { sistema: null } });
    const w2 = await (await fetch(base + '/api/wallpaper')).json();
    assert.equal(w2.sistemas.some((s) => s.projetoId === 'exemplo'), false);
    assert.equal(Object.hasOwn((await (await fetch(base + '/api/sistemas')).json()).sistemas, 'exemplo'), false);
  });
});

test('semana: resumo e relatório (409 na segunda vez)', async () => {
  await comServidor({}, async (base, d) => {
    const hoje = localDate();
    const id = (await (await fetch(base + '/api/dados')).json()).dados.tarefas[0].id;
    await postar(base, '/api/op/marcarTarefa', { id, feita: true });
    const s = await (await fetch(base + '/api/semana')).json();
    assert.match(s.inicio, /^\d{4}-\d{2}-\d{2}$/);
    assert.ok(s.concluidas && Array.isArray(s.prazosAtrasados));
    assert.ok(Object.values(s.concluidas).flat().includes('Conhecer o painel'));

    const r1 = await postar(base, '/api/semana/relatorio', {});
    assert.equal(r1.status, 200);
    const { caminho } = await r1.json();
    assert.equal(path.basename(caminho), `${hoje}.md`);
    assert.equal(path.resolve(caminho), path.join(path.resolve(d), 'relatorios', `${hoje}.md`));
    assert.match(fs.readFileSync(caminho, 'utf8'), /Relatório da semana/);
    assert.equal(fs.readdirSync(path.join(d, 'relatorios')).some((n) => n.endsWith('.tmp')), false);

    fs.writeFileSync(caminho, 'editado à mão');
    const r2 = await postar(base, '/api/semana/relatorio', {});
    assert.equal(r2.status, 409);
    assert.ok((await r2.json()).erro);
    assert.equal(fs.readFileSync(caminho, 'utf8'), 'editado à mão');
    // proteções herdadas
    const og = await fetch(base + '/api/semana/relatorio', { method: 'POST', headers: { 'Content-Type': 'application/json', Origin: 'http://evil.example' }, body: '{}' });
    assert.equal(og.status, 403);
  });
});

test('/api/config devolve nome e configurado:true; reconfigurar em modo normal dá 409', async () => {
  await comServidor({ nome: 'Fulana' }, async (base) => {
    assert.deepEqual(await (await fetch(base + '/api/config')).json(), { nome: 'Fulana', configurado: true });
    const c = await (await fetch(base + '/api/configuracao')).json();
    assert.equal(c.configurado, true);
    const p = await postar(base, '/api/configuracao', { nome: 'x', dataDir: path.join(os.tmpdir(), 'x'), exemplo: false });
    assert.equal(p.status, 409);
  });
});

test('limpeza inicial não apaga a cópia de conflito que a migração acabou de criar', async () => {
  const d = tmp('painel-conf-');
  try {
    const dados = dadosIniciais();
    dados.aparencia = { fotos: ['fundo-aaaaaaaa.png'], foto: 'fundo-aaaaaaaa.png', escurecer: 0.45, troca: 'desligada' };
    fs.writeFileSync(path.join(d, 'dados.json'), JSON.stringify(dados));
    fs.mkdirSync(path.join(d, 'fotos'));
    fs.mkdirSync(path.join(d, 'wallpaper'));
    fs.writeFileSync(path.join(d, 'fotos', 'fundo-aaaaaaaa.png'), 'nova');
    fs.writeFileSync(path.join(d, 'fotos', 'fundo-bbbbbbbb.png'), 'orfa de verdade');
    fs.writeFileSync(path.join(d, 'wallpaper', 'fundo-aaaaaaaa.png'), 'antiga');
    fs.writeFileSync(path.join(d, 'wallpaper', 'fundo-cccccccc.jpg'), 'v1 fora da galeria');
    const s = await criarServidor({ dataDir: d, githubUser: '', port: 0, fetchFn: fetchFalso });
    await s.fechar();
    const nomes = fs.readdirSync(path.join(d, 'fotos')).sort();
    assert.deepEqual(nomes, ['fundo-aaaaaaaa-2.png', 'fundo-aaaaaaaa.png', 'fundo-cccccccc.jpg']);
    assert.equal(fs.readFileSync(path.join(d, 'fotos', 'fundo-aaaaaaaa-2.png'), 'utf8'), 'antiga');
  } finally { limpar(d); }
});

// ---------- modo configuração ----------

test('modo configuração: 503 na API, estáticos ok; wizard cria tudo e sai do modo sem reiniciar', async () => {
  const raiz = tmp('painel-setup-');
  const docs = path.join(raiz, 'Meus Documentos');
  const configPath = path.join(raiz, 'config.json');
  const antigoEnv = process.env.PAINEL_DOCUMENTOS;
  process.env.PAINEL_DOCUMENTOS = docs;
  const s = await criarServidor({ configPath, port: 0, fetchFn: fetchFalso });
  const base = s.url.replace(/\/$/, '');
  try {
    for (const rota of ['/api/dados', '/api/config', '/api/wallpaper', '/api/hoje', '/api/inicio', '/api/semana', '/api/sistemas', '/api/docs', '/api/eventos']) {
      const r = await fetch(base + rota);
      assert.equal(r.status, 503, rota);
      assert.deepEqual(await r.json(), { erro: 'configuração pendente', configurar: true, tentarEmMs: 30000 });
      assert.equal(r.headers.get('retry-after'), '30');
    }
    for (const rota of ['/api/op/marcarTarefa', '/api/captura', '/api/semana/relatorio']) {
      const r = await postar(base, rota, {});
      assert.equal(r.status, 503, rota);
    }
    assert.equal((await fetch(base + '/api/foto', { method: 'DELETE' })).status, 503);
    assert.equal((await fetch(base + '/painel/')).status, 200);
    assert.equal((await fetch(base + '/api/saude')).status, 200);

    const g = await (await fetch(base + '/api/configuracao')).json();
    assert.equal(g.configurado, false);
    assert.equal(g.padrao.dataDir, path.join(docs, 'Constância'));
    assert.equal(g.padrao.exemplo, false);
    assert.equal(g.padrao.blocos.sistemas, true);

    const ruins = [
      { dataDir: 'relativa/pasta' },
      { dataDir: '' },
      { nome: 'x' },
      { dataDir: path.join(raiz, 'a'), githubUser: 'não pode espaço' },
      { dataDir: path.join(raiz, 'a'), blocos: { inexistente: true } },
      { dataDir: path.join(raiz, 'a'), blocos: { relogio: 'sim' } },
      { dataDir: path.join(raiz, 'a'), exemplo: 'talvez' },
    ];
    for (const corpo of ruins) {
      const r = await postar(base, '/api/configuracao', corpo);
      assert.equal(r.status, 400, JSON.stringify(corpo));
      assert.ok((await r.json()).erro);
    }
    assert.equal(fs.existsSync(configPath), false);
    assert.equal(fs.existsSync(path.join(raiz, 'a')), false);
    const arq = path.join(raiz, 'arquivo.txt');
    fs.writeFileSync(arq, 'x');
    assert.equal((await postar(base, '/api/configuracao', { dataDir: arq })).status, 400);
    assert.equal(fs.existsSync(configPath), false);
    const og = await fetch(base + '/api/configuracao', { method: 'POST', headers: { 'Content-Type': 'application/json', Origin: 'http://evil.example' }, body: '{}' });
    assert.equal(og.status, 403);

    // caminho com espaços e acento (Documentos redirecionado / OneDrive)
    const dataDir = path.join(raiz, 'One Drive', 'Documentos', 'Constância');
    const r = await postar(base, '/api/configuracao', {
      nome: 'Fulana', githubUser: 'octocat', dataDir, exemplo: true, blocos: { projetos: false, relogio: true },
    });
    assert.equal(r.status, 200, JSON.stringify(await r.clone().json()));
    assert.equal((await r.json()).configurado, true);

    const cfg = JSON.parse(fs.readFileSync(configPath, 'utf8'));
    assert.deepEqual(cfg, { nome: 'Fulana', githubUser: 'octocat', dataDir });
    for (const rel of ['dados.json', 'LEIA-ME.md', 'documentos', 'relatorios', 'fotos', path.join('.constancia', 'backups')]) {
      assert.ok(fs.existsSync(path.join(dataDir, rel)), rel);
    }
    assert.equal(fs.readdirSync(raiz).some((n) => n.endsWith('.tmp')), false);

    // sem reiniciar: rotas normais respondem
    const d = await fetch(base + '/api/dados');
    assert.equal(d.status, 200);
    const dj = await d.json();
    assert.equal(dj.erro, null);
    assert.ok(dj.dados.projetos.length > 0);
    assert.equal(dj.dados.aparencia.blocos.projetos, false);
    assert.equal(dj.dados.aparencia.blocos.relogio, true);
    assert.deepEqual(await (await fetch(base + '/api/config')).json(), { nome: 'Fulana', configurado: true });
    assert.equal((await (await fetch(base + '/api/configuracao')).json()).configurado, true);
    const w = await (await fetch(base + '/api/wallpaper')).json();
    assert.equal(w.blocos.projetos, false);
    const op = await postar(base, '/api/op/adicionarTarefa', { texto: 'primeira', data: localDate() });
    assert.equal(op.status, 200);
    assert.equal((await postar(base, '/api/configuracao', { dataDir })).status, 200); // mesma pasta: reconfiguração válida
    assert.ok(fs.existsSync(path.join(dataDir, '.constancia', 'logs', 'constancia.log')));
  } finally {
    await s.fechar();
    if (antigoEnv === undefined) delete process.env.PAINEL_DOCUMENTOS; else process.env.PAINEL_DOCUMENTOS = antigoEnv;
    limpar(raiz);
  }
});

test('modo configuração: pasta existente com dados.json é preservada e migrada; começar vazio dá dados válidos', async () => {
  const raiz = tmp('painel-setup2-');
  const configPath = path.join(raiz, 'config.json');
  const s = await criarServidor({ configPath, port: 0, fetchFn: fetchFalso });
  const base = s.url.replace(/\/$/, '');
  try {
    const dataDir = path.join(raiz, 'dados antigos');
    fs.mkdirSync(path.join(dataDir, 'wallpaper'), { recursive: true });
    const meus = dadosIniciais();
    meus.projetos = [meus.projetos[0]];
    fs.writeFileSync(path.join(dataDir, 'dados.json'), JSON.stringify(meus));
    fs.writeFileSync(path.join(dataDir, 'wallpaper', 'fundo-aaaaaaaa.png'), 'x');
    fs.writeFileSync(path.join(dataDir, 'painel-dev.log'), 'velho\n');
    const r = await postar(base, '/api/configuracao', { nome: '', dataDir, exemplo: true });
    assert.equal(r.status, 200);
    const dj = await (await fetch(base + '/api/dados')).json();
    assert.equal(dj.dados.projetos.length, 1);
    assert.ok(fs.existsSync(path.join(dataDir, 'fotos', 'fundo-aaaaaaaa.png')));
    assert.match(fs.readFileSync(path.join(dataDir, '.constancia', 'logs', 'constancia.log'), 'utf8'), /^velho\n/);
  } finally { await s.fechar(); limpar(raiz); }

  const raiz2 = tmp('painel-setup3-');
  const s2 = await criarServidor({ configPath: path.join(raiz2, 'config.json'), port: 0, fetchFn: fetchFalso });
  const base2 = s2.url.replace(/\/$/, '');
  try {
    const dataDir = path.join(raiz2, 'novo');
    assert.equal((await postar(base2, '/api/configuracao', { nome: 'A', dataDir, exemplo: false })).status, 200);
    const dj = await (await fetch(base2 + '/api/dados')).json();
    assert.equal(dj.erro, null);
    assert.deepEqual(dj.dados.projetos, []);
    assert.equal((await postar(base2, '/api/captura', { texto: 'primeira tarefa', confirmar: true })).status, 200);
  } finally { await s2.fechar(); limpar(raiz2); }
});

test('config.json já existente: servidor sobe em modo normal mesmo com configPath', async () => {
  const raiz = tmp('painel-setup4-');
  try {
    const configPath = path.join(raiz, 'config.json');
    fs.writeFileSync(configPath, '{}');
    fs.writeFileSync(path.join(raiz, 'dados.json'), JSON.stringify(dadosIniciais()));
    const s = await criarServidor({ configPath, dataDir: raiz, port: 0, fetchFn: fetchFalso });
    try {
      assert.equal((await fetch(s.url + 'api/dados')).status, 200);
    } finally { await s.fechar(); }
  } finally { limpar(raiz); }
});

test('corpo JSON que não é UTF-8 válido: 400; "Constância" vira id constancia', async () => {
  await comServidor({}, async (base) => {
    const latin1 = Buffer.from('{"op":"x","nome":"Constância"}', 'latin1');
    const r = await fetch(base + '/api/op/adicionarProjeto', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: latin1 });
    assert.equal(r.status, 400);
    assert.match((await r.json()).erro, /UTF-8/);
    const ok = await postar(base, '/api/op/adicionarProjeto', { nome: 'Constância', progresso: { tipo: 'manual', manual: 0 } });
    assert.equal(ok.status, 200);
    const { dados } = await ok.json();
    assert.ok(dados.projetos.some((p) => p.id === 'constancia'));
  });
});

test('documentos: layout padrão lista documentos/ e relatorios/; docsDir ausente dá 404', async () => {
  await comServidor({}, async (base, d) => {
    fs.mkdirSync(path.join(d, 'documentos'), { recursive: true });
    fs.mkdirSync(path.join(d, 'relatorios'), { recursive: true });
    fs.writeFileSync(path.join(d, 'documentos', 'a.md'), '# a');
    fs.writeFileSync(path.join(d, 'relatorios', 'semana.md'), '# sem');
    const lista = await (await fetch(base + '/api/docs')).json();
    assert.deepEqual(lista.map((x) => x.caminho), ['a.md', 'relatorios/semana.md']);
    assert.equal(await (await fetch(base + '/api/doc?caminho=relatorios/semana.md')).text(), '# sem');
    const put = await fetch(base + '/api/doc?caminho=relatorios/semana.md', { method: 'PUT', headers: { 'Content-Type': 'text/plain' }, body: Buffer.from('# novo é', 'utf8') });
    assert.equal(put.status, 204);
    assert.equal(fs.readFileSync(path.join(d, 'relatorios', 'semana.md'), 'utf8'), '# novo é');
    assert.equal((await fetch(base + '/api/doc?caminho=relatorios/../dados.json')).status, 400);
    assert.equal((await fetch(base + '/api/doc?caminho=relatorios/x.txt')).status, 400);
    const ruim = await fetch(base + '/api/doc?caminho=a.md', { method: 'PUT', headers: { 'Content-Type': 'text/plain' }, body: Buffer.from([0xe9, 0x20]) });
    assert.equal(ruim.status, 400);
  });
  const sumida = path.join(os.tmpdir(), 'pasta-que-nao-existe-xyz');
  await comServidor({ docsDir: sumida }, async (base) => {
    for (const rota of ['/api/docs', '/api/doc?caminho=a.md']) {
      const r = await fetch(base + rota);
      assert.equal(r.status, 404, rota);
      assert.match((await r.json()).erro, /pasta de documentos/);
    }
  });
});
