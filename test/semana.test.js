import { test } from 'node:test';
import assert from 'node:assert/strict';
import { resumoSemana, relatorioMarkdown } from '../src/semana.js';

// 2026-11-30 é segunda; semana 2026-11-30..2026-12-06.
const dados = () => ({
  projetos: [
    {
      id: 'a', nome: 'Alfa', status: 'ativo',
      etapas: [
        { id: 'e1', texto: 'Etapa feita', feita: true, feitaEm: '2026-12-02' },
        { id: 'e2', texto: 'Etapa antiga', feita: true, feitaEm: '2026-11-29' },
        { id: 'e3', texto: 'Etapa aberta', feita: false },
      ],
      prazos: [
        { id: 'p1', texto: 'Prazo cumprido', data: '2026-12-03', feito: true, feitoEm: '2026-12-01' },
        { id: 'p2', texto: 'Prazo vencido', data: '2026-11-20', feito: false },
        { id: 'p3', texto: 'Prazo futuro', data: '2026-12-20', feito: false },
      ],
    },
    { id: 'b', nome: 'Beta', status: 'ativo', etapas: [], prazos: [] },
    { id: 'c', nome: 'Gama', status: 'aguardando', etapas: [], prazos: [] },
    { id: 'd', nome: 'Delta', status: 'arquivado', etapas: [], prazos: [{ id: 'p9', texto: 'Velho', data: '2026-01-01', feito: false }] },
  ],
  tarefas: [
    { id: 't1', texto: 'Tarefa com projeto', data: '2026-12-02', feita: true, feitaEm: '2026-12-02', projetoId: 'a', adiamentos: 0 },
    { id: 't2', texto: 'Tarefa solta', data: '2026-12-06', feita: true, feitaEm: '2026-12-06', adiamentos: 1 },
    { id: 't3', texto: 'Tarefa fora da semana', data: '2026-12-07', feita: true, feitaEm: '2026-12-07' },
    { id: 't4', texto: 'Sempre adiada', data: '2026-12-08', feita: false, adiamentos: 3 },
    { id: 't5', texto: 'Adiada feita', data: '2026-12-02', feita: true, feitaEm: '2026-12-02', adiamentos: 5 },
  ],
  recorrentes: [{ id: 'r1', texto: 'Alongar', projetoId: 'a' }, { id: 'r2', texto: 'Ler' }],
  recorrentesFeitas: {
    '2026-11-29': ['r1'],
    '2026-11-30': ['r1', 'r2'],
    '2026-12-01': ['r1'],
    '2026-12-06': ['r1'],
    '2026-12-07': ['r2'],
  },
});

test('semana vai de segunda a domingo e cobre os limites', () => {
  for (const [hoje, ini, fim] of [
    ['2026-11-30', '2026-11-30', '2026-12-06'],
    ['2026-12-03', '2026-11-30', '2026-12-06'],
    ['2026-12-06', '2026-11-30', '2026-12-06'],
    ['2026-12-07', '2026-12-07', '2026-12-13'],
  ]) {
    const r = resumoSemana({ projetos: [] }, hoje);
    assert.equal(r.inicio, ini, hoje);
    assert.equal(r.fim, fim, hoje);
  }
});

test('concluídas agrupadas por projeto, com Geral e recorrentes contadas', () => {
  const r = resumoSemana(dados(), '2026-12-03');
  assert.deepEqual(r.concluidas.Alfa.sort(), ['Alongar (3×)', 'Etapa feita', 'Prazo cumprido', 'Tarefa com projeto']);
  assert.deepEqual(r.concluidas.Geral.sort(), ['Adiada feita', 'Ler (1×)', 'Tarefa solta']);
});

test('domingo e segunda: bordas da semana', () => {
  const dom = resumoSemana(dados(), '2026-12-06');
  assert.ok(dom.concluidas.Geral.includes('Tarefa solta'));
  assert.ok(!dom.concluidas.Geral.includes('Tarefa fora da semana'));
  const seg = resumoSemana(dados(), '2026-12-07');
  assert.deepEqual(seg.concluidas.Geral.sort(), ['Ler (1×)', 'Tarefa fora da semana']);
  assert.equal(Object.keys(seg.concluidas).length, 1);
});

