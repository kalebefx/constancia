// Aba Projetos: filtros por status, grade de cartões, gaveta de detalhes e criação de projeto.
import {
  h, icone, cabecalho, vazio, dica, barra, botaoIcone, modal, confirmar, campo, toast, novoId,
  chipContagem, diasEntre, fmtCurto, dataValida, abrirDialogo, trocarConteudo, agendar, campoData, blurDoUsuario,
} from '../ui.js';
import {
  estado, executar, aoMudar, progressoDe, proximaMetaDe, projetoPorId, corDe, CORES, STATUS, TIPOS,
} from '../estado.js';
import { ponto, badgeStatus, linhaTarefa } from '../componentes.js';

let redesenhar = () => {};
let filtro = 'ativo';
let drawer = null;
let drawerHost = null;
let drawerId = null;
let pendenteAbrir = null;
let editandoEtapa = null;
let notaEnviada = null;
let notaSalvaEm = 0;

const FILTROS = [
  ['ativo', 'Ativos'],
  ['aguardando', 'Aguardando'],
  ['ideia', 'Ideias'],
  ['concluido', 'Concluídos'],
  ['arquivado', 'Arquivados'],
];

export function iniciar(ctx) {
  redesenhar = ctx.redesenhar;
  aoMudar(() => {
    if (pendenteAbrir && estado.carregado) {
      const id = pendenteAbrir;
      pendenteAbrir = null;
      if (id === 'novo') novoProjeto();
      else abrirProjeto(id);
      return;
    }
    if (drawerId) desenharDrawer();
  });
}

export function aoEntrar(sub) {
  if (!sub) return;
  if (!estado.carregado) { pendenteAbrir = sub; return; }
  if (sub === 'novo') novoProjeto();
  else abrirProjeto(sub);
}

// ---------- ações ----------

function mudarStatus(p, status, msg) {
  if (p.status === status) return Promise.resolve(true);
  return executar('editarProjeto', { id: p.id, campos: { status } }, {
    msg: msg || `Status: ${STATUS[status].toLowerCase()}.`,
    desfazer: [['editarProjeto', { id: p.id, campos: { status: p.status } }]],
  });
}

function editarCampos(p, campos, msg) {
  const antigos = {};
  for (const k of Object.keys(campos)) antigos[k] = p[k];
  return executar('editarProjeto', { id: p.id, campos }, {
    msg, desfazer: [['editarProjeto', { id: p.id, campos: antigos }]],
  });
}

function salvarProgresso(p, progresso, msg) {
  return executar('editarProjeto', { id: p.id, campos: { progresso } }, {
    msg, desfazer: [['editarProjeto', { id: p.id, campos: { progresso: p.progresso } }]],
  });
}

async function arquivar(p) {
  const ok = await confirmar({
    titulo: `Arquivar “${p.nome}”?`,
    texto: 'Ele sai das listas e do wallpaper, mas nada é apagado. Você encontra ele em “Arquivados” e pode desarquivar quando quiser.',
    ok: 'Arquivar',
  });
  if (ok) await mudarStatus(p, 'arquivado', 'Projeto arquivado.');
}

async function comecar(p) {
  const ok = await mudarStatus(p, 'ativo', `“${p.nome}” começou! Agora ele está em Ativos.`);
  if (ok && filtro === 'ideia') { filtro = 'ativo'; redesenhar(); }
  return ok;
}

// ---------- novo projeto ----------

function corMenosUsada() {
  const uso = Object.fromEntries(Object.keys(CORES).map((k) => [k, 0]));
  for (const p of estado.dados.projetos) if (p.status !== 'arquivado') uso[p.cor] = (uso[p.cor] || 0) + 1;
  return Object.keys(CORES).sort((a, b) => uso[a] - uso[b])[0];
}

