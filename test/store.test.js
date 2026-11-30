process.env.TZ = 'America/Sao_Paulo';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
const { createStore } = await import('../src/store.js');
const { OpError } = await import('../src/ops.js');

const base = { versao: 1, projetos: [], tarefas: [], recorrentes: [], recorrentesFeitas: {}, aparencia: { foto: null, escurecer: 0.45 } };
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'painel-'));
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
  const s = createStore(dir);
  const aviso = console.warn;
  const avisos = [];
  console.warn = (...a) => avisos.push(a.join(' '));
  try {
    let n = 0;
    s.onChange(() => n++);
    assert.doesNotThrow(() => s.aplicar('adicionarTarefa', { texto: 'a', data: '2026-11-29' }));
    assert.equal(n, 1);
    assert.equal(s.get().tarefas.length, 1);
    assert.equal(JSON.parse(fs.readFileSync(path.join(dir, 'dados.json'), 'utf8')).tarefas.length, 1);
    assert.ok(avisos.some((m) => /registro/.test(m)));
  } finally { console.warn = aviso; s.fechar(); }
});

test('validação: campos opcionais ausentes ganham padrão', () => {
  const dir = tmp();
  escrever(dir, { versao: 1, projetos: [{ id: 'p' }] });
  const s = createStore(dir);
  try {
    assert.equal(s.erro(), null);
    const d = s.get();
    assert.deepEqual([d.tarefas, d.recorrentes, d.recorrentesFeitas], [[], [], {}]);
    assert.deepEqual(d.aparencia, { fotos: [], foto: null, escurecer: 0.45, troca: 'desligada' });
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
  const s = createStore(dir);
  try {
    let n = 0;
    s.onChange(() => n++);
    fs.rmSync(path.join(dir, 'dados.json'));
    await new Promise((r) => setTimeout(r, 900));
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
  const s = createStore(dir);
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
  const s = createStore(dir);
  try {
    fs.rmSync(path.join(dir, 'dados.json'));
    await new Promise((r) => setTimeout(r, 300));
    escrever(dir, base);
    await new Promise((r) => setTimeout(r, 1800));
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
    assert.deepEqual(s.get().aparencia, { fotos: ['fundo.jpg'], foto: 'fundo.jpg', escurecer: 0.3, troca: 'desligada' });
  } finally { s.fechar(); }
});
