// Aba Início: resumo do dia, sequência, próximos prazos, projetos ativos e o que precisa de atenção.
import { h, icone, cabecalho, barra, chipContagem, diasEntre, fmtCurto, novoId, dataValida, rotuloDia, diaSemana } from '../ui.js';
import { estado, executar, progressoDe, corDe, projetoPorId } from '../estado.js';
import { ponto, badgeStatus } from '../componentes.js';
import { abrirProjeto, novoProjeto } from './projetos.js';

function anel(feitas, total) {
  const pct = total ? feitas / total : 0;
  const r = 38;
  const c = 2 * Math.PI * r;
  const el = h('div', { class: 'anel', role: 'img', 'aria-label': `${feitas} de ${total} tarefas feitas hoje` });
  // só números entram no SVG
  el.innerHTML = `<svg viewBox="0 0 96 96" width="96" height="96" aria-hidden="true"><circle class="anel-fundo" cx="48" cy="48" r="${r}"/><circle class="anel-valor" cx="48" cy="48" r="${r}" stroke-dasharray="${c.toFixed(2)}" stroke-dashoffset="${(c * (1 - pct)).toFixed(2)}" transform="rotate(-90 48 48)"/></svg>`;
  el.append(h('div', { class: 'anel-num', 'aria-hidden': 'true' }, h('strong', { text: String(feitas) }), h('span', { text: `/${total}` })));
  return el;
}

function cardDia(th) {
  const feitas = Math.max(0, Number(th?.feitas) || 0);
  const total = Math.max(feitas, Number(th?.total) || 0);
  let titulo;
  let texto;
  if (!total) { titulo = 'Dia livre por enquanto'; texto = 'Nenhuma tarefa pra hoje. Que tal adicionar a primeira?'; }
  else if (feitas >= total) { titulo = 'Tudo feito hoje!'; texto = 'Mandou bem. Se sobrar energia, adianta algo de amanhã.'; }
  else if (feitas === 0) { titulo = `${total} tarefa${total > 1 ? 's' : ''} pra hoje`; texto = 'Comece pela mais rápida: ela puxa as outras.'; }
  else { titulo = `${feitas} de ${total} feitas`; texto = `${total - feitas === 1 ? 'Falta só uma' : `Faltam ${total - feitas}`}. Bora?`; }
  return h('section', { class: 'card card-dia', 'aria-labelledby': 'ini-dia' },
    anel(feitas, total),
    h('div', { class: 'card-dia-txt' },
      h('p', { class: 'eyebrow', id: 'ini-dia', text: 'Hoje' }),
      h('p', { class: 'card-grande', text: titulo }),
      h('p', { class: 'card-sub', text: texto }),
      h('a', { class: 'link-seta', href: total ? '#hoje' : '#hoje/nova' }, total ? 'Ver o dia' : 'Planejar o dia', icone('seta', 15))));
}

function cardSequencia(n) {
  return h('section', { class: 'card card-stat', 'aria-labelledby': 'ini-seq' },
    h('div', { class: `stat-ic ${n > 0 ? 'stat-ic-fogo' : ''}` }, icone('chama', 20)),
    h('p', { class: 'eyebrow', id: 'ini-seq', text: 'Sequência' }),
    h('p', { class: 'stat-num' }, h('strong', { text: String(n) }), h('span', { text: n === 1 ? ' dia' : ' dias' })),
    h('p', { class: 'card-sub', text: n > 0 ? 'seguidos concluindo algo. Não deixa a corrente quebrar!' : 'Conclua uma tarefa hoje pra começar uma sequência.' }));
}

function cardProjetos() {
  const ps = estado.dados.projetos;
  const ativos = ps.filter((p) => p.status === 'ativo').length;
  const aguardando = ps.filter((p) => p.status === 'aguardando').length;
  const ideias = ps.filter((p) => p.status === 'ideia').length;
  const partes = [aguardando && `${aguardando} aguardando`, ideias && `${ideias} ${ideias > 1 ? 'ideias' : 'ideia'} na gaveta`].filter(Boolean);
  return h('section', { class: 'card card-stat', 'aria-labelledby': 'ini-proj' },
    h('div', { class: 'stat-ic' }, icone('projetos', 20)),
    h('p', { class: 'eyebrow', id: 'ini-proj', text: 'Projetos' }),
    h('p', { class: 'stat-num' }, h('strong', { text: String(ativos) }), h('span', { text: ativos === 1 ? ' ativo' : ' ativos' })),
    h('p', { class: 'card-sub', text: partes.length ? partes.join(' · ') : 'Tudo andando.' }));
}

