// Revisão da semana: resumo (segunda a domingo) e relatório em Markdown.
import { addDays, weekday } from './dates.js';

const GERAL = 'Geral';
const ATIVO = (p) => (p.status ?? 'ativo') === 'ativo';

const RE_QUEBRA = /\s*[\r\n]+\s*/g;
const RE_MD = /[\\`*_#[\]<>]/g;
// Texto de usuário em uma linha só e sem sintaxe Markdown ativa.
const md = (v) => String(v ?? '').replace(RE_QUEBRA, ' ').trim().replace(RE_MD, (c) => `\\${c}`);

const br = (d) => d.split('-').reverse().join('/');
const dentro = (d, ini, fim) => typeof d === 'string' && d >= ini && d <= fim;

// Nome de exibição por grupo; "Geral" é reservado e nomes repetidos ganham o id.
function nomesUnicos(grupos) {
  const contagem = new Map();
  for (const g of grupos.values()) contagem.set(g.nome, (contagem.get(g.nome) || 0) + 1);
  const saida = [];
  for (const [chave, g] of grupos) {
    let nome = g.nome;
    if (chave !== null && (nome === GERAL || contagem.get(nome) > 1)) nome = `${nome} (${chave})`;
    saida.push([nome, g.itens]);
  }
  return Object.fromEntries(saida);
}

export function resumoSemana(dados, hoje) {
  const d = dados || {};
  const inicio = addDays(hoje, -((weekday(hoje) + 6) % 7));
  const fim = addDays(inicio, 6);
  const projetos = d.projetos || [];
  const grupos = new Map(); // chave (id do projeto ou null) -> { nome, itens }
  const marcar = (projetoId, texto) => {
    const proj = projetos.find((p) => p.id === projetoId);
    const chave = proj ? proj.id : null;
    if (!grupos.has(chave)) grupos.set(chave, { nome: proj ? proj.nome : GERAL, itens: [] });
    grupos.get(chave).itens.push(texto);
  };
  const comConclusao = () => new Set([...grupos.keys()].filter((k) => k !== null));

  for (const t of d.tarefas || []) {
    if (t.feita && dentro(t.feitaEm, inicio, fim)) marcar(t.projetoId, t.texto);
  }
  for (const p of projetos) {
    for (const e of p.etapas || []) if (e.feita && dentro(e.feitaEm, inicio, fim)) marcar(p.id, e.texto);
    for (const pr of p.prazos || []) if (pr.feito && dentro(pr.feitoEm, inicio, fim)) marcar(p.id, pr.texto);
  }
  const contagem = new Map();
  for (const [dia, ids] of Object.entries(d.recorrentesFeitas || {})) {
    if (!dentro(dia, inicio, fim)) continue;
    for (const id of new Set(ids)) contagem.set(id, (contagem.get(id) || 0) + 1);
  }
  for (const r of d.recorrentes || []) {
    if (contagem.has(r.id)) marcar(r.projetoId, `${r.texto} (${contagem.get(r.id)}×)`);
  }

  const projetosComConclusao = comConclusao();
  const concluidas = nomesUnicos(grupos);

  const adiadasMuito = (d.tarefas || [])
    .filter((t) => !t.feita && (t.adiamentos || 0) >= 3)
    .map((t) => `${t.texto} (${t.adiamentos}×)`);

  const prazosAtrasados = [];
  for (const p of projetos) {
    if (!['ativo', 'aguardando'].includes(p.status ?? 'ativo')) continue;
    for (const pr of p.prazos || []) {
      if (!pr.feito && pr.data < hoje) prazosAtrasados.push({ texto: pr.texto, projeto: p.nome, data: pr.data });
    }
  }
  prazosAtrasados.sort((a, b) => a.data.localeCompare(b.data));

  const projetosParados = projetos.filter((p) => ATIVO(p) && !projetosComConclusao.has(p.id)).map((p) => p.nome);

  return { inicio, fim, concluidas, adiadasMuito, prazosAtrasados, projetosParados };
}

export function relatorioMarkdown(resumo) {
  const L = [];
  L.push(`# Relatório da semana · ${br(resumo.inicio)} a ${br(resumo.fim)}`, '');
  L.push('## 1. O que foi concluído na semana', '');
  const areas = Object.keys(resumo.concluidas);
  if (!areas.length) L.push('Nada concluído registrado nesta semana.');
  for (const a of areas) {
    L.push(`### ${md(a)}`);
    for (const t of resumo.concluidas[a]) L.push(`- ${md(t)}`);
    L.push('');
  }
  if (!areas.length) L.push('');
  L.push('## 2. O que ficou para trás', '');
  if (!resumo.adiadasMuito.length && !resumo.prazosAtrasados.length) L.push('- Nada ficou para trás.');
  for (const t of resumo.adiadasMuito) L.push(`- ${md(t)}`);
  for (const p of resumo.prazosAtrasados) L.push(`- ${md(p.texto)} · ${md(p.projeto)} · ${br(p.data)}`);
  L.push('', '## 3. Áreas negligenciadas', '');
  if (!resumo.projetosParados.length) L.push('- Nenhuma.');
  for (const n of resumo.projetosParados) L.push(`- ${md(n)}`);
  L.push('', '## 4. Onde o foco não aguentou', '', '- (preencher)');
  L.push('', '## 5. Sugestão de ajuste para a próxima semana', '', '- (preencher)', '');
  return L.join('\n');
}
