// Aba Hoje: tarefas do dia, atrasadas, próximos 7 dias e a rotina (tarefas que se repetem).
import {
  h, icone, cabecalho, vazio, dica, botaoIcone, confirmar, novoId,
  somarDias, fmtDiaLongo, rotuloDia, dataValida, NOMES_DIAS,
} from '../ui.js';
import { estado, executar, executarLote, projetoPorId } from '../estado.js';
import { linhaTarefa, seletorProjeto, chipProjeto } from '../componentes.js';
import { abrirProjeto } from './projetos.js';

let redesenhar = () => {};
let quando = 'hoje';
let projetoSel = '';
let prioridadeAlta = false;
let recDias = new Set([0, 1, 2, 3, 4, 5, 6]);
let recProjeto = '';
let pedirFoco = false;

export function iniciar(ctx) { redesenhar = ctx.redesenhar; }

export function aoEntrar(sub) {
  if (sub === 'nova') { pedirFoco = true; tentarFoco(); }
}

function tentarFoco() {
  if (!pedirFoco) return;
  const el = document.querySelector('[data-draft="hoje-texto"]');
  if (el) { pedirFoco = false; el.focus(); }
}

function focarQuickAdd(novoQuando) {
  if (novoQuando) quando = novoQuando;
  pedirFoco = true;
  redesenhar();
  tentarFoco();
}

// ---------- adicionar ----------

function dataEscolhida(form) {
  if (quando === 'hoje') return estado.dia;
  if (quando === 'amanha') return somarDias(estado.dia, 1);
  return form.querySelector('[data-draft="hoje-data"]')?.value || '';
}

async function adicionar(e) {
  e.preventDefault();
  const form = e.currentTarget;
  const input = form.querySelector('[data-draft="hoje-texto"]');
  const texto = input.value.trim();
  const msgErro = form.querySelector('.campo-erro');
  msgErro.textContent = '';
  if (!texto) { msgErro.textContent = 'Escreva o que precisa fazer.'; input.focus(); return; }
  const data = dataEscolhida(form);
  if (!dataValida(data)) { msgErro.textContent = 'Escolha a data no campo ao lado.'; form.querySelector('[data-draft="hoje-data"]')?.focus(); return; }
  const id = novoId();
  const args = { id, texto, data, prioridade: prioridadeAlta ? 'alta' : 'normal' };
  if (projetoSel && projetoPorId(projetoSel)) args.projetoId = projetoSel;
  input.value = '';
  const ok = await executar('adicionarTarefa', args, {
    msg: data === estado.dia ? 'Tarefa adicionada para hoje.' : `Tarefa adicionada para ${rotuloDia(data, estado.dia)}.`,
    desfazer: [['removerTarefa', { id }]],
  });
  if (!ok) input.value = texto;
  else { prioridadeAlta = false; redesenhar(); }
}

function botaoSeg(valor, rotulo) {
  return h('button', {
    type: 'button', class: 'seg-btn', 'aria-pressed': String(quando === valor), 'data-k': `hoje-quando-${valor}`,
    onclick: () => { quando = valor; redesenhar(); if (valor === 'data') document.querySelector('[data-draft="hoje-data"]')?.focus(); },
  }, rotulo);
}

