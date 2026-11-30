import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { listarDocs, lerDoc, salvarDoc, DocError } from '../src/docs.js';

const criados = [];
after(() => { for (const p of criados) fs.rmSync(p, { recursive: true, force: true }); });

function arvore() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'docs-'));
  criados.push(root, path.join(path.dirname(root), 'fora-' + path.basename(root) + '.md'));
  fs.writeFileSync(path.join(root, 'A.md'), 'a');
  fs.mkdirSync(path.join(root, 'sub'));
  fs.writeFileSync(path.join(root, 'sub', 'B.md'), 'b');
  fs.mkdirSync(path.join(root, '.superpowers'));
  fs.writeFileSync(path.join(root, '.superpowers', 'x.md'), 'x');
  fs.mkdirSync(path.join(root, 'node_modules'));
  fs.writeFileSync(path.join(root, 'node_modules', 'n.md'), 'n');
  fs.writeFileSync(path.join(root, 'dados.json'), '{}');
  fs.writeFileSync(path.join(path.dirname(root), 'fora-' + path.basename(root) + '.md'), 'fora');
  return root;
}

test('listarDocs devolve só .md, ordenado, sem pastas ocultas/node_modules', () => {
  const root = arvore();
  assert.deepEqual(listarDocs(root), [
    { caminho: 'A.md', pasta: '' },
    { caminho: 'sub/B.md', pasta: 'sub' },
  ]);
});

test('caminhos inválidos lançam DocError', () => {
  const root = arvore();
  const ruins = ['../x.md', '..\\x.md', 'sub/../../x.md', 'C:/x.md', 'C:\\x.md', '\\\\server\\x.md',
    '/x.md', '\\x.md', 'dados.json', '.superpowers/x.md', 'sub/.oculto.md', '', 'sub', null, 42];
  for (const c of ruins) {
    assert.throws(() => lerDoc(root, c), DocError, `ler ${c}`);
    assert.throws(() => salvarDoc(root, c, 'x'), DocError, `salvar ${c}`);
  }
});

test('lê com / e \ e extensão .MD', () => {
  const root = arvore();
  assert.equal(lerDoc(root, 'sub/B.md'), 'b');
  assert.equal(lerDoc(root, 'sub\\B.md'), 'b');
  fs.writeFileSync(path.join(root, 'C.MD'), 'c');
  assert.equal(lerDoc(root, 'C.MD'), 'c');
});

test('salvarDoc grava UTF-8 e não cria arquivos novos', () => {
  const root = arvore();
  salvarDoc(root, 'sub/B.md', 'Ação: coração — é útil\n');
  assert.equal(lerDoc(root, 'sub/B.md'), 'Ação: coração — é útil\n');
  assert.equal(fs.existsSync(path.join(root, 'sub', 'B.md.tmp')), false);
  assert.throws(() => salvarDoc(root, 'novo.md', 'x'), DocError);
  assert.throws(() => salvarDoc(root, 'A.md', 42), DocError);
  assert.throws(() => lerDoc(root, 'inexistente.md'), DocError);
});

function foraDe(root) {
  return path.join(path.dirname(root), 'fora-' + path.basename(root) + '.md');
}

test('../fora-*.md do fixture é rejeitado (e o arquivo é limpo)', () => {
  const root = arvore();
  const fora = foraDe(root);
  const nome = path.basename(fora);
  try {
    assert.throws(() => lerDoc(root, `../${nome}`), DocError);
    assert.throws(() => salvarDoc(root, `../${nome}`, 'x'), DocError);
    assert.equal(fs.readFileSync(fora, 'utf8'), 'fora');
  } finally {
    fs.rmSync(fora, { force: true });
  }
});

test('junction que escapa da raiz é rejeitada (ler e salvar)', (t) => {
  const root = arvore();
  const fora = foraDe(root);
  const alvo = fs.mkdtempSync(path.join(os.tmpdir(), 'alvo-'));
  fs.writeFileSync(path.join(alvo, 'segredo.md'), 'segredo');
  try {
    try {
      fs.symlinkSync(alvo, path.join(root, 'escape'), 'junction');
    } catch (e) {
      t.skip(`não foi possível criar junction: ${e.message}`);
      return;
    }
    assert.throws(() => lerDoc(root, 'escape/segredo.md'), DocError);
    assert.throws(() => salvarDoc(root, 'escape/segredo.md', 'x'), DocError);
    assert.equal(fs.readFileSync(path.join(alvo, 'segredo.md'), 'utf8'), 'segredo');
  } finally {
    fs.rmSync(fora, { force: true });
    fs.rmSync(path.join(root, 'escape'), { force: true, recursive: false });
    fs.rmSync(alvo, { recursive: true, force: true });
  }
});

test('segmentos com caracteres proibidos no Windows e nomes reservados são rejeitados', () => {
  const root = arvore();
  fs.rmSync(foraDe(root), { force: true });
  const ruins = ['a:b.md', 'a<b.md', 'a>b.md', 'a"b.md', 'a|b.md', 'a?b.md', 'a*b.md', 'sub/a*b.md',
    'CON.md', 'con.md', 'PRN.md', 'AUX.md', 'NUL.md', 'COM1.md', 'com9.md', 'LPT1.md', 'lpt9.MD',
    'sub/NUL.md', 'CON.txt.md', 'NUL/B.md'];
  for (const c of ruins) {
    assert.throws(() => lerDoc(root, c), DocError, `ler ${c}`);
    assert.throws(() => salvarDoc(root, c, 'x'), DocError, `salvar ${c}`);
  }
  fs.writeFileSync(path.join(root, 'console.md'), 'ok');
  assert.equal(lerDoc(root, 'console.md'), 'ok');
});

test('lerDoc: só ENOENT vira "não encontrado"; outros erros viram DocError genérico', () => {
  const root = arvore();
  fs.rmSync(foraDe(root), { force: true });
  fs.mkdirSync(path.join(root, 'pasta.md')); // ler diretório => EISDIR
  assert.throws(() => lerDoc(root, 'inexistente.md'), (e) => e instanceof DocError && e.message === 'Documento não encontrado.');
  assert.throws(() => lerDoc(root, 'pasta.md'), (e) => {
    return e instanceof DocError && e.message === 'Não foi possível ler o documento.' && !e.message.includes(root);
  });
});

test('salvarDoc: usa tmp único oculto e não deixa sobras (inclusive quando a troca falha)', () => {
  const root = arvore();
  fs.rmSync(foraDe(root), { force: true });
  salvarDoc(root, 'A.md', 'novo');
  assert.equal(lerDoc(root, 'A.md'), 'novo');
  assert.deepEqual(fs.readdirSync(root).filter((n) => n.endsWith('.tmp')), []);

  const orig = fs.renameSync;
  fs.renameSync = () => { throw new Error('falha simulada'); };
  try {
    assert.throws(() => salvarDoc(root, 'A.md', 'x'), /falha simulada/);
  } finally {
    fs.renameSync = orig;
  }
  assert.deepEqual(fs.readdirSync(root).filter((n) => n.endsWith('.tmp')), []);
  assert.equal(lerDoc(root, 'A.md'), 'novo');
});
