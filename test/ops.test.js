process.env.TZ = 'America/Sao_Paulo';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { OPS, OpError, progressoDe, tarefasDoDia, visaoWallpaper, resumoInicio, fotoAtual, normalizarAparencia, LAYOUT_PADRAO } from '../src/ops.js';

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
  assert.deepEqual(v.aparencia, { fotos: [], foto: null, escurecer: 0.45, troca: 'desligada', blocos: { relogio: true, constancia: true, sistemas: true, projetos: true, prazos: true, midia: true }, layout: LAYOUT_PADRAO, fotoAtual: null });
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
  assert.throws(() => OPS.definirAparencia(d, { foto: 'foto.jpg' }), OpError); // fora da galeria
});

// ---------- Task 8b-1: galeria ----------

const FA = 'fundo-a1b2c3d4.jpg';
const FB = 'fundo-e5f6a7b8.png';
const FC = 'fundo-00112233.webp';

test('normalizarAparencia: legado só com foto vira galeria de um item', () => {
  assert.deepEqual(normalizarAparencia({ foto: 'fundo.jpg', escurecer: 0.3 }),
    { fotos: ['fundo.jpg'], foto: 'fundo.jpg', escurecer: 0.3, troca: 'desligada', blocos: { relogio: true, constancia: true, sistemas: true, projetos: true, prazos: true, midia: true }, layout: LAYOUT_PADRAO });
  assert.deepEqual(normalizarAparencia(undefined), { fotos: [], foto: null, escurecer: 0.45, troca: 'desligada', blocos: { relogio: true, constancia: true, sistemas: true, projetos: true, prazos: true, midia: true }, layout: LAYOUT_PADRAO });
  const n = normalizarAparencia({ fotos: [FA, 7, FA, '../x.jpg', FB], foto: 'nada.jpg', troca: 'xyz' });
  assert.deepEqual(n.fotos, [FA, FB]);
  assert.equal(n.foto, null);
  assert.equal(n.troca, 'desligada');
});

test('OPS.definirAparencia: foto da galeria, troca (enum) e erros', () => {
  const d = { ...base(), aparencia: { fotos: [FA, FB], foto: FA, escurecer: 0.45, troca: 'desligada' } };
  assert.equal(OPS.definirAparencia(d, { foto: FB }).data.aparencia.foto, FB);
  assert.equal(OPS.definirAparencia(d, { foto: null }).data.aparencia.foto, null);
  assert.equal(OPS.definirAparencia(d, { troca: 'horaria' }).data.aparencia.troca, 'horaria');
  assert.equal(OPS.definirAparencia(d, { troca: 'diaria', escurecer: 0.2 }).data.aparencia.escurecer, 0.2);
  assert.throws(() => OPS.definirAparencia(d, { foto: FC }), OpError);
  assert.throws(() => OPS.definirAparencia(d, { troca: 'semanal' }), OpError);
  assert.throws(() => OPS.definirAparencia(d, {}), OpError);
  // dados legados (sem fotos) continuam editáveis
  const legado = { ...base(), aparencia: { foto: 'fundo.jpg', escurecer: 0.45 } };
  assert.equal(OPS.definirAparencia(legado, { troca: 'diaria' }).data.aparencia.fotos[0], 'fundo.jpg');
});

test('OPS.adicionarFoto / removerFoto', () => {
  let d = { ...base(), aparencia: { fotos: [], foto: null, escurecer: 0.45, troca: 'desligada' } };
  d = OPS.adicionarFoto(d, { nome: FA }).data;
  d = OPS.adicionarFoto(d, { nome: FB }).data;
  assert.deepEqual(d.aparencia.fotos, [FA, FB]);
  assert.equal(d.aparencia.foto, FB); // a nova fica selecionada
  assert.throws(() => OPS.adicionarFoto(d, { nome: FB }), OpError); // duplicada
  assert.throws(() => OPS.adicionarFoto(d, { nome: '../x.jpg' }), OpError);
  assert.throws(() => OPS.adicionarFoto(d, { nome: 'qualquer.jpg' }), OpError);
  d = OPS.adicionarFoto(d, { nome: FC }).data;
  d = OPS.definirAparencia(d, { foto: FB }).data;
  // remove a selecionada: seleciona a que ocupa o lugar dela
  let r = OPS.removerFoto(d, { nome: FB }).data;
  assert.deepEqual(r.aparencia.fotos, [FA, FC]);
  assert.equal(r.aparencia.foto, FC);
  // remove a última selecionada: seleciona a anterior
  r = OPS.removerFoto(r, { nome: FC }).data;
  assert.equal(r.aparencia.foto, FA);
  r = OPS.removerFoto(r, { nome: FA }).data;
  assert.deepEqual(r.aparencia.fotos, []);
  assert.equal(r.aparencia.foto, null);
  // remove não selecionada: seleção intacta
  assert.equal(OPS.removerFoto(d, { nome: FA }).data.aparencia.foto, FB);
  assert.throws(() => OPS.removerFoto(d, { nome: 'nao-existe.jpg' }), OpError);
});

test('OPS.adicionarFoto: limite de 30 fotos', () => {
  const nomes = Array.from({ length: 30 }, (_, i) => `fundo-${i.toString(16).padStart(8, '0')}.jpg`);
  const d = { ...base(), aparencia: { fotos: nomes, foto: nomes[0], escurecer: 0.45, troca: 'desligada' } };
  assert.throws(() => OPS.adicionarFoto(d, { nome: FA }), /30/);
});

