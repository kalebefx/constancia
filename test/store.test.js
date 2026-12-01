process.env.TZ = 'America/Sao_Paulo';
import { test, after } from 'node:test';
import { LAYOUT_PADRAO } from '../src/ops.js';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
const { createStore } = await import('../src/store.js');
const { OpError } = await import('../src/ops.js');

const base = { versao: 1, projetos: [], tarefas: [], recorrentes: [], recorrentesFeitas: {}, aparencia: { foto: null, escurecer: 0.45 } };
const criados = [];
after(() => { for (const d of criados) fs.rmSync(d, { recursive: true, force: true }); });
const tmp = () => { const d = fs.mkdtempSync(path.join(os.tmpdir(), 'painel-')); criados.push(d); return d; };
const escrever = (dir, obj) => fs.writeFileSync(path.join(dir, 'dados.json'), typeof obj === 'string' ? obj : JSON.stringify(obj));
async function ate(cond, ms = 2000) {
  const fim = Date.now() + ms;
  while (Date.now() < fim) {
    if (cond()) return true;
    await new Promise((r) => setTimeout(r, 25));
  }
  return cond();
}

test('aplicar grava dados.json, registra uma linha e não deixa .tmp', () => {
  const dir = tmp();
  escrever(dir, base);
  const s = createStore(dir);
  try {
    s.aplicar('adicionarTarefa', { texto: 'Estudar', data: '2026-11-29' });
    const disco = JSON.parse(fs.readFileSync(path.join(dir, 'dados.json'), 'utf8'));
    assert.equal(disco.tarefas.length, 1);
    assert.equal(disco.tarefas[0].texto, 'Estudar');
    const linhas = fs.readFileSync(path.join(dir, 'registro.jsonl'), 'utf8').trim().split('\n');
    assert.equal(linhas.length, 1);
    const reg = JSON.parse(linhas[0]);
    assert.equal(reg.op, 'adicionarTarefa');
    assert.match(reg.em, /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d[+-]\d\d:\d\d$/);
    assert.ok(reg.resumo);
    assert.equal(fs.existsSync(path.join(dir, 'dados.json.tmp')), false);
  } finally { s.fechar(); }
});

test('op desconhecida lança OpError', () => {
  const dir = tmp();
  escrever(dir, base);
  const s = createStore(dir);
  try { assert.throws(() => s.aplicar('naoExiste', {}), OpError); } finally { s.fechar(); }
});

test('JSON quebrado externo: mantém dados, seta erro, emite change; aplicar depois salva dados bons', async () => {
  const dir = tmp();
  escrever(dir, { ...base, tarefas: [{ id: 'x', texto: 'antiga', data: '2026-11-29', feita: false }] });
  const s = createStore(dir);
  try {
    let mudou = 0;
    s.onChange(() => mudou++);
    escrever(dir, '{ broken');
    assert.ok(await ate(() => s.erro() !== null), 'erro deve aparecer');
    assert.ok(mudou >= 1);
    assert.equal(s.get().tarefas[0].texto, 'antiga');
    assert.equal(fs.readFileSync(path.join(dir, 'dados.json'), 'utf8'), '{ broken');
    s.aplicar('adicionarTarefa', { texto: 'nova', data: '2026-11-29' });
    assert.equal(s.erro(), null);
    const disco = JSON.parse(fs.readFileSync(path.join(dir, 'dados.json'), 'utf8'));
    assert.equal(disco.tarefas.length, 2);
  } finally { s.fechar(); }
});

test('JSON válido sem versao também é erro', async () => {
  const dir = tmp();
  escrever(dir, base);
  const s = createStore(dir);
  try {
    escrever(dir, { tarefas: [{ id: 'z', texto: 'nova', data: '2026-11-29', feita: false }] });
    assert.ok(await ate(() => s.erro() !== null));
    assert.deepEqual(s.get().tarefas, []); // dados anteriores retidos
  } finally { s.fechar(); }
});