export async function novoProjeto(statusInicial = 'ativo') {
  const inNome = h('input', { class: 'input', placeholder: 'Ex.: Portfólio no GitHub', maxlength: 120, autofocus: true, autocomplete: 'off' });
  const erro = h('p', { class: 'campo-erro', role: 'alert' });
  const corInicial = corMenosUsada();
  const corpo = h('div', { class: 'form-grade' },
    campo('Nome do projeto', inNome),
    h('fieldset', { class: 'grupo' },
      h('legend', { class: 'campo-rot' }, 'Como medir o progresso?'),
      h('div', { class: 'tipos' }, Object.entries(TIPOS).map(([k, t]) => h('label', { class: 'tipo-op' },
        h('input', { type: 'radio', name: 'np-tipo', value: k, checked: k === 'etapas' }),
        h('span', { class: 'tipo-op-box' }, h('strong', { text: t.nome }), h('span', { text: t.explica })))))),
    h('div', { class: 'form-linha' },
      h('fieldset', { class: 'grupo' },
        h('legend', { class: 'campo-rot' }, 'Cor'),
        h('div', { class: 'cores' }, Object.entries(CORES).map(([k, c]) => h('label', { class: 'cor-op', title: c.nome },
          h('input', { type: 'radio', name: 'np-cor', value: k, checked: k === corInicial, 'aria-label': c.nome }),
          h('span', { class: 'cor-bola', style: `--c:${c.hex}` }))))),
      h('fieldset', { class: 'grupo' },
        h('legend', { class: 'campo-rot' }, 'Começar como'),
        h('div', { class: 'seg seg-radio' },
          h('label', null, h('input', { type: 'radio', name: 'np-status', value: 'ativo', checked: statusInicial !== 'ideia' }), h('span', null, 'Projeto ativo')),
          h('label', null, h('input', { type: 'radio', name: 'np-status', value: 'ideia', checked: statusInicial === 'ideia' }), h('span', null, 'Só uma ideia'))))),
    erro);
  const v = await modal({
    titulo: statusInicial === 'ideia' ? 'Nova ideia de projeto' : 'Novo projeto',
    descricao: 'Só o nome é obrigatório. O resto dá pra mudar depois.',
    corpo,
    largo: true,
    botoes: [{ rotulo: 'Cancelar', valor: null, tipo: 'sec' }, { rotulo: 'Criar projeto', valor: true, tipo: 'pri', submit: true }],
    validar: () => {
      const nome = inNome.value.trim();
      if (!nome) { erro.textContent = 'Dê um nome ao projeto.'; inNome.focus(); return null; }
      return {
        nome,
        tipo: corpo.querySelector('input[name=np-tipo]:checked')?.value || 'etapas',
        cor: corpo.querySelector('input[name=np-cor]:checked')?.value || 'verde',
        status: corpo.querySelector('input[name=np-status]:checked')?.value || 'ativo',
      };
    },
  });
  if (!v) return;
  const progresso = { tipo: v.tipo };
  if (v.tipo === 'manual') progresso.manual = 0;
  if (v.tipo === 'contagem') progresso.feitos = 0;
  const antes = new Set(estado.dados.projetos.map((p) => p.id));
  const ok = await executar('adicionarProjeto', { nome: v.nome, progresso, cor: v.cor, status: v.status }, {
    msg: v.status === 'ideia' ? 'Ideia guardada.' : 'Projeto criado! Agora é só preencher os detalhes.',
  });
  if (!ok) return;
  const novo = estado.dados.projetos.find((p) => !antes.has(p.id));
  filtro = v.status;
  if (!location.hash.startsWith('#projetos')) location.hash = '#projetos';
  else redesenhar();
  if (novo) abrirProjeto(novo.id);
}

// ---------- grade ----------

function cartao(p) {
  const { pct, rotulo } = progressoDe(p, estado.dia);
  const prox = proximaMetaDe(p, estado.dia);
  return h('article', { class: `proj-card ${p.status === 'ideia' ? 'proj-ideia' : ''}`, style: `--cor:${corDe(p)}` },
    h('div', { class: 'proj-card-topo' },
      ponto(p, 10),
      h('h3', { class: 'proj-card-nome' },
        h('button', { type: 'button', class: 'proj-card-link', 'data-k': `pc-${p.id}`, onclick: () => abrirProjeto(p.id) }, p.nome)),
      p.status !== 'ativo' ? badgeStatus(p.status) : null),
    p.status === 'ideia'
      ? h('p', { class: 'proj-card-nota', text: p.nota || 'Uma ideia guardada pra depois.' })
      : h('div', { class: 'proj-card-prog' },
        barra(pct, `Progresso de ${p.nome}`),
        h('span', { class: 'proj-card-rot' }, h('span', { text: rotulo === `${pct}%` ? 'progresso manual' : rotulo }), pct !== null ? h('strong', { text: `${pct}%` }) : null)),
    prox && p.status !== 'ideia'
      ? h('div', { class: 'proj-card-meta' },
        icone(prox.tipo === 'meta' ? 'metas' : 'check', 15),
        h('span', { class: 'proj-card-meta-tx', text: prox.texto }),
        chipContagem(prox.dias))
      : null,
    p.status === 'ideia'
      ? h('button', { type: 'button', class: 'btn btn-sec btn-sm proj-card-acao', 'data-k': `pc-comecar-${p.id}`, onclick: () => comecar(p) }, icone('play', 14), 'Começar projeto')
      : null);
}

const VAZIOS = {
  ativo: { titulo: 'Nenhum projeto ativo.', texto: 'Crie o primeiro e acompanhe o progresso aqui e no wallpaper.', botao: 'Novo projeto' },
  aguardando: { titulo: 'Nada aguardando ninguém.', texto: 'Quando um projeto depender de outra pessoa, mude o status dele para “Aguardando”.' },
  ideia: { titulo: 'Nenhuma ideia guardada.', texto: 'Anote aqui projetos que você quer começar um dia, sem compromisso.', botao: 'Guardar uma ideia' },
  concluido: { titulo: 'Nenhum projeto concluído ainda.', texto: 'Quando terminar um projeto, marque como concluído. Ele vem pra cá.' },
  arquivado: { titulo: 'Nada arquivado.', texto: 'Projetos arquivados saem das listas e do wallpaper, mas continuam guardados aqui.' },
};