test('fotoAtual: desligada, diaria, horaria e galeria vazia', () => {
  const ap = (troca, foto = FA) => ({ fotos: [FA, FB, FC], foto, escurecer: 0.45, troca });
  const dia = (iso) => new Date(`${iso}T12:00:00`); // local
  assert.equal(fotoAtual(ap('desligada', FB), dia('2026-03-05')), FB);
  assert.equal(fotoAtual(ap('desligada', null), dia('2026-03-05')), null);
  assert.equal(fotoAtual({ fotos: [], foto: null, troca: 'horaria' }, dia('2026-03-05')), null);
  // diaria: dia do ano (1 = 1º de janeiro) % n
  assert.equal(fotoAtual(ap('diaria'), dia('2026-01-01')), [FA, FB, FC][1 % 3]);
  assert.equal(fotoAtual(ap('diaria'), dia('2026-01-02')), [FA, FB, FC][2 % 3]);
  assert.equal(fotoAtual(ap('diaria'), dia('2026-01-03')), [FA, FB, FC][3 % 3]);
  assert.equal(fotoAtual(ap('diaria'), dia('2026-12-31')), [FA, FB, FC][365 % 3]);
  // mesmo dia, horas diferentes: igual
  assert.equal(fotoAtual(ap('diaria'), new Date(2026, 0, 2, 0, 5)), fotoAtual(ap('diaria'), new Date(2026, 0, 2, 23, 55)));
  // horaria: (diasDesdeEpoch*24 + hora local) % n, usando a data/hora locais
  const h = (y, m, d2, hh) => {
    const dias = Date.UTC(y, m, d2) / 86400000;
    return [FA, FB, FC][(dias * 24 + hh) % 3];
  };
  assert.equal(fotoAtual(ap('horaria'), new Date(2026, 2, 5, 0, 30)), h(2026, 2, 5, 0));
  assert.equal(fotoAtual(ap('horaria'), new Date(2026, 2, 5, 14, 59)), h(2026, 2, 5, 14));
  assert.equal(fotoAtual(ap('horaria'), new Date(2026, 2, 5, 15, 0)), h(2026, 2, 5, 15));
  assert.notEqual(fotoAtual(ap('horaria'), new Date(2026, 2, 5, 14, 0)), fotoAtual(ap('horaria'), new Date(2026, 2, 5, 15, 0)));
  // uma galeria de um item nunca muda
  assert.equal(fotoAtual({ fotos: [FA], foto: FA, troca: 'horaria' }, new Date(2026, 5, 5, 9)), FA);
});

test('visaoWallpaper: aparencia traz fotoAtual (usa a troca)', () => {
  const d = { ...base(), aparencia: { fotos: [FA, FB], foto: FA, escurecer: 0.45, troca: 'diaria' } };
  const v = visaoWallpaper(d, HOJE, new Date(2026, 0, 2, 10));
  assert.equal(v.aparencia.fotoAtual, FA); // dia 2 % 2 = 0
  assert.equal(visaoWallpaper(d, HOJE, new Date(2026, 0, 1, 10)).aparencia.fotoAtual, FB);
  // legado
  const v2 = visaoWallpaper({ ...base(), aparencia: { foto: 'fundo.jpg', escurecer: 0.45 } }, HOJE);
  assert.equal(v2.aparencia.fotoAtual, 'fundo.jpg');
});

// ---------- Task 6b ----------

test('data: rejeita datas impossíveis (round-trip)', () => {
  const d = base();
  assert.throws(() => OPS.adicionarTarefa(d, { texto: 'x', data: '2026-02-31' }), OpError);
  assert.throws(() => OPS.adicionarTarefa(d, { texto: 'x', data: '2026-13-01' }), OpError);
  assert.throws(() => OPS.adicionarTarefa(d, { texto: 'x', data: '2026-00-10' }), OpError);
  assert.doesNotThrow(() => OPS.adicionarTarefa(d, { texto: 'x', data: '2028-02-29' }));
});

test('adicionarRecorrente: dias ordenados numericamente', () => {
  const r = OPS.adicionarRecorrente(base(), { texto: 'x', dias: [6, 1, 5, 0] });
  assert.deepEqual(r.data.recorrentes.at(-1).dias, [0, 1, 5, 6]);
});

test('projetos: status ideia/concluido, cor, nota na criação', () => {
  let d = OPS.adicionarProjeto(base(), { nome: 'Ideia X', status: 'ideia', nota: 'n', cor: 'roxo', progresso: { tipo: 'manual' } }).data;
  const p = d.projetos.at(-1);
  assert.deepEqual([p.status, p.nota, p.cor], ['ideia', 'n', 'roxo']);
  d = OPS.adicionarProjeto(d, { nome: 'Padrão', progresso: { tipo: 'manual' } }).data;
  assert.deepEqual([d.projetos.at(-1).status, d.projetos.at(-1).cor], ['ativo', 'verde']);
  assert.throws(() => OPS.adicionarProjeto(d, { nome: 'Z', status: 'xx', progresso: { tipo: 'manual' } }), OpError);
  assert.throws(() => OPS.adicionarProjeto(d, { nome: 'Z', cor: 'preto', progresso: { tipo: 'manual' } }), OpError);
  d = OPS.editarProjeto(d, { id: 'a', campos: { status: 'concluido', cor: 'ciano' } }).data;
  assert.deepEqual([d.projetos[0].status, d.projetos[0].cor], ['concluido', 'ciano']);
  assert.throws(() => OPS.editarProjeto(d, { id: 'a', campos: { cor: 'x' } }), OpError);
});

