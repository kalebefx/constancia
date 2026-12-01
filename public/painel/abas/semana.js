// Aba Semana: revisão de segunda a domingo (o que foi concluído, o que ficou para trás) e o relatório em Markdown.
import { h, icone, cabecalho, vazio, dica, toast, modal, fmtDiaLongo, diaSemana, agendar } from '../ui.js';
import { estado, api, corDe } from '../estado.js';
import { postJson } from '../captura.js';

let redesenhar = () => {};
let resumo = null; // null = carregando
let erro = null;
let gerando = false;

export function iniciar(ctx) { redesenhar = ctx.redesenhar; }

export function aoEntrar() { carregar(); }

// dados.json mudou (ex.: uma tarefa concluída): busca o resumo de novo sem piscar a tela
export function atualizar() { agendar('semana', carregar, 250); }

async function carregar() {
  try {
    resumo = await api.get('/api/semana');
    erro = null;
  } catch (e) {
    erro = e.message;
  }
  redesenhar();
}

// ---------- relatório ----------

/** Procura o relatório na lista de Documentos; se estiver lá, abre na aba Documentos. */
async function abrirRelatorio(relativo, caminhoAbs) {
  let docs = [];
  try { docs = await api.docs(); } catch { docs = []; }
  const achado = (Array.isArray(docs) ? docs : []).find((d) => d && (d.caminho === relativo || d.caminho.endsWith(`/${relativo}`)));
  if (achado) {
    location.hash = `#documentos/${encodeURIComponent(achado.caminho)}`;
    return true;
  }
  await modal({
    titulo: 'Relatório criado',
    descricao: 'Ele fica na pasta relatorios da sua pasta de dados. Abra no seu editor de texto (ou peça ao Claude para ler e completar as partes em branco).',
    corpo: caminhoAbs ? h('code', { class: 'semana-caminho', text: caminhoAbs }) : null,
    botoes: [{ rotulo: 'Entendi', valor: true, tipo: 'pri' }],
  });
  return false;
}

async function gerarRelatorio() {
  if (gerando) return;
  gerando = true;
  redesenhar();
  try {
    const r = await postJson('/api/semana/relatorio', {});
    toast('Relatório da semana criado.');
    await abrirRelatorio(r.relativo, r.caminho);
  } catch (e) {
    if (e.status === 409) {
      toast('O relatório de hoje já existe: abrindo o que está salvo.');
      const dia = /relatorios\/(\d{4}-\d{2}-\d{2})\.md/.exec(String(e.message || ''))?.[1] || estado.dia;
      await abrirRelatorio(`relatorios/${dia}.md`, null);
    } else {
      toast(`Não consegui gerar o relatório: ${e.message}`, { erro: true });
    }
  } finally {
    gerando = false;
    redesenhar();
  }
}

// ---------- desenho ----------

function projetoDaArea(nome) {
  const ps = estado.dados.projetos;
  const m = /\(([^()]+)\)$/.exec(nome);
  return (m && ps.find((p) => p.id === m[1])) || ps.find((p) => p.nome === nome) || null;
}

function stat(ic, num, rotulo, classe = '') {
  return h('div', { class: `card semana-stat ${classe}` },
    h('span', { class: 'semana-stat-ic' }, icone(ic, 18)),
    h('strong', { class: 'semana-stat-num', text: String(num) }),
    h('span', { class: 'semana-stat-rot', text: rotulo }));
}

function cardConcluidas(concluidas, total) {
  const areas = Object.entries(concluidas || {});
  return h('section', { class: 'card', 'aria-labelledby': 'sem-feitas' },
    h('div', { class: 'card-topo' },
      h('h3', { class: 'card-titulo', id: 'sem-feitas' }, icone('trofeu', 17), 'O que você concluiu',
        total ? h('span', { class: 'contador', text: String(total) }) : null,
        dica('Tarefas, etapas e prazos marcados como feitos nesta semana, agrupados por projeto. Rotinas mostram quantas vezes foram feitas.'))),
    areas.length
      ? h('div', { class: 'semana-areas' }, areas.map(([nome, itens]) => {
        const p = projetoDaArea(nome);
        return h('div', { class: 'semana-area', style: `--cor:${p ? corDe(p) : 'var(--tx-3)'}` },
          h('p', { class: 'semana-area-nome' }, h('span', { class: 'ponto' }), h('span', { text: nome }), h('span', { class: 'semana-area-n', text: String(itens.length) })),
          h('ul', { class: 'semana-itens' }, (Array.isArray(itens) ? itens : []).map((t) => h('li', null, icone('check', 14), h('span', { text: t })))));
      }))
      : h('div', { class: 'mini-vazio' }, h('p', { text: 'Nada concluído registrado nesta semana ainda. Cada tarefa, etapa ou prazo que você marcar aparece aqui.' })));
}

