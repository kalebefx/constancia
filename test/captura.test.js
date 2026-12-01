import { test } from 'node:test';
import assert from 'node:assert/strict';
import { interpretarCaptura } from '../src/captura.js';
import { OPS } from '../src/ops.js';

const HOJE = '2026-12-01'; // terça-feira
const proj = (id, nome) => ({
  id, nome, nota: '', status: 'ativo', cor: 'verde', mostrarNoWallpaper: true,
  progresso: { tipo: 'manual', manual: 0 }, etapas: [], prazos: [],
});
const PROJETOS = [proj('orion', 'Orion'), proj('revisao-java', 'Revisão de Java'), proj('loja', 'Loja Online')];
const AMBIGUOS = [proj('revisao-java', 'Revisão de Java'), proj('curso-java', 'Curso de Java'), proj('orion', 'Orion')];
const ctx = { projetos: PROJETOS, hoje: HOJE };
const fixture = () => ({ projetos: structuredClone(PROJETOS), tarefas: [], recorrentes: [] });

// [entrada, tipo, op, args esperados (subconjunto exato de campos)]
const OK = [
  ['revisar TreeMap amanhã #java !', 'tarefa', 'adicionarTarefa',
    { texto: 'revisar TreeMap', data: '2026-12-02', projetoId: 'revisao-java', prioridade: 'alta' }],
  ['comprar pão', 'tarefa', 'adicionarTarefa', { texto: 'comprar pão', data: HOJE }],
  ['  comprar   pão  ', 'tarefa', 'adicionarTarefa', { texto: 'comprar pão', data: HOJE }],
  ['comprar pão hoje', 'tarefa', 'adicionarTarefa', { texto: 'comprar pão', data: HOJE }],
  ['comprar pão AMANHÃ', 'tarefa', 'adicionarTarefa', { texto: 'comprar pão', data: '2026-12-02' }],
  ['comprar pão amanha', 'tarefa', 'adicionarTarefa', { texto: 'comprar pão', data: '2026-12-02' }],
  ['comprar pão Depois de Amanhã', 'tarefa', 'adicionarTarefa', { texto: 'comprar pão', data: '2026-12-03' }],
  ['amanhã comprar pão', 'tarefa', 'adicionarTarefa', { texto: 'comprar pão', data: '2026-12-02' }],
  ['ligar pro banco em 3 dias', 'tarefa', 'adicionarTarefa', { texto: 'ligar pro banco', data: '2026-12-04' }],
  ['ligar pro banco em 1 dia', 'tarefa', 'adicionarTarefa', { texto: 'ligar pro banco', data: '2026-12-02' }],
  ['ligar pro banco em 0 dias', 'tarefa', 'adicionarTarefa', { texto: 'ligar pro banco', data: HOJE }],
  ['ligar pro banco em 30 dias', 'tarefa', 'adicionarTarefa', { texto: 'ligar pro banco', data: '2026-12-31' }],
  ['ligar pro banco em 40 dias', 'tarefa', 'adicionarTarefa', { texto: 'ligar pro banco', data: '2027-01-10' }],
  ['reunião seg', 'tarefa', 'adicionarTarefa', { texto: 'reunião', data: '2026-12-07' }],
  ['reunião segunda', 'tarefa', 'adicionarTarefa', { texto: 'reunião', data: '2026-12-07' }],
  ['reunião segunda-feira', 'tarefa', 'adicionarTarefa', { texto: 'reunião', data: '2026-12-07' }],
  ['reunião ter', 'tarefa', 'adicionarTarefa', { texto: 'reunião', data: '2026-12-08' }],
  ['reunião terça', 'tarefa', 'adicionarTarefa', { texto: 'reunião', data: '2026-12-08' }],
  ['reunião qua', 'tarefa', 'adicionarTarefa', { texto: 'reunião', data: '2026-12-02' }],
  ['reunião qui', 'tarefa', 'adicionarTarefa', { texto: 'reunião', data: '2026-12-03' }],
  ['reunião sex', 'tarefa', 'adicionarTarefa', { texto: 'reunião', data: '2026-12-04' }],
  ['reunião sáb', 'tarefa', 'adicionarTarefa', { texto: 'reunião', data: '2026-12-05' }],
  ['reunião sab', 'tarefa', 'adicionarTarefa', { texto: 'reunião', data: '2026-12-05' }],
  ['reunião sábado', 'tarefa', 'adicionarTarefa', { texto: 'reunião', data: '2026-12-05' }],
  ['reunião dom', 'tarefa', 'adicionarTarefa', { texto: 'reunião', data: '2026-12-06' }],
  ['reunião DOMINGO', 'tarefa', 'adicionarTarefa', { texto: 'reunião', data: '2026-12-06' }],
  ['pagar conta 15/12', 'tarefa', 'adicionarTarefa', { texto: 'pagar conta', data: '2026-12-15' }],
  ['pagar conta 1/12', 'tarefa', 'adicionarTarefa', { texto: 'pagar conta', data: HOJE }],
  ['pagar conta 30/11', 'tarefa', 'adicionarTarefa', { texto: 'pagar conta', data: '2027-11-30' }],
  ['pagar conta 29/02', 'tarefa', 'adicionarTarefa', { texto: 'pagar conta', data: '2028-02-29' }],
  ['pagar conta 05/01/2027', 'tarefa', 'adicionarTarefa', { texto: 'pagar conta', data: '2027-01-05' }],
  ['pagar conta 5/1/2025', 'tarefa', 'adicionarTarefa', { texto: 'pagar conta', data: '2025-01-05' }],
  ['estudar #REVISAO', 'tarefa', 'adicionarTarefa', { texto: 'estudar', data: HOJE, projetoId: 'revisao-java' }],
  ['estudar #revisão', 'tarefa', 'adicionarTarefa', { texto: 'estudar', data: HOJE, projetoId: 'revisao-java' }],
  ['estudar #rev', 'tarefa', 'adicionarTarefa', { texto: 'estudar', data: HOJE, projetoId: 'revisao-java' }],
  ['estudar #revisao-java', 'tarefa', 'adicionarTarefa', { texto: 'estudar', data: HOJE, projetoId: 'revisao-java' }],
  ['vender #online', 'tarefa', 'adicionarTarefa', { texto: 'vender', data: HOJE, projetoId: 'loja' }],
  ['#orion ajustar layout', 'tarefa', 'adicionarTarefa', { texto: 'ajustar layout', data: HOJE, projetoId: 'orion' }],
  ['ter reunião com Ana', 'tarefa', 'adicionarTarefa', { texto: 'ter reunião com Ana', data: HOJE }],
  ['ler Dom Casmurro', 'tarefa', 'adicionarTarefa', { texto: 'ler Dom Casmurro', data: HOJE }],
  ['pegar a segunda via', 'tarefa', 'adicionarTarefa', { texto: 'pegar a segunda via', data: HOJE }],
  ['quarta parte do livro', 'tarefa', 'adicionarTarefa', { texto: 'quarta parte do livro', data: HOJE }],
  ['reunião na ter', 'tarefa', 'adicionarTarefa', { texto: 'reunião', data: '2026-12-08' }],
  ['academia seg', 'tarefa', 'adicionarTarefa', { texto: 'academia', data: '2026-12-07' }],
  ['academia seg #orion !', 'tarefa', 'adicionarTarefa', { texto: 'academia', data: '2026-12-07', projetoId: 'orion', prioridade: 'alta' }],
  ['entregar até sexta', 'tarefa', 'adicionarTarefa', { texto: 'entregar', data: '2026-12-04' }],
  ['entregar próxima sexta, #orion', 'tarefa', 'adicionarTarefa', { texto: 'entregar', data: '2026-12-04', projetoId: 'orion' }],
  ['pagar dia 15/12', 'tarefa', 'adicionarTarefa', { texto: 'pagar', data: '2026-12-15' }],
  ['comer 1/2 pizza hoje', 'tarefa', 'adicionarTarefa', { texto: 'comer 1/2 pizza', data: HOJE }],
  ['abrir 24/7 amanhã', 'tarefa', 'adicionarTarefa', { texto: 'abrir 24/7', data: '2026-12-02' }],
  ['estudar C#', 'tarefa', 'adicionarTarefa', { texto: 'estudar C#', data: HOJE }],
  ['urgente!!', 'tarefa', 'adicionarTarefa', { texto: 'urgente!!', data: HOJE }],
  ['revisar o que fiz hoje', 'tarefa', 'adicionarTarefa', { texto: 'revisar o que fiz', data: HOJE }],
  ['estudar #orion,', 'tarefa', 'adicionarTarefa', { texto: 'estudar', data: HOJE, projetoId: 'orion' }],
  ['estudar (#orion)', 'tarefa', 'adicionarTarefa', { texto: 'estudar', data: HOJE, projetoId: 'orion' }],
  ['! urgente', 'tarefa', 'adicionarTarefa', { texto: 'urgente', data: HOJE, prioridade: 'alta' }],
  ['Fazer ISSO! agora', 'tarefa', 'adicionarTarefa', { texto: 'Fazer ISSO! agora', data: HOJE }],
  ['prazo: API no ar 27/12 #orion', 'prazo', 'adicionarPrazo', { projetoId: 'orion', texto: 'API no ar', data: '2026-12-27' }],
  ['PRAZO: entrega sex #orion', 'prazo', 'adicionarPrazo', { projetoId: 'orion', texto: 'entrega', data: '2026-12-04' }],
  ['Prazo : entrega amanhã #orion !', 'prazo', 'adicionarPrazo', { projetoId: 'orion', texto: 'entrega !', data: '2026-12-02' }],
  ['etapa: deploy 20/12 #orion', 'etapa', 'adicionarEtapa', { projetoId: 'orion', texto: 'deploy', prazo: '2026-12-20' }],
  ['etapa: testes #orion', 'etapa', 'adicionarEtapa', { projetoId: 'orion', texto: 'testes' }],
  ['ideia: app de treino', 'ideia', 'adicionarProjeto', { nome: 'app de treino', status: 'ideia', progresso: { tipo: 'manual', manual: 0 } }],
  ['rotina: candidatura todo dia', 'rotina', 'adicionarRecorrente', { texto: 'candidatura', dias: [0, 1, 2, 3, 4, 5, 6], desde: HOJE }],
  ['rotina: academia seg qua sex', 'rotina', 'adicionarRecorrente', { texto: 'academia', dias: [1, 3, 5], desde: HOJE }],
  ['rotina: academia sex seg, qua', 'rotina', 'adicionarRecorrente', { texto: 'academia', dias: [1, 3, 5], desde: HOJE }],
  ['rotina: academia seg e qua', 'rotina', 'adicionarRecorrente', { texto: 'academia', dias: [1, 3], desde: HOJE }],
  ['rotina: estudar dias úteis #java', 'rotina', 'adicionarRecorrente', { texto: 'estudar', dias: [1, 2, 3, 4, 5], desde: HOJE, projetoId: 'revisao-java' }],
  ['rotina: estudar DIAS UTEIS', 'rotina', 'adicionarRecorrente', { texto: 'estudar', dias: [1, 2, 3, 4, 5], desde: HOJE }],
  ['rotina: ler todos os dias', 'rotina', 'adicionarRecorrente', { texto: 'ler', dias: [0, 1, 2, 3, 4, 5, 6], desde: HOJE }],
  ['rotina: feira sábado domingo', 'rotina', 'adicionarRecorrente', { texto: 'feira', dias: [0, 6], desde: HOJE }],
  ['nota: #orion API pronta', 'nota', 'editarProjeto', { id: 'orion', campos: { nota: 'API pronta' } }],
  ['nota: API pronta #orion', 'nota', 'editarProjeto', { id: 'orion', campos: { nota: 'API pronta' } }],
  ['NOTA: entrega amanhã ! #orion', 'nota', 'editarProjeto', { id: 'orion', campos: { nota: 'entrega amanhã !' } }],
];

