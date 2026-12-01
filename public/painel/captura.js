// Captura rápida: uma linha de texto em português vira tarefa, prazo, etapa, ideia, rotina ou nota.
// Abre com Ctrl+K, "/" ou o botão "+" do topo. A prévia vem do servidor (POST /api/captura) enquanto se digita.
import { h, icone, toast, abrirDialogo, novoId, rotuloDia, dataValida } from './ui.js';
import { estado, api, recarregar, corDe } from './estado.js';

/** POST JSON com o mesmo tratamento de erro do resto do painel (erro.status e mensagem do servidor). */
export async function postJson(url, corpo) {
  const r = await fetch(url, {
    method: 'POST', cache: 'no-store',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(corpo ?? {}),
  });
  const c = await r.json().catch(() => null);
  if (!r.ok) {
    const e = new Error((c && c.erro) || `erro ${r.status}`);
    e.status = r.status;
    throw e;
  }
  return c;
}

const TIPOS = {
  tarefa: { nome: 'Tarefa', icone: 'check' },
  prazo: { nome: 'Prazo', icone: 'bandeira' },
  etapa: { nome: 'Etapa de projeto', icone: 'chevron' },
  ideia: { nome: 'Ideia', icone: 'lampada' },
  rotina: { nome: 'Rotina', icone: 'repetir' },
  nota: { nome: 'Nota do projeto', icone: 'lapis' },
};

// Exemplos clicáveis (o "#projeto" vira o id de um projeto de verdade, se houver).
const EXEMPLOS = [
  { tipo: 'tarefa', texto: 'ligar para o contador amanhã !', explica: 'Sem prefixo é tarefa. Sem data, vale para hoje. "!" = prioridade alta.' },
  { tipo: 'prazo', texto: 'prazo: entregar a primeira versão #projeto 15/12', explica: 'Precisa de data e de #projeto.' },
  { tipo: 'etapa', texto: 'etapa: tela de login #projeto sex', explica: 'Um passo do projeto; a data (opcional) vira o prazo da etapa.' },
  { tipo: 'ideia', texto: 'ideia: app de receitas da família', explica: 'Guarda como projeto com status ideia.' },
  { tipo: 'rotina', texto: 'rotina: academia seg qua sex', explica: 'Repete: todo dia, dias úteis ou dias da semana.' },
  { tipo: 'nota', texto: 'nota: esperando o cliente aprovar o layout #projeto', explica: 'Troca a nota (estado atual) do projeto.' },
];

const sem = (s) => String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

let dlg = null;
let input = null;
let caixaPrevia = null;
let caixaSugestoes = null;
let statusSr = null;
let btnSalvar = null;
let timer = null;
let seq = 0;
let ultima = null; // { texto, interpretacao }
let salvando = false;
let sugestoes = [];
let ativa = -1;
let focoAntes = null;

// ---------- montagem ----------

function montar() {
  input = h('input', {
    class: 'captura-input', type: 'text', autocomplete: 'off', spellcheck: 'false', maxlength: 400,
    placeholder: 'O que você quer anotar? Ex.: pagar a luz sex !',
    'aria-label': 'Texto da captura rápida', 'aria-describedby': 'captura-dica',
    'aria-autocomplete': 'list', 'aria-controls': 'captura-sugestoes',
    oninput: aoDigitar, onkeydown: aoTeclar, onclick: atualizarSugestoes,
  });
  caixaSugestoes = h('div', { class: 'captura-sugestoes', id: 'captura-sugestoes', role: 'group', 'aria-label': 'Projetos', hidden: true });
  caixaPrevia = h('div', { class: 'captura-previa' });
  statusSr = h('p', { class: 'sr', role: 'status', 'aria-live': 'polite' });
  btnSalvar = h('button', { type: 'submit', class: 'btn btn-pri btn-sm', disabled: true }, icone('check', 15), 'Salvar');
  dlg = h('dialog', { class: 'captura', 'aria-labelledby': 'captura-titulo' },
    h('form', {
      class: 'captura-form', novalidate: true,
      onsubmit: (e) => { e.preventDefault(); salvar({ continuar: false }); },
    },
    h('h2', { class: 'sr', id: 'captura-titulo', text: 'Captura rápida' }),
    h('div', { class: 'captura-campo' },
      h('span', { class: 'captura-ic' }, icone('mais', 20)),
      input,
      h('button', { type: 'button', class: 'btn-icone', 'aria-label': 'Fechar captura', title: 'Fechar (Esc)', onclick: () => cancelar() }, icone('x', 17))),
    caixaSugestoes,
    caixaPrevia,
    statusSr,
    h('div', { class: 'captura-rodape' },
      h('p', { class: 'captura-teclas', id: 'captura-dica' },
        h('span', null, h('kbd', null, 'Enter'), ' salva'),
        h('span', null, h('kbd', null, 'Shift'), '+', h('kbd', null, 'Enter'), ' salva e continua'),
        h('span', null, h('kbd', null, '#'), ' escolhe o projeto'),
        h('span', null, h('kbd', null, 'Esc'), ' fecha')),
      btnSalvar)));
  dlg.addEventListener('cancel', (e) => {
    if (!caixaSugestoes.hidden) { e.preventDefault(); esconderSugestoes(); return; }
    limpar();
  });
  dlg.addEventListener('close', () => {
    clearTimeout(timer);
    esconderSugestoes();
    const alvo = focoAntes;
    focoAntes = null;
    if (alvo && alvo.isConnected && alvo !== document.body) setTimeout(() => alvo.focus({ preventScroll: true }), 0);
  });
}

