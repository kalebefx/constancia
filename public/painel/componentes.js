// Peças reutilizadas por várias abas: linha de tarefa, ações de tarefa, seletor de projeto, ponto de cor.
import {
  h, icone, botaoIcone, modal, confirmar, campo, abrirMenu, itemMenu, fecharMenu,
  somarDias, proximaSegunda, fmtCurto, rotuloDia, dataValida,
} from './ui.js';
import { estado, executar, projetoPorId, projetosSelecionaveis, corDe, STATUS } from './estado.js';

export function ponto(p, tam = 9) {
  return h('span', { class: 'ponto', style: `--cor:${corDe(p)};--tam:${tam}px`, 'aria-hidden': 'true' });
}

export function badgeStatus(status) {
  return h('span', { class: `badge badge-${status}`, text: STATUS[status] || status });
}

export function chipProjeto(projetoId, { abrir } = {}) {
  const p = projetoId ? projetoPorId(projetoId) : null;
  if (!p) return null;
  if (abrir) {
    return h('button', { type: 'button', class: 'chip chip-proj chip-link', onclick: () => abrir(p.id), title: `Abrir ${p.nome}` }, ponto(p, 7), p.nome);
  }
  return h('span', { class: 'chip chip-proj' }, ponto(p, 7), p.nome);
}

/** <select> de projeto. `valor` '' = sem projeto. */
export function seletorProjeto({ valor = '', onchange, rotuloVazio = 'Sem projeto', obrigatorio = false, k, id, status }) {
  const projs = projetosSelecionaveis(status);
  // garante que o projeto atual apareça mesmo se arquivado/concluído
  const atual = valor && !projs.some((p) => p.id === valor) ? projetoPorId(valor) : null;
  const opcoes = [
    obrigatorio ? null : h('option', { value: '' }, rotuloVazio),
    ...projs.map((p) => h('option', { value: p.id }, p.status === 'ativo' ? p.nome : `${p.nome} (${STATUS[p.status].toLowerCase()})`)),
    atual ? h('option', { value: atual.id }, `${atual.nome} (${STATUS[atual.status].toLowerCase()})`) : null,
  ];
  return h('select', { class: 'input', 'aria-label': 'Projeto', value: valor, onchange, 'data-k': k, id }, opcoes);
}

// ---------- ações de tarefa ----------

export function argsRestaurarTarefa(t) {
  const a = { id: t.id, texto: t.texto, data: t.data, prioridade: t.prioridade || 'normal', feita: !!t.feita, adiamentos: t.adiamentos || 0 };
  if (t.projetoId && projetoPorId(t.projetoId)) a.projetoId = t.projetoId;
  return a;
}

export function marcarTarefa(t, feita, dia = estado.dia) {
  if (t.recorrente) {
    return executar('marcarRecorrente', { id: t.id, data: dia, feita }, {
      msg: feita ? mensagemConclusao(t) : 'Tarefa da rotina desmarcada.',
      desfazer: [['marcarRecorrente', { id: t.id, data: dia, feita: !feita }]],
    });
  }
  return executar('marcarTarefa', { id: t.id, feita }, {
    msg: feita ? mensagemConclusao(t) : 'Tarefa reaberta.',
    desfazer: [['marcarTarefa', { id: t.id, feita: !feita }]],
  });
}

function mensagemConclusao(t) {
  const doDia = estado.hoje.tarefas;
  const eraDeHoje = doDia.some((x) => x.id === t.id);
  if (eraDeHoje) {
    const faltam = doDia.filter((x) => !x.feita && x.id !== t.id).length;
    if (faltam === 0) return `Tudo feito por hoje. Mandou bem${estado.nome ? `, ${estado.nome}` : ''}!`;
    return `Concluída! ${faltam === 1 ? 'Falta só 1' : `Faltam ${faltam}`} hoje.`;
  }
  return 'Tarefa concluída.';
}

