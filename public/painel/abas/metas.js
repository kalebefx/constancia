// Aba Prazos (hash #prazos; #metas antigo redireciona): todos os prazos de todos os projetos, agrupados por quando vencem.
// Os dados continuam em `prazos` (o nome "metas" do arquivo e das funções é só histórico).
import { h, icone, cabecalho, vazio, dica, botaoIcone, chipContagem, diasEntre, fmtCurto, dataValida, novoId } from '../ui.js';
import { estado, executar, projetoPorId, projetosSelecionaveis } from '../estado.js';
import { ponto, seletorProjeto } from '../componentes.js';
import { abrirProjeto, editarMeta, excluirMeta, marcarMeta, novoProjeto } from './projetos.js';

let redesenhar = () => {};
let projetoSel = '';
let concluidasAbertas = false;
// Mesmo critério do Início, do wallpaper e do contador da barra lateral.
const NO_PAINEL = ['ativo', 'aguardando'];

export function iniciar(ctx) { redesenhar = ctx.redesenhar; }

const GRUPOS = [
  { id: 'atrasadas', titulo: 'Atrasados', teste: (d) => d < 0, classe: 'grupo-perigo' },
  { id: 'semana', titulo: 'Esta semana', teste: (d) => d >= 0 && d <= 6, ajuda: 'Hoje e os próximos 6 dias.' },
  { id: 'mes', titulo: 'Este mês', teste: (d) => d >= 7 && d <= 30, ajuda: 'Entre 1 semana e 1 mês.' },
  { id: 'depois', titulo: 'Depois', teste: (d) => d > 30 },
];

function todasAsMetas() {
  const out = [];
  for (const p of estado.dados.projetos) {
    if (!NO_PAINEL.includes(p.status)) continue;
    for (const pr of p.prazos) out.push({ p, pr, dias: diasEntre(estado.dia, pr.data) });
  }
  return out.sort((a, b) => String(a.pr.data).localeCompare(String(b.pr.data)));
}

function linhaMeta({ p, pr, dias }) {
  const idCk = `mt-${p.id}-${pr.id}`;
  return h('li', { class: `meta meta-larga ${pr.feito ? 'feita' : ''}` },
    h('label', { class: 'ck-area' }, h('input', {
      type: 'checkbox', class: 'ck', id: idCk, 'data-k': idCk, checked: pr.feito,
      onchange: (e) => marcarMeta(p, pr, e.target.checked),
    })),
    h('div', { class: 'meta-corpo' },
      h('label', { class: 'meta-tx', for: idCk, text: pr.texto }),
      h('span', { class: 'meta-info' },
        h('button', { type: 'button', class: 'chip chip-proj chip-link', onclick: () => abrirProjeto(p.id), title: `Abrir ${p.nome}` }, ponto(p, 7), p.nome),
        h('span', { class: 'linha-sub', text: fmtCurto(pr.data) }))),
    !pr.feito ? chipContagem(dias) : null,
    h('div', { class: 'acoes' },
      botaoIcone('lapis', `Editar prazo: ${pr.texto}`, () => editarMeta(p, pr)),
      botaoIcone('lixo', `Excluir prazo: ${pr.texto}`, () => excluirMeta(p, pr), { class: 'btn-icone-perigo' })));
}

async function adicionar(e) {
  e.preventDefault();
  const form = e.currentTarget;
  const inT = form.querySelector('[data-draft="mt-texto"]');
  const inD = form.querySelector('[data-draft="mt-data"]');
  const erro = form.querySelector('.campo-erro');
  erro.textContent = '';
  const texto = inT.value.trim();
  const projs = projetosSelecionaveis(NO_PAINEL);
  const pid = projetoSel && projetoPorId(projetoSel) ? projetoSel : projs[0]?.id;
  if (!texto) { erro.textContent = 'Escreva o prazo. Ex.: “API no ar”.'; inT.focus(); return; }
  if (!dataValida(inD.value)) { erro.textContent = 'Escolha a data do prazo.'; inD.focus(); return; }
  if (!pid) { erro.textContent = 'Escolha um projeto.'; return; }
  const id = novoId();
  const data = inD.value;
  inT.value = '';
  inD.value = '';
  const ok = await executar('adicionarPrazo', { projetoId: pid, id, texto, data }, {
    msg: `Prazo criado em ${projetoPorId(pid)?.nome || 'projeto'}.`,
    desfazer: [['removerPrazo', { projetoId: pid, prazoId: id }]],
  });
  if (!ok) { inT.value = texto; inD.value = data; }
}

