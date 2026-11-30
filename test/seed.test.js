import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { dadosIniciais, semear } from '../scripts/seed.js';
import { visaoWallpaper } from '../src/ops.js';
import { createStore } from '../src/store.js';

const HOJE = '2026-11-29';

test('dadosIniciais é um exemplo genérico com cada recurso do painel', () => {
  const d = dadosIniciais(HOJE);
  assert.equal(d.projetos.length, 6);
  const por = Object.fromEntries(d.projetos.map((p) => [p.id, p]));
  assert.equal(por.exemplo.nome, 'Projeto Exemplo');
  assert.ok(por.exemplo.etapas.some((e) => e.prazo === HOJE && !e.feita), 'uma etapa com prazo hoje');
  assert.deepEqual(por.estudos.progresso, { tipo: 'contagem', feitos: 3, total: 10, unidade: 'temas' });
  assert.ok(d.projetos.some((p) => p.status === 'aguardando'));
  assert.ok(d.projetos.some((p) => p.status === 'ideia'));
  assert.ok(d.projetos.some((p) => p.mostrarNoWallpaper === false && p.status === 'ativo'));
  assert.deepEqual(d.tarefas.map((t) => t.data), [HOJE]);
  assert.equal(d.recorrentes.length, 1);
  assert.ok(d.projetos.filter((p) => (p.prazos || []).length).length >= 2);
});

test('dadosIniciais só tem os projetos genéricos do exemplo', () => {
  assert.deepEqual(dadosIniciais(HOJE).projetos.map((p) => p.nome), [
    'Projeto Exemplo', 'Estudos', 'Site de um cliente', 'Semestre', 'Projeto fora do wallpaper', 'Ideia para depois',
  ]);
});

test('datas do exemplo acompanham o dia de hoje', () => {
  const d = dadosIniciais('2027-03-10');
  assert.equal(d.tarefas[0].data, '2027-03-10');
  assert.equal(d.projetos[0].prazos[0].data, '2027-04-09');
});

test('visaoWallpaper do exemplo mostra 4 projetos e o primeiro prazo é hoje', () => {
  const v = visaoWallpaper(dadosIniciais(HOJE), HOJE);
  assert.deepEqual(v.projetos.map((p) => p.nome), ['Projeto Exemplo', 'Estudos', 'Site de um cliente', 'Semestre']);
  assert.equal(v.projetos[2].aguardando, true);
  assert.equal(v.prazos[0].texto, 'Revisar o protótipo');
  assert.equal(v.prazos[0].nivel, 'hoje');
});

test('semear grava uma vez e não sobrescreve', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'seed-'));
  try {
    assert.equal(semear(dir), true);
    const arq = path.join(dir, 'dados.json');
    const primeiro = fs.readFileSync(arq, 'utf8');
    fs.writeFileSync(arq, primeiro.replace('Projeto Exemplo', 'Editado'));
    const editado = fs.readFileSync(arq, 'utf8');
    assert.equal(semear(dir), false);
    assert.equal(fs.readFileSync(arq, 'utf8'), editado);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('o seed é aceito pelo store', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'seed-'));
  try {
    semear(dir);
    const store = createStore(dir);
    assert.equal(store.erro(), null);
    assert.equal(store.get().projetos.length, 6);
    store.fechar();
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