function formAdicionar() {
  return h('form', { class: 'card quick-card', onsubmit: adicionar, 'aria-label': 'Adicionar tarefa' },
    h('div', { class: 'quick' },
      h('span', { class: 'quick-ic' }, icone('mais', 18)),
      h('input', { class: 'quick-input', 'data-draft': 'hoje-texto', placeholder: 'O que você precisa fazer? (ex.: revisar TreeMap)', 'aria-label': 'Nova tarefa', maxlength: 300, autocomplete: 'off' }),
      h('button', { type: 'submit', class: 'btn btn-pri', 'data-k': 'hoje-add' }, 'Adicionar')),
    h('div', { class: 'quick-opcoes' },
      h('div', { class: 'seg', role: 'group', 'aria-label': 'Quando' }, botaoSeg('hoje', 'Hoje'), botaoSeg('amanha', 'Amanhã'), botaoSeg('data', 'Outra data')),
      h('input', {
        type: 'date', class: 'input input-sm', 'data-draft': 'hoje-data', min: estado.dia, 'aria-label': 'Data da tarefa',
        hidden: quando !== 'data', value: somarDias(estado.dia, 2),
      }),
      seletorProjeto({ valor: projetoSel, onchange: (e) => { projetoSel = e.target.value; }, k: 'hoje-proj' }),
      h('button', {
        type: 'button', class: `btn-toggle ${prioridadeAlta ? 'on' : ''}`, 'aria-pressed': String(prioridadeAlta),
        onclick: () => { prioridadeAlta = !prioridadeAlta; redesenhar(); }, 'data-k': 'hoje-prio',
      }, icone('bandeira', 15), 'Prioridade'),
      h('p', { class: 'campo-erro', role: 'alert' })));
}

// ---------- listas ----------

function enriquecer(t) {
  const base = estado.dados.tarefas.find((x) => x.id === t.id);
  if (t.recorrente || !base) return { ...t, prioridade: 'normal', adiamentos: 0 };
  return { ...base, ...t, prioridade: base.prioridade, adiamentos: base.adiamentos, data: base.data };
}

function ordenar(lista) {
  const peso = (t) => (t.feita ? 2 : t.prioridade === 'alta' ? 0 : 1);
  return lista.map((t, i) => ({ t, i })).sort((a, b) => peso(a.t) - peso(b.t) || a.i - b.i).map((x) => x.t);
}

function secaoAtrasadas() {
  const dia = estado.dia;
  const atrasadas = estado.dados.tarefas
    .filter((t) => !t.feita && dataValida(t.data) && t.data < dia)
    .sort((a, b) => (a.data < b.data ? -1 : 1));
  if (!atrasadas.length) return null;
  const trazerTodas = () => executarLote(
    atrasadas.map((t) => ['adiarTarefa', { id: t.id, para: dia }]),
    {
      msg: `${atrasadas.length === 1 ? 'Tarefa trazida' : `${atrasadas.length} tarefas trazidas`} pra hoje.`,
      desfazer: atrasadas.map((t) => ['editarTarefa', { id: t.id, data: t.data, adiamentos: t.adiamentos }]),
    },
  );
  return h('section', { class: 'card card-aviso', 'aria-labelledby': 'hoje-atr' },
    h('div', { class: 'card-topo' },
      h('h3', { class: 'card-titulo', id: 'hoje-atr' }, icone('alerta', 17), 'Ficaram pra trás'),
      h('button', { type: 'button', class: 'btn btn-sec btn-sm', onclick: trazerTodas }, icone('seta', 15), atrasadas.length > 1 ? 'Trazer todas pra hoje' : 'Trazer pra hoje')),
    h('p', { class: 'card-sub', text: 'Tarefas de dias anteriores que não foram marcadas. Traga pra hoje, adie, ou exclua se não fizer mais sentido.' }),
    h('ul', { class: 'lista-tarefas' }, atrasadas.map((t) => linhaTarefa(t, { prefixo: 'atr', mostrarData: true, abrirProjeto }))));
}

function secaoHoje() {
  const lista = ordenar(estado.hoje.tarefas.map(enriquecer));
  const feitas = lista.filter((t) => t.feita).length;
  return h('section', { class: 'card', 'aria-labelledby': 'hoje-lista' },
    h('div', { class: 'card-topo' },
      h('h3', { class: 'card-titulo', id: 'hoje-lista' }, icone('hoje', 17), `${fmtDiaLongo(estado.dia)} · tarefas`),
      lista.length ? h('span', { class: 'contador', text: `${feitas} de ${lista.length} feitas` }) : null),
    lista.length
      ? h('ul', { class: 'lista-tarefas' }, lista.map((t) => linhaTarefa(t, { prefixo: 'hj', abrirProjeto })))
      : vazio({
        icone: 'hoje',
        titulo: 'Nenhuma tarefa pra hoje.',
        texto: 'Que tal adicionar a primeira? Escreva no campo acima e aperte Enter.',
        botao: { rotulo: 'Adicionar tarefa', acao: () => focarQuickAdd('hoje') },
      }));
}