function formAdicionar() {
  const projs = projetosSelecionaveis(NO_PAINEL);
  if (!projs.length) {
    return h('div', { class: 'card' }, vazio({
      icone: 'projetos',
      titulo: 'Prazos pertencem a projetos ativos.',
      texto: 'Crie um projeto (ou comece uma ideia) e depois defina as datas importantes dele aqui.',
      botao: { rotulo: 'Novo projeto', acao: () => novoProjeto() },
    }));
  }
  if (!projetoSel || !projs.some((p) => p.id === projetoSel)) projetoSel = projs[0].id;
  return h('form', { class: 'card quick-card', onsubmit: adicionar, 'aria-label': 'Adicionar prazo' },
    h('div', { class: 'quick' },
      h('span', { class: 'quick-ic' }, icone('metas', 18)),
      h('input', { class: 'quick-input', 'data-draft': 'mt-texto', placeholder: 'Novo prazo… (ex.: API no ar)', 'aria-label': 'Novo prazo', maxlength: 200, autocomplete: 'off' }),
      h('button', { type: 'submit', class: 'btn btn-pri', 'data-k': 'mt-add' }, 'Adicionar')),
    h('div', { class: 'quick-opcoes' },
      h('label', { class: 'rot-inline' }, 'Até', h('input', { type: 'date', class: 'input input-sm', 'data-draft': 'mt-data', 'aria-label': 'Data do prazo', min: estado.dia })),
      h('label', { class: 'rot-inline' }, 'Projeto', seletorProjeto({ valor: projetoSel, obrigatorio: true, status: NO_PAINEL, onchange: (e) => { projetoSel = e.target.value; }, k: 'mt-proj' })),
      dica('Um prazo é uma data importante de um projeto. Marque quando cumprir. Dica: Ctrl+K e “prazo: texto #projeto 15/12” também cria.'),
      h('p', { class: 'campo-erro', role: 'alert' })));
}

export function render() {
  const todas = todasAsMetas();
  const pendentes = todas.filter((m) => !m.pr.feito);
  const feitas = todas.filter((m) => m.pr.feito).reverse();
  const semData = pendentes.filter((m) => m.dias === null);
  const atrasadas = pendentes.filter((m) => m.dias !== null && m.dias < 0).length;
  const semana = pendentes.filter((m) => m.dias !== null && m.dias >= 0 && m.dias <= 6).length;
  const partes = [];
  if (atrasadas) partes.push(`${atrasadas} atrasado${atrasadas > 1 ? 's' : ''}`);
  if (semana) partes.push(`${semana} nesta semana`);
  const sub = pendentes.length
    ? `${pendentes.length} prazo${pendentes.length > 1 ? 's' : ''} pela frente${partes.length ? ` · ${partes.join(' · ')}` : ''}.`
    : 'As datas importantes de todos os seus projetos, num lugar só.';

  const grupos = GRUPOS.map((g) => {
    const itens = pendentes.filter((m) => m.dias !== null && g.teste(m.dias));
    if (!itens.length) return null;
    return h('section', { class: `card grupo-metas ${g.classe || ''}`, 'aria-labelledby': `mt-g-${g.id}` },
      h('div', { class: 'card-topo' },
        h('h3', { class: 'card-titulo', id: `mt-g-${g.id}` }, g.titulo, h('span', { class: 'contador', text: String(itens.length) }), g.ajuda ? dica(g.ajuda) : null)),
      h('ul', { class: 'lista-metas' }, itens.map(linhaMeta)));
  }).filter(Boolean);
  if (semData.length) {
    grupos.push(h('section', { class: 'card grupo-metas' },
      h('div', { class: 'card-topo' }, h('h3', { class: 'card-titulo', text: 'Sem data válida' })),
      h('ul', { class: 'lista-metas' }, semData.map(linhaMeta))));
  }

  const det = h('details', {
    class: 'card concluidas', ontoggle: (e) => { concluidasAbertas = e.currentTarget.open; },
  },
  h('summary', { class: 'concluidas-sum' }, icone('chevron', 16), `Cumpridos (${feitas.length})`),
  feitas.length ? h('ul', { class: 'lista-metas' }, feitas.map(linhaMeta)) : h('p', { class: 'card-sub', text: 'Os prazos que você cumprir vêm pra cá.' }));
  det.open = concluidasAbertas;

  return h('div', { class: 'view' },
    cabecalho('Prazos', sub),
    formAdicionar(),
    grupos.length ? grupos : (projetosSelecionaveis(NO_PAINEL).length ? h('div', { class: 'card' }, vazio({
      icone: 'metas',
      titulo: 'Nenhum prazo pendente.',
      texto: 'Que tal definir a próxima? Uma data ajuda a transformar um plano em ação.',
      botao: { rotulo: 'Definir um prazo', acao: () => document.querySelector('[data-draft="mt-texto"]')?.focus() },
    })) : null),
    det);
}
