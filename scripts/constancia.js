#!/usr/bin/env node
// Comando `constancia`: fala com o servidor local por HTTP, pelas mesmas operações do painel.
// Nunca grava direto nos arquivos: se o Constância não estiver rodando, avisa e sai com código 2.
import { realpathSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { loadConfig } from '../src/config.js';
import { localDate, daysBetween } from '../src/dates.js';
import { progressoDe } from '../src/ops.js';

const AJUDA = `Constância — comando de terminal

Uso:
  constancia "<texto>"                 anota algo (mesma sintaxe da captura rápida)
  constancia "<texto>" --simular       só mostra como entendi, sem criar nada
  constancia hoje                      tarefas de hoje e atrasadas
  constancia prazos                    próximos prazos
  constancia projetos                  projetos com id, status e progresso
  constancia feito <trecho ou id>      conclui uma tarefa
  constancia feito <trecho ou id> --etapa #projeto   conclui uma etapa do projeto
  constancia feito <trecho ou id> --prazo #projeto   conclui um prazo do projeto
  constancia progresso #projeto <n>    define o progresso (contagem: feitos; manual: 0 a 100)
  constancia fechei #projeto --resumo "..." [--progresso N] [--nota "..."]
                                       o "fechei por hoje" em um comando
  constancia ajuda                     esta mensagem

Opções:
  --json    saída para máquinas (todos os comandos)

Exemplos de captura:
  constancia "ligar para o banco amanhã !"
  constancia "prazo: #site entregar proposta 15/12"
  constancia "nota: #estudos terminei o capítulo 3"

Códigos de saída: 0 deu certo, 1 pedido inválido ou item não encontrado, 2 o Constância não está rodando.
`;

class ErroCli extends Error {
  constructor(msg, codigo = 1, extra = {}) {
    super(msg);
    this.codigo = codigo;
    this.extra = extra;
  }
}

const sem = (s) => String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
const dm = (iso) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}`;

// Opções com valor: --resumo "x", --resumo=x. As demais começam com -- e não levam valor.
const COM_VALOR = new Set(['resumo', 'progresso', 'nota']);
const SEM_VALOR = new Set(['json', 'simular', 'etapa', 'prazo', 'ajuda', 'h']);

function lerArgumentos(argv) {
  const opcoes = {};
  const posicionais = [];
  for (let i = 0; i < argv.length; i += 1) {
    const a = String(argv[i]);
    if (a === '-h') { opcoes.ajuda = true; continue; }
    if (!a.startsWith('--') || a === '--') { posicionais.push(a); continue; }
    const [nome, ...resto] = a.slice(2).split('=');
    if (COM_VALOR.has(nome)) {
      if (resto.length) opcoes[nome] = resto.join('=');
      else if (i + 1 < argv.length && !String(argv[i + 1]).startsWith('--')) { opcoes[nome] = String(argv[i + 1]); i += 1; }
      else throw new ErroCli(`falta o valor de --${nome}`);
    } else if (SEM_VALOR.has(nome)) {
      opcoes[nome] = true;
    } else {
      throw new ErroCli(`Opção desconhecida: --${nome}. Veja "constancia ajuda".`);
    }
  }
  return { opcoes, posicionais };
}

function tabela(linhas) {
  const n = Math.max(...linhas.map((l) => l.length));
  const w = Array.from({ length: n }, (_, c) => Math.max(...linhas.map((l) => String(l[c] ?? '').length)));
  return linhas
    .map((l) => l.map((v, c) => (c === n - 1 ? String(v ?? '') : String(v ?? '').padEnd(w[c]))).join('  ').trimEnd())
    .join('\n');
}

function criarCliente(baseUrl, fetchFn) {
  const url = new URL(baseUrl);
  const cabecalhos = { 'Content-Type': 'application/json', Host: url.host };
  return async function chamar(metodo, rota, corpo) {
    let resp;
    try {
      resp = await fetchFn(new URL(rota, url).href, {
        method: metodo,
        headers: cabecalhos,
        body: corpo === undefined ? undefined : JSON.stringify(corpo),
        signal: AbortSignal.timeout(5000),
      });
    } catch (e) {
      if (e?.name === 'TimeoutError' || e?.name === 'AbortError') {
        throw new ErroCli(`O Constância não respondeu em 5 segundos (${url.host}). Veja se o painel travou e tente de novo.`, 2);
      }
      throw new ErroCli(
        `Parece que o Constância não está rodando em ${url.host}. Inicie o painel (npm start na pasta do projeto) e tente de novo.`,
        2,
      );
    }
    let json = null;
    try { json = await resp.json(); } catch { /* corpo vazio ou não JSON */ }
    if (resp.status === 503 && json?.configurar) {
      throw new ErroCli('O Constância ainda não foi configurado. Abra o painel no navegador e conclua a configuração inicial.', 1);
    }
    if (!resp.ok) throw new ErroCli(json?.erro || `O servidor respondeu ${resp.status}.`, 1);
    return json;
  };
}

// #projeto -> projeto. Casa com o id exato, senão com o começo do id ou de uma palavra do nome.
function acharProjeto(projetos, termoBruto) {
  const termo = sem(String(termoBruto || '').replace(/^#/, '')).trim();
  if (!termo) throw new ErroCli('Informe o projeto com #nome (ex.: #estudos).');
  const exato = projetos.filter((p) => sem(p.id) === termo);
  if (exato.length === 1) return exato[0];
  const achados = projetos.filter((p) => sem(p.id).startsWith(termo) || sem(p.nome).split(/[\s\-_]+/).some((w) => w.startsWith(termo)));
  if (achados.length === 1) return achados[0];
  if (!achados.length) throw new ErroCli(`Projeto não encontrado: #${termo}. Veja "constancia projetos".`);
  throw new ErroCli(`Projeto ambíguo: #${termo} pode ser ${achados.map((p) => `${p.nome} (${p.id})`).join(', ')}. Use o id.`);
}

