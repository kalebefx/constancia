import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { loadConfig } from '../src/config.js';

const inexistente = path.join(os.tmpdir(), 'painel-sem-config', 'config.json');
const criados = [];
after(() => { for (const d of criados) fs.rmSync(d, { recursive: true, force: true }); });
function configCom(obj) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cfg-'));
  criados.push(dir);
  const arq = path.join(dir, 'config.json');
  fs.writeFileSync(arq, typeof obj === 'string' ? obj : JSON.stringify(obj));
  return arq;
}

test('env sobrescreve dataDir e port', () => {
  const c = loadConfig({ PAINEL_DATA_DIR: 'X:\dados', PAINEL_PORT: '4567' }, inexistente);
  assert.equal(c.dataDir, 'X:\dados');
  assert.equal(c.port, 4567);
  assert.equal(c.githubUser, '');
});

test('sem env e sem config.json devolve os padrões (pasta na Área de Trabalho do usuário, GitHub e nome vazios)', () => {
  assert.deepEqual(loadConfig({}, inexistente), {
    dataDir: path.join(os.homedir(), 'Desktop', 'Assistente Pessoal'),
    port: 3000,
    githubUser: '',
    nome: '',
    docsDir: '',
  });
});

test('porta inválida cai no padrão 3000', () => {
  for (const ruim of ['abc', '0', '70000', '-5', '']) {
    assert.equal(loadConfig({ PAINEL_PORT: ruim }, inexistente).port, 3000, `PAINEL_PORT=${ruim}`);
  }
});

test('config.json fornece valores e o env tem prioridade', () => {
  const arq = configCom({ dataDir: 'D:\pasta', port: 3100, githubUser: 'fulano', nome: 'Maria Silva', docsDir: 'D:\\notas' });
  assert.deepEqual(loadConfig({}, arq), { dataDir: 'D:\pasta', port: 3100, githubUser: 'fulano', nome: 'Maria Silva', docsDir: 'D:\\notas' });
  assert.equal(loadConfig({ PAINEL_DATA_DIR: 'E:\y' }, arq).dataDir, 'E:\y');
});

test('nome e githubUser que não são texto viram vazio; espaços são aparados', () => {
  assert.deepEqual(
    (({ githubUser, nome }) => ({ githubUser, nome }))(loadConfig({}, configCom({ githubUser: 42, nome: ['x'] }))),
    { githubUser: '', nome: '' },
  );
  const c = loadConfig({}, configCom({ githubUser: '  fulano ', nome: '  Zé  ' }));
  assert.equal(c.githubUser, 'fulano');
  assert.equal(c.nome, 'Zé');
});

test('config.json inválido é ignorado', () => {
  assert.equal(loadConfig({}, configCom('{ ruim')).port, 3000);
  assert.equal(loadConfig({}, configCom('[1,2]')).nome, '');
});

test('docsDir inválido (não texto) vira vazio', () => {
  assert.equal(loadConfig({}, configCom({ docsDir: 42 })).docsDir, '');
});
