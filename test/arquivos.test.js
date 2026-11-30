import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { renomearComRetentativa } from '../src/arquivos.js';

const dirs = [];
after(() => { for (const d of dirs) fs.rmSync(d, { recursive: true, force: true }); });
function preparar() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'painel-arq-'));
  dirs.push(dir);
  const tmp = path.join(dir, 'x.json.tmp');
  const destino = path.join(dir, 'x.json');
  fs.writeFileSync(tmp, 'novo');
  return { tmp, destino };
}
const erro = (code) => Object.assign(new Error(code), { code });

test('rename: EPERM/EBUSY passageiros são tentados de novo até dar certo', () => {
  const { tmp, destino } = preparar();
  let chamadas = 0;
  const renameSync = (a, b) => {
    chamadas++;
    if (chamadas === 1) throw erro('EPERM');
    if (chamadas === 2) throw erro('EBUSY');
    fs.renameSync(a, b);
  };
  renomearComRetentativa(tmp, destino, { esperaMs: 1, renameSync });
  assert.equal(chamadas, 3);
  assert.equal(fs.readFileSync(destino, 'utf8'), 'novo');
  assert.equal(fs.existsSync(tmp), false);
});

test('rename: falha persistente desiste após as tentativas e apaga o .tmp', () => {
  const { tmp, destino } = preparar();
  let chamadas = 0;
  const renameSync = () => { chamadas++; throw erro('EACCES'); };
  assert.throws(() => renomearComRetentativa(tmp, destino, { tentativas: 4, esperaMs: 1, renameSync }), { code: 'EACCES' });
  assert.equal(chamadas, 4);
  assert.equal(fs.existsSync(tmp), false);
  assert.equal(fs.existsSync(destino), false);
});

test('rename: erro que não é passageiro não tenta de novo', () => {
  const { tmp, destino } = preparar();
  let chamadas = 0;
  const renameSync = () => { chamadas++; throw erro('ENOENT'); };
  assert.throws(() => renomearComRetentativa(tmp, destino, { esperaMs: 1, renameSync }), { code: 'ENOENT' });
  assert.equal(chamadas, 1);
  assert.equal(fs.existsSync(tmp), false);
});