export function render() {
  const ps = estado.dados.projetos;
  const conta = (s) => ps.filter((p) => p.status === s).length;
  const lista = ps.filter((p) => p.status === filtro);
  const v = VAZIOS[filtro];
  return h('div', { class: 'view' },
    cabecalho('Projetos', 'Tudo o que você está construindo. Clique num projeto para ver e editar os detalhes.',
      h('button', { type: 'button', class: 'btn btn-pri', 'data-k': 'proj-novo', onclick: () => novoProjeto(filtro === 'ideia' ? 'ideia' : 'ativo') }, icone('mais', 16), 'Novo projeto')),
    h('div', { class: 'filtros', role: 'group', 'aria-label': 'Filtrar por status' },
      FILTROS.map(([k, rot]) => h('button', {
        type: 'button', class: 'filtro', 'aria-pressed': String(filtro === k), 'data-k': `filtro-${k}`,
        onclick: () => { filtro = k; redesenhar(); },
      }, rot, h('span', { class: 'filtro-n', text: String(conta(k)) })))),
    lista.length
      ? h('div', { class: 'grade-proj' }, lista.map(cartao))
      : vazio({
        icone: filtro === 'ideia' ? 'lampada' : filtro === 'concluido' ? 'trofeu' : filtro === 'arquivado' ? 'arquivo' : 'projetos',
        titulo: v.titulo,
        texto: v.texto,
        botao: v.botao ? { rotulo: v.botao, acao: () => novoProjeto(filtro === 'ideia' ? 'ideia' : 'ativo') } : null,
      }));
}

// ---------- gaveta de detalhes ----------

export function abrirProjeto(id) {
  if (!estado.carregado) { pendenteAbrir = id; return; }
  const p = projetoPorId(id);
  if (!p) { toast('Esse projeto não existe mais.', { erro: true }); return; }
  if (drawerId !== id) editandoEtapa = null;
  drawerId = id;
  if (!drawer) {
    drawerHost = h('div', { class: 'drawer-host' });
    drawer = h('dialog', { class: 'drawer' }, drawerHost);
    drawer.addEventListener('close', () => {
      const ta = drawerHost.querySelector('[data-k="pd-nota"]');
      if (ta && drawerId) salvarNota(drawerId, ta.value);
      const fechado = drawerId;
      drawerId = null;
      // devolve o foco para o cartão do projeto (quando a gaveta foi aberta por link, não há a quem voltar)
      setTimeout(() => {
        if (document.activeElement && document.activeElement !== document.body) return;
        document.querySelector(`[data-k="pc-${CSS.escape(fechado)}"],[data-k="ini-p-${CSS.escape(fechado)}"]`)?.focus();
      }, 0);
      editandoEtapa = null;
    });
  }
  desenharDrawer();
  if (!drawer.open) {
    abrirDialogo(drawer);
    drawerHost.querySelector('[data-k="pd-fechar"]')?.focus();
  }
}

function desenharDrawer() {
  if (!drawer || !drawerId) return;
  const p = projetoPorId(drawerId);
  if (!p) {
    drawer.close();
    toast('Esse projeto foi removido.', { erro: true });
    return;
  }
  drawer.setAttribute('aria-label', `Projeto ${p.nome}`);
  trocarConteudo(drawerHost, () => conteudoDrawer(p));
}

function secao(titulo, ajuda, ...corpo) {
  return h('section', { class: 'pd-secao' },
    h('h3', { class: 'pd-secao-tit' }, titulo, ajuda ? dica(ajuda) : null),
    corpo);
}

async function salvarNome(p, input) {
  const v = input.value.trim();
  if (!v) { input.value = p.nome; toast('O projeto precisa de um nome.', { erro: true }); return; }
  if (v === p.nome) return;
  await editarCampos(p, { nome: v }, 'Nome atualizado.');
}

async function salvarNota(id, valor) {
  const p = projetoPorId(id);
  if (!p || valor === p.nota || valor === notaEnviada) return;
  notaEnviada = valor;
  const ok = await editarCampos(p, { nota: valor }, 'Anotação salva.');
  notaEnviada = null;
  if (ok) { notaSalvaEm = Date.now(); if (drawerId === id) desenharDrawer(); }
}

function blocoSituacao(p) {
  return secao('Situação', 'Ativo e Aguardando aparecem no Início e no wallpaper. Use “Aguardando” quando depender de outra pessoa.',
    h('div', { class: 'form-linha' },
      campo('Status', h('select', {
        class: 'input', 'data-k': 'pd-status', value: p.status,
        onchange: (e) => { const v = e.target.value; agendar(`status-${p.id}`, () => { const atual = projetoPorId(p.id); if (atual) mudarStatus(atual, v); }, 450); },
      }, Object.entries(STATUS).map(([k, rot]) => h('option', { value: k }, rot)))),
      h('div', { class: 'campo' },
        h('span', { class: 'campo-rot', id: 'pd-cor-rot' }, 'Cor'),
        h('div', { class: 'cores', role: 'radiogroup', 'aria-labelledby': 'pd-cor-rot' },
          Object.entries(CORES).map(([k, c]) => h('button', {
            type: 'button', role: 'radio', class: 'cor-btn', style: `--c:${c.hex}`, 'aria-checked': String(p.cor === k),
            'aria-label': c.nome, title: c.nome, 'data-k': `pd-cor-${k}`,
            onclick: () => { if (p.cor !== k) editarCampos(p, { cor: k }, `Cor: ${c.nome.toLowerCase()}.`); },
          }, p.cor === k ? icone('check', 14) : null))))),
    h('div', { class: 'switch-linha' },
      h('button', {
        type: 'button', role: 'switch', class: 'switch', 'aria-checked': String(p.mostrarNoWallpaper), 'data-k': 'pd-wall', id: 'pd-wall',
        onclick: () => editarCampos(p, { mostrarNoWallpaper: !p.mostrarNoWallpaper },
          p.mostrarNoWallpaper ? 'Não aparece mais no wallpaper.' : 'Agora aparece no wallpaper.'),
      }, h('span', { class: 'switch-trilho', 'aria-hidden': 'true' }, h('span', { class: 'switch-bola' })), 'Mostrar no wallpaper'),
      dica('Mostra a barra de progresso deste projeto no wallpaper (só para projetos ativos ou aguardando).')));
}

