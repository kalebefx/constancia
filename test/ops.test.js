process.env.TZ = 'America/Sao_Paulo';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { OPS, OpError, progressoDe, tarefasDoDia, visaoWallpaper } from '../src/ops.js';

const HOJE = '2026-11-29';

function etapas(feitas, total) {
  return Array.from({ length: total }, (_, i) => ({ id: 'e' + i, texto: 'et' + i, feita: i < feitas }));
}

test('progressoDe: etapas, contagem, manual, periodo', () => {
  assert.deepEqual(progressoDe({ progresso: { tipo: 'etapas' }, etapas: etapas(3, 9) }, HOJE), { pct: 33, rotulo: '3/9 etapas' });
  assert.deepEqual(progressoDe({ progresso: { tipo: 'contagem', feitos: 4, total: 17, unidade: 'sprints' } }, HOJE), { pct: 24, rotulo: '4/17 sprints' });
  assert.deepEqual(progressoDe({ progresso: { tipo: 'manual', manual: 65 } }, HOJE), { pct: 65, rotulo: '65%' });
  assert.deepEqual(progressoDe({ progresso: { tipo: 'periodo', inicio: '2026-08-01', fim: '2026-12-15' } }, HOJE), { pct: 88, rotulo: '88%' });
  assert.deepEqual(progressoDe({ progresso: { tipo: 'periodo' } }, HOJE), { pct: null, rotulo: '' });
});

test('progressoDe: aguardando mantém pct e troca rótulo', () => {
  const r = progressoDe({ status: 'aguardando', progresso: { tipo: 'manual', manual: 40 } }, HOJE);
  assert.deepEqual(r, { pct: 40, rotulo: 'aguardando' });
});

test('progressoDe: periodo fora do intervalo fica entre 0 e 100', () => {
  assert.equal(progressoDe({ progresso: { tipo: 'periodo', inicio: '2026-12-01', fim: '2026-12-31' } }, HOJE).pct, 0);
  assert.equal(progressoDe({ progresso: { tipo: 'periodo', inicio: '2026-01-01', fim: '2026-02-01' } }, HOJE).pct, 100);
});

function base() {
  return {
    versao: 1,
    projetos: [
      { id: 'a', nome: 'Alfa', status: 'ativo', mostrarNoWallpaper: true, progresso: { tipo: 'manual', manual: 10 },
        etapas: [
          { id: 'e1', texto: 'Hoje etapa', feita: false, prazo: '2026-11-29' },
          { id: 'e2', texto: 'Feita etapa', feita: true, prazo: '2026-11-30' },
          { id: 'e3', texto: 'Longe', feita: false, prazo: '2027-03-01' },
        ],
        prazos: [{ id: 'p1', texto: 'API no ar', data: '2026-12-27' }] },
      { id: 'b', nome: 'Beta', status: 'aguardando', mostrarNoWallpaper: true, progresso: { tipo: 'manual', manual: 50 }, etapas: [], prazos: [] },
      { id: 'c', nome: 'Oculto', status: 'ativo', mostrarNoWallpaper: false, progresso: { tipo: 'manual', manual: 5 }, etapas: [],
        prazos: [{ id: 'p2', texto: 'Prazo oculto', data: '2026-12-01' }] },
      { id: 'd', nome: 'Arquivado', status: 'arquivado', mostrarNoWallpaper: true, progresso: { tipo: 'manual', manual: 100 }, etapas: [],
        prazos: [{ id: 'p3', texto: 'Arquivado prazo', data: '2026-11-30' }] },
      { id: 'f', nome: 'SemDatas', status: 'ativo', mostrarNoWallpaper: true, progresso: { tipo: 'periodo' }, etapas: [], prazos: [] },
    ],
    tarefas: [
      { id: 't1', texto: 'Hoje', data: '2026-11-29', projetoId: 'a', feita: false },
      { id: 't2', texto: 'Ontem', data: '2026-11-28', feita: false },
    ],
    recorrentes: [
      { id: 'r1', texto: 'Candidatura', dias: [0, 1, 2, 3, 4, 5, 6], projetoId: 'a', desde: '2026-11-09' },
      { id: 'r2', texto: 'Só segunda', dias: [1], desde: '2026-11-09' },
      { id: 'r3', texto: 'Futura', dias: [0], desde: '2026-12-01' },
    ],
    recorrentesFeitas: { '2026-11-29': ['r1'] },
    aparencia: { foto: null, escurecer: 0.45 },
  };
}