export function iniciar() {
  const btn = document.getElementById('captura-btn');
  if (btn) {
    btn.prepend(icone('mais', 18));
    btn.addEventListener('click', () => abrir());
  }
}

/** Abre a captura (ou só foca o campo, se já estiver aberta). */
export function abrir(textoInicial) {
  if (!dlg) montar();
  if (dlg.open) { input.focus(); input.select(); return; }
  focoAntes = document.activeElement;
  if (typeof textoInicial === 'string') input.value = textoInicial;
  abrirDialogo(dlg);
  input.focus();
  input.setSelectionRange(input.value.length, input.value.length);
  if (input.value.trim()) previaJa(); else desenharAjuda();
}

export const aberta = () => !!dlg?.open;

function limpar() {
  input.value = '';
  ultima = null;
  seq++;
  desenharAjuda();
}

function cancelar() {
  limpar();
  dlg.close();
}

// ---------- digitação e prévia ----------

function aoDigitar() {
  atualizarSugestoes();
  clearTimeout(timer);
  if (!input.value.trim()) { seq++; ultima = null; desenharAjuda(); return; }
  caixaPrevia.classList.add('carregando');
  timer = setTimeout(previaJa, 200);
}

async function previaJa() {
  clearTimeout(timer);
  const texto = input.value;
  if (!texto.trim()) { desenharAjuda(); return; }
  const meu = ++seq;
  try {
    const r = await postJson('/api/captura', { texto });
    if (meu !== seq) return;
    ultima = { texto, interpretacao: r.interpretacao };
    desenharPrevia(r.interpretacao);
  } catch (e) {
    if (meu !== seq) return;
    desenharFalhaServidor(e);
  }
}

function aoTeclar(e) {
  const comSugestoes = !caixaSugestoes.hidden && sugestoes.length;
  if (comSugestoes && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) {
    e.preventDefault();
    ativa = e.key === 'ArrowDown' ? (ativa + 1) % sugestoes.length : (ativa - 1 + sugestoes.length) % sugestoes.length;
    marcarAtiva();
    return;
  }
  if (comSugestoes && (e.key === 'Tab' && !e.shiftKey || (e.key === 'Enter' && ativa >= 0))) {
    e.preventDefault();
    escolherProjeto(sugestoes[Math.max(0, ativa)]);
    return;
  }
  if (e.key === 'Escape' && comSugestoes) {
    e.preventDefault();
    esconderSugestoes();
    return;
  }
  if (e.key === 'Enter') {
    e.preventDefault();
    salvar({ continuar: e.shiftKey });
  }
}

// ---------- autocompletar #projeto ----------