function blocoNota(p) {
  const recente = Date.now() - notaSalvaEm < 3000;
  return secao('Anotações', 'Escreva o estado atual: em que pé está, o que falta, com quem falar. Salva sozinho quando você sai do campo.',
    h('textarea', {
      class: 'input textarea', 'data-k': 'pd-nota', rows: 4, value: p.nota, 'aria-label': 'Anotações do projeto',
      placeholder: 'Em que pé está? O que falta? (salva sozinho)',
      onblur: (e) => { if (blurDoUsuario(e.target)) salvarNota(p.id, e.target.value); },
    }),
    h('p', { class: `salvo ${recente ? 'on' : ''}`, 'aria-live': 'polite' }, recente ? [icone('check', 14), 'salvo'] : null));
}

// ----- progresso -----

function mudarTipo(p, tipo) {
  const { pct } = progressoDe(p, estado.dia);
  const novo = { tipo };
  if (tipo === 'manual') novo.manual = pct ?? 0;
  if (tipo === 'contagem') { novo.feitos = 0; }
  return salvarProgresso(p, novo, `Agora o progresso é medido por ${TIPOS[tipo].nome.toLowerCase()}.`);
}

function editorEtapas(p) {
  const total = p.etapas.length;
  const addEtapa = async (e) => {
    e.preventDefault();
    const form = e.currentTarget;
    const inT = form.querySelector('[data-draft^="pd-etapa-texto:"]');
    const inP = form.querySelector('[data-draft^="pd-etapa-prazo:"]');
    const texto = inT.value.trim();
    if (!texto) { inT.focus(); return; }
    const id = novoId();
    const args = { projetoId: p.id, id, texto };
    if (dataValida(inP.value)) args.prazo = inP.value;
    inT.value = '';
    inP.value = '';
    const ok = await executar('adicionarEtapa', args, { msg: 'Etapa adicionada.', desfazer: [['removerEtapa', { projetoId: p.id, etapaId: id }]] });
    if (!ok) { inT.value = texto; if (args.prazo) inP.value = args.prazo; }
  };
  return h('div', { class: 'editor-prog' },
    total ? h('ul', { class: 'lista-etapas' }, p.etapas.map((e) => linhaEtapa(p, e)))
      : h('p', { class: 'card-sub', text: 'Nenhuma etapa ainda. Liste os passos do projeto, do primeiro ao último.' }),
    h('form', { class: 'add-linha', onsubmit: addEtapa, 'aria-label': 'Adicionar etapa' },
      h('input', { class: 'input', 'data-draft': `pd-etapa-texto:${p.id}`, placeholder: 'Nova etapa…', 'aria-label': 'Nova etapa', maxlength: 200, autocomplete: 'off' }),
      h('input', { class: 'input input-data', type: 'date', 'data-draft': `pd-etapa-prazo:${p.id}`, 'aria-label': 'Prazo da etapa (opcional)', title: 'Prazo (opcional)' }),
      h('button', { type: 'submit', class: 'btn btn-sec', 'data-k': 'pd-etapa-add' }, icone('mais', 15), 'Adicionar')),
    h('p', { class: 'nota-rodape', text: 'O % sai das etapas marcadas. Etapas com prazo aparecem nos próximos prazos do wallpaper.' }));
}