test('adiadas 3+ vezes só as não concluídas; prazos atrasados; parados', () => {
  const r = resumoSemana(dados(), '2026-12-03');
  assert.deepEqual(r.adiadasMuito, ['Sempre adiada (3×)']);
  assert.deepEqual(r.prazosAtrasados, [{ texto: 'Prazo vencido', projeto: 'Alfa', data: '2026-11-20' }]);
  assert.deepEqual(r.projetosParados, ['Beta']);
});

test('semana vazia e dados mínimos não quebram', () => {
  const r = resumoSemana({}, '2026-12-03');
  assert.deepEqual(r.concluidas, {});
  assert.deepEqual(r.adiadasMuito, []);
  assert.deepEqual(r.prazosAtrasados, []);
  assert.deepEqual(r.projetosParados, []);
  assert.match(relatorioMarkdown(r), /Nada concluído registrado nesta semana\./);
});

test('texto de usuário não vira cabeçalho nem seção falsa', () => {
  const d = {
    projetos: [{ id: 'a', nome: 'Alfa\n## falso', status: 'ativo', etapas: [], prazos: [] }],
    tarefas: [
      { id: 't1', texto: 'boa\n## 4. Falsa seção', feita: true, feitaEm: '2026-12-02', projetoId: 'a' },
      { id: 't2', texto: '# titulo *forte* <b>', feita: true, feitaEm: '2026-12-02' },
    ],
  };
  const md = relatorioMarkdown(resumoSemana(d, '2026-12-03'));
  assert.equal([...md.matchAll(/^## /gm)].length, 5);
  assert.equal([...md.matchAll(/^#{1,2} (?!Relatório|[1-5]\.)/gm)].length, 0);
  assert.match(md, /- boa \\#\\# 4\. Falsa seção/);
  assert.match(md, /- \\# titulo \\\*forte\\\* \\<b\\>/);
  assert.match(md, /### Alfa \\#\\# falso/);
});

test('nomes iguais, "Geral" e chaves de protótipo não se misturam', () => {
  const f = (id, nome) => ({ id, nome, status: 'ativo', etapas: [{ id: 'e', texto: `x-${id}`, feita: true, feitaEm: '2026-12-02' }], prazos: [] });
  const d = {
    projetos: [f('a', 'Geral'), f('b', 'Dup'), f('c', 'Dup'), f('d', 'constructor'), f('e', '__proto__')],
    tarefas: [{ id: 't', texto: 'solta', feita: true, feitaEm: '2026-12-02' }],
  };
  const c = resumoSemana(d, '2026-12-03').concluidas;
  assert.deepEqual(Object.keys(c).sort(), ['Dup (b)', 'Dup (c)', 'Geral', 'Geral (a)', '__proto__', 'constructor']);
  assert.deepEqual(c.Geral, ['solta']);
  assert.deepEqual(c['Geral (a)'], ['x-a']);
});

test('semana que cruza o ano', () => {
  const d = {
    tarefas: [
      { id: 'a', texto: 'dez', feita: true, feitaEm: '2026-12-29' },
      { id: 'b', texto: 'jan', feita: true, feitaEm: '2027-01-03' },
      { id: 'c', texto: 'fora', feita: true, feitaEm: '2027-01-04' },
    ],
  };
  const r = resumoSemana(d, '2026-12-31');
  assert.equal(r.inicio, '2026-12-28');
  assert.equal(r.fim, '2027-01-03');
  assert.deepEqual(r.concluidas.Geral, ['dez', 'jan']);
});

test('relatório em markdown segue as cinco seções', () => {
  const md = relatorioMarkdown(resumoSemana(dados(), '2026-12-03'));
  assert.match(md, /^# Relatório da semana · 30\/11\/2026 a 06\/12\/2026/);
  assert.equal([...md.matchAll(/^## /gm)].length, 5);
  assert.match(md, /### Alfa\n- Tarefa com projeto\n- Etapa feita/);
  assert.match(md, /- Sempre adiada \(3×\)/);
  assert.match(md, /- Prazo vencido · Alfa · 20\/11\/2026/);
  assert.match(md, /## 3\. Áreas negligenciadas\n\n- Beta/);
  const fim = md.split(/^## /m).slice(4);
  assert.equal(fim.length, 2);
  for (const s of fim) assert.match(s, /- \(preencher\)/);
});