for (const [entrada, tipo, op, args] of OK) {
  test(`captura ok: ${JSON.stringify(entrada)}`, () => {
    const r = interpretarCaptura(entrada, ctx);
    assert.equal(r.ok, true, r.motivo);
    assert.equal(r.tipo, tipo);
    assert.equal(r.op, op);
    assert.deepEqual(r.args, args);
    assert.ok(Array.isArray(r.chips) && r.chips.length > 0);
    assert.ok(r.chips.every((c) => typeof c.rotulo === 'string' && typeof c.valor === 'string'));
  });
}

test('ideia: # vira erro em vez de entrar no nome', () => {
  const r = interpretarCaptura('ideia: jogo de #cartas', ctx);
  assert.equal(r.ok, false);
  assert.equal(r.tipo, 'ideia');
});

test('"seg" resolve para a próxima segunda (2026-12-07), nunca hoje', () => {
  const r = interpretarCaptura('seg', ctx);
  assert.equal(r.ok, false); // só data, sem texto
  const r2 = interpretarCaptura('x seg', ctx);
  assert.equal(r2.args.data, '2026-12-07');
  assert.equal(interpretarCaptura('x ter', ctx).args.data, '2026-12-08');
});

// [entrada, trecho esperado do motivo, tipo]
const FALHAS = [
  ['prazo: algo #orion', 'falta a data', 'prazo'],
  ['prazo: algo 20/12', 'falta o projeto', 'prazo'],
  ['prazo: algo', 'falta a data e o projeto', 'prazo'],
  ['prazo: 20/12 #orion', 'falta o texto', 'prazo'],
  ['prazo:', 'falta', 'prazo'],
  ['etapa: algo', 'falta o projeto', 'etapa'],
  ['etapa: #orion', 'falta o texto', 'etapa'],
  ['ideia:', 'falta o nome', 'ideia'],
  ['rotina: academia', 'falta os dias', 'rotina'],
  ['rotina: todo dia', 'falta o texto', 'rotina'],
  ['nota: API pronta', 'falta o projeto', 'nota'],
  ['nota: #orion', 'falta o texto', 'nota'],
  ['', 'digite algo', 'tarefa'],
  ['   ', 'digite algo', 'tarefa'],
  ['#', 'nome do projeto', 'tarefa'],
  ['!', 'falta o texto', 'tarefa'],
  ['! !', 'falta o texto', 'tarefa'],
  ['amanhã', 'falta o texto', 'tarefa'],
  ['#orion', 'falta o texto', 'tarefa'],
  ['fazer algo #naoexiste', 'projeto não encontrado: #naoexiste', 'tarefa'],
  ['prazo: x 20/12 #naoexiste', 'projeto não encontrado: #naoexiste', 'prazo'],
  ['prazo: etapa: algo #orion', 'um prefixo', 'prazo'],
  ['nota: ideia: algo #orion', 'um prefixo', 'nota'],
  ['fazer 31/02', 'data inválida', 'tarefa'],
  ['fazer 31/04', 'data inválida', 'tarefa'],
  ['fazer 32/01', 'data inválida', 'tarefa'],
  ['fazer 10/13', 'data inválida', 'tarefa'],
  ['fazer 0/5', 'data inválida', 'tarefa'],
  ['fazer 29/02/2027', 'data inválida', 'tarefa'],
  ['prazo: x 31/02 #orion', 'data inválida', 'prazo'],
  ['fazer amanhã sex', 'mais de uma data', 'tarefa'],
  ['fazer #orion #java', 'um #projeto', 'tarefa'],
  ['fazer em 99999 dias', 'data inválida', 'tarefa'],
];