function termoNoCursor() {
  const pos = input.selectionStart ?? input.value.length;
  const antes = input.value.slice(0, pos);
  const m = /(^|\s|\()#([^\s#]*)$/.exec(antes);
  if (!m) return null;
  return { termo: m[2], inicio: pos - m[2].length - 1, fim: pos };
}

function projetosPara(termo) {
  const t = sem(termo);
  return estado.dados.projetos
    .filter((p) => p.status !== 'arquivado')
    .filter((p) => !t || sem(p.id).startsWith(t) || sem(p.nome).split(/[^a-z0-9]+/).some((w) => w && w.startsWith(t)))
    .slice(0, 6);
}

function atualizarSugestoes() {
  if (!caixaSugestoes) return;
  const tk = termoNoCursor();
  const lista = tk && !/^(ideia|ideía)\s*:/i.test(input.value.trim()) ? projetosPara(tk.termo) : [];
  if (!lista.length) { esconderSugestoes(); return; }
  sugestoes = lista;
  ativa = -1;
  caixaSugestoes.replaceChildren(
    h('span', { class: 'captura-sug-rot', text: 'Projeto:' }),
    ...lista.map((p, i) => h('button', {
      type: 'button', class: 'captura-sug', 'data-i': String(i), style: `--cor:${corDe(p)}`,
      onmousedown: (e) => e.preventDefault(), // não tira o foco do campo
      onclick: () => escolherProjeto(p),
    }, h('span', { class: 'ponto', style: '--tam:8px' }), h('span', { text: p.nome }), h('code', { text: `#${p.id}` }))),
    h('span', { class: 'captura-sug-dica', text: 'Tab completa' }));
  caixaSugestoes.hidden = false;
  input.setAttribute('aria-expanded', 'true');
}

function marcarAtiva() {
  caixaSugestoes.querySelectorAll('.captura-sug').forEach((b, i) => b.classList.toggle('ativa', i === ativa));
  const p = sugestoes[ativa];
  if (p) statusSr.textContent = `Projeto ${p.nome}. Enter ou Tab para escolher.`;
}

function esconderSugestoes() {
  if (!caixaSugestoes) return;
  caixaSugestoes.hidden = true;
  caixaSugestoes.replaceChildren();
  sugestoes = [];
  ativa = -1;
  input?.setAttribute('aria-expanded', 'false');
}

function escolherProjeto(p) {
  const tk = termoNoCursor();
  if (!tk || !p) return;
  const v = input.value;
  const depois = v.slice(tk.fim).replace(/^[^\s]*/, '');
  const insere = `#${p.id}${depois.startsWith(' ') ? '' : ' '}`;
  input.value = v.slice(0, tk.inicio) + insere + depois;
  const pos = tk.inicio + insere.length;
  input.focus();
  input.setSelectionRange(pos, pos);
  esconderSugestoes();
  aoDigitar();
}

// ---------- desenho da prévia ----------

function projetoPorNome(nome) {
  return estado.dados.projetos.find((p) => p.nome === nome || p.id === nome) || null;
}

function chipTipo(tipo) {
  const t = TIPOS[tipo] || TIPOS.tarefa;
  return h('span', { class: `captura-tipo tipo-${tipo}` }, icone(t.icone, 15), t.nome);
}

function chipsDe(i) {
  const lista = Array.isArray(i?.chips) ? i.chips : [];
  const dataIso = i?.args?.data || i?.args?.prazo;
  return lista.filter((c) => c && c.rotulo !== 'Tipo').map((c) => {
    const valor = String(c.valor ?? '');
    if (c.rotulo === 'Projeto') {
      const p = projetoPorNome(valor);
      return h('span', { class: 'captura-chip', style: `--cor:${p ? corDe(p) : 'var(--tx-3)'}` },
        h('span', { class: 'captura-chip-rot', text: 'Projeto' }), h('span', { class: 'ponto', style: '--tam:8px' }), h('span', { text: valor }));
    }
    if ((c.rotulo === 'Data' || c.rotulo === 'Prazo') && dataValida(dataIso)) {
      const rel = rotuloDia(dataIso, estado.dia);
      const relCurto = ['hoje', 'amanhã', 'ontem'].includes(rel) ? rel : null;
      return h('span', { class: 'captura-chip' }, icone('hoje', 14), h('span', { class: 'captura-chip-rot', text: c.rotulo }),
        relCurto ? h('strong', { text: relCurto }) : null, h('span', { class: 'mono', text: valor }));
    }
    if (c.rotulo === 'Prioridade') {
      return h('span', { class: 'captura-chip captura-chip-alta' }, icone('bandeira', 14), 'Prioridade alta');
    }
    return h('span', { class: `captura-chip ${['Texto', 'Nome', 'Nota'].includes(c.rotulo) ? 'captura-chip-texto' : ''}` },
      h('span', { class: 'captura-chip-rot', text: c.rotulo }), h('span', { text: valor }));
  });
}

function exemploDo(tipo) {
  const ex = EXEMPLOS.find((x) => x.tipo === tipo);
  return ex ? comProjetoReal(ex.texto) : '';
}

function comProjetoReal(texto) {
  const p = estado.dados.projetos.find((x) => x.status === 'ativo') || estado.dados.projetos.find((x) => x.status !== 'arquivado');
  return p ? texto.replace('#projeto', `#${p.id}`) : texto;
}

function desenharPrevia(i) {
  caixaPrevia.classList.remove('carregando');
  const tipo = TIPOS[i?.tipo] ? i.tipo : 'tarefa';
  const ok = !!i?.ok;
  btnSalvar.disabled = !ok;
  const motivo = String(i?.motivo || 'não entendi esta linha');
  const linhas = [h('div', { class: 'captura-chips' }, chipTipo(tipo), chipsDe(i))];
  if (ok) {
    linhas.push(h('p', { class: 'captura-ok' }, icone('check', 15), 'Pronto para salvar. Aperte Enter.'));
    statusSr.textContent = `${TIPOS[tipo].nome}: ${(i.chips || []).filter((c) => c.rotulo !== 'Tipo').map((c) => `${c.rotulo} ${c.valor}`).join(', ')}.`;
  } else {
    const projetoRuim = /projeto (não encontrado|ambíguo)/.test(motivo) || /falta o projeto/.test(motivo);
    linhas.push(h('div', { class: 'captura-falta', role: 'note' },
      icone('alerta', 16),
      h('div', null,
        h('p', { class: 'captura-falta-tit', text: motivo.charAt(0).toUpperCase() + motivo.slice(1) + '.' }),
        h('p', { class: 'captura-falta-ex' },
          projetoRuim ? 'Digite # para ver seus projetos. ' : '',
          exemploDo(tipo) ? ['Exemplo: ', h('code', { text: exemploDo(tipo) })] : null))));
    statusSr.textContent = `Não dá para salvar ainda: ${motivo}.`;
  }
  caixaPrevia.replaceChildren(...linhas);
}

function desenharFalhaServidor(e) {
  caixaPrevia.classList.remove('carregando');
  btnSalvar.disabled = true;
  caixaPrevia.replaceChildren(h('div', { class: 'captura-falta' }, icone('alerta', 16),
    h('p', { class: 'captura-falta-tit', text: `Não consegui falar com o servidor (${e.message}). Tente de novo em instantes.` })));
}

function desenharAjuda() {
  if (!caixaPrevia) return;
  caixaPrevia.classList.remove('carregando');
  btnSalvar.disabled = true;
  statusSr.textContent = '';
  caixaPrevia.replaceChildren(
    h('p', { class: 'captura-ajuda-tit', text: 'Escreva do seu jeito. Comece com uma palavra para criar outras coisas:' }),
    h('ul', { class: 'captura-exemplos' }, EXEMPLOS.map((ex) => {
      const texto = comProjetoReal(ex.texto);
      return h('li', null, h('button', {
        type: 'button', class: 'captura-exemplo',
        onclick: () => { input.value = texto; input.focus(); input.setSelectionRange(texto.length, texto.length); aoDigitar(); },
      },
      chipTipo(ex.tipo),
      h('span', { class: 'captura-exemplo-tx' }, h('code', { text: texto }), h('span', { class: 'captura-exemplo-exp', text: ex.explica }))));
    })),
    h('p', { class: 'captura-ajuda-datas' },
      h('strong', { text: 'Datas: ' }),
      'hoje, amanhã, depois de amanhã, seg…dom, 15/12, 15/12/2027, em 3 dias.'));
}

// ---------- salvar e desfazer ----------

const nomeProjeto = (id, dados) => (dados?.projetos || estado.dados.projetos).find((p) => p.id === id)?.nome || 'projeto';

async function dadosFrescos() {
  const r = await api.get('/api/dados');
  return r && r.dados ? r.dados : { projetos: [] };
}

/** Aplica a interpretação com um id conhecido, para o "Desfazer" saber exatamente o que remover. */
async function aplicar(i) {
  const args = structuredClone(i.args || {});
  let desfazer = null;
  let msg = 'Salvo.';
  let antes = null;
  switch (i.op) {
    case 'adicionarTarefa':
      args.id = novoId();
      desfazer = [['removerTarefa', { id: args.id }]];
      msg = `Tarefa criada para ${rotuloDia(args.data, estado.dia)}${args.projetoId ? ` em ${nomeProjeto(args.projetoId)}` : ''}.`;
      break;
    case 'adicionarPrazo':
      args.id = novoId();
      desfazer = [['removerPrazo', { projetoId: args.projetoId, prazoId: args.id }]];
      msg = `Prazo criado em ${nomeProjeto(args.projetoId)} para ${rotuloDia(args.data, estado.dia)}.`;
      break;
    case 'adicionarEtapa':
      args.id = novoId();
      desfazer = [['removerEtapa', { projetoId: args.projetoId, etapaId: args.id }]];
      msg = `Etapa adicionada em ${nomeProjeto(args.projetoId)}.`;
      break;
    case 'adicionarRecorrente':
      args.id = novoId();
      desfazer = [['removerRecorrente', { id: args.id }]];
      msg = 'Rotina criada. Ela aparece em Hoje nos dias escolhidos.';
      break;
    case 'editarProjeto': {
      antes = await dadosFrescos();
      const p = antes.projetos?.find((x) => x.id === args.id);
      desfazer = [['editarProjeto', { id: args.id, campos: { nota: typeof p?.nota === 'string' ? p.nota : '' } }]];
      msg = `Nota de ${nomeProjeto(args.id, antes)} atualizada.`;
      break;
    }
    case 'adicionarProjeto':
      antes = await dadosFrescos();
      msg = 'Ideia guardada em Projetos › Ideias.';
      break;
    default:
      break;
  }
  const r = await api.op(i.op, args);
  if (i.op === 'adicionarProjeto') {
    const ids = new Set((antes?.projetos || []).map((p) => p.id));
    const novo = (r?.dados?.projetos || []).find((p) => !ids.has(p.id));
    // não existe "remover projeto": desfazer arquiva a ideia
    if (novo) desfazer = [['editarProjeto', { id: novo.id, campos: { status: 'arquivado' } }]];
  }
  return { msg, desfazer };
}

async function salvar({ continuar }) {
  if (salvando) return;
  const texto = input.value;
  if (!texto.trim()) { input.focus(); desenharAjuda(); return; }
  esconderSugestoes();
  clearTimeout(timer);
  salvando = true;
  btnSalvar.disabled = true;
  const meu = ++seq;
  try {
    // sempre reinterpreta: o texto pode ter mudado depois da última prévia
    const { interpretacao: i } = await postJson('/api/captura', { texto });
    if (!i?.ok) {
      ultima = { texto, interpretacao: i };
      desenharPrevia(i);
      caixaPrevia.classList.remove('treme');
      void caixaPrevia.offsetWidth;
      caixaPrevia.classList.add('treme');
      input.focus();
      return;
    }
    const { msg, desfazer } = await aplicar(i);
    if (meu === seq || input.value === texto) {
      input.value = '';
      ultima = null;
      desenharAjuda();
    }
    if (!continuar) dlg.close();
    else input.focus();
    await recarregar();
    toast(msg, {
      desfazer: desfazer ? async () => {
        try {
          for (const [nome, a] of desfazer) await api.op(nome, a);
          toast(i.op === 'adicionarProjeto' ? 'Pronto, desfeito (a ideia foi para Arquivados).' : 'Pronto, desfeito.');
        } catch (e) {
          toast(`Não consegui desfazer: ${e.message}`, { erro: true });
        }
        await recarregar();
      } : null,
    });
  } catch (e) {
    toast(`Não deu certo: ${e.message}`, { erro: true });
    if (dlg.open) previaJa();
  } finally {
    salvando = false;
    if (ultima?.interpretacao?.ok && input.value === ultima.texto) btnSalvar.disabled = false;
  }
}