test('edição externa válida dispara onChange com novos dados e limpa erro', async () => {
  const dir = tmp();
  escrever(dir, base);
  const s = createStore(dir);
  try {
    let ultimo = null;
    s.onChange((d) => { ultimo = d; });
    escrever(dir, { ...base, tarefas: [{ id: 'y', texto: 'externa', data: '2026-11-29', feita: false }] });
    assert.ok(await ate(() => ultimo && ultimo.tarefas.length === 1));
    assert.equal(s.erro(), null);
    assert.equal(s.get().tarefas[0].texto, 'externa');
  } finally { s.fechar(); }
});

test('escrita própria não gera change extra do watcher', async () => {
  const dir = tmp();
  escrever(dir, base);
  const s = createStore(dir);
  try {
    let n = 0;
    s.onChange(() => n++);
    s.aplicar('adicionarTarefa', { texto: 'a', data: '2026-11-29' });
    await new Promise((r) => setTimeout(r, 600));
    assert.equal(n, 1);
  } finally { s.fechar(); }
});

test('arquivo ausente: erro cita npm run seed e get() é estrutura vazia válida', () => {
  const dir = tmp();
  const s = createStore(dir);
  try {
    assert.match(s.erro(), /npm run seed/);
    assert.equal(s.get().versao, 1);
    assert.deepEqual(s.get().tarefas, []);
  } finally { s.fechar(); }
});

test('aplicar adota edição externa feita dentro da janela de debounce', () => {
  const dir = tmp();
  escrever(dir, base);
  const s = createStore(dir);
  try {
    escrever(dir, { ...base, tarefas: [{ id: 'ext', texto: 'externa', data: '2026-11-29', feita: false }] });
    s.aplicar('adicionarTarefa', { texto: 'minha', data: '2026-11-29' });
    const disco = JSON.parse(fs.readFileSync(path.join(dir, 'dados.json'), 'utf8'));
    assert.deepEqual(disco.tarefas.map((t) => t.texto), ['externa', 'minha']);
  } finally { s.fechar(); }
});

test('aplicar não adota arquivo externo inválido (mantém dados e grava por cima)', () => {
  const dir = tmp();
  escrever(dir, { ...base, tarefas: [{ id: 'x', texto: 'antiga', data: '2026-11-29', feita: false }] });
  const s = createStore(dir);
  try {
    escrever(dir, '{ quebrado');
    s.aplicar('adicionarTarefa', { texto: 'nova', data: '2026-11-29' });
    const disco = JSON.parse(fs.readFileSync(path.join(dir, 'dados.json'), 'utf8'));
    assert.deepEqual(disco.tarefas.map((t) => t.texto), ['antiga', 'nova']);
  } finally { s.fechar(); }
});

test('falha ao gravar o registro não impede o evento nem a gravação', () => {
  const dir = tmp();
  escrever(dir, base);
  fs.mkdirSync(path.join(dir, 'registro.jsonl')); // append vai falhar (EISDIR)
  const avisos = [];
  const s = createStore(dir, { log: (m) => avisos.push(m) });
  try {
    let n = 0;
    s.onChange(() => n++);
    assert.doesNotThrow(() => s.aplicar('adicionarTarefa', { texto: 'a', data: '2026-11-29' }));
    assert.equal(n, 1);
    assert.equal(s.get().tarefas.length, 1);
    assert.equal(JSON.parse(fs.readFileSync(path.join(dir, 'dados.json'), 'utf8')).tarefas.length, 1);
    assert.ok(avisos.some((m) => /registro/.test(m)));
  } finally { s.fechar(); }
});

test('validação: campos opcionais ausentes ganham padrão', () => {
  const dir = tmp();
  escrever(dir, { versao: 1, projetos: [{ id: 'p' }] });
  const s = createStore(dir);
  try {
    assert.equal(s.erro(), null);
    const d = s.get();
    assert.deepEqual([d.tarefas, d.recorrentes, d.recorrentesFeitas], [[], [], {}]);
    assert.deepEqual(d.aparencia, { fotos: [], foto: null, escurecer: 0.45, troca: 'desligada', blocos: { relogio: true, constancia: true, sistemas: true, projetos: true, prazos: true, midia: true }, layout: LAYOUT_PADRAO });
    assert.equal(d.projetos[0].id, 'p');
  } finally { s.fechar(); }
});