test('visaoWallpaper: filtra projetos e marca aguardando', () => {
  const v = visaoWallpaper(base(), HOJE);
  assert.deepEqual(v.projetos.map((p) => p.nome), ['Alfa', 'Beta']);
  assert.equal(v.projetos[0].aguardando, false);
  assert.equal(v.projetos[1].aguardando, true);
  assert.equal(v.projetos[0].pct, 10);
  assert.deepEqual(v.aparencia, { foto: null, escurecer: 0.45 });
});

test('visaoWallpaper: prazos de etapas e projetos, níveis, ordem', () => {
  const v = visaoWallpaper(base(), HOJE);
  assert.deepEqual(v.prazos.map((p) => [p.texto, p.data, p.dias, p.nivel]), [
    ['Hoje etapa', '2026-11-29', 0, 'hoje'],
    ['Prazo oculto', '2026-12-01', 2, 'perto'],
    ['API no ar', '2026-12-27', 28, 'perto'],
    ['Longe', '2027-03-01', 92, 'normal'],
  ]);
});

test('visaoWallpaper: atrasado vira hoje e máximo 4', () => {
  const d = base();
  d.projetos[0].etapas.push({ id: 'e9', texto: 'Atrasada', feita: false, prazo: '2026-11-01' });
  d.projetos[0].prazos.push({ id: 'p9', texto: 'Extra', data: '2026-12-10' });
  const v = visaoWallpaper(d, HOJE);
  assert.equal(v.prazos.length, 4);
  assert.deepEqual([v.prazos[0].texto, v.prazos[0].nivel, v.prazos[0].dias], ['Atrasada', 'hoje', -28]);
});

test('tarefasDoDia: domingo, recorrentes e feitas', () => {
  const r = tarefasDoDia(base(), HOJE);
  assert.deepEqual(r, [
    { id: 't1', texto: 'Hoje', projetoId: 'a', feita: false, recorrente: false },
    { id: 'r1', texto: 'Candidatura', projetoId: 'a', feita: true, recorrente: true },
  ]);
});

test('tarefasDoDia: recorrente não feita ontem não aparece hoje como item extra', () => {
  const d = base();
  d.recorrentesFeitas = {};
  const r = tarefasDoDia(d, HOJE);
  assert.equal(r.filter((x) => x.id === 'r1').length, 1);
  assert.equal(r.find((x) => x.id === 'r1').feita, false);
  assert.equal(tarefasDoDia(d, '2026-11-30').map((x) => x.id).join(), 'r1,r2');
});

test('OPS.marcarEtapa: novo objeto, original intacto, resumo', () => {
  const d = base();
  const snap = structuredClone(d);
  const out = OPS.marcarEtapa(d, { projetoId: 'a', etapaId: 'e1', feita: true });
  assert.equal(out.data.projetos[0].etapas[0].feita, true);
  assert.deepEqual(d, snap);
  assert.equal(out.resumo, 'concluiu etapa: Hoje etapa (Alfa)');
});

test('OPS.adicionarTarefa valida texto e data', () => {
  assert.throws(() => OPS.adicionarTarefa(base(), { texto: '  ', data: HOJE }), OpError);
  assert.throws(() => OPS.adicionarTarefa(base(), { texto: 'x', data: 'amanhã' }), OpError);
  const d = base();
  const out = OPS.adicionarTarefa(d, { texto: 'Nova', data: HOJE, projetoId: 'a' });
  assert.equal(out.data.tarefas.length, 3);
  assert.equal(d.tarefas.length, 2);
  assert.equal(out.resumo, 'nova tarefa: Nova (2026-11-29)');
});

test('OPS.marcarTarefa / removerTarefa', () => {
  const d = base();
  assert.equal(OPS.marcarTarefa(d, { id: 't1', feita: true }).resumo, 'concluiu: Hoje');
  assert.equal(OPS.marcarTarefa(d, { id: 't1', feita: false }).resumo, 'desmarcou: Hoje');
  assert.throws(() => OPS.marcarTarefa(d, { id: 'zz', feita: true }), OpError);
  assert.equal(OPS.removerTarefa(d, { id: 't1' }).data.tarefas.length, 1);
});