for (const [entrada, trecho, tipo] of FALHAS) {
  test(`captura falha: ${JSON.stringify(entrada)}`, () => {
    const r = interpretarCaptura(entrada, ctx);
    assert.equal(r.ok, false);
    assert.equal(r.tipo, tipo);
    assert.ok(r.motivo.includes(trecho), `motivo: ${r.motivo}`);
    assert.equal(r.op, undefined);
    assert.ok(Array.isArray(r.chips));
  });
}

test('projeto ambíguo lista os nomes', () => {
  const r = interpretarCaptura('estudar #java', { projetos: AMBIGUOS, hoje: HOJE });
  assert.equal(r.ok, false);
  assert.match(r.motivo, /Revisão de Java/);
  assert.match(r.motivo, /Curso de Java/);
  assert.doesNotMatch(r.motivo, /Orion/);
});

test('id exato vence ambiguidade de palavras do nome', () => {
  const lista = [proj('java', 'Java'), proj('revisao-java', 'Revisão de Java')];
  const r = interpretarCaptura('estudar #java', { projetos: lista, hoje: HOJE });
  assert.equal(r.ok, true);
  assert.equal(r.args.projetoId, 'java');
});

test('prefixo só vale no começo', () => {
  const r = interpretarCaptura('lembrar prazo: x', ctx);
  assert.equal(r.tipo, 'tarefa');
  assert.equal(r.args.texto, 'lembrar prazo: x');
});