test('validação: tipos errados viram erro e mantêm os dados anteriores', async () => {
  for (const ruim of [
    { projetos: {} }, { tarefas: 'x' }, { recorrentes: null }, { recorrentesFeitas: [] }, { aparencia: 'escuro' },
  ]) {
    const dir = tmp();
    escrever(dir, { ...base, tarefas: [{ id: 'x', texto: 'antiga', data: '2026-11-29', feita: false }] });
    const s = createStore(dir);
    try {
      escrever(dir, { ...base, ...ruim });
      assert.ok(await ate(() => s.erro() !== null), JSON.stringify(ruim));
      assert.equal(s.get().tarefas[0].texto, 'antiga');
    } finally { s.fechar(); }
  }
});

test('arquivo apagado depois do início: após a carência vira erro; voltar limpa', async () => {
  const dir = tmp();
  escrever(dir, base);
  const s = createStore(dir, { carenciaSumiuMs: 400 });
  try {
    let n = 0;
    s.onChange(() => n++);
    fs.rmSync(path.join(dir, 'dados.json'));
    await new Promise((r) => setTimeout(r, 100));
    assert.equal(s.erro(), null, 'ainda dentro da carência');
    assert.ok(await ate(() => s.erro() !== null, 3000), 'erro após a carência');
    assert.match(s.erro(), /dados\.json sumiu/);
    assert.ok(n >= 1);
    assert.equal(s.get().versao, 1);
    const antes = n;
    escrever(dir, base); // mesmo conteúdo de antes
    assert.ok(await ate(() => s.erro() === null, 2000), 'erro some quando o arquivo volta');
    assert.ok(n > antes);
  } finally { s.fechar(); }
});

test('arquivo apagado: aplicar recria o arquivo e limpa o erro', async () => {
  const dir = tmp();
  escrever(dir, base);
  const s = createStore(dir, { carenciaSumiuMs: 200 });
  try {
    fs.rmSync(path.join(dir, 'dados.json'));
    assert.ok(await ate(() => s.erro() !== null, 3000));
    s.aplicar('adicionarTarefa', { texto: 'a', data: '2026-11-29' });
    assert.equal(s.erro(), null);
    assert.ok(fs.existsSync(path.join(dir, 'dados.json')));
  } finally { s.fechar(); }
});

test('apagar e recriar rápido (rename atômico) não gera erro', async () => {
  const dir = tmp();
  escrever(dir, base);
  const s = createStore(dir, { carenciaSumiuMs: 400 });
  try {
    fs.rmSync(path.join(dir, 'dados.json'));
    await new Promise((r) => setTimeout(r, 100));
    escrever(dir, base);
    await new Promise((r) => setTimeout(r, 700));
    assert.equal(s.erro(), null);
  } finally { s.fechar(); }
});

test('edição externa adotada em aplicar é emitida mesmo se a op falhar, e limpa o erro', async () => {
  const dir = tmp();
  escrever(dir, base);
  const s = createStore(dir);
  try {
    escrever(dir, '{ quebrado');
    assert.ok(await ate(() => s.erro() !== null));
    let ultimo = null;
    s.onChange((d) => { ultimo = d; });
    escrever(dir, { ...base, tarefas: [{ id: 'ext', texto: 'consertada', data: '2026-11-29', feita: false }] });
    assert.throws(() => s.aplicar('adicionarTarefa', { texto: '', data: '2026-11-29' }), OpError);
    assert.equal(s.erro(), null);
    assert.equal(ultimo?.tarefas[0].texto, 'consertada');
    assert.equal(s.get().tarefas[0].texto, 'consertada');
  } finally { s.fechar(); }
});

test('aparencia legada (só foto) vira galeria de um item', () => {
  const dir = tmp();
  escrever(dir, { versao: 1, aparencia: { foto: 'fundo.jpg', escurecer: 0.3 } });
  const s = createStore(dir);
  try {
    assert.deepEqual(s.get().aparencia, { fotos: ['fundo.jpg'], foto: 'fundo.jpg', escurecer: 0.3, troca: 'desligada', blocos: { relogio: true, constancia: true, sistemas: true, projetos: true, prazos: true, midia: true }, layout: LAYOUT_PADRAO });
  } finally { s.fechar(); }
});