test('prazos: feito padrão false, marcarPrazo, editarPrazo', () => {
  let d = OPS.adicionarPrazo(base(), { projetoId: 'a', texto: 'Meta', data: '2026-12-31' }).data;
  const pr = d.projetos[0].prazos.at(-1);
  assert.equal(pr.feito, false);
  const m = OPS.marcarPrazo(d, { projetoId: 'a', prazoId: pr.id, feito: true });
  assert.equal(m.data.projetos[0].prazos.at(-1).feito, true);
  assert.match(m.resumo, /Meta/);
  assert.equal(d.projetos[0].prazos.at(-1).feito, false);
  assert.throws(() => OPS.marcarPrazo(d, { projetoId: 'a', prazoId: pr.id, feito: 'sim' }), OpError);
  assert.throws(() => OPS.marcarPrazo(d, { projetoId: 'a', prazoId: 'nada', feito: true }), OpError);
  d = OPS.editarPrazo(d, { projetoId: 'a', prazoId: pr.id, texto: 'Meta2', data: '2027-01-02' }).data;
  assert.deepEqual([d.projetos[0].prazos.at(-1).texto, d.projetos[0].prazos.at(-1).data], ['Meta2', '2027-01-02']);
  assert.throws(() => OPS.editarPrazo(d, { projetoId: 'a', prazoId: pr.id }), OpError);
  assert.throws(() => OPS.editarPrazo(d, { projetoId: 'a', prazoId: pr.id, data: '2026-02-31' }), OpError);
  assert.throws(() => OPS.editarPrazo(d, { projetoId: 'a', prazoId: pr.id, texto: ' ' }), OpError);
});

test('tarefas: prioridade, adiamentos, editarTarefa', () => {
  let d = OPS.adicionarTarefa(base(), { texto: 'Urgente', data: HOJE, prioridade: 'alta' }).data;
  const t = d.tarefas.at(-1);
  assert.deepEqual([t.prioridade, t.adiamentos], ['alta', 0]);
  d = OPS.adicionarTarefa(d, { texto: 'Comum', data: HOJE }).data;
  assert.deepEqual([d.tarefas.at(-1).prioridade, d.tarefas.at(-1).adiamentos], ['normal', 0]);
  assert.throws(() => OPS.adicionarTarefa(d, { texto: 'x', data: HOJE, prioridade: 'urgentissima' }), OpError);

  d = OPS.editarTarefa(d, { id: t.id, texto: 'Novo', data: '2026-12-02', projetoId: 'b', prioridade: 'normal' }).data;
  const e = d.tarefas.find((x) => x.id === t.id);
  assert.deepEqual([e.texto, e.data, e.projetoId, e.prioridade], ['Novo', '2026-12-02', 'b', 'normal']);
  d = OPS.editarTarefa(d, { id: t.id, projetoId: null }).data;
  assert.equal('projetoId' in d.tarefas.find((x) => x.id === t.id), false);
  assert.throws(() => OPS.editarTarefa(d, { id: t.id }), OpError);
  assert.throws(() => OPS.editarTarefa(d, { id: t.id, projetoId: 'nada' }), OpError);
  assert.throws(() => OPS.editarTarefa(d, { id: 'nada', texto: 'x' }), OpError);
  assert.throws(() => OPS.editarTarefa(d, { id: t.id, data: '2026-02-31' }), OpError);
  assert.throws(() => OPS.editarTarefa(d, { id: t.id, prioridade: 'zz' }), OpError);
});

test('adiarTarefa: muda data, incrementa, resumo com ordinal; aceita qualquer data válida', () => {
  let d = base();
  const r1 = OPS.adiarTarefa(d, { id: 't1', para: '2026-11-30' });
  assert.equal(r1.data.tarefas[0].data, '2026-11-30');
  assert.equal(r1.data.tarefas[0].adiamentos, 1);
  assert.equal(r1.resumo, 'adiou: Hoje → 2026-11-30 (1ª vez)');
  assert.equal(d.tarefas[0].adiamentos, undefined);
  d = OPS.adiarTarefa(r1.data, { id: 't1', para: '2026-11-20' }).data; // passado também vale
  assert.equal(d.tarefas[0].adiamentos, 2);
  assert.throws(() => OPS.adiarTarefa(d, { id: 't1', para: '2026-02-31' }), OpError);
  assert.throws(() => OPS.adiarTarefa(d, { id: 'nada', para: HOJE }), OpError);
});

test('ids opcionais para desfazer; duplicado rejeitado', () => {
  let d = base();
  d = OPS.adicionarTarefa(d, { id: 'tx', texto: 'a', data: HOJE, feita: true, adiamentos: 2 }).data;
  const t = d.tarefas.at(-1);
  assert.deepEqual([t.id, t.feita, t.adiamentos], ['tx', true, 2]);
  assert.throws(() => OPS.adicionarTarefa(d, { id: 'tx', texto: 'b', data: HOJE }), OpError);
  d = OPS.adicionarEtapa(d, { id: 'ex', projetoId: 'a', texto: 'e', feita: true }).data;
  assert.equal(d.projetos[0].etapas.at(-1).id, 'ex');
  assert.equal(d.projetos[0].etapas.at(-1).feita, true);
  assert.throws(() => OPS.adicionarEtapa(d, { id: 'e1', projetoId: 'a', texto: 'e' }), OpError);
  d = OPS.adicionarPrazo(d, { id: 'px', projetoId: 'a', texto: 'p', data: HOJE, feito: true }).data;
  assert.deepEqual([d.projetos[0].prazos.at(-1).id, d.projetos[0].prazos.at(-1).feito], ['px', true]);
  assert.throws(() => OPS.adicionarPrazo(d, { id: 'px', projetoId: 'a', texto: 'p', data: HOJE }), OpError);
  d = OPS.adicionarRecorrente(d, { id: 'rx', texto: 'r', dias: [1], desde: '2026-01-05' }).data;
  assert.deepEqual([d.recorrentes.at(-1).id, d.recorrentes.at(-1).desde], ['rx', '2026-01-05']);
  assert.throws(() => OPS.adicionarRecorrente(d, { id: 'rx', texto: 'r', dias: [1] }), OpError);
  assert.throws(() => OPS.adicionarTarefa(d, { id: '', texto: 'b', data: HOJE }), OpError);
});