function separarProjeto(posicionais) {
  const marcados = posicionais.filter((p) => p.startsWith('#') && p.length > 1);
  if (marcados.length > 1) throw new ErroCli('Informe apenas um #projeto.');
  return { projeto: marcados[0], resto: posicionais.filter((p) => !(p.startsWith('#') && p.length > 1)) };
}

// Procura "trecho ou id" numa lista; id exato vence, 0 ou 2+ resultados é erro com candidatos.
function escolher(itens, busca, rotulo, descrever) {
  const q = sem(busca).trim();
  if (!q) throw new ErroCli(`Diga qual ${rotulo} concluir (trecho do texto ou id).`);
  const porId = itens.filter((i) => sem(i.id) === q);
  const achados = porId.length === 1 ? porId : itens.filter((i) => sem(i.texto).includes(q));
  if (achados.length === 1) return achados[0];
  if (!achados.length) throw new ErroCli(`Nenhuma ${rotulo} em aberto casa com "${busca}".`, 1, { candidatos: [] });
  const lista = achados.map((i) => `  ${String(i.id).padEnd(8)} ${descrever(i)}`).join('\n');
  throw new ErroCli(
    `Achei mais de uma ${rotulo} com "${busca}". Seja mais específico ou use o id:\n${lista}`,
    1,
    { candidatos: achados.map((i) => ({ id: i.id, texto: i.texto })) },
  );
}

const nomeDo = (projetos, id) => projetos.find((p) => p.id === id)?.nome ?? '';

// ---------- comandos ----------

