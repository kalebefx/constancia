// CLI `constancia`: conversa com o servidor real (porta 0) e dados temporários.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import net from 'node:net';
import { criarServidor } from '../src/server.js';
import { dadosIniciais } from '../scripts/seed.js';
import { executarCli } from '../scripts/constancia.js';
import { localDate, addDays } from '../src/dates.js';

const fetchFalso = async () => { throw new Error('offline'); };
const tmp = (p) => fs.mkdtempSync(path.join(os.tmpdir(), p));

function coletor() {
  let s = '';
  return { write(x) { s += x; return true; }, get texto() { return s; } };
}

async function comServidor(fn, dados = dadosIniciais()) {
  const d = tmp('cli-');
  fs.writeFileSync(path.join(d, 'dados.json'), JSON.stringify(dados));
  const s = await criarServidor({ dataDir: d, githubUser: '', port: 0, fetchFn: fetchFalso });
  const base = s.url.replace(/\/$/, '');
  const cli = async (...argv) => {
    const saida = coletor();
    const erro = coletor();
    const codigo = await executarCli(argv, { baseUrl: base, saida, erro });
    return { codigo, saida: saida.texto, erro: erro.texto };
  };
  const lerDados = () => JSON.parse(fs.readFileSync(path.join(d, 'dados.json'), 'utf8'));
  try { await fn({ cli, d, base, lerDados }); } finally { await s.fechar(); fs.rmSync(d, { recursive: true, force: true }); }
}

const registroDe = (d) => {
  const f = path.join(d, 'registro.jsonl');
  return fs.existsSync(f) ? fs.readFileSync(f, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)) : [];
};
const bruto = (d) => fs.readFileSync(path.join(d, 'dados.json'), 'utf8');

test('captura cria a tarefa e mostra o que foi criado', async () => {
  await comServidor(async ({ cli, lerDados }) => {
    const antes = lerDados().tarefas.length;
    const r = await cli('ligar para o banco amanhã !');
    assert.equal(r.codigo, 0, r.erro);
    assert.match(r.saida, /ligar para o banco/);
    const d = lerDados();
    assert.equal(d.tarefas.length, antes + 1);
    const t = d.tarefas.at(-1);
    assert.equal(t.data, addDays(localDate(), 1));
    assert.equal(t.prioridade, 'alta');
  });
});

test('--simular não cria nada', async () => {
  await comServidor(async ({ cli, d }) => {
    const antes = bruto(d);
    const r = await cli('comprar café amanhã', '--simular');
    assert.equal(r.codigo, 0, r.erro);
    assert.match(r.saida, /comprar café/);
    assert.match(r.saida, /simula/i);
    assert.equal(bruto(d), antes);
    assert.equal(registroDe(d).length, 0);
  });
});

test('captura inválida: mensagem em português e código 1, nada gravado', async () => {
  await comServidor(async ({ cli, d }) => {
    const antes = bruto(d);
    const r = await cli('prazo: sem data nem projeto');
    assert.equal(r.codigo, 1);
    assert.ok(r.erro.length > 0);
    assert.equal(registroDe(d).length, 0);
    assert.equal(bruto(d), antes);
  });
});

test('feito: um trecho conclui a tarefa com a data de hoje', async () => {
  await comServidor(async ({ cli, lerDados }) => {
    await cli('regar as plantas');
    const r = await cli('feito', 'regar');
    assert.equal(r.codigo, 0, r.erro);
    const t = lerDados().tarefas.find((x) => x.texto.includes('regar'));
    assert.equal(t.feita, true);
    assert.equal(t.feitaEm, localDate());
  });
});

test('feito: zero resultados -> código 1 e nada gravado', async () => {
  await comServidor(async ({ cli, d }) => {
    const antes = bruto(d);
    const r = await cli('feito', 'xyzinexistente');
    assert.equal(r.codigo, 1);
    assert.match(r.erro, /nenhuma tarefa/i);
    assert.equal(bruto(d), antes);
    assert.equal(registroDe(d).length, 0);
  });
});

test('feito: duas ou mais correspondências -> código 1 listando candidatos com id', async () => {
  await comServidor(async ({ cli, d, lerDados }) => {
    await cli('enviar relatório mensal');
    await cli('enviar relatório semanal');
    const antes = bruto(d);
    const n = registroDe(d).length;
    const r = await cli('feito', 'relatório');
    assert.equal(r.codigo, 1);
    assert.match(r.erro, /mais de uma/i);
    const ids = lerDados().tarefas.filter((t) => /relat/.test(t.texto)).map((t) => t.id);
    assert.equal(ids.length, 2);
    for (const id of ids) assert.ok(r.erro.includes(id), `faltou ${id}`);
    assert.match(r.erro, /mensal/);
    assert.match(r.erro, /semanal/);
    assert.equal(bruto(d), antes);
    assert.equal(registroDe(d).length, n);
  });
});

