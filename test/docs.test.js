import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { listarDocs, lerDoc, salvarDoc, DocError } from '../src/docs.js';

function arvore() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'docs-'));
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