async function cmdCaptura(ctx, texto) {
  const { chamar, opcoes } = ctx;
  const prev = (await chamar('POST', '/api/captura', { texto })).interpretacao;
  if (!prev.ok) throw new ErroCli(`Não consegui anotar: ${prev.motivo}`, 1, { interpretacao: prev });
  let notaAntiga;
  if (prev.op === 'editarProjeto' && prev.args?.campos && 'nota' in prev.args.campos) {
    const { dados } = await chamar('GET', '/api/dados');
    notaAntiga = (dados.projetos || []).find((p) => p.id === prev.args.id)?.nota;
  }
  const aplicar = !opcoes.simular;
  if (aplicar) await chamar('POST', '/api/captura', { texto, confirmar: true });
  if (opcoes.json) return { ok: true, aplicado: aplicar, interpretacao: prev, ...(notaAntiga !== undefined ? { notaAntiga } : {}) };
  const linhas = [aplicar ? `Pronto, anotei (${prev.tipo}):` : `Simulação (${prev.tipo}), nada foi criado:`];
  const largura = Math.max(...(prev.chips || []).map((c) => c.rotulo.length), 0);
  for (const c of prev.chips || []) linhas.push(`  ${c.rotulo.padEnd(largura)}  ${c.valor}`);
  if (notaAntiga) linhas.push(`  ${'Antes'.padEnd(largura)}  ${notaAntiga}`);
  return linhas.join('\n');
}

async function cmdHoje(ctx) {
  const { chamar, opcoes } = ctx;
  const [h, d] = await Promise.all([chamar('GET', '/api/hoje'), chamar('GET', '/api/dados')]);
  const projetos = d.dados.projetos || [];
  const atrasadas = (d.dados.tarefas || []).filter((t) => !t.feita && t.data < h.dia).sort((a, b) => (a.data < b.data ? -1 : 1));
  if (opcoes.json) return { dia: h.dia, atrasadas, tarefas: h.tarefas };
  const partes = [];
  if (atrasadas.length) {
    partes.push('Atrasadas');
    partes.push(tabela(atrasadas.map((t) => [`  ${t.id}`, `desde ${dm(t.data)}`, t.texto, nomeDo(projetos, t.projetoId)])));
  }
  partes.push(`Hoje, ${dm(h.dia)}`);
  if (!h.tarefas.length) partes.push('  Nada marcado para hoje.');
  else partes.push(tabela(h.tarefas.map((t) => [`  ${t.feita ? '[x]' : '[ ]'}`, t.texto, t.recorrente ? '(rotina)' : '', nomeDo(projetos, t.projetoId)])));
  return partes.join('\n');
}

async function cmdPrazos(ctx) {
  const { chamar, opcoes } = ctx;
  const { dados } = await chamar('GET', '/api/dados');
  const hoje = localDate();
  const prazos = [];
  for (const p of dados.projetos || []) {
    for (const pr of p.prazos || []) {
      if (!pr.feito) prazos.push({ projetoId: p.id, projeto: p.nome, id: pr.id, texto: pr.texto, data: pr.data, dias: daysBetween(hoje, pr.data) });
    }
  }
  prazos.sort((a, b) => (a.data < b.data ? -1 : a.data > b.data ? 1 : 0));
  if (opcoes.json) return { prazos };
  if (!prazos.length) return 'Nenhum prazo em aberto.';
  const quando = (n) => (n < 0 ? `atrasado ${-n}d` : n === 0 ? 'hoje' : n === 1 ? 'amanhã' : `em ${n}d`);
  return tabela(prazos.map((p) => [dm(p.data), quando(p.dias), p.texto, p.projeto]));
}

async function cmdProjetos(ctx) {
  const { chamar, opcoes } = ctx;
  const { dados } = await chamar('GET', '/api/dados');
  const hoje = localDate();
  const lista = (dados.projetos || []).map((p) => {
    const { pct, rotulo } = progressoDe(p, hoje);
    return { id: p.id, nome: p.nome, status: p.status ?? 'ativo', progresso: { pct, rotulo } };
  });
  if (opcoes.json) return { projetos: lista };
  if (!lista.length) return 'Nenhum projeto ainda.';
  return tabela(lista.map((p) => [p.id, p.status, p.progresso.rotulo || '-', p.nome]));
}

