// Assistente de configuração: pastas proibidas, pasta não vazia e reconfiguração.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { fileURLToPath } from 'node:url';
import { criarServidor } from '../src/server.js';
import { localDate } from '../src/dates.js';

const fetchFalso = async () => { throw new Error('offline'); };
const tmp = (p) => fs.mkdtempSync(path.join(os.tmpdir(), p));
const limpar = (...ds) => { for (const d of ds) fs.rmSync(d, { recursive: true, force: true }); };
const postar = (base, rota, corpo) => fetch(base + rota, {
  method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(corpo),
});
const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

test('pasta de dados proibida ou estranha: 400 e nada é criado', async () => {
  const raiz = tmp('painel-proib-');
  const falso = {
    SystemRoot: path.join(raiz, 'Windows'),
    windir: path.join(raiz, 'Windows'),
    ProgramFiles: path.join(raiz, 'PF'),
    'ProgramFiles(x86)': path.join(raiz, 'PF86'),
  };
  const antigo = Object.fromEntries(Object.keys(falso).map((k) => [k, process.env[k]]));
  Object.assign(process.env, falso);
  const configPath = path.join(raiz, 'config.json');
  const s = await criarServidor({ configPath, port: 0, fetchFn: fetchFalso });
  const base = s.url.replace(/\/$/, '');
  try {
    const proibidas = [
      'relativa/pasta', './pasta', '', `${raiz}${path.sep}a${path.sep}..${path.sep}b`, path.join(raiz, 'x\0y'),
      path.parse(raiz).root, falso.SystemRoot, path.join(falso.SystemRoot, 'System32', 'dados'),
      falso.ProgramFiles, path.join(falso.ProgramFiles, 'Constancia'), falso['ProgramFiles(x86)'],
      REPO, path.join(REPO, 'dados'), '\\\\servidor\\compartilhado\\constancia', '//servidor/compartilhado/constancia',
    ];
    for (const dataDir of proibidas) {
      const r = await postar(base, '/api/configuracao', { dataDir });
      assert.equal(r.status, 400, JSON.stringify(dataDir));
    }
    assert.equal(fs.existsSync(configPath), false);
    assert.equal(fs.existsSync(falso.SystemRoot), false);
    assert.equal(fs.existsSync(path.join(raiz, 'b')), false);
  } finally {
    await s.fechar();
    for (const [k, v] of Object.entries(antigo)) { if (v === undefined) delete process.env[k]; else process.env[k] = v; }
    limpar(raiz);
  }
});

test('pasta não vazia sem dados.json: não migra o layout antigo, só cria estrutura e dados novos', async () => {
  const raiz = tmp('painel-naovazia-');
  const s = await criarServidor({ configPath: path.join(raiz, 'config.json'), port: 0, fetchFn: fetchFalso });
  const base = s.url.replace(/\/$/, '');
  try {
    const dataDir = path.join(raiz, 'minha pasta');
    fs.mkdirSync(path.join(dataDir, 'wallpaper'), { recursive: true });
    fs.writeFileSync(path.join(dataDir, 'wallpaper', 'fundo-aaaaaaaa.png'), 'x');
    fs.writeFileSync(path.join(dataDir, 'github-cache.json'), '{}');
    assert.equal((await postar(base, '/api/configuracao', { dataDir })).status, 200);
    assert.ok(fs.existsSync(path.join(dataDir, 'wallpaper', 'fundo-aaaaaaaa.png')));
    assert.ok(fs.existsSync(path.join(dataDir, 'github-cache.json')));
    assert.ok(fs.existsSync(path.join(dataDir, 'dados.json')));
    assert.ok(fs.existsSync(path.join(dataDir, 'LEIA-ME.md')));
  } finally { await s.fechar(); limpar(raiz); }
});