test('feito por id exato funciona', async () => {
  await comServidor(async ({ cli, lerDados }) => {
    const r = await cli('feito', 't1');
    assert.equal(r.codigo, 0, r.erro);
    assert.equal(lerDados().tarefas.find((t) => t.id === 't1').feita, true);
  });
});

test('feito --etapa e --prazo procuram dentro do #projeto', async () => {
  await comServidor(async ({ cli, lerDados }) => {
    const antes = lerDados().projetos.find((p) => p.id === 'exemplo');
    const e = antes.etapas.find((x) => !x.feita);
    const r2 = await cli('feito', e.id, '--etapa', '#exemplo');
    assert.equal(r2.codigo, 0, r2.erro);
    assert.equal(lerDados().projetos.find((p) => p.id === 'exemplo').etapas.find((x) => x.id === e.id).feita, true);
    const pz = antes.prazos.find((x) => !x.feito);
    const r3 = await cli('feito', pz.id, '--prazo', '#exemplo');
    assert.equal(r3.codigo, 0, r3.erro);
    assert.equal(lerDados().projetos.find((p) => p.id === 'exemplo').prazos.find((x) => x.id === pz.id).feito, true);
    const r4 = await cli('feito', 'qualquer', '--etapa');
    assert.equal(r4.codigo, 1);
    assert.match(r4.erro, /#projeto/);
  });
});

test('progresso #proj: contagem e manual; tipo sem suporte e valor ruim dão erro', async () => {
  await comServidor(async ({ cli, lerDados }) => {
    let r = await cli('progresso', '#estudos', '7');
    assert.equal(r.codigo, 0, r.erro);
    const p = lerDados().projetos.find((x) => x.id === 'estudos').progresso;
    assert.equal(p.feitos, 7);
    assert.equal(p.total, 10);
    assert.equal(p.unidade, 'temas');
    r = await cli('progresso', '#site-cliente', '90');
    assert.equal(r.codigo, 0, r.erro);
    assert.equal(lerDados().projetos.find((x) => x.id === 'site-cliente').progresso.manual, 90);
    r = await cli('progresso', '#semestre', '5');
    assert.equal(r.codigo, 1);
    r = await cli('progresso', '#estudos', 'abc');
    assert.equal(r.codigo, 1);
    r = await cli('progresso', '#naoexiste', '5');
    assert.equal(r.codigo, 1);
    assert.match(r.erro, /projeto/i);
  });
});

test('fechei grava progresso, nota e UMA linha fecheiPorHoje no registro', async () => {
  await comServidor(async ({ cli, d, lerDados }) => {
    const r = await cli('fechei', '#estudos', '--resumo', 'Estudei dois temas', '--progresso', '5', '--nota', 'Foco no próximo tema');
    assert.equal(r.codigo, 0, r.erro);
    const p = lerDados().projetos.find((x) => x.id === 'estudos');
    assert.equal(p.progresso.feitos, 5);
    assert.equal(p.nota, 'Foco no próximo tema');
    const reg = registroDe(d);
    assert.equal(reg.length, 1);
    assert.equal(reg[0].op, 'fecheiPorHoje');
    assert.equal(reg[0].args.projetoId, 'estudos');
  });
});

test('fechei sem --resumo -> código 1 e nada gravado', async () => {
  await comServidor(async ({ cli, d }) => {
    const r = await cli('fechei', '#estudos');
    assert.equal(r.codigo, 1);
    assert.match(r.erro, /--resumo/);
    assert.equal(registroDe(d).length, 0);
  });
});

test('hoje, prazos e projetos listam; --json é parseável', async () => {
  await comServidor(async ({ cli }) => {
    await cli('tarefa para conferir teste');
    const h = await cli('hoje');
    assert.equal(h.codigo, 0, h.erro);
    assert.match(h.saida, /tarefa para conferir teste/);
    const obj = JSON.parse((await cli('hoje', '--json')).saida);
    assert.ok(Array.isArray(obj.tarefas));
    assert.ok(Array.isArray(obj.atrasadas));

    const p = await cli('prazos');
    assert.equal(p.codigo, 0, p.erro);
    const pj = JSON.parse((await cli('prazos', '--json')).saida);
    assert.ok(Array.isArray(pj.prazos));

    const pr = await cli('projetos');
    assert.equal(pr.codigo, 0, pr.erro);
    assert.match(pr.saida, /estudos/);
    assert.match(pr.saida, /3\/10/);
    const prj = JSON.parse((await cli('projetos', '--json')).saida);
    assert.ok(prj.projetos.find((x) => x.id === 'estudos'));
  });
});

test('--json em captura e em erros', async () => {
  await comServidor(async ({ cli }) => {
    const o = JSON.parse((await cli('anotar algo', '--json')).saida);
    assert.equal(o.ok, true);
    assert.equal(o.aplicado, true);
    const sim = JSON.parse((await cli('anotar outra', '--simular', '--json')).saida);
    assert.equal(sim.aplicado, false);
    const ruim = await cli('feito', 'zzzz', '--json');
    assert.equal(ruim.codigo, 1);
    assert.equal(JSON.parse(ruim.saida).ok, false);
  });
});

test('nota: mostra a nota antiga na saída', async () => {
  await comServidor(async ({ cli, lerDados }) => {
    const antiga = lerDados().projetos.find((p) => p.id === 'estudos').nota;
    const r = await cli('nota: #estudos nova nota aqui');
    assert.equal(r.codigo, 0, r.erro);
    if (antiga) assert.ok(r.saida.includes(antiga));
    assert.equal(lerDados().projetos.find((p) => p.id === 'estudos').nota, 'nova nota aqui');
  });
});

test('servidor parado: código 2 e mensagem clara', async () => {
  const porta = await new Promise((res) => {
    const s = net.createServer().listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => res(p)); });
  });
  const base = `http://127.0.0.1:${porta}`;
  for (const argv of [['hoje'], ['algo para anotar'], ['feito', 'x'], ['fechei', '#a', '--resumo', 'x']]) {
    const erro = coletor();
    const codigo = await executarCli(argv, { baseUrl: base, saida: coletor(), erro });
    assert.equal(codigo, 2, argv.join(' '));
    assert.match(erro.texto, /o Constância não está rodando/);
  }
});