async function cmdFeito(ctx, posicionais) {
  const { chamar, opcoes } = ctx;
  const { projeto: marca, resto } = separarProjeto(posicionais);
  const busca = resto.join(' ').trim();
  if (!busca) throw new ErroCli('Diga o que concluir: constancia feito <trecho ou id>.');
  if (opcoes.etapa && opcoes.prazo) throw new ErroCli('Use --etapa ou --prazo, não os dois.');
  const { dados } = await chamar('GET', '/api/dados');
  if (opcoes.etapa || opcoes.prazo) {
    const rotulo = opcoes.etapa ? 'etapa' : 'prazo';
    if (!marca) throw new ErroCli(`Com --${rotulo} informe o #projeto (ex.: constancia feito "${busca}" --${rotulo} #projeto).`);
    const proj = acharProjeto(dados.projetos || [], marca);
    const itens = (opcoes.etapa ? proj.etapas || [] : proj.prazos || []).filter((i) => !(opcoes.etapa ? i.feita : i.feito));
    const item = escolher(itens, busca, rotulo, (i) => `${i.texto}${i.data ? ` (${dm(i.data)})` : ''}`);
    // Sem `hoje`: se já estivesse concluído o servidor manteria a data; aqui só entram itens em aberto.
    if (opcoes.etapa) await chamar('POST', '/api/op/marcarEtapa', { projetoId: proj.id, etapaId: item.id, feita: true });
    else await chamar('POST', '/api/op/marcarPrazo', { projetoId: proj.id, prazoId: item.id, feito: true });
    if (opcoes.json) return { ok: true, tipo: rotulo, projetoId: proj.id, id: item.id, texto: item.texto };
    return `Concluída a ${rotulo}: ${item.texto} (${proj.nome})`;
  }
  if (marca) throw new ErroCli('#projeto só vale com --etapa ou --prazo. Para tarefas, use o trecho do texto ou o id.');
  const abertas = (dados.tarefas || []).filter((t) => !t.feita);
  const t = escolher(abertas, busca, 'tarefa', (i) => `${i.texto} (${i.data ? dm(i.data) : 'sem data'})`);
  await chamar('POST', '/api/op/marcarTarefa', { id: t.id, feita: true });
  if (opcoes.json) return { ok: true, tipo: 'tarefa', id: t.id, texto: t.texto };
  return `Concluída: ${t.texto}`;
}

async function cmdProgresso(ctx, posicionais) {
  const { chamar, opcoes } = ctx;
  const { projeto: marca, resto } = separarProjeto(posicionais);
  if (!marca || resto.length !== 1) throw new ErroCli('Uso: constancia progresso #projeto <valor>');
  const valor = Number(resto[0].replace(',', '.'));
  if (!/^\d+([.,]\d+)?$/.test(resto[0]) || !Number.isFinite(valor)) throw new ErroCli(`Valor de progresso inválido: "${resto[0]}". Use um número.`);
  const { dados } = await chamar('GET', '/api/dados');
  const proj = acharProjeto(dados.projetos || [], marca);
  const tipo = proj.progresso?.tipo;
  let novo;
  if (tipo === 'contagem') novo = { ...proj.progresso, feitos: valor };
  else if (tipo === 'manual') novo = { ...proj.progresso, manual: valor };
  else {
    throw new ErroCli(`O progresso de ${proj.nome} é do tipo "${tipo ?? 'indefinido'}" e se calcula sozinho (etapas ou período); só dá para definir em projetos de contagem ou manuais.`);
  }
  const r = await chamar('POST', '/api/op/editarProjeto', { id: proj.id, campos: { progresso: novo } });
  const atual = (r.dados.projetos || []).find((p) => p.id === proj.id);
  const { pct, rotulo } = progressoDe(atual, localDate());
  if (opcoes.json) return { ok: true, projetoId: proj.id, progresso: { pct, rotulo } };
  return `Progresso de ${proj.nome}: ${rotulo}${tipo === 'contagem' && pct !== null ? ` (${pct}%)` : ''}`;
}