function cardPraTras(adiadas, atrasados) {
  const itens = [
    ...atrasados.map((p) => h('li', { class: 'atencao atencao-perigo' },
      h('span', { class: 'atencao-ic' }, icone('bandeira', 16)),
      h('div', { class: 'atencao-tx' },
        h('span', { class: 'linha-tit', text: p.texto }),
        h('span', { class: 'linha-sub', text: `Prazo de ${p.projeto} · era ${fmtDiaLongo(p.data)}` })))),
    ...adiadas.map((t) => h('li', { class: 'atencao atencao-aviso' },
      h('span', { class: 'atencao-ic' }, icone('relogio', 16)),
      h('div', { class: 'atencao-tx' },
        h('span', { class: 'linha-tit', text: t }),
        h('span', { class: 'linha-sub', text: 'Tarefa adiada 3 vezes ou mais' })))),
  ];
  return h('section', { class: 'card', 'aria-labelledby': 'sem-tras' },
    h('div', { class: 'card-topo' },
      h('h3', { class: 'card-titulo', id: 'sem-tras' }, icone('alerta', 17), 'O que ficou para trás',
        itens.length ? h('span', { class: 'contador', text: String(itens.length) }) : null)),
    itens.length ? h('ul', { class: 'lista-simples' }, itens)
      : h('div', { class: 'mini-vazio mini-vazio-ok' }, icone('check', 18), h('p', { text: 'Nenhum prazo atrasado e nenhuma tarefa empurrando com a barriga.' })));
}

function cardParados(nomes) {
  return h('section', { class: 'card', 'aria-labelledby': 'sem-parados' },
    h('div', { class: 'card-topo' },
      h('h3', { class: 'card-titulo', id: 'sem-parados' }, icone('projetos', 17), 'Projetos sem nenhuma ação',
        dica('Projetos ativos em que nada foi concluído nesta semana. Não é bronca: às vezes é só hora de escolher o próximo passo.'))),
    nomes.length
      ? h('div', { class: 'semana-parados' }, nomes.map((n) => {
        const p = projetoDaArea(n);
        return h('span', { class: 'chip chip-proj semana-parado', style: `--cor:${p ? corDe(p) : 'var(--tx-3)'}` }, h('span', { class: 'ponto', style: '--tam:7px' }), n);
      }))
      : h('div', { class: 'mini-vazio mini-vazio-ok' }, icone('check', 18), h('p', { text: 'Todos os projetos ativos andaram nesta semana.' })));
}

export function render() {
  const domingo = diaSemana(estado.dia) === 0;
  const botao = h('button', {
    type: 'button', class: 'btn btn-pri', 'data-k': 'sem-gerar', disabled: gerando || !resumo, onclick: gerarRelatorio,
    title: 'Cria relatorios/AAAA-MM-DD.md na pasta de dados (não sobrescreve um que já existe).',
  }, icone('documentos', 16), gerando ? 'Gerando…' : 'Gerar relatório');

  if (erro && !resumo) {
    return h('div', { class: 'view' }, cabecalho('Semana', 'Sua revisão da semana.'),
      h('div', { class: 'card' }, vazio({ icone: 'alerta', titulo: 'Não consegui carregar a semana.', texto: erro, botao: { rotulo: 'Tentar de novo', icone: 'repetir', acao: carregar } })));
  }
  if (!resumo) {
    return h('div', { class: 'view' }, cabecalho('Semana', 'Sua revisão da semana.'),
      h('div', { class: 'carregando', role: 'status' }, h('span', { class: 'spinner', 'aria-hidden': 'true' }), 'Somando a sua semana…'));
  }

  const concluidas = resumo.concluidas && typeof resumo.concluidas === 'object' ? resumo.concluidas : {};
  const adiadas = Array.isArray(resumo.adiadasMuito) ? resumo.adiadasMuito : [];
  const atrasados = Array.isArray(resumo.prazosAtrasados) ? resumo.prazosAtrasados : [];
  const parados = Array.isArray(resumo.projetosParados) ? resumo.projetosParados : [];
  const total = Object.values(concluidas).reduce((n, l) => n + (Array.isArray(l) ? l.length : 0), 0);
  const periodo = `${fmtDiaLongo(resumo.inicio)} a ${fmtDiaLongo(resumo.fim)}`;

  return h('div', { class: 'view' },
    cabecalho('Semana', `De ${periodo}.`, botao),
    domingo ? h('div', { class: 'card semana-domingo' },
      h('span', { class: 'semana-domingo-ic' }, icone('sparkle', 20)),
      h('div', null,
        h('p', { class: 'semana-domingo-tit', text: 'É domingo: bom momento para fechar a semana.' }),
        h('p', { class: 'card-sub', text: 'Dê uma olhada no que andou e no que ficou parado. Depois gere o relatório: ele fica salvo e o Claude pode completar as partes em branco.' })))
      : null,
    h('div', { class: 'semana-stats' },
      stat('trofeu', total, total === 1 ? 'concluído' : 'concluídos', total ? 'semana-stat-bom' : ''),
      stat('bandeira', atrasados.length, atrasados.length === 1 ? 'prazo atrasado' : 'prazos atrasados', atrasados.length ? 'semana-stat-perigo' : ''),
      stat('relogio', adiadas.length, adiadas.length === 1 ? 'tarefa adiada 3+ vezes' : 'tarefas adiadas 3+ vezes', adiadas.length ? 'semana-stat-aviso' : ''),
      stat('projetos', parados.length, parados.length === 1 ? 'projeto parado' : 'projetos parados')),
    h('div', { class: 'grade-2' }, cardConcluidas(concluidas, total), h('div', { class: 'semana-coluna' }, cardPraTras(adiadas, atrasados), cardParados(parados))),
    h('p', { class: 'nota-rodape', text: 'A semana vai de segunda a domingo. Só entram conclusões com data (marcadas a partir desta versão). O relatório vai para a pasta relatorios e nunca substitui um que já existe.' }));
}