test('OPS recorrentes', () => {
  const d = base();
  const m = OPS.marcarRecorrente(d, { id: 'r2', data: '2026-11-30', feita: true });
  assert.deepEqual(m.data.recorrentesFeitas['2026-11-30'], ['r2']);
  const u = OPS.marcarRecorrente(m.data, { id: 'r2', data: '2026-11-30', feita: false });
  assert.equal(u.data.recorrentesFeitas['2026-11-30'], undefined);
  assert.throws(() => OPS.adicionarRecorrente(d, { texto: 'x', dias: [] }), OpError);
  assert.throws(() => OPS.adicionarRecorrente(d, { texto: 'x', dias: [7] }), OpError);
  const a = OPS.adicionarRecorrente(d, { texto: 'Nova rec', dias: [1, 3] });
  assert.equal(a.data.recorrentes.length, 4);
  const r = OPS.removerRecorrente(d, { id: 'r1' });
  assert.equal(r.data.recorrentes.length, 2);
  assert.equal(r.data.recorrentesFeitas['2026-11-29'], undefined);
});

test('OPS projetos, etapas e prazos', () => {
  let d = base();
  d = OPS.adicionarProjeto(d, { nome: 'Novo Projeto', progresso: { tipo: 'manual', manual: 5 } }).data;
  const novo = d.projetos.at(-1);
  assert.equal(novo.id, 'novo-projeto');
  assert.equal(novo.status, 'ativo');
  assert.equal(novo.mostrarNoWallpaper, true);
  assert.throws(() => OPS.adicionarProjeto(d, { nome: '', progresso: { tipo: 'manual' } }), OpError);
  assert.throws(() => OPS.adicionarProjeto(d, { nome: 'X', progresso: { tipo: 'zzz' } }), OpError);

  d = OPS.editarProjeto(d, { id: 'a', campos: { nome: 'Alfa2', status: 'aguardando' } }).data;
  assert.equal(d.projetos[0].nome, 'Alfa2');
  assert.throws(() => OPS.editarProjeto(d, { id: 'a', campos: { id: 'hack' } }), OpError);
  assert.throws(() => OPS.editarProjeto(d, { id: 'a', campos: { status: 'xx' } }), OpError);

  d = OPS.adicionarEtapa(d, { projetoId: 'a', texto: 'Nova etapa', prazo: '2026-12-05' }).data;
  const et = d.projetos[0].etapas.at(-1);
  assert.equal(et.feita, false);
  d = OPS.editarEtapa(d, { projetoId: 'a', etapaId: et.id, texto: 'Renomeada' }).data;
  assert.equal(d.projetos[0].etapas.at(-1).texto, 'Renomeada');
  d = OPS.removerEtapa(d, { projetoId: 'a', etapaId: et.id }).data;
  assert.equal(d.projetos[0].etapas.length, 3);

  d = OPS.adicionarPrazo(d, { projetoId: 'a', texto: 'Entrega', data: '2026-12-31' }).data;
  const pr = d.projetos[0].prazos.at(-1);
  d = OPS.removerPrazo(d, { projetoId: 'a', prazoId: pr.id }).data;
  assert.equal(d.projetos[0].prazos.length, 1);
  assert.throws(() => OPS.adicionarPrazo(d, { projetoId: 'a', texto: 'x', data: 'ruim' }), OpError);
  assert.throws(() => OPS.adicionarEtapa(d, { projetoId: 'nada', texto: 'x' }), OpError);
});

test('OPS.definirAparencia', () => {
  const d = base();
  const o = OPS.definirAparencia(d, { escurecer: 0.7 });
  assert.equal(o.data.aparencia.escurecer, 0.7);
  assert.equal(o.data.aparencia.foto, null);
  assert.throws(() => OPS.definirAparencia(d, { escurecer: 2 }), OpError);
  assert.equal(OPS.definirAparencia(d, { foto: 'foto.jpg' }).data.aparencia.foto, 'foto.jpg');
});