test('desfazer: cada op tem inversa com argumentos existentes', () => {
  const d0 = base();
  const t = d0.tarefas[0];
  const rem = OPS.removerTarefa(d0, { id: t.id }).data;
  const volta = OPS.adicionarTarefa(rem, { id: t.id, texto: t.texto, data: t.data, projetoId: t.projetoId, feita: t.feita }).data;
  assert.deepEqual(volta.tarefas.find((x) => x.id === t.id), { ...t, prioridade: 'normal', adiamentos: 0 });
  const adiada = OPS.adiarTarefa(d0, { id: 't1', para: '2026-12-10' }).data;
  const desf = OPS.editarTarefa(adiada, { id: 't1', data: '2026-11-29', adiamentos: 0 }).data;
  assert.equal(desf.tarefas[0].data, '2026-11-29');
  assert.equal(desf.tarefas[0].adiamentos, 0);
  assert.throws(() => OPS.editarTarefa(d0, { id: 't1', adiamentos: -1 }), OpError);
});

test('visaoWallpaper: ideia/concluido nunca aparecem; prazo feito some', () => {
  const d = base();
  d.projetos.push(
    { id: 'i', nome: 'Ideia', status: 'ideia', mostrarNoWallpaper: true, progresso: { tipo: 'manual', manual: 1 }, etapas: [],
      prazos: [{ id: 'pi', texto: 'Prazo ideia', data: '2026-11-30' }] },
    { id: 'k', nome: 'Pronto', status: 'concluido', mostrarNoWallpaper: true, progresso: { tipo: 'manual', manual: 100 },
      etapas: [{ id: 'ek', texto: 'Etapa pronta', feita: false, prazo: '2026-11-30' }],
      prazos: [{ id: 'pk', texto: 'Prazo concluído', data: '2026-11-30' }] },
  );
  d.projetos[0].prazos[0].feito = true;
  const v = visaoWallpaper(d, HOJE);
  assert.deepEqual(v.projetos.map((p) => p.nome), ['Alfa', 'Beta']);
  const textos = v.prazos.map((p) => p.texto);
  assert.ok(!textos.includes('Prazo ideia'));
  assert.ok(!textos.includes('Prazo concluído'));
  assert.ok(!textos.includes('Etapa pronta'));
  assert.ok(!textos.includes('API no ar'));
});

function baseInicio() {
  const d = base();
  d.projetos.push({ id: 'i', nome: 'Ideia', status: 'ideia', cor: 'rosa', progresso: { tipo: 'manual' }, etapas: [],
    prazos: [{ id: 'pi', texto: 'da ideia', data: '2026-11-30' }] });
  for (let n = 1; n <= 6; n++) d.projetos[0].prazos.push({ id: 'q' + n, texto: 'M' + n, data: `2027-01-0${n}` });
  d.projetos[0].prazos[0].feito = true;
  return d;
}

test('resumoInicio: tarefasHoje, projetosAtivos, proximasMetas', () => {
  const r = resumoInicio(baseInicio(), HOJE);
  assert.deepEqual(r.tarefasHoje, { feitas: 1, total: 2 }); // t1 pendente + r1 feita (r2 só segunda, r3 futura)
  assert.equal(r.projetosAtivos, 3); // a, c, f (b aguardando, d arquivado, i ideia)
  assert.equal(r.proximasMetas.length, 5);
  assert.deepEqual(r.proximasMetas.map((m) => m.texto), ['Prazo oculto', 'M1', 'M2', 'M3', 'M4']);
  assert.deepEqual(Object.keys(r.proximasMetas[0]).sort(), ['data', 'dias', 'id', 'projetoId', 'projetoNome', 'texto'].sort());
  assert.equal(r.proximasMetas[0].dias, 2);
});

test('resumoInicio: adiadasMuito só adiamentos >= 3 e não feitas', () => {
  let d = base();
  for (let i = 0; i < 3; i++) {
    assert.equal(resumoInicio(d, HOJE).adiadasMuito.length, 0, `antes da ${i + 1}ª`);
    d = OPS.adiarTarefa(d, { id: 't1', para: '2026-12-0' + (i + 1) }).data;
  }
  const r = resumoInicio(d, HOJE);
  assert.equal(r.adiadasMuito.length, 1);
  assert.deepEqual([r.adiadasMuito[0].id, r.adiadasMuito[0].adiamentos], ['t1', 3]);
  d = OPS.marcarTarefa(d, { id: 't1', feita: true }).data;
  assert.equal(resumoInicio(d, HOJE).adiadasMuito.length, 0);
});