async function cmdFechei(ctx, posicionais) {
  const { chamar, opcoes } = ctx;
  const { projeto: marca, resto } = separarProjeto(posicionais);
  if (!marca) throw new ErroCli('Uso: constancia fechei #projeto --resumo "o que fiz hoje" [--progresso N] [--nota "..."]');
  if (resto.length) throw new ErroCli(`Texto solto: "${resto.join(' ')}". Coloque o resumo em --resumo "...".`);
  const resumo = (opcoes.resumo ?? '').trim();
  if (!resumo) throw new ErroCli('Faltou o --resumo "o que você fez hoje".');
  const args = { resumo };
  if (opcoes.progresso !== undefined) {
    if (!/^\d+([.,]\d+)?$/.test(opcoes.progresso.trim())) throw new ErroCli(`--progresso inválido: "${opcoes.progresso}". Use um número.`);
    args.progresso = Number(opcoes.progresso.replace(',', '.'));
  }
  if (opcoes.nota !== undefined) args.nota = opcoes.nota;
  const { dados } = await chamar('GET', '/api/dados');
  const proj = acharProjeto(dados.projetos || [], marca);
  args.projetoId = proj.id;
  await chamar('POST', '/api/op/fecheiPorHoje', args);
  if (opcoes.json) return { ok: true, projetoId: proj.id, ...args };
  const extras = [];
  if (args.progresso !== undefined) extras.push(`progresso ${args.progresso}`);
  if (args.nota !== undefined) extras.push('nota atualizada');
  return `Fechado por hoje: ${proj.nome} — ${resumo}${extras.length ? ` (${extras.join(', ')})` : ''}`;
}

const COMANDOS = {
  hoje: cmdHoje,
  prazos: cmdPrazos,
  projetos: cmdProjetos,
  feito: cmdFeito,
  progresso: cmdProgresso,
  fechei: cmdFechei,
};

/** Executa o comando e devolve o código de saída (0 ok, 1 pedido inválido, 2 servidor parado). */
export async function executarCli(argv, { baseUrl, saida = process.stdout, erro = process.stderr, fetchFn = globalThis.fetch } = {}) {
  const json = argv.includes('--json');
  try {
    const { opcoes, posicionais } = lerArgumentos(argv);
    if (opcoes.ajuda || !posicionais.length || posicionais[0] === 'ajuda') {
      saida.write(AJUDA);
      return 0;
    }
    const ctx = { chamar: criarCliente(baseUrl, fetchFn), opcoes };
    const [cmd, ...resto] = posicionais;
    const cmdFn = COMANDOS[cmd];
    // Só a palavra solta é comando; "hoje comprar pão" é captura.
    const ehComando = cmdFn && (resto.length === 0 || ['feito', 'progresso', 'fechei'].includes(cmd));
    const resultado = ehComando ? await cmdFn(ctx, resto) : await cmdCaptura(ctx, posicionais.join(' '));
    saida.write(`${json ? JSON.stringify(resultado) : resultado}\n`);
    return 0;
  } catch (e) {
    if (!(e instanceof ErroCli)) {
      const msg = `Algo inesperado aconteceu: ${e?.message || e}`;
      if (json) saida.write(`${JSON.stringify({ ok: false, erro: msg })}\n`);
      else erro.write(`${msg}\n`);
      return 1;
    }
    if (json) saida.write(`${JSON.stringify({ ok: false, erro: e.message, ...e.extra })}\n`);
    else erro.write(`${e.message}\n`);
    return e.codigo;
  }
}

// ---------- execução direta ----------
function ehPrincipal() {
  try {
    return !!process.argv[1] && realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url));
  } catch {
    return false;
  }
}

if (ehPrincipal()) {
  const { port } = loadConfig();
  process.exitCode = await executarCli(process.argv.slice(2), { baseUrl: `http://127.0.0.1:${port}` });
}