function quickAdd() {
  const enviar = async (e) => {
    e.preventDefault();
    const input = e.currentTarget.querySelector('input');
    const texto = input.value.trim();
    if (!texto) { input.focus(); return; }
    const id = novoId();
    input.value = '';
    const ok = await executar('adicionarTarefa', { id, texto, data: estado.dia }, {
      msg: 'Tarefa adicionada para hoje.', desfazer: [['removerTarefa', { id }]],
    });
    if (!ok) input.value = texto;
  };
  return h('form', { class: 'quick quick-inicio', onsubmit: enviar },
    h('span', { class: 'quick-ic' }, icone('mais', 18)),
    h('input', { class: 'quick-input', 'data-draft': 'ini-nova', placeholder: 'Anotar uma tarefa pra hoje… (Enter salva)', 'aria-label': 'Nova tarefa para hoje', maxlength: 300 }),
    h('button', { type: 'submit', class: 'btn btn-pri' }, 'Adicionar'));
}

function cardPrazos(metas) {
  const lista = (metas || []).filter((m) => m && dataValida(m.data));
  const corpo = lista.length
    ? h('ul', { class: 'lista-simples' }, lista.map((m) => {
      const p = projetoPorId(m.projetoId);
      return h('li', { class: 'linha-meta' },
        ponto(p),
        h('div', { class: 'linha-meta-tx' },
          h('span', { class: 'linha-tit', text: m.texto }),
          h('span', { class: 'linha-sub', text: `${p ? p.nome : m.projetoNome || ''} · ${fmtCurto(m.data)}` })),
        chipContagem(diasEntre(estado.dia, m.data)));
    }))
    : h('div', { class: 'mini-vazio' },
      h('p', { text: 'Nenhum prazo com data ainda. Prazos são as datas importantes dos seus projetos.' }),
      h('a', { class: 'btn btn-sec btn-sm', href: '#prazos' }, icone('mais', 15), 'Criar um prazo'));
  return h('section', { class: 'card', 'aria-labelledby': 'ini-prazos' },
    h('div', { class: 'card-topo' },
      h('h3', { class: 'card-titulo', id: 'ini-prazos' }, icone('metas', 17), 'Próximos prazos'),
      lista.length ? h('a', { class: 'link-seta', href: '#prazos' }, 'Todos', icone('seta', 15)) : null),
    corpo);
}

function itensAtencao() {
  const dia = estado.dia;
  const itens = [];
  for (const p of estado.dados.projetos) {
    if (!['ativo', 'aguardando'].includes(p.status)) continue;
    for (const pr of p.prazos) {
      const d = diasEntre(dia, pr.data);
      if (pr.feito || d === null || d >= 0) continue;
      itens.push(h('li', { class: 'atencao atencao-perigo' },
        h('span', { class: 'atencao-ic' }, icone('metas', 16)),
        h('div', { class: 'atencao-tx' },
          h('span', { class: 'linha-tit', text: pr.texto }),
          h('span', { class: 'linha-sub', text: `Prazo de ${p.nome} · ${d === -1 ? 'atrasado há 1 dia' : `atrasado há ${-d} dias`}` })),
        h('button', {
          type: 'button', class: 'btn btn-sec btn-sm',
          onclick: () => executar('marcarPrazo', { projetoId: p.id, prazoId: pr.id, feito: true }, {
            msg: 'Prazo cumprido!', desfazer: [['marcarPrazo', { projetoId: p.id, prazoId: pr.id, feito: false }]],
          }),
        }, icone('check', 15), 'Cumprido')));
    }
  }
  const adiadas = estado.dados.tarefas.filter((t) => !t.feita && t.adiamentos >= 3);
  for (const t of adiadas) {
    itens.push(h('li', { class: 'atencao atencao-aviso' },
      h('span', { class: 'atencao-ic' }, icone('relogio', 16)),
      h('div', { class: 'atencao-tx' },
        h('span', { class: 'linha-tit', text: t.texto }),
        h('span', { class: 'linha-sub', text: `Já foi adiada ${t.adiamentos} vezes. Que tal fazer um pedacinho hoje, ou quebrar em partes menores?` })),
      t.data !== dia ? h('button', {
        type: 'button', class: 'btn btn-sec btn-sm',
        onclick: () => executar('editarTarefa', { id: t.id, data: dia }, {
          msg: 'Tarefa trazida pra hoje.', desfazer: dataValida(t.data) ? [['editarTarefa', { id: t.id, data: t.data }]] : null,
        }),
      }, 'Fazer hoje') : null));
  }
  const atrasadas = estado.dados.tarefas.filter((t) => !t.feita && dataValida(t.data) && t.data < dia);
  if (atrasadas.length) {
    itens.push(h('li', { class: 'atencao atencao-aviso' },
      h('span', { class: 'atencao-ic' }, icone('hoje', 16)),
      h('div', { class: 'atencao-tx' },
        h('span', { class: 'linha-tit', text: `${atrasadas.length} tarefa${atrasadas.length > 1 ? 's' : ''} de dias anteriores` }),
        h('span', { class: 'linha-sub', text: `Ficou pra trás desde ${rotuloDia(atrasadas.map((t) => t.data).sort()[0], dia)}. Traga pra hoje ou exclua.` })),
      h('a', { class: 'btn btn-sec btn-sm', href: '#hoje' }, 'Resolver')));
  }
  for (const p of estado.dados.projetos.filter((x) => x.status === 'aguardando')) {
    itens.push(h('li', { class: 'atencao' },
      h('span', { class: 'atencao-ic' }, icone('relogio', 16)),
      h('div', { class: 'atencao-tx' },
        h('span', { class: 'linha-tit', text: `${p.nome} está aguardando` }),
        h('span', { class: 'linha-sub linha-cortada', text: p.nota || 'Depende de outra pessoa. Vale cobrar?' })),
      h('button', { type: 'button', class: 'btn btn-sec btn-sm', onclick: () => abrirProjeto(p.id) }, 'Abrir')));
  }
  return itens;
}