test('prefixo desconhecido vira tarefa', () => {
  const r = interpretarCaptura('foo: bar', ctx);
  assert.equal(r.tipo, 'tarefa');
  assert.equal(r.args.texto, 'foo: bar');
});

test('entradas absurdas nunca lançam', () => {
  const lixos = [undefined, null, 42, {}, [], 'x'.repeat(10000), '\u0000\n\t', '#'.repeat(50), '💥 #💥 !'];
  for (const l of lixos) {
    const r = interpretarCaptura(l, ctx);
    assert.equal(typeof r.ok, 'boolean');
    if (!r.ok) assert.equal(typeof r.motivo, 'string');
  }
  for (const c of [undefined, null, {}, { hoje: 'ontem' }, { projetos: 'x', hoje: HOJE }, { projetos: [null], hoje: HOJE }]) {
    const r = interpretarCaptura('fazer #x', c);
    assert.equal(typeof r.ok, 'boolean');
  }
});

test('ctx sem projetos funciona para tarefa simples', () => {
  const r = interpretarCaptura('fazer algo', { hoje: HOJE });
  assert.equal(r.ok, true);
});

test('virada de ano: sem ano usa a próxima ocorrência', () => {
  const r = interpretarCaptura('x 05/01', { projetos: [], hoje: '2026-12-30' });
  assert.equal(r.args.data, '2027-01-05');
});

test('todo resultado ok é aceito por OPS como está', () => {
  for (const [entrada] of OK) {
    const r = interpretarCaptura(entrada, ctx);
    const antes = fixture();
    const { data } = OPS[r.op](antes, r.args);
    assert.ok(data, entrada);
  }
  // efeito concreto de cada tipo
  const t = OPS.adicionarTarefa(fixture(), interpretarCaptura('x amanhã #orion !', ctx).args).data.tarefas[0];
  assert.deepEqual([t.data, t.prioridade, t.projetoId], ['2026-12-02', 'alta', 'orion']);
  const p = OPS.adicionarProjeto(fixture(), interpretarCaptura('ideia: app', ctx).args).data.projetos.at(-1);
  assert.equal(p.status, 'ideia');
  const rec = OPS.adicionarRecorrente(fixture(), interpretarCaptura('rotina: a seg qua', ctx).args).data.recorrentes[0];
  assert.deepEqual(rec.dias, [1, 3]);
  const n = OPS.editarProjeto(fixture(), interpretarCaptura('nota: #orion pronto', ctx).args).data.projetos[0];
  assert.equal(n.nota, 'pronto');
});