export async function editarTarefa(t) {
  const tAtual = estado.dados.tarefas.find((x) => x.id === t.id) || t;
  let projetoSel = tAtual.projetoId && projetoPorId(tAtual.projetoId) ? tAtual.projetoId : '';
  // (projetoSel muda conforme o <select>; o valor original é recalculado na comparação abaixo)
  const inTexto = h('input', { class: 'input', value: tAtual.texto, required: true, autofocus: true, maxlength: 300 });
  const inData = h('input', { class: 'input', type: 'date', value: dataValida(tAtual.data) ? tAtual.data : estado.dia, required: true });
  const sel = seletorProjeto({ valor: projetoSel, onchange: (e) => { projetoSel = e.target.value; } });
  const ckPrio = h('input', { type: 'checkbox', class: 'ck', checked: tAtual.prioridade === 'alta' });
  const erro = h('p', { class: 'campo-erro', role: 'alert' });
  const corpo = h('div', { class: 'form-grade' },
    campo('O que precisa ser feito', inTexto),
    h('div', { class: 'form-linha' }, campo('Data', inData), campo('Projeto', sel)),
    h('label', { class: 'check-linha' }, ckPrio, h('span', null, icone('bandeira', 15), ' Prioridade alta')),
    erro);
  const v = await modal({
    titulo: 'Editar tarefa',
    corpo,
    botoes: [{ rotulo: 'Cancelar', valor: null, tipo: 'sec' }, { rotulo: 'Salvar', valor: true, tipo: 'pri', submit: true }],
    validar: () => {
      if (!inTexto.value.trim()) { erro.textContent = 'Escreva o que precisa ser feito.'; inTexto.focus(); return null; }
      if (!dataValida(inData.value)) { erro.textContent = 'Escolha uma data válida.'; inData.focus(); return null; }
      return { texto: inTexto.value.trim(), data: inData.value, projetoId: projetoSel, prioridade: ckPrio.checked ? 'alta' : 'normal' };
    },
  });
  if (!v) return;
  const novos = {};
  const antigos = {};
  if (v.texto !== tAtual.texto) { novos.texto = v.texto; antigos.texto = tAtual.texto; }
  if (v.data !== tAtual.data) { novos.data = v.data; antigos.data = tAtual.data; }
  if (v.prioridade !== tAtual.prioridade) { novos.prioridade = v.prioridade; antigos.prioridade = tAtual.prioridade; }
  const projAntigo = tAtual.projetoId && projetoPorId(tAtual.projetoId) ? tAtual.projetoId : '';
  if (v.projetoId !== projAntigo) {
    novos.projetoId = v.projetoId || null;
    antigos.projetoId = projAntigo || null;
  }
  if (!Object.keys(novos).length) return;
  await executar('editarTarefa', { id: t.id, ...novos }, {
    msg: 'Tarefa atualizada.',
    desfazer: dataValida(antigos.data ?? tAtual.data) ? [['editarTarefa', { id: t.id, ...antigos }]] : null,
  });
}

export async function excluirTarefa(t) {
  const tAtual = estado.dados.tarefas.find((x) => x.id === t.id) || t;
  const ok = await confirmar({
    titulo: 'Excluir tarefa?',
    texto: `“${tAtual.texto}” vai sumir da sua lista. Se mudar de ideia, dá pra desfazer logo em seguida.`,
  });
  if (!ok) return;
  await executar('removerTarefa', { id: t.id }, {
    msg: 'Tarefa excluída.',
    desfazer: dataValida(tAtual.data) ? [['adicionarTarefa', argsRestaurarTarefa(tAtual)]] : null,
  });
}

export function adiarTarefa(t, para) {
  const tAtual = estado.dados.tarefas.find((x) => x.id === t.id) || t;
  const n = (tAtual.adiamentos || 0) + 1;
  const extra = n >= 3 ? ` Já são ${n} adiamentos: vale repensar ou quebrar essa tarefa?` : '';
  return executar('adiarTarefa', { id: t.id, para }, {
    msg: `Adiada para ${rotuloDia(para, estado.dia)}.${extra}`,
    desfazer: dataValida(tAtual.data) ? [['editarTarefa', { id: t.id, data: tAtual.data, adiamentos: tAtual.adiamentos || 0 }]] : null,
  });
}