test('resumoInicio: sequenciaDias', () => {
  const mk = (tarefas, rf = {}) => ({ ...base(), tarefas, recorrentesFeitas: rf });
  const f = (data) => ({ id: 'f' + data, texto: 'x', data, feita: true });
  assert.equal(resumoInicio(mk([]), HOJE).sequenciaDias, 0);
  assert.equal(resumoInicio(mk([f('2026-11-29'), f('2026-11-28')], { '2026-11-27': ['r1'] }), HOJE).sequenciaDias, 3);
  assert.equal(resumoInicio(mk([f('2026-11-28'), f('2026-11-27')]), HOJE).sequenciaDias, 2);
  assert.equal(resumoInicio(mk([f('2026-11-29'), f('2026-11-27')]), HOJE).sequenciaDias, 1);
  assert.equal(resumoInicio(mk([{ id: 'n', texto: 'x', data: '2026-11-28', feita: false }, f('2026-11-30')]), HOJE).sequenciaDias, 0);
  assert.equal(resumoInicio(mk([], { '2026-11-29': [] }), HOJE).sequenciaDias, 0);
});

test('projeto sem status conta como ativo (wallpaper e resumo)', () => {
  const d = base();
  delete d.projetos[0].status;
  assert.ok(visaoWallpaper(d, HOJE).projetos.some((p) => p.nome === 'Alfa'));
  assert.equal(resumoInicio(d, HOJE).projetosAtivos, 3);
});

test('normalizarAparencia: preserva chaves extras desconhecidas', () => {
  const r = normalizarAparencia({ fotos: ['fundo-aaaaaaaa.jpg'], foto: 'fundo-aaaaaaaa.jpg', extra: { x: 1 }, troca: 'xx' });
  assert.deepEqual(r.extra, { x: 1 });
  assert.equal(r.troca, 'desligada');
  assert.deepEqual(r.fotos, ['fundo-aaaaaaaa.jpg']);
});

// ---------- Task 2: datas de conclusão, fecheiPorHoje, sistema, blocos ----------

test('marcar tarefa/etapa/prazo grava a data de conclusão e apaga ao desmarcar', () => {
  const d = base();
  const t = OPS.marcarTarefa(d, { id: 't1', feita: true, hoje: '2026-11-29' }).data;
  assert.equal(t.tarefas[0].feitaEm, '2026-11-29');
  assert.equal('feitaEm' in OPS.marcarTarefa(t, { id: 't1', feita: false }).data.tarefas[0], false);
  const e = OPS.marcarEtapa(d, { projetoId: 'a', etapaId: 'e1', feita: true, hoje: '2026-11-28' }).data;
  assert.equal(e.projetos[0].etapas[0].feitaEm, '2026-11-28');
  assert.equal('feitaEm' in OPS.marcarEtapa(e, { projetoId: 'a', etapaId: 'e1', feita: false }).data.projetos[0].etapas[0], false);
  const p = OPS.marcarPrazo(d, { projetoId: 'a', prazoId: 'p1', feito: true, hoje: '2026-11-27' }).data;
  assert.equal(p.projetos[0].prazos[0].feitoEm, '2026-11-27');
  assert.equal('feitoEm' in OPS.marcarPrazo(p, { projetoId: 'a', prazoId: 'p1', feito: false }).data.projetos[0].prazos[0], false);
});

test('marcar sem hoje usa a data local de hoje; hoje inválido é OpError', () => {
  const t = OPS.marcarTarefa(base(), { id: 't1', feita: true }).data;
  assert.match(t.tarefas[0].feitaEm, /^\d{4}-\d{2}-\d{2}$/);
  assert.throws(() => OPS.marcarTarefa(base(), { id: 't1', feita: true, hoje: '31/02' }), OpError);
});

function comContagem() {
  const d = base();
  d.projetos.push({ id: 'o', nome: 'Orion', status: 'ativo', mostrarNoWallpaper: true, nota: 'velha',
    progresso: { tipo: 'contagem', feitos: 4, total: 17, unidade: 'sprints' }, etapas: [], prazos: [] });
  return d;
}

test('fecheiPorHoje: contagem aplica feitos e nota numa operação só', () => {
  const r = OPS.fecheiPorHoje(comContagem(), { projetoId: 'o', resumo: 'S05 pronta', progresso: 5, nota: 'nova' });
  const p = r.data.projetos.find((x) => x.id === 'o');
  assert.equal(p.progresso.feitos, 5);
  assert.equal(p.progresso.total, 17);
  assert.equal(p.nota, 'nova');
  assert.equal(r.resumo, 'fechei: Orion: S05 pronta');
});

test('fecheiPorHoje: manual 0-100, só resumo, e erros', () => {
  const d = base();
  assert.equal(OPS.fecheiPorHoje(d, { projetoId: 'a', resumo: 'x', progresso: 70 }).data.projetos[0].progresso.manual, 70);
  const so = OPS.fecheiPorHoje(d, { projetoId: 'a', resumo: 'só isso' });
  assert.deepEqual(so.data.projetos[0], d.projetos[0]);
  assert.throws(() => OPS.fecheiPorHoje(d, { projetoId: 'a', resumo: 'x', progresso: 101 }), OpError);
  assert.throws(() => OPS.fecheiPorHoje(d, { projetoId: 'a', resumo: '  ' }), OpError);
  assert.throws(() => OPS.fecheiPorHoje(d, { projetoId: 'zz', resumo: 'x' }), OpError);
  assert.throws(() => OPS.fecheiPorHoje(comContagem(), { projetoId: 'o', resumo: 'x', progresso: -1 }), OpError);
  assert.throws(() => OPS.fecheiPorHoje(comContagem(), { projetoId: 'o', resumo: 'x', nota: 3 }), OpError);
});