function cardAtencao() {
  const itens = itensAtencao();
  return h('section', { class: 'card', 'aria-labelledby': 'ini-atencao' },
    h('div', { class: 'card-topo' }, h('h3', { class: 'card-titulo', id: 'ini-atencao' }, icone('alerta', 17), 'Precisa de atenção')),
    itens.length ? h('ul', { class: 'lista-simples' }, itens)
      : h('div', { class: 'mini-vazio mini-vazio-ok' }, icone('check', 18), h('p', { text: 'Nada pedindo atenção agora. Tudo em dia!' })));
}

function secaoProjetos() {
  const ps = estado.dados.projetos.filter((p) => ['ativo', 'aguardando'].includes(p.status));
  const corpo = ps.length
    ? h('div', { class: 'grade-mini' }, ps.map((p) => {
      const { pct, rotulo } = progressoDe(p, estado.dia);
      return h('button', { type: 'button', class: 'mini-proj', style: `--cor:${corDe(p)}`, onclick: () => abrirProjeto(p.id), 'data-k': `ini-p-${p.id}` },
        h('span', { class: 'mini-proj-topo' }, ponto(p), h('span', { class: 'mini-proj-nome', text: p.nome }), p.status === 'aguardando' ? badgeStatus('aguardando') : null),
        barra(pct, `Progresso de ${p.nome}`),
        h('span', { class: 'mini-proj-rot', text: pct !== null && rotulo !== `${pct}%` ? `${pct}% · ${rotulo}` : rotulo }));
    }))
    : h('div', { class: 'mini-vazio' },
      h('p', { text: 'Você ainda não tem projetos ativos. Crie um e acompanhe o progresso aqui e no wallpaper.' }),
      h('button', { type: 'button', class: 'btn btn-pri btn-sm', onclick: () => novoProjeto() }, icone('mais', 15), 'Novo projeto'));
  return h('section', { class: 'bloco', 'aria-labelledby': 'ini-projs' },
    h('div', { class: 'bloco-topo' },
      h('h3', { class: 'bloco-titulo', id: 'ini-projs', text: 'Projetos em andamento' }),
      h('a', { class: 'link-seta', href: '#projetos' }, 'Ver todos', icone('seta', 15))),
    corpo);
}

/** No domingo, um convite para a revisão da semana (nos outros dias, só o botão no topo). */
function cardDomingo() {
  if (diaSemana(estado.dia) !== 0) return null;
  return h('section', { class: 'card semana-domingo', 'aria-labelledby': 'ini-domingo' },
    h('span', { class: 'semana-domingo-ic' }, icone('trofeu', 20)),
    h('div', null,
      h('p', { class: 'semana-domingo-tit', id: 'ini-domingo', text: 'É domingo: que tal revisar a semana?' }),
      h('p', { class: 'card-sub', text: 'Veja o que você concluiu, o que ficou para trás e quais projetos ficaram parados. Leva 2 minutos.' }),
      h('a', { class: 'btn btn-pri btn-sm', href: '#semana' }, icone('seta', 15), 'Revisar a semana')));
}

export function render() {
  const ini = estado.inicio || {};
  return h('div', { class: 'view' },
    cabecalho('Início', 'Um resumo do seu dia e do que vem pela frente.',
      h('a', { class: 'btn btn-sec btn-sm', href: '#semana', title: 'Revisão da semana: concluídos, atrasos e relatório' }, icone('trofeu', 15), 'Revisar a semana')),
    cardDomingo(),
    quickAdd(),
    h('div', { class: 'grade-stats' }, cardDia(ini.tarefasHoje), cardSequencia(Number(ini.sequenciaDias) || 0), cardProjetos()),
    h('div', { class: 'grade-2' }, cardPrazos(ini.proximasMetas), cardAtencao()),
    secaoProjetos());
}