function linhaEtapa(p, e) {
  const idCk = `pd-et-ck-${e.id}`;
  const feitasDepois = (feita) => p.etapas.filter((x) => (x.id === e.id ? feita : x.feita)).length;
  const marcar = (feita) => executar('marcarEtapa', { projetoId: p.id, etapaId: e.id, feita }, {
    msg: feita ? `Etapa concluída · ${feitasDepois(true)}/${p.etapas.length}` : 'Etapa reaberta.',
    desfazer: [['marcarEtapa', { projetoId: p.id, etapaId: e.id, feita: !feita }]],
  });
  const commit = (valor) => {
    if (editandoEtapa !== e.id) return;
    editandoEtapa = null;
    const v = valor.trim();
    if (!v || v === e.texto) { desenharDrawer(); return; }
    executar('editarEtapa', { projetoId: p.id, etapaId: e.id, texto: v }, {
      msg: 'Etapa renomeada.', desfazer: [['editarEtapa', { projetoId: p.id, etapaId: e.id, texto: e.texto }]],
    });
  };
  const remover = async () => {
    const ok = await confirmar({ titulo: 'Excluir etapa?', texto: `“${e.texto}” sai da lista de etapas de ${p.nome}.` });
    if (!ok) return;
    const restaurar = { projetoId: p.id, id: e.id, texto: e.texto, feita: e.feita };
    if (dataValida(e.prazo)) restaurar.prazo = e.prazo;
    executar('removerEtapa', { projetoId: p.id, etapaId: e.id }, { msg: 'Etapa excluída.', desfazer: [['adicionarEtapa', restaurar]] });
  };
  const texto = editandoEtapa === e.id
    ? h('input', {
      class: 'input input-sm etapa-input', value: e.texto, 'data-k': `pd-et-ed-${e.id}`, 'aria-label': 'Texto da etapa', maxlength: 200,
      onkeydown: (ev) => {
        if (ev.key === 'Enter') { ev.preventDefault(); commit(ev.target.value); }
        if (ev.key === 'Escape') { ev.preventDefault(); ev.stopPropagation(); editandoEtapa = null; desenharDrawer(); drawerHost.querySelector(`[data-k="pd-et-tx-${CSS.escape(e.id)}"]`)?.focus(); }
      },
      onblur: (ev) => { if (blurDoUsuario(ev.target)) commit(ev.target.value); },
    })
    : h('button', {
      type: 'button', class: 'etapa-tx', 'data-k': `pd-et-tx-${e.id}`, title: 'Clique para editar',
      onclick: () => { editandoEtapa = e.id; desenharDrawer(); const inp = drawerHost.querySelector(`[data-k="pd-et-ed-${CSS.escape(e.id)}"]`); inp?.focus(); inp?.select(); },
    }, e.texto);
  const dias = dataValida(e.prazo) ? diasEntre(estado.dia, e.prazo) : null;
  return h('li', { class: `etapa ${e.feita ? 'feita' : ''}` },
    h('label', { class: 'ck-area' }, h('input', {
      type: 'checkbox', class: 'ck', id: idCk, 'data-k': idCk, checked: e.feita, 'aria-label': `Concluir etapa: ${e.texto}`,
      onchange: (ev) => marcar(ev.target.checked),
    })),
    h('div', { class: 'etapa-corpo' }, texto,
      dias !== null && !e.feita ? chipContagem(dias) : null),
    campoData({
      class: 'input input-data input-sm', valor: e.prazo, 'data-k': `pd-et-pz-${e.id}`,
      'aria-label': `Prazo da etapa ${e.texto}`, title: 'Prazo (opcional). Salva ao sair do campo ou com Enter.',
      aoConfirmar: (v) => executar('editarEtapa', { projetoId: p.id, etapaId: e.id, prazo: v || null }, {
        msg: v ? `Prazo: ${fmtCurto(v)}.` : 'Prazo removido.',
        desfazer: [['editarEtapa', { projetoId: p.id, etapaId: e.id, prazo: dataValida(e.prazo) ? e.prazo : null }]],
      }),
    }),
    botaoIcone('lixo', `Excluir etapa: ${e.texto}`, remover, { class: 'btn-icone-perigo' }));
}

function editorManual(p) {
  const valor = typeof p.progresso.manual === 'number' ? Math.round(p.progresso.manual) : 0;
  const saida = h('output', { class: 'slider-val', text: `${valor}%` });
  return h('div', { class: 'editor-prog' },
    h('div', { class: 'slider-linha' },
      h('input', {
        type: 'range', class: 'slider', min: 0, max: 100, step: 1, value: valor, 'data-k': 'pd-manual', 'aria-label': 'Porcentagem pronta',
        style: `--v:${valor}%`,
        oninput: (e) => { saida.textContent = `${e.target.value}%`; e.target.style.setProperty('--v', `${e.target.value}%`); },
        onchange: (e) => {
          const v = Number(e.target.value);
          agendar(`manual-${p.id}`, () => {
            const atual = projetoPorId(p.id);
            if (atual && atual.progresso.manual !== v) salvarProgresso(atual, { tipo: 'manual', manual: v }, `Progresso: ${v}%.`);
          }, 450);
        },
      }),
      saida),
    h('p', { class: 'nota-rodape', text: 'Arraste ou use as setas do teclado. Salva quando você solta.' }));
}

// Contagem: cada clique/edição parte do valor mais novo (inclusive o que ainda está sendo salvo),
// e as gravações do mesmo projeto vão em fila, na ordem. Assim dois "+" rápidos somam 2 e
// mudar "feitos" e logo depois "total" mantém os dois.
const contagemPendente = new Map(); // id do projeto -> progresso ainda não confirmado pelo servidor
const filaContagem = new Map(); // id do projeto -> Promise da última gravação

function lerContagem(g) {
  return {
    feitos: Number(g?.feitos) || 0,
    total: Number(g?.total) > 0 ? Number(g.total) : '',
    unidade: typeof g?.unidade === 'string' ? g.unidade : '',
  };
}
const contagemAtual = (id) => contagemPendente.get(id) || projetoPorId(id)?.progresso || {};

function salvarContagem(id, mudanca) {
  const atual = projetoPorId(id);
  if (!atual) return Promise.resolve(false);
  const antes = contagemAtual(id);
  const base = lerContagem(antes);
  const mud = mudanca(base);
  const novo = { tipo: 'contagem', feitos: base.feitos, unidade: base.unidade, ...mud };
  if (base.total !== '' && !('total' in mud)) novo.total = base.total;
  if (novo.total === '' || novo.total === undefined) delete novo.total;
  if (!novo.unidade) delete novo.unidade;
  const txt = novo.total ? `Contagem: ${novo.feitos}/${novo.total}${novo.unidade ? ` ${novo.unidade}` : ''}.` : 'Contagem atualizada.';
  contagemPendente.set(id, novo);
  if (drawerId === id) desenharDrawer(); // mostra o novo número na hora
  const anterior = filaContagem.get(id) || Promise.resolve();
  const vez = anterior
    .then(() => salvarProgresso({ ...atual, progresso: antes }, novo, txt))
    .finally(() => {
      if (filaContagem.get(id) === vez) filaContagem.delete(id);
      if (contagemPendente.get(id) === novo) {
        contagemPendente.delete(id);
        if (drawerId === id) desenharDrawer();
      }
    });
  filaContagem.set(id, vez);
  return vez;
}