test('aplicar sobre dados.json quebrado guarda uma cópia .invalido-<data> antes de gravar e loga', () => {
  const dir = tmp();
  escrever(dir, { ...base, tarefas: [{ id: 'x', texto: 'antiga', data: '2026-11-29', feita: false }] });
  const logs = [];
  const s = createStore(dir, { log: (m) => logs.push(m) });
  try {
    escrever(dir, '{ quebrado à mão');
    s.aplicar('adicionarTarefa', { texto: 'nova', data: '2026-11-29' });
    const copias = fs.readdirSync(path.join(dir, '.constancia', 'backups')).filter((n) => n.startsWith('dados.json.invalido-'));
    assert.equal(copias.length, 1);
    assert.match(copias[0], /^dados\.json\.invalido-\d{8}-\d{6}$/);
    assert.equal(fs.readFileSync(path.join(dir, '.constancia', 'backups', copias[0]), 'utf8'), '{ quebrado à mão');
    const disco = JSON.parse(fs.readFileSync(path.join(dir, 'dados.json'), 'utf8'));
    assert.deepEqual(disco.tarefas.map((t) => t.texto), ['antiga', 'nova']);
    assert.ok(logs.some((m) => m.includes(copias[0])), 'o log cita a cópia');
  } finally { s.fechar(); }
});

test('op que falha sobre dados.json quebrado não cria cópia nem mexe no arquivo', () => {
  const dir = tmp();
  escrever(dir, base);
  const s = createStore(dir, { log: () => {} });
  try {
    escrever(dir, '{ quebrado');
    assert.throws(() => s.aplicar('adicionarTarefa', { texto: '', data: '2026-11-29' }), OpError);
    assert.equal(fs.existsSync(path.join(dir, '.constancia', 'backups')), false);
    assert.equal(fs.readFileSync(path.join(dir, 'dados.json'), 'utf8'), '{ quebrado');
  } finally { s.fechar(); }
});

test('erros de dados.json vão para o logger injetado', async () => {
  const dir = tmp();
  escrever(dir, base);
  const logs = [];
  const s = createStore(dir, { log: (m) => logs.push(m) });
  try {
    escrever(dir, '{ quebrado');
    assert.ok(await ate(() => s.erro() !== null));
    assert.ok(logs.some((m) => /dados\.json com erro/.test(m)));
  } finally { s.fechar(); }
});

test('pasta de dados inexistente: aplicar recusa com OpError e não cria a pasta', () => {
  const pai = tmp();
  const dir = path.join(pai, 'nao-existe');
  const s = createStore(dir, { log: () => {} });
  try {
    assert.throws(() => s.aplicar('adicionarTarefa', { texto: 'a', data: '2026-11-29' }),
      (e) => e instanceof OpError && e.message.includes('não encontrado em') && e.message.includes(dir) && /npm run seed/.test(e.message));
    assert.equal(fs.existsSync(dir), false);
  } finally { s.fechar(); }
});

test('dados.json ausente desde o início: aplicar recusa e não cria o arquivo', () => {
  const dir = tmp();
  const s = createStore(dir, { log: () => {} });
  try {
    assert.throws(() => s.aplicar('adicionarTarefa', { texto: 'a', data: '2026-11-29' }), OpError);
    assert.equal(fs.existsSync(path.join(dir, 'dados.json')), false);
    assert.equal(fs.existsSync(path.join(dir, 'registro.jsonl')), false);
  } finally { s.fechar(); }
});

test('pasta que aparece depois do início é observada (nova tentativa periódica do watcher)', async () => {
  const pai = tmp();
  const dir = path.join(pai, 'chega-depois');
  const s = createStore(dir, { log: () => {}, intervaloObservarMs: 50 });
  try {
    assert.match(s.erro(), /npm run seed/);
    await new Promise((r) => setTimeout(r, 120));
    fs.mkdirSync(dir);
    escrever(dir, { ...base, tarefas: [{ id: 'z', texto: 'chegou', data: '2026-11-29', feita: false }] });
    assert.ok(await ate(() => s.erro() === null && s.get().tarefas.length === 1, 3000), 'store pega o arquivo novo');
    s.aplicar('adicionarTarefa', { texto: 'depois', data: '2026-11-29' });
    assert.equal(JSON.parse(fs.readFileSync(path.join(dir, 'dados.json'), 'utf8')).tarefas.length, 2);
  } finally { s.fechar(); }
});