test('ajuda e sem argumentos mostram os comandos; comando mal formado dá 1', async () => {
  await comServidor(async ({ cli }) => {
    for (const a of [['ajuda'], ['--ajuda'], []]) {
      const r = await cli(...a);
      assert.equal(r.codigo, 0);
      assert.match(r.saida, /constancia hoje/);
      assert.match(r.saida, /fechei/);
    }
    assert.equal((await cli('feito')).codigo, 1);
    assert.equal((await cli('fechei', '--resumo')).codigo, 1);
  });
});

test('feito casa acentos e caixa ("RELATÓRIO" acha "relatório")', async () => {
  const dados = dadosIniciais();
  dados.tarefas.push({ id: 'tx', texto: 'Enviar RELATÓRIO mensal', data: localDate(), projetoId: 'exemplo', feita: false });
  await comServidor(async ({ cli, lerDados }) => {
    const r = await cli('feito', 'relatório');
    assert.equal(r.codigo, 0, r.erro);
    assert.equal(lerDados().tarefas.find((t) => t.id === 'tx').feita, true);
  }, dados);
});

test('feito --etapa em projeto sem etapas dá erro claro, sem travar', async () => {
  const dados = dadosIniciais();
  delete dados.projetos[0].etapas;
  await comServidor(async ({ cli }) => {
    const r = await cli('feito', 'algo', '--etapa', '#exemplo');
    assert.equal(r.codigo, 1);
    assert.match(r.erro, /Nenhuma etapa/);
  }, dados);
});

test('opção com valor não engole a próxima --opção', async () => {
  await comServidor(async ({ cli, d }) => {
    const antes = bruto(d);
    const r = await cli('fechei', '#exemplo', '--resumo', '--json');
    assert.equal(r.codigo, 1);
    assert.match(JSON.parse(r.saida).erro, /falta o valor de --resumo/);
    assert.equal(bruto(d), antes);
  });
});

test('--json vale mesmo quando os argumentos são inválidos', async () => {
  await comServidor(async ({ cli }) => {
    const r = await cli('hoje', '--naoexiste', '--json');
    assert.equal(r.codigo, 1);
    assert.equal(JSON.parse(r.saida).ok, false);
    assert.equal(r.erro, '');
  });
});

test('servidor que não responde em 5 s: código 2 com mensagem clara', async () => {
  const saida = coletor();
  const erro = coletor();
  const fetchFn = async (_u, opt) => {
    assert.ok(opt.signal, 'deve passar um AbortSignal');
    const e = new Error('timeout'); e.name = 'TimeoutError'; throw e;
  };
  const codigo = await executarCli(['hoje'], { baseUrl: 'http://127.0.0.1:1', saida, erro, fetchFn });
  assert.equal(codigo, 2);
  assert.match(erro.texto, /não respondeu/);
});