function editorContagem(p) {
  const { feitos, total, unidade } = lerContagem(contagemAtual(p.id));
  const salvar = (mudanca) => salvarContagem(p.id, mudanca);
  const numero = (v) => (v === '' ? NaN : Number(v));
  return h('div', { class: 'editor-prog' },
    h('div', { class: 'contagem' },
      h('div', { class: 'stepper', role: 'group', 'aria-label': 'Feitos' },
        h('button', { type: 'button', class: 'btn-icone', 'aria-label': 'Menos um', 'data-k': 'pd-menos', disabled: feitos <= 0, onclick: () => salvar((b) => ({ feitos: Math.max(0, b.feitos - 1) })) }, icone('menos', 16)),
        h('input', {
          class: 'input input-num', type: 'number', min: 0, step: 1, value: feitos, 'data-k': 'pd-feitos', 'aria-label': 'Quantos já foram feitos',
          onchange: (e) => { const n = numero(e.target.value); if (!Number.isFinite(n) || n < 0) { e.target.value = feitos; toast('Use um número igual ou maior que zero.', { erro: true }); return; } agendar(`feitos-${p.id}`, () => salvar(() => ({ feitos: n })), 450); },
        }),
        h('button', { type: 'button', class: 'btn-icone', 'aria-label': 'Mais um', 'data-k': 'pd-mais', onclick: () => salvar((b) => ({ feitos: b.total !== '' ? Math.min(b.total, b.feitos + 1) : b.feitos + 1 })) }, icone('mais', 16))),
      h('span', { class: 'contagem-de', text: 'de' }),
      h('input', {
        class: 'input input-num', type: 'number', min: 1, step: 1, value: total, placeholder: 'total', 'data-k': 'pd-total', 'aria-label': 'Total',
        onchange: (e) => { const n = numero(e.target.value); if (!Number.isFinite(n) || n <= 0) { e.target.value = total; toast('O total precisa ser maior que zero.', { erro: true }); return; } agendar(`total-${p.id}`, () => salvar(() => ({ total: n })), 450); },
      }),
      h('input', {
        class: 'input input-unidade', value: unidade, placeholder: 'ex.: sprints', 'data-k': 'pd-unidade', 'aria-label': 'Unidade (opcional)', maxlength: 30,
        onchange: (e) => { const u = e.target.value.trim(); salvar(() => ({ unidade: u })); },
      })),
    h('p', { class: 'nota-rodape', text: 'Use + e − sempre que avançar. Ex.: 4 de 17 sprints.' }));
}

function editorPeriodo(p) {
  const g = p.progresso;
  const inicio = dataValida(g.inicio) ? g.inicio : '';
  const fim = dataValida(g.fim) ? g.fim : '';
  const salvar = (mud) => {
    const novo = { tipo: 'periodo' };
    const i = 'inicio' in mud ? mud.inicio : inicio;
    const f = 'fim' in mud ? mud.fim : fim;
    if (i) novo.inicio = i;
    if (f) novo.fim = f;
    if (i && f && f <= i) { toast('A data de fim precisa ser depois do início.', { erro: true }); desenharDrawer(); return; }
    salvarProgresso(p, novo, 'Período atualizado.');
  };
  const total = diasEntre(inicio, fim);
  const passados = diasEntre(inicio, estado.dia);
  let info = 'Escolha quando começa e quando termina.';
  if (total > 0) {
    if (passados < 0) info = `Começa ${diasEntre(estado.dia, inicio) === 1 ? 'amanhã' : `em ${-passados} dias`}.`;
    else if (passados >= total) info = 'O período já terminou.';
    else info = `Hoje é o dia ${passados + 1} de ${total + 1}. Faltam ${total - passados} dias.`;
  }
  return h('div', { class: 'editor-prog' },
    h('div', { class: 'form-linha' },
      campo('Início', campoData({ class: 'input', valor: inicio, 'data-k': 'pd-ini', aoConfirmar: (v) => salvar({ inicio: v }) })),
      campo('Fim', campoData({ class: 'input', valor: fim, 'data-k': 'pd-fim', aoConfirmar: (v) => salvar({ fim: v }) }))),
    h('p', { class: 'nota-rodape', text: info }));
}

function blocoProgresso(p) {
  const { pct, rotulo } = progressoDe(p, estado.dia);
  const tipo = p.progresso.tipo;
  const editor = { etapas: editorEtapas, manual: editorManual, contagem: editorContagem, periodo: editorPeriodo }[tipo] || editorManual;
  return secao('Progresso', null,
    h('div', { class: 'prog-resumo' },
      h('span', { class: 'prog-pct', text: pct !== null ? `${pct}%` : '—' }),
      h('div', { class: 'prog-barra' }, barra(pct, `Progresso de ${p.nome}`), h('span', { class: 'linha-sub', text: rotulo }))),
    h('div', { class: 'tipo-linha' },
      h('label', { class: 'campo-rot', for: 'pd-tipo' }, 'Medido por'),
      h('select', {
        class: 'input input-sm', id: 'pd-tipo', 'data-k': 'pd-tipo', value: tipo,
        onchange: (e) => { const v = e.target.value; agendar(`tipo-${p.id}`, () => { const atual = projetoPorId(p.id); if (atual && atual.progresso.tipo !== v) mudarTipo(atual, v); }, 450); },
      }, Object.entries(TIPOS).map(([k, t]) => h('option', { value: k }, t.nome))),
      h('span', { class: 'tipo-explica', text: TIPOS[tipo]?.explica || '' })),
    editor(p));
}