test('fecheiPorHoje: projeto de etapas com progresso é OpError', () => {
  const d = base();
  d.projetos[0].progresso = { tipo: 'etapas' };
  assert.throws(() => OPS.fecheiPorHoje(d, { projetoId: 'a', resumo: 'x', progresso: 3 }), OpError);
});

test('editarProjeto: sistema válido, null remove, erros', () => {
  const sis = { descricao: 'painel do dia', fase: 'dev', urls: ['http://127.0.0.1:3000', 'https://exemplo.dev'], repo: 'dono/nome', noWallpaper: true };
  const d = OPS.editarProjeto(base(), { id: 'a', campos: { sistema: sis } }).data;
  assert.deepEqual(d.projetos[0].sistema, sis);
  const min = OPS.editarProjeto(base(), { id: 'a', campos: { sistema: { descricao: 'x', fase: 'ideia', noWallpaper: false } } }).data;
  assert.deepEqual(min.projetos[0].sistema, { descricao: 'x', fase: 'ideia', noWallpaper: false });
  assert.equal('sistema' in OPS.editarProjeto(d, { id: 'a', campos: { sistema: null } }).data.projetos[0], false);
  const ruim = (s) => assert.throws(() => OPS.editarProjeto(base(), { id: 'a', campos: { sistema: s } }), OpError);
  ruim({ descricao: 'x', fase: 'lancado', noWallpaper: true });
  ruim({ descricao: 'x', fase: 'dev', urls: ['ftp://x.com'], noWallpaper: true });
  ruim({ descricao: 'x', fase: 'dev', urls: ['http://a.com', 'http://b.com', 'http://c.com', 'http://d.com'], noWallpaper: true });
  ruim({ descricao: 'x'.repeat(61), fase: 'dev', noWallpaper: true });
  ruim({ descricao: 'x', fase: 'dev', repo: 'sem-barra', noWallpaper: true });
  ruim({ descricao: 'x', fase: 'dev', noWallpaper: 'sim' });
  ruim({ descricao: '', fase: 'dev', noWallpaper: true });
});

test('blocos: padrão todos ligados, faltantes viram true, definirAparencia mescla', () => {
  const todos = { relogio: true, constancia: true, sistemas: true, projetos: true, prazos: true, midia: true };
  assert.deepEqual(normalizarAparencia({}).blocos, todos);
  assert.deepEqual(normalizarAparencia({ blocos: { projetos: false } }).blocos, { ...todos, projetos: false });
  const d = OPS.definirAparencia(base(), { blocos: { projetos: false } }).data;
  assert.deepEqual(d.aparencia.blocos, { ...todos, projetos: false });
  const d2 = OPS.definirAparencia(d, { blocos: { relogio: false } }).data;
  assert.deepEqual(d2.aparencia.blocos, { ...todos, projetos: false, relogio: false });
  assert.throws(() => OPS.definirAparencia(base(), { blocos: { projetos: 'nao' } }), OpError);
  assert.throws(() => OPS.definirAparencia(base(), { blocos: { outro: true } }), OpError);
  assert.throws(() => OPS.definirAparencia(base(), { blocos: [] }), OpError);
});

function comSistemas() {
  const d = base();
  const mk = (id, nome, fase, extra = {}, status = 'ativo', progresso = { tipo: 'manual', manual: 1 }) => ({
    id, nome, status, mostrarNoWallpaper: false, progresso, etapas: [], prazos: [],
    sistema: { descricao: 'desc ' + nome, fase, noWallpaper: true, ...extra },
  });
  d.projetos.push(
    mk('s1', 'Zeta', 'dev', {}, 'ativo', { tipo: 'contagem', feitos: 4, total: 17 }),
    mk('s2', 'Alfa2', 'producao', { urls: ['https://a.com'] }),
    mk('s3', 'Beta2', 'beta', { repo: 'dono/b' }, 'aguardando'),
    mk('s4', 'Ideia', 'ideia'),
    mk('s5', 'Velho', 'producao', {}, 'arquivado'),
    mk('s6', 'Gama', 'dev'),
  );
  d.projetos.push({ ...mk('s7', 'Fora', 'producao'), sistema: { descricao: 'x', fase: 'producao', noWallpaper: false } });
  return d;
}

test('visaoWallpaper: sistemas ordenados por fase e nome, máx 4 + extras, sprint, arquivado fora', () => {
  const v = visaoWallpaper(comSistemas(), HOJE);
  assert.deepEqual(v.sistemas.map((s) => s.nome), ['Alfa2', 'Beta2', 'Gama', 'Zeta']);
  assert.equal(v.sistemasExtras, 1);
  const zeta = v.sistemas.find((s) => s.nome === 'Zeta');
  assert.deepEqual(zeta, { projetoId: 's1', nome: 'Zeta', descricao: 'desc Zeta', fase: 'dev', sprint: 'S05', temUrl: false });
  assert.deepEqual(v.sistemas[0], { projetoId: 's2', nome: 'Alfa2', descricao: 'desc Alfa2', fase: 'producao', temUrl: true });
  assert.equal(v.sistemas[1].repo, 'dono/b');
  assert.equal(v.sistemas[1].sprint, undefined);
  assert.equal(v.sistemas.some((s) => s.nome === 'Velho'), false);
  assert.deepEqual(v.blocos, { relogio: true, constancia: true, sistemas: true, projetos: true, prazos: true, midia: true });
});