export function menuAdiar(botao, t) {
  const hoje = estado.dia;
  const base = dataValida(t.data) && t.data > hoje ? t.data : hoje;
  const seguinte = somarDias(base, 1);
  const segunda = proximaSegunda(base);
  const inData = h('input', { type: 'date', class: 'input input-sm', min: hoje, 'aria-label': 'Escolher data', value: somarDias(base, 2) });
  const itens = [
    itemMenu('seta', base === hoje ? 'Amanhã' : 'Dia seguinte', fmtCurto(seguinte), () => adiarTarefa(t, seguinte)),
    segunda !== seguinte ? itemMenu('relogio', 'Próxima segunda', fmtCurto(segunda), () => adiarTarefa(t, segunda)) : null,
    h('div', { class: 'menu-sep', role: 'separator' }),
    h('form', {
      class: 'menu-data',
      onsubmit: (e) => {
        e.preventDefault();
        if (!dataValida(inData.value)) { inData.focus(); return; }
        fecharMenu(true);
        adiarTarefa(t, inData.value);
      },
    }, h('span', { class: 'menu-data-rot', text: 'Escolher data' }), inData, h('button', { type: 'submit', class: 'btn btn-pri btn-sm' }, 'Adiar')),
  ];
  abrirMenu(botao, 'Adiar tarefa', itens);
}

/**
 * Linha de tarefa com checkbox e ações. `t` pode vir de /api/hoje (com recorrente) ou de dados.tarefas.
 * opções: prefixo (ids únicos), mostrarData, dia (para recorrentes), abrirProjeto, semProjeto.
 */
export function linhaTarefa(t, { prefixo = 't', mostrarData = false, abrirProjeto, semProjeto = false, extra } = {}) {
  const idCk = `${prefixo}-ck-${t.recorrente ? 'r' : 't'}-${t.id}`;
  const alta = t.prioridade === 'alta';
  const meta = h('div', { class: 'tarefa-meta' },
    alta && !t.feita ? h('span', { class: 'chip chip-alta' }, icone('bandeira', 13), 'prioridade') : null,
    t.recorrente ? h('span', { class: 'chip' }, icone('repetir', 13), 'rotina') : null,
    mostrarData && t.data ? h('span', { class: 'chip chip-mono', text: rotuloDia(t.data, estado.dia) }) : null,
    !semProjeto ? chipProjeto(t.projetoId, { abrir: abrirProjeto }) : null,
    (t.adiamentos || 0) > 0 && !t.feita
      ? h('span', { class: `chip chip-mono ${t.adiamentos >= 3 ? 'chip-aviso' : ''}`, title: `Adiada ${t.adiamentos} vez(es)` }, `adiada ${t.adiamentos}×`)
      : null,
    extra || null);
  const acoes = t.recorrente ? null : h('div', { class: 'acoes' },
    !t.feita ? h('button', {
      type: 'button', class: 'btn-icone', 'aria-label': `Adiar: ${t.texto}`, title: 'Adiar', 'aria-haspopup': 'true', 'aria-expanded': 'false',
      onclick: (e) => menuAdiar(e.currentTarget, t),
    }, icone('relogio', 17)) : null,
    botaoIcone('lapis', `Editar: ${t.texto}`, () => editarTarefa(t)),
    botaoIcone('lixo', `Excluir: ${t.texto}`, () => excluirTarefa(t), { class: 'btn-icone-perigo' }));
  return h('li', { class: `tarefa ${t.feita ? 'feita' : ''} ${alta && !t.feita ? 'alta' : ''}` },
    h('label', { class: 'ck-area' },
      h('input', {
        type: 'checkbox', class: 'ck', id: idCk, checked: !!t.feita, 'data-k': idCk,
        onchange: (e) => marcarTarefa(t, e.target.checked),
      })),
    h('div', { class: 'tarefa-corpo' },
      h('label', { class: 'tarefa-tx', for: idCk, text: t.texto }),
      meta.childNodes.length ? meta : null),
    acoes);
}