// ----- metas -----

export async function editarMeta(p, pr) {
  const inT = h('input', { class: 'input', value: pr.texto, maxlength: 200, autofocus: true });
  const inD = h('input', { class: 'input', type: 'date', value: dataValida(pr.data) ? pr.data : '' });
  const erro = h('p', { class: 'campo-erro', role: 'alert' });
  const v = await modal({
    titulo: 'Editar meta',
    corpo: h('div', { class: 'form-grade' }, campo('Meta', inT), campo('Data', inD), erro),
    botoes: [{ rotulo: 'Cancelar', valor: null, tipo: 'sec' }, { rotulo: 'Salvar', valor: true, tipo: 'pri', submit: true }],
    validar: () => {
      if (!inT.value.trim()) { erro.textContent = 'Escreva a meta.'; inT.focus(); return null; }
      if (!dataValida(inD.value)) { erro.textContent = 'Escolha uma data.'; inD.focus(); return null; }
      return { texto: inT.value.trim(), data: inD.value };
    },
  });
  if (!v) return;
  const novos = {};
  const antigos = {};
  if (v.texto !== pr.texto) { novos.texto = v.texto; antigos.texto = pr.texto; }
  if (v.data !== pr.data) { novos.data = v.data; if (dataValida(pr.data)) antigos.data = pr.data; }
  if (!Object.keys(novos).length) return;
  await executar('editarPrazo', { projetoId: p.id, prazoId: pr.id, ...novos }, {
    msg: 'Meta atualizada.',
    desfazer: Object.keys(antigos).length ? [['editarPrazo', { projetoId: p.id, prazoId: pr.id, ...antigos }]] : null,
  });
}

export async function excluirMeta(p, pr) {
  const ok = await confirmar({ titulo: 'Excluir meta?', texto: `“${pr.texto}” sai de ${p.nome}, do Início e do wallpaper.` });
  if (!ok) return;
  const desfazer = dataValida(pr.data) ? [['adicionarPrazo', { projetoId: p.id, id: pr.id, texto: pr.texto, data: pr.data, feito: pr.feito }]] : null;
  await executar('removerPrazo', { projetoId: p.id, prazoId: pr.id }, { msg: 'Meta excluída.', desfazer });
}

export function marcarMeta(p, pr, feito) {
  return executar('marcarPrazo', { projetoId: p.id, prazoId: pr.id, feito }, {
    msg: feito ? 'Meta concluída! Uma a menos.' : 'Meta reaberta.',
    desfazer: [['marcarPrazo', { projetoId: p.id, prazoId: pr.id, feito: !feito }]],
  });
}

function blocoMetas(p) {
  const metas = [...p.prazos].sort((a, b) => (a.feito - b.feito) || String(a.data).localeCompare(String(b.data)));
  const add = async (e) => {
    e.preventDefault();
    const form = e.currentTarget;
    const inT = form.querySelector('[data-draft^="pd-meta-texto:"]');
    const inD = form.querySelector('[data-draft^="pd-meta-data:"]');
    const texto = inT.value.trim();
    if (!texto) { inT.focus(); return; }
    if (!dataValida(inD.value)) { toast('Escolha a data da meta.', { erro: true }); inD.focus(); return; }
    const id = novoId();
    const data = inD.value;
    inT.value = '';
    inD.value = '';
    const ok = await executar('adicionarPrazo', { projetoId: p.id, id, texto, data }, {
      msg: 'Meta criada.', desfazer: [['removerPrazo', { projetoId: p.id, prazoId: id }]],
    });
    if (!ok) { inT.value = texto; inD.value = data; }
  };
  return secao('Metas', 'Metas são datas importantes do projeto (ex.: “API no ar até 27/12”). As próximas aparecem no Início, na aba Metas e no wallpaper.',
    metas.length ? h('ul', { class: 'lista-metas' }, metas.map((pr) => {
      const idCk = `pd-mt-${pr.id}`;
      const dias = diasEntre(estado.dia, pr.data);
      return h('li', { class: `meta ${pr.feito ? 'feita' : ''}` },
        h('label', { class: 'ck-area' }, h('input', { type: 'checkbox', class: 'ck', id: idCk, 'data-k': idCk, checked: pr.feito, onchange: (e) => marcarMeta(p, pr, e.target.checked) })),
        h('div', { class: 'meta-corpo' },
          h('label', { class: 'meta-tx', for: idCk, text: pr.texto }),
          h('span', { class: 'linha-sub', text: fmtCurto(pr.data) })),
        !pr.feito ? chipContagem(dias) : null,
        h('div', { class: 'acoes' },
          botaoIcone('lapis', `Editar meta: ${pr.texto}`, () => editarMeta(p, pr)),
          botaoIcone('lixo', `Excluir meta: ${pr.texto}`, () => excluirMeta(p, pr), { class: 'btn-icone-perigo' })));
    })) : h('p', { class: 'card-sub', text: 'Nenhuma meta ainda. Tem alguma data importante chegando?' }),
    h('form', { class: 'add-linha', onsubmit: add, 'aria-label': 'Adicionar meta' },
      h('input', { class: 'input', 'data-draft': `pd-meta-texto:${p.id}`, placeholder: 'Nova meta…', 'aria-label': 'Nova meta', maxlength: 200, autocomplete: 'off' }),
      h('input', { class: 'input input-data', type: 'date', 'data-draft': `pd-meta-data:${p.id}`, 'aria-label': 'Data da meta', min: estado.dia }),
      h('button', { type: 'submit', class: 'btn btn-sec', 'data-k': 'pd-meta-add' }, icone('mais', 15), 'Adicionar')));
}