test('visaoWallpaper: sem sistemas lista vazia e extras 0; aguardando incluído', () => {
  const v = visaoWallpaper(base(), HOJE);
  assert.deepEqual(v.sistemas, []);
  assert.equal(v.sistemasExtras, 0);
  const d = comSistemas();
  d.projetos = d.projetos.filter((p) => p.id === 's3');
  assert.equal(visaoWallpaper(d, HOJE).sistemas[0].nome, 'Beta2');
});

// ---------- Task 2 (revisão): URLs, repo, minors ----------

test('sistema.urls: trim, duplicadas, credenciais, javascript:, tamanho', () => {
  const com = (urls) => OPS.editarProjeto(base(), { id: 'a', campos: { sistema: { descricao: 'x', fase: 'dev', urls, noWallpaper: true } } });
  assert.deepEqual(com(['  https://exemplo.dev/a  ']).data.projetos[0].sistema.urls, ['https://exemplo.dev/a']);
  assert.throws(() => com(['javascript:alert(1)']), OpError);
  assert.throws(() => com(['http://u:p@exemplo.dev']), OpError);
  assert.throws(() => com(['http://u@exemplo.dev']), OpError);
  assert.throws(() => com(['https://exemplo.dev', ' https://exemplo.dev ']), OpError);
  assert.throws(() => com(['https://exemplo.dev/' + 'a'.repeat(2000)]), OpError);
  assert.throws(() => com(['']), OpError);
});

test('sistema.repo: rejeita segmentos de pontos e começando com ponto', () => {
  const com = (repo) => OPS.editarProjeto(base(), { id: 'a', campos: { sistema: { descricao: 'x', fase: 'dev', repo, noWallpaper: true } } });
  for (const r of ['../..', './.', 'a/..', '../a', '.a/b', 'a/.b', 'a/b/c', 'a b/c', 'a/']) assert.throws(() => com(r), OpError, r);
  assert.equal(com('dono/meu-repo.js').data.projetos[0].sistema.repo, 'dono/meu-repo.js');
});

test('sistema: desfazer (definir -> null -> restaurar) volta ao original', () => {
  const sis = { descricao: 'x', fase: 'beta', urls: ['https://a.dev'], repo: 'o/r', noWallpaper: true };
  const d1 = OPS.editarProjeto(base(), { id: 'a', campos: { sistema: sis } }).data;
  const d2 = OPS.editarProjeto(d1, { id: 'a', campos: { sistema: null } }).data;
  const d3 = OPS.editarProjeto(d2, { id: 'a', campos: { sistema: d1.projetos[0].sistema } }).data;
  assert.deepEqual(d3, d1);
});

test('visaoWallpaper: sem sprint quando feitos >= total; fase inválida vai por último', () => {
  const d = comSistemas();
  d.projetos.find((p) => p.id === 's1').progresso = { tipo: 'contagem', feitos: 17, total: 17 };
  d.projetos.find((p) => p.id === 's6').sistema.fase = 'xyz';
  d.projetos = d.projetos.filter((p) => ['s1', 's2', 's6'].includes(p.id));
  const v = visaoWallpaper(d, HOJE);
  assert.equal(v.sistemas.find((s) => s.nome === 'Zeta').sprint, undefined);
  assert.deepEqual(v.sistemas.map((s) => s.nome), ['Alfa2', 'Zeta', 'Gama']);
});

test('fecheiPorHoje: projeto sem progresso dá erro claro; falha parcial não altera dados', () => {
  const d = base();
  delete d.projetos[0].progresso;
  assert.throws(() => OPS.fecheiPorHoje(d, { projetoId: 'a', resumo: 'x', progresso: 3 }), /tipo de progresso/);
  const c = comContagem();
  const antes = structuredClone(c);
  assert.throws(() => OPS.fecheiPorHoje(c, { projetoId: 'o', resumo: 'x', progresso: -2, nota: 'n' }), OpError);
  assert.deepEqual(c, antes);
});

test('remarcar item já concluído mantém a data; hoje explícito sobrescreve (desfazer)', () => {
  const a = OPS.marcarTarefa(base(), { id: 't1', feita: true, hoje: '2026-11-20' }).data;
  assert.equal(OPS.marcarTarefa(a, { id: 't1', feita: true }).data.tarefas[0].feitaEm, '2026-11-20');
  assert.equal(OPS.marcarTarefa(a, { id: 't1', feita: true, hoje: '2026-11-25' }).data.tarefas[0].feitaEm, '2026-11-25');
  const e = OPS.marcarEtapa(base(), { projetoId: 'a', etapaId: 'e1', feita: true, hoje: '2026-11-20' }).data;
  assert.equal(OPS.marcarEtapa(e, { projetoId: 'a', etapaId: 'e1', feita: true }).data.projetos[0].etapas[0].feitaEm, '2026-11-20');
  const p = OPS.marcarPrazo(base(), { projetoId: 'a', prazoId: 'p1', feito: true, hoje: '2026-11-20' }).data;
  assert.equal(OPS.marcarPrazo(p, { projetoId: 'a', prazoId: 'p1', feito: true }).data.projetos[0].prazos[0].feitoEm, '2026-11-20');
  const un = OPS.marcarTarefa(a, { id: 't1', feita: false }).data;
  assert.equal(OPS.marcarTarefa(un, { id: 't1', feita: true, hoje: '2026-11-20' }).data.tarefas[0].feitaEm, '2026-11-20');
});