function secaoProximos() {
  const dia = estado.dia;
  const grupos = new Map();
  for (const t of estado.hoje.proximos.map(enriquecer)) {
    if (!grupos.has(t.data)) grupos.set(t.data, []);
    grupos.get(t.data).push(t);
  }
  const chaves = [...grupos.keys()].sort();
  return h('section', { class: 'card', 'aria-labelledby': 'hoje-prox' },
    h('div', { class: 'card-topo' }, h('h3', { class: 'card-titulo', id: 'hoje-prox' }, icone('seta', 17), 'Próximos 7 dias')),
    chaves.length
      ? chaves.map((k) => h('div', { class: 'grupo-dia' },
        h('h4', { class: 'grupo-dia-tit' },
          h('span', { text: fmtDiaLongo(k) }),
          rotuloDia(k, dia) === 'amanhã' ? h('span', { class: 'grupo-dia-rel', text: 'amanhã' }) : null),
        h('ul', { class: 'lista-tarefas' }, ordenar(grupos.get(k)).map((t) => linhaTarefa(t, { prefixo: 'px', abrirProjeto })))))
      : h('div', { class: 'mini-vazio' },
        h('p', { text: 'Nada marcado para os próximos dias. Adiantar o planejamento deixa o dia seguinte mais leve.' }),
        h('button', { type: 'button', class: 'btn btn-sec btn-sm', onclick: () => focarQuickAdd('amanha') }, icone('mais', 15), 'Planejar amanhã')));
}

// ---------- rotina ----------

const LETRAS = ['D', 'S', 'T', 'Q', 'Q', 'S', 'S'];

function resumoDias(dias) {
  const s = [...new Set(dias)].sort();
  if (s.length === 7) return 'todo dia';
  if (s.join() === '1,2,3,4,5') return 'dias úteis';
  if (s.join() === '0,6') return 'fins de semana';
  return s.map((d) => NOMES_DIAS[d]).join(', ');
}

function chipsDias(dias) {
  const set = new Set(dias);
  return h('span', { class: 'dias-mini', role: 'img', 'aria-label': `Repete: ${resumoDias(dias)}` },
    LETRAS.map((l, i) => h('span', { class: `dia-mini ${set.has(i) ? 'on' : ''}`, 'aria-hidden': 'true', text: l })));
}

async function removerRecorrente(r) {
  const ok = await confirmar({
    titulo: 'Tirar da rotina?',
    texto: `“${r.texto}” deixa de aparecer nos seus dias. O histórico de dias em que ela foi concluída também é apagado.`,
    ok: 'Tirar da rotina',
  });
  if (!ok) return;
  const restaurar = { id: r.id, texto: r.texto, dias: r.dias.length ? r.dias : [0, 1, 2, 3, 4, 5, 6] };
  if (dataValida(r.desde)) restaurar.desde = r.desde;
  if (r.projetoId && projetoPorId(r.projetoId)) restaurar.projetoId = r.projetoId;
  await executar('removerRecorrente', { id: r.id }, { msg: 'Removida da rotina.', desfazer: [['adicionarRecorrente', restaurar]] });
}

async function adicionarRecorrente(e) {
  e.preventDefault();
  const form = e.currentTarget;
  const input = form.querySelector('[data-draft="rot-texto"]');
  const erro = form.querySelector('.campo-erro');
  erro.textContent = '';
  const texto = input.value.trim();
  if (!texto) { erro.textContent = 'Escreva o nome da tarefa da rotina.'; input.focus(); return; }
  if (!recDias.size) { erro.textContent = 'Escolha pelo menos um dia da semana.'; return; }
  const id = novoId();
  const args = { id, texto, dias: [...recDias].sort(), desde: estado.dia };
  if (recProjeto && projetoPorId(recProjeto)) args.projetoId = recProjeto;
  input.value = '';
  const ok = await executar('adicionarRecorrente', args, { msg: 'Adicionada à rotina.', desfazer: [['removerRecorrente', { id }]] });
  if (!ok) input.value = texto;
}