function blocoTarefas(p) {
  const pend = estado.dados.tarefas.filter((t) => t.projetoId === p.id && !t.feita)
    .sort((a, b) => String(a.data).localeCompare(String(b.data)));
  const feitas = estado.dados.tarefas.filter((t) => t.projetoId === p.id && t.feita).length;
  const add = async (e) => {
    e.preventDefault();
    const form = e.currentTarget;
    const inT = form.querySelector('[data-draft^="pd-tarefa-texto:"]');
    const inD = form.querySelector('[data-draft^="pd-tarefa-data:"]');
    const texto = inT.value.trim();
    if (!texto) { inT.focus(); return; }
    const data = dataValida(inD.value) ? inD.value : estado.dia;
    const id = novoId();
    inT.value = '';
    const ok = await executar('adicionarTarefa', { id, texto, data, projetoId: p.id }, {
      msg: 'Tarefa adicionada ao projeto.', desfazer: [['removerTarefa', { id }]],
    });
    if (!ok) inT.value = texto;
  };
  return secao('Tarefas', 'Tarefas soltas ligadas a este projeto. Elas aparecem na aba Hoje no dia marcado.',
    pend.length ? h('ul', { class: 'lista-tarefas' }, pend.map((t) => linhaTarefa(t, { prefixo: 'pd', mostrarData: true, semProjeto: true })))
      : h('p', { class: 'card-sub', text: feitas ? `Nenhuma tarefa pendente. ${feitas} já ${feitas === 1 ? 'foi concluída' : 'foram concluídas'}.` : 'Nenhuma tarefa ligada a este projeto.' }),
    h('form', { class: 'add-linha', onsubmit: add, 'aria-label': 'Adicionar tarefa ao projeto' },
      h('input', { class: 'input', 'data-draft': `pd-tarefa-texto:${p.id}`, placeholder: 'Nova tarefa deste projeto…', 'aria-label': 'Nova tarefa deste projeto', maxlength: 300, autocomplete: 'off' }),
      h('input', { class: 'input input-data', type: 'date', 'data-draft': `pd-tarefa-data:${p.id}`, value: estado.dia, min: estado.dia, 'aria-label': 'Data da tarefa' }),
      h('button', { type: 'submit', class: 'btn btn-sec', 'data-k': 'pd-tarefa-add' }, icone('mais', 15), 'Adicionar')));
}

function rodape(p) {
  const botoes = [];
  if (p.status === 'ideia') botoes.push(h('button', { type: 'button', class: 'btn btn-pri', 'data-k': 'pd-comecar', onclick: () => comecar(p) }, icone('play', 15), 'Começar projeto'));
  if (p.status === 'ativo' || p.status === 'aguardando') {
    botoes.push(h('button', { type: 'button', class: 'btn btn-sec', 'data-k': 'pd-concluir', onclick: () => mudarStatus(p, 'concluido', `“${p.nome}” concluído. Parabéns${estado.nome ? `, ${estado.nome}` : ''}!`) }, icone('trofeu', 15), 'Marcar como concluído'));
  }
  if (p.status === 'concluido') botoes.push(h('button', { type: 'button', class: 'btn btn-sec', 'data-k': 'pd-reabrir', onclick: () => mudarStatus(p, 'ativo', 'Projeto reaberto.') }, 'Reabrir projeto'));
  if (p.status === 'arquivado') botoes.push(h('button', { type: 'button', class: 'btn btn-sec', 'data-k': 'pd-desarquivar', onclick: () => mudarStatus(p, 'ativo', 'Projeto desarquivado. Ele voltou para Ativos.') }, 'Desarquivar'));
  else botoes.push(h('button', { type: 'button', class: 'btn btn-fantasma', 'data-k': 'pd-arquivar', onclick: () => arquivar(p) }, icone('arquivo', 15), 'Arquivar'));
  return h('footer', { class: 'drawer-rodape' }, botoes);
}

function conteudoDrawer(p) {
  return h('div', { class: 'drawer-in', style: `--cor:${corDe(p)}` },
    h('header', { class: 'drawer-topo' },
      ponto(p, 12),
      h('input', {
        class: 'titulo-input', 'data-k': 'pd-nome', value: p.nome, 'aria-label': 'Nome do projeto', maxlength: 120,
        onchange: (e) => salvarNome(p, e.target),
        onkeydown: (e) => { if (e.key === 'Enter') { e.preventDefault(); e.target.blur(); } },
      }),
      badgeStatus(p.status),
      botaoIcone('x', 'Fechar detalhes', () => drawer.close(), { attrs: { 'data-k': 'pd-fechar' } })),
    h('div', { class: 'drawer-corpo', 'data-scroll': 'pd' },
      blocoSituacao(p),
      blocoNota(p),
      blocoProgresso(p),
      blocoMetas(p),
      blocoTarefas(p)),
    rodape(p));
}
