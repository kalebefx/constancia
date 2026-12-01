// Revisão da semana: resumo (segunda a domingo) e relatório em Markdown.
import { addDays, weekday } from './dates.js';

const GERAL = 'Geral';
const ATIVO = (p) => (p.status ?? 'ativo') === 'ativo';

const br = (d) => d.split('-').reverse().join('/');
const dentro = (d, ini, fim) => typeof d === 'string' && d >= ini && d <= fim;

export function resumoSemana(dados, hoje) {
  const d = dados || {};
  const inicio = addDays(hoje, -((weekday(hoje) + 6) % 7));
  const fim = addDays(inicio, 6);
  const projetos = d.projetos || [];
  const nomeDe = (id) => projetos.find((p) => p.id === id)?.nome ?? GERAL;

  const concluidas = {};
  const projetosComConclusao = new Set();
  const marcar = (projetoId, texto) => {
    const nome = nomeDe(projetoId);
    (concluidas[nome] ||= []).push(texto);
    if (projetos.some((p) => p.id === projetoId)) projetosComConclusao.add(projetoId);
  };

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
    L.push(`### ${a}`);
    for (const t of resumo.concluidas[a]) L.push(`- ${t}`);
    L.push('');
  }
  if (!areas.length) L.push('');
  L.push('## 2. O que ficou para trás', '');
  if (!resumo.adiadasMuito.length && !resumo.prazosAtrasados.length) L.push('- Nada ficou para trás.');
  for (const t of resumo.adiadasMuito) L.push(`- ${t}`);
  for (const p of resumo.prazosAtrasados) L.push(`- ${p.texto} · ${p.projeto} · ${br(p.data)}`);
  L.push('', '## 3. Áreas negligenciadas', '');
  if (!resumo.projetosParados.length) L.push('- Nenhuma.');
  for (const n of resumo.projetosParados) L.push(`- ${n}`);
  L.push('', '## 4. Onde o foco não aguentou', '', '- (preencher)');
  L.push('', '## 5. Sugestão de ajuste para a próxima semana', '', '- (preencher)', '');
  return L.join('\n');
}