function secaoRotina() {
  const recs = estado.dados.recorrentes;
  const preset = (rot, dias) => h('button', {
    type: 'button', class: 'link-btn', 'data-k': `rot-preset-${rot}`, onclick: () => { recDias = new Set(dias); redesenhar(); },
  }, rot);
  return h('section', { class: 'card', 'aria-labelledby': 'hoje-rot' },
    h('div', { class: 'card-topo' },
      h('h3', { class: 'card-titulo', id: 'hoje-rot' }, icone('repetir', 17), 'Rotina',
        dica('Tarefas da rotina aparecem sozinhas na lista de hoje, nos dias da semana que você marcar. Ex.: “Candidatura do dia”.'))),
    recs.length
      ? h('ul', { class: 'lista-rotina' }, recs.map((r) => h('li', { class: 'rotina' },
        h('div', { class: 'rotina-tx' },
          h('span', { class: 'linha-tit', text: r.texto }),
          h('span', { class: 'rotina-meta' }, chipsDias(r.dias), h('span', { class: 'linha-sub', text: resumoDias(r.dias) }), chipProjeto(r.projetoId, { abrir: abrirProjeto }))),
        botaoIcone('lixo', `Tirar da rotina: ${r.texto}`, () => removerRecorrente(r), { class: 'btn-icone-perigo' }))))
      : h('p', { class: 'card-sub', text: 'Nada na rotina ainda. Adicione hábitos que se repetem, como estudar 30 min ou mandar uma candidatura.' }),
    h('form', { class: 'rotina-form', onsubmit: adicionarRecorrente, 'aria-label': 'Adicionar à rotina' },
      h('input', { class: 'input', 'data-draft': 'rot-texto', placeholder: 'Nova tarefa da rotina…', 'aria-label': 'Nova tarefa da rotina', maxlength: 200, autocomplete: 'off' }),
      h('div', { class: 'rotina-dias' },
        h('div', { class: 'dias', role: 'group', 'aria-label': 'Dias da semana' },
          LETRAS.map((l, i) => h('button', {
            type: 'button', class: 'dia-btn', 'aria-pressed': String(recDias.has(i)), 'aria-label': NOMES_DIAS[i], title: NOMES_DIAS[i], 'data-k': `rot-dia-${i}`,
            onclick: () => { if (recDias.has(i)) recDias.delete(i); else recDias.add(i); redesenhar(); },
          }, l))),
        h('span', { class: 'presets' }, preset('todo dia', [0, 1, 2, 3, 4, 5, 6]), preset('dias úteis', [1, 2, 3, 4, 5]))),
      h('div', { class: 'rotina-form-fim' },
        seletorProjeto({ valor: recProjeto, onchange: (e) => { recProjeto = e.target.value; }, k: 'rot-proj' }),
        h('button', { type: 'submit', class: 'btn btn-sec', 'data-k': 'rot-add' }, icone('mais', 15), 'Adicionar à rotina')),
      h('p', { class: 'campo-erro', role: 'alert' })));
}

export function render() {
  const lista = estado.hoje.tarefas;
  const pend = lista.filter((t) => !t.feita).length;
  const sub = !lista.length ? 'Seu dia está em branco. Bora planejar?'
    : pend === 0 ? 'Tudo feito por hoje. Mandou bem!'
      : `${pend} ${pend === 1 ? 'tarefa pendente' : 'tarefas pendentes'}. Uma de cada vez.`;
  const view = h('div', { class: 'view' },
    cabecalho('Hoje', sub),
    formAdicionar(),
    secaoAtrasadas(),
    secaoHoje(),
    h('div', { class: 'grade-2' }, secaoProximos(), secaoRotina()));
  queueMicrotask(tentarFoco);
  return view;
}