// ---------- Task 12: layout editável do wallpaper ----------

test('layout: padrão reproduz o desenho atual e preenche o que falta', () => {
  assert.deepEqual(LAYOUT_PADRAO, {
    relogio: { x: 50, y: 40, escala: 1, alinhar: 'centro' },
    constancia: { x: 50, y: 62, escala: 1, alinhar: 'centro' },
    sistemas: { x: 50, y: 74, escala: 1, alinhar: 'centro' },
    projetos: { x: 96.8, y: 6, escala: 1, alinhar: 'direita' },
    prazos: { x: 96.8, y: 88, escala: 1, alinhar: 'direita' },
    midia: { x: 50, y: 3, escala: 1, alinhar: 'centro' },
  });
  assert.deepEqual(normalizarAparencia({}).layout, LAYOUT_PADRAO);
  const l = normalizarAparencia({ layout: { relogio: { x: 10 }, prazos: { y: 'lixo', escala: 9, alinhar: 'x' }, outro: { x: 1 } } }).layout;
  assert.deepEqual(l.relogio, { x: 10, y: 40, escala: 1, alinhar: 'centro' });
  assert.deepEqual(l.prazos, LAYOUT_PADRAO.prazos);
  assert.equal(l.outro, undefined);
  l.relogio.x = 99; // cópia: não contamina o padrão
  assert.equal(LAYOUT_PADRAO.relogio.x, 50);
});

test('definirAparencia layout: mescla parcial por bloco, valida e redefine com null', () => {
  let d = OPS.definirAparencia(base(), { layout: { relogio: { x: 4, y: 8, alinhar: 'esquerda' } } }).data;
  assert.deepEqual(d.aparencia.layout.relogio, { x: 4, y: 8, escala: 1, alinhar: 'esquerda' });
  d = OPS.definirAparencia(d, { layout: { relogio: { escala: 1.6 }, midia: { x: 20 } } }).data;
  assert.deepEqual(d.aparencia.layout.relogio, { x: 4, y: 8, escala: 1.6, alinhar: 'esquerda' });
  assert.equal(d.aparencia.layout.midia.x, 20);
  assert.deepEqual(d.aparencia.layout.prazos, LAYOUT_PADRAO.prazos);
  assert.deepEqual(visaoWallpaper(d, HOJE).aparencia.layout, d.aparencia.layout);
  assert.deepEqual(visaoWallpaper(d, HOJE).layout, d.aparencia.layout);
  assert.deepEqual(OPS.definirAparencia(d, { layout: { relogio: { x: 0, y: 100, escala: 0.5 } } }).data.aparencia.layout.relogio, { x: 0, y: 100, escala: 0.5, alinhar: 'esquerda' });
  assert.deepEqual(OPS.definirAparencia(d, { layout: null }).data.aparencia.layout, LAYOUT_PADRAO);
  const ruim = (layout) => assert.throws(() => OPS.definirAparencia(base(), { layout }), OpError);
  ruim([]); ruim('x'); ruim({ outro: { x: 1 } }); ruim({ relogio: null }); ruim({ relogio: [] });
  ruim({ relogio: { z: 1 } }); ruim({ relogio: { x: -1 } }); ruim({ relogio: { x: 101 } }); ruim({ relogio: { y: '5' } });
  ruim({ relogio: { x: NaN } }); ruim({ relogio: { escala: 0.4 } }); ruim({ relogio: { escala: 1.7 } });
  ruim({ relogio: { alinhar: 'meio' } });
  const antes = JSON.stringify(d);
  assert.throws(() => OPS.definirAparencia(d, { layout: { relogio: { x: 5 }, midia: { x: 500 } } }), OpError);
  assert.equal(JSON.stringify(d), antes);
});

test('visaoWallpaper: layout padrão e midia nos blocos', () => {
  const v = visaoWallpaper(base(), HOJE);
  assert.deepEqual(v.layout, LAYOUT_PADRAO);
  assert.equal(v.blocos.midia, true);
});

test('definirAparencia layout: nomes herdados, __proto__ e Infinity viram OpError; desfazer restaura', () => {
  const ruim = (layout) => assert.throws(() => OPS.definirAparencia(base(), { layout }), OpError);
  for (const c of ['constructor', 'toString', 'valueOf', 'hasOwnProperty']) ruim({ relogio: { [c]: 1 } });
  ruim(JSON.parse('{"relogio":{"__proto__":1}}'));
  ruim(JSON.parse('{"__proto__":{"x":1}}'));
  for (const b of ['constructor', 'toString', 'hasOwnProperty']) ruim({ [b]: { x: 1 } });
  ruim({ relogio: { x: Infinity } }); ruim({ relogio: { y: -Infinity } }); ruim({ relogio: { escala: Infinity } });
  const antes = OPS.definirAparencia(base(), { layout: { projetos: { x: 10, escala: 1.2, alinhar: 'esquerda' } } }).data;
  const depois = OPS.definirAparencia(antes, { layout: { projetos: { x: 90 }, relogio: { y: 5 } } }).data;
  assert.notDeepEqual(depois.aparencia.layout, antes.aparencia.layout);
  const desfeito = OPS.definirAparencia(depois, { layout: antes.aparencia.layout }).data;
  assert.deepEqual(desfeito.aparencia.layout, antes.aparencia.layout);
});