test('reconfigurar: nome, GitHub e blocos mudam sem trocar a pasta; trocar de pasta religa sem eventos duplicados', async () => {
  const raiz = tmp('painel-reconf-');
  const configPath = path.join(raiz, 'config.json');
  const s = await criarServidor({ configPath, port: 0, fetchFn: fetchFalso });
  const base = s.url.replace(/\/$/, '');
  const lerJ = async (rota) => (await fetch(base + rota)).json();
  try {
    const pasta1 = path.join(raiz, 'um');
    const pasta2 = path.join(raiz, 'dois');
    assert.equal((await postar(base, '/api/configuracao', { nome: 'Ana', dataDir: pasta1, exemplo: false })).status, 200);
    await postar(base, '/api/op/adicionarTarefa', { texto: 'só na pasta um', data: localDate() });

    const r = await postar(base, '/api/configuracao', { nome: 'Bia', githubUser: 'octocat', blocos: { relogio: false } });
    assert.equal(r.status, 200);
    const rj = await r.json();
    assert.equal(rj.mudouPasta, false);
    assert.equal(rj.nome, 'Bia');
    assert.deepEqual(JSON.parse(fs.readFileSync(configPath, 'utf8')), { nome: 'Bia', githubUser: 'octocat', dataDir: pasta1 });
    assert.equal((await lerJ('/api/config')).nome, 'Bia');
    assert.equal((await lerJ('/api/wallpaper')).blocos.relogio, false);
    const atual = (await lerJ('/api/configuracao')).atual;
    assert.equal(atual.githubUser, 'octocat');
    assert.equal(atual.blocos.relogio, false);
    assert.equal((await lerJ('/api/dados')).dados.tarefas.length, 1);

    assert.equal((await postar(base, '/api/configuracao', { dataDir: 'relativa' })).status, 400);
    assert.equal((await postar(base, '/api/configuracao', { githubUser: 'com espaço' })).status, 400);
    assert.equal((await postar(base, '/api/configuracao', { blocos: { nada: true } })).status, 400);
    assert.equal((await lerJ('/api/config')).nome, 'Bia');

    const t = await postar(base, '/api/configuracao', { dataDir: pasta2, exemplo: false });
    assert.equal(t.status, 200);
    assert.equal((await t.json()).mudouPasta, true);
    assert.equal(JSON.parse(fs.readFileSync(configPath, 'utf8')).dataDir, pasta2);
    const dj = await lerJ('/api/dados');
    assert.equal(dj.erro, null);
    assert.deepEqual(dj.dados.tarefas, []);
    assert.ok(fs.existsSync(path.join(pasta2, 'LEIA-ME.md')));
    await postar(base, '/api/op/adicionarTarefa', { texto: 'na pasta dois', data: localDate() });
    assert.match(fs.readFileSync(path.join(pasta2, 'dados.json'), 'utf8'), /na pasta dois/);
    assert.doesNotMatch(fs.readFileSync(path.join(pasta1, 'dados.json'), 'utf8'), /na pasta dois/);

    // um único evento "mudou" por alteração depois da troca
    const eventos = await new Promise((resolve, reject) => {
      const req = http.get(base + '/api/eventos', (res) => {
        let buf = '';
        let pediu = false;
        res.setEncoding('utf8');
        res.on('data', (c) => {
          buf += c;
          if (buf.includes('retry: 3000') && !pediu) {
            pediu = true;
            postar(base, '/api/op/adicionarTarefa', { texto: 'evento', data: localDate() }).catch(reject);
            setTimeout(() => { req.destroy(); resolve(buf); }, 400);
          }
        });
      });
      req.on('error', (e) => { if (e.code !== 'ECONNRESET') reject(e); });
    });
    assert.equal(eventos.split('event: mudou').length - 1, 1);

    // pasta nova inválida não derruba a atual
    assert.equal((await postar(base, '/api/configuracao', { dataDir: path.parse(raiz).root })).status, 400);
    assert.equal((await lerJ('/api/dados')).erro, null);
  } finally { await s.fechar(); limpar(raiz); }
});

test('sem configPath o servidor não aceita reconfiguração (409)', async () => {
  const d = tmp('painel-semcfg-');
  try {
    fs.writeFileSync(path.join(d, 'dados.json'), JSON.stringify({ versao: 1, projetos: [], tarefas: [], recorrentes: [], recorrentesFeitas: {}, aparencia: {} }));
    const s = await criarServidor({ dataDir: d, port: 0, fetchFn: fetchFalso });
    try {
      assert.equal((await postar(s.url.replace(/\/$/, ''), '/api/configuracao', { nome: 'x' })).status, 409);
    } finally { await s.fechar(); }
  } finally { limpar(d); }
});

test('pasta proibida por junção ou nome curto não escapa da validação', async (t) => {
  const raiz = tmp('painel-junc-');
  const falso = { SystemRoot: path.join(raiz, 'Win'), windir: path.join(raiz, 'Win'), ProgramFiles: path.join(raiz, 'PF'), 'ProgramFiles(x86)': path.join(raiz, 'PF86'), ProgramW6432: path.join(raiz, 'PF64'), ProgramData: path.join(raiz, 'PD') };
  const antigo = Object.fromEntries(Object.keys(falso).map((k) => [k, process.env[k]]));
  for (const d of Object.values(falso)) fs.mkdirSync(d, { recursive: true });
  Object.assign(process.env, falso);
  const s = await criarServidor({ configPath: path.join(raiz, 'config.json'), port: 0, fetchFn: fetchFalso });
  const base = s.url.replace(/\/$/, '');
  try {
    const link = path.join(raiz, 'atalho');
    try { fs.symlinkSync(falso.ProgramFiles, link, 'junction'); } catch { t.skip('sem permissão para criar junção/link'); return; }
    for (const dataDir of [link, path.join(link, 'Constancia'), path.join(link, 'a', 'b')]) {
      assert.equal((await postar(base, '/api/configuracao', { dataDir })).status, 400, dataDir);
    }
    assert.equal(fs.readdirSync(falso.ProgramFiles).length, 0);
    for (const k of ['ProgramW6432', 'ProgramData']) {
      assert.equal((await postar(base, '/api/configuracao', { dataDir: path.join(falso[k], 'x') })).status, 400, k);
    }
  } finally {
    await s.fechar();
    for (const [k, v] of Object.entries(antigo)) { if (v === undefined) delete process.env[k]; else process.env[k] = v; }
    limpar(raiz);
  }
});

test('reconfigurar na mesma pasta: se religar falha, o config.json anterior volta', async () => {
  const raiz = tmp('painel-restaura-');
  const configPath = path.join(raiz, 'config.json');
  const s = await criarServidor({ configPath, port: 0, fetchFn: fetchFalso });
  const base = s.url.replace(/\/$/, '');
  try {
    const dataDir = path.join(raiz, 'dados');
    assert.equal((await postar(base, '/api/configuracao', { nome: 'Ana', dataDir })).status, 200);
    const antes = fs.readFileSync(configPath, 'utf8');
    // dados.json vira uma pasta: o store não consegue iniciar
    fs.rmSync(path.join(dataDir, 'dados.json'));
    fs.mkdirSync(path.join(dataDir, 'dados.json'));
    const r = await postar(base, '/api/configuracao', { githubUser: 'octocat' });
    assert.equal(r.status, 500);
    assert.equal(fs.readFileSync(configPath, 'utf8'), antes);
  } finally { await s.fechar(); limpar(raiz); }
});
