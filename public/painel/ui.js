// Utilitários de interface: DOM seguro (só textContent), ícones, datas, toasts, diálogos e menus.

// ---------- DOM ----------

const PROPS_DIRETAS = new Set(['value', 'checked', 'disabled', 'selected', 'indeterminate', 'hidden', 'multiple', 'required']);

function anexar(el, filhos) {
  for (const f of filhos) {
    if (f === null || f === undefined || f === false || f === true) continue;
    if (Array.isArray(f)) anexar(el, f);
    else if (f instanceof Node) el.append(f);
    else el.append(document.createTextNode(String(f)));
  }
}

/** Cria um elemento. Texto vira nó de texto (nunca HTML), então é seguro contra XSS. */
export function h(tag, props, ...filhos) {
  const el = document.createElement(tag);
  anexar(el, filhos);
  if (props) {
    for (const [k, v] of Object.entries(props)) {
      if (v === undefined || v === null) continue;
      if (v === false && !PROPS_DIRETAS.has(k)) continue;
      if (k === 'class') el.className = v;
      else if (k === 'text') el.textContent = v;
      else if (k === 'style') el.style.cssText = v;
      else if (k === 'dataset') Object.assign(el.dataset, v);
      else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2).toLowerCase(), v);
      else if (PROPS_DIRETAS.has(k)) el[k] = v;
      else el.setAttribute(k, v === true ? '' : String(v));
    }
  }
  return el;
}

// ---------- ícones (traços desenhados à mão, estilo lucide) ----------

const ICONES = {
  inicio: '<path d="M3 10.5 12 3l9 7.5"/><path d="M5 9.5V21h14V9.5"/><path d="M10 21v-6h4v6"/>',
  hoje: '<rect x="3" y="4.5" width="18" height="16.5" rx="2.5"/><path d="M8 2.5v4M16 2.5v4M3 9.5h18"/><path d="m9 15 2 2 4-4"/>',
  projetos: '<rect x="3" y="3" width="7.5" height="7.5" rx="1.8"/><rect x="13.5" y="3" width="7.5" height="7.5" rx="1.8"/><rect x="3" y="13.5" width="7.5" height="7.5" rx="1.8"/><rect x="13.5" y="13.5" width="7.5" height="7.5" rx="1.8"/>',
  metas: '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="5"/><circle cx="12" cy="12" r="1.2"/>',
  documentos: '<path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z"/><path d="M14 3v5h5"/><path d="M9 13h6M9 17h6M9 9h2"/>',
  aparencia: '<rect x="3" y="4" width="18" height="16" rx="2.5"/><circle cx="9" cy="10" r="2"/><path d="m21 16-5-5-9 9"/>',
  mais: '<path d="M12 5v14M5 12h14"/>',
  menos: '<path d="M5 12h14"/>',
  check: '<path d="m5 12.5 4.5 4.5L19 7.5"/>',
  x: '<path d="M6 6l12 12M18 6 6 18"/>',
  lapis: '<path d="M4 20h4L19 9a2.83 2.83 0 0 0-4-4L4 16z"/><path d="m13.5 6.5 4 4"/>',
  lixo: '<path d="M4 7h16M10 11v6M14 11v6"/><path d="M6 7l1 13a1 1 0 0 0 1 1h8a1 1 0 0 0 1-1l1-13"/><path d="M9 7V4h6v3"/>',
  relogio: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  seta: '<path d="M5 12h14M13 6l6 6-6 6"/>',
  bandeira: '<path d="M5 21V4"/><path d="M5 4h11l-2 4 2 4H5"/>',
  repetir: '<path d="M17 2l3 3-3 3"/><path d="M4 11V9a4 4 0 0 1 4-4h12"/><path d="M7 22l-3-3 3-3"/><path d="M20 13v2a4 4 0 0 1-4 4H4"/>',
  chama: '<path d="M12 3c1 3.5 5 5.5 5 10a5 5 0 0 1-10 0c0-2.5 1.5-4 2.5-5 .3 1.6 1.2 2.5 2.5 3-.7-2.6-.5-5.4 0-8z"/>',
  alerta: '<path d="M12 3.5 2.5 20h19z"/><path d="M12 10v4.5M12 17.5v.01"/>',
  menu: '<path d="M4 7h16M4 12h16M4 17h16"/>',
  olho: '<path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>',
  upload: '<path d="M12 16V4M7 9l5-5 5 5"/><path d="M4 16v3a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-3"/>',
  pasta: '<path d="M3 7a2 2 0 0 1 2-2h4l2 2.5h8a2 2 0 0 1 2 2V18a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/>',
  arquivo: '<rect x="3" y="4" width="18" height="5" rx="1"/><path d="M5 9v10a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V9M10 13h4"/>',
  play: '<path d="M7 4.5v15l12-7.5z"/>',
  chevron: '<path d="m9 6 6 6-6 6"/>',
  busca: '<circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/>',
  desfazer: '<path d="M9 14 4 9l5-5"/><path d="M4 9h11a5 5 0 0 1 0 10h-3"/>',
  monitor: '<rect x="2.5" y="4" width="19" height="13" rx="2"/><path d="M8 21h8M12 17v4"/>',
  trofeu: '<path d="M8 21h8M12 17v4"/><path d="M7 4h10v5a5 5 0 0 1-10 0z"/><path d="M17 5h3v2a3 3 0 0 1-3 3M7 5H4v2a3 3 0 0 0 3 3"/>',
  lampada: '<path d="M9 18h6M10 21h4"/><path d="M12 3a6 6 0 0 0-3.5 10.9c.6.5 1 1.2 1 2.1h5c0-.9.4-1.6 1-2.1A6 6 0 0 0 12 3z"/>',
  salvar: '<path d="M5 3h11l3 3v13a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2z"/><path d="M8 3v5h7V3M8 21v-7h8v7"/>',
  sparkle: '<path d="M12 3v4M12 17v4M3 12h4M17 12h4M6 6l2.5 2.5M15.5 15.5 18 18M6 18l2.5-2.5M15.5 8.5 18 6"/>',
};

export function icone(nome, tam = 18) {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('width', tam);
  svg.setAttribute('height', tam);
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '1.8');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('focusable', 'false');
  svg.classList.add('ic');
  svg.innerHTML = ICONES[nome] || ''; // conteúdo estático, nunca vem do usuário
  return svg;
}

export function botaoIcone(nome, rotulo, onclick, extra = {}) {
  return h('button', { type: 'button', class: `btn-icone ${extra.class || ''}`.trim(), 'aria-label': rotulo, title: rotulo, onclick, ...extra.attrs }, icone(nome, extra.tam || 17));
}

/** Botão "?" com uma dica curta (aparece ao passar o mouse ou focar). */
export function dica(texto) {
  return h('span', { class: 'dica' },
    h('button', { type: 'button', class: 'dica-btn', 'aria-label': `Ajuda: ${texto}` }, '?'),
    h('span', { class: 'dica-tip', role: 'tooltip', 'aria-hidden': 'true', text: texto }));
}

export function cabecalho(titulo, subtitulo, ...acoes) {
  return h('div', { class: 'pagina-topo' },
    h('div', null, h('h2', { class: 'pagina-titulo', text: titulo }), subtitulo && h('p', { class: 'pagina-sub', text: subtitulo })),
    acoes.length ? h('div', { class: 'pagina-acoes' }, acoes) : null);
}

export function vazio({ icone: ic = 'sparkle', titulo, texto, botao }) {
  return h('div', { class: 'vazio' },
    h('div', { class: 'vazio-ic' }, icone(ic, 22)),
    h('p', { class: 'vazio-titulo', text: titulo }),
    texto && h('p', { class: 'vazio-texto', text: texto }),
    botao && h('button', { type: 'button', class: 'btn btn-pri', onclick: botao.acao }, icone(botao.icone || 'mais', 16), botao.rotulo));
}

export function barra(pct, rotuloAria) {
  const v = typeof pct === 'number' ? Math.max(0, Math.min(100, pct)) : 0;
  return h('div', { class: 'barra', role: 'progressbar', 'aria-valuemin': 0, 'aria-valuemax': 100, 'aria-valuenow': v, 'aria-label': rotuloAria || 'Progresso' },
    h('i', { style: `width:${v}%` }));
}

let redesenhando = 0;
/** true enquanto um redesenho está trocando o DOM (blur nesse momento não é ação do usuário). */
export const emRedesenho = () => redesenhando > 0;
/** Blur que veio do usuário (não de um redesenho nem de um campo já removido). */
export const blurDoUsuario = (el) => el.isConnected && !emRedesenho();

/** Troca o conteúdo do contêiner preservando foco, seleção, rascunhos e rolagens internas. */
export function trocarConteudo(container, construir) {
  const ativo = document.activeElement;
  const dentro = ativo && ativo !== document.body && container.contains(ativo);
  const chave = dentro ? (ativo.dataset.k || ativo.dataset.draft) : null;
  const ehTexto = dentro && ehCampoDeTexto(ativo);
  const valorAtivo = ehTexto ? ativo.value : null;
  let sel = null;
  if (ehTexto) { try { sel = [ativo.selectionStart, ativo.selectionEnd]; } catch { sel = null; } }
  const rascunhos = new Map();
  container.querySelectorAll('[data-draft]').forEach((el) => rascunhos.set(el.dataset.draft, el.value));
  const rolagens = new Map();
  container.querySelectorAll('[data-scroll]').forEach((el) => rolagens.set(el.dataset.scroll, el.scrollTop));

  const novo = construir();
  // O Chromium dispara 'blur' (com o elemento ainda conectado) ao remover o campo focado:
  // durante a troca, os handlers de blur consultam emRedesenho() e ignoram o evento.
  redesenhando++;
  try { container.replaceChildren(novo); } finally { redesenhando--; }

  rascunhos.forEach((v, k) => {
    const el = container.querySelector(`[data-draft="${CSS.escape(k)}"]`);
    if (el && el.value !== v) el.value = v;
  });
  rolagens.forEach((v, k) => {
    const el = container.querySelector(`[data-scroll="${CSS.escape(k)}"]`);
    if (el) el.scrollTop = v;
  });
  if (chave) {
    const sel2 = `[data-k="${CSS.escape(chave)}"],[data-draft="${CSS.escape(chave)}"]`;
    const el = container.querySelector(sel2);
    if (el) {
      if (ehTexto && el.dataset.k && valorAtivo !== null && ehCampoDeTexto(el)) el.value = valorAtivo;
      el.focus({ preventScroll: true });
      if (sel && ehCampoDeTexto(el)) { try { el.setSelectionRange(sel[0], sel[1]); } catch { /* tipo sem seleção */ } }
    }
  }
}

/** Campo onde o Ctrl+Z pertence ao próprio campo (texto digitável). */
export function ehDigitavel(el) {
  if (!el) return false;
  if (el.isContentEditable || el.tagName === 'TEXTAREA') return true;
  return el.tagName === 'INPUT' && !['checkbox', 'radio', 'button', 'submit', 'reset', 'file', 'range', 'color', 'image'].includes(el.type);
}

function ehCampoDeTexto(el) {
  if (el.tagName === 'TEXTAREA' || el.tagName === 'SELECT') return true;
  if (el.tagName !== 'INPUT') return false;
  return !['checkbox', 'radio', 'button', 'submit', 'file'].includes(el.type);
}

export function novoId() {
  try { return crypto.randomUUID().slice(0, 8); } catch { return Math.random().toString(36).slice(2, 10); }
}

// ---------- datas (sempre no fuso local; nunca toISOString) ----------

const pad = (n) => String(n).padStart(2, '0');
const RE_DATA = /^\d{4}-\d{2}-\d{2}$/;
const DIAS = ['domingo', 'segunda', 'terça', 'quarta', 'quinta', 'sexta', 'sábado'];
const DIAS_CURTOS = ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sáb'];
const MESES = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];
export const NOMES_DIAS = DIAS;

export const localDate = (d = new Date()) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const utc = (s) => { const [a, m, d] = s.split('-').map(Number); return Date.UTC(a, m - 1, d); };
export const somarDias = (s, n) => {
  const d = new Date(utc(s) + n * 864e5);
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
};
// Só datas plausíveis (1900–2999): o campo de data do Chromium gera 0002-12-15 enquanto o ano é digitado.
export const dataValida = (s) => typeof s === 'string' && RE_DATA.test(s) && !Number.isNaN(utc(s)) && somarDias(s, 0) === s
  && Number(s.slice(0, 4)) >= 1900 && Number(s.slice(0, 4)) <= 2999;
export const diasEntre = (a, b) => (dataValida(a) && dataValida(b) ? Math.round((utc(b) - utc(a)) / 864e5) : null);
export const diaSemana = (s) => new Date(utc(s)).getUTCDay();

/** "domingo, 29/11" */
export const fmtDiaLongo = (s) => (dataValida(s) ? `${DIAS[diaSemana(s)]}, ${s.slice(8)}/${s.slice(5, 7)}` : 'sem data');
/** "dom, 29/11" */
export const fmtCurto = (s) => (dataValida(s) ? `${DIAS_CURTOS[diaSemana(s)]}, ${s.slice(8)}/${s.slice(5, 7)}` : 'sem data');
/** "domingo, 29 de novembro" */
export const fmtExtenso = (s) => (dataValida(s) ? `${DIAS[diaSemana(s)]}, ${Number(s.slice(8))} de ${MESES[Number(s.slice(5, 7)) - 1]}` : '');

/** "hoje", "amanhã", "em 21 dias", "atrasado há 2 dias" */
export function contagem(dias) {
  if (dias === null || dias === undefined || Number.isNaN(dias)) return 'sem data';
  if (dias === 0) return 'hoje';
  if (dias === 1) return 'amanhã';
  if (dias === -1) return 'atrasado há 1 dia';
  if (dias < 0) return `atrasado há ${-dias} dias`;
  return `em ${dias} dias`;
}
export function nivelPrazo(dias) {
  if (dias === null || dias === undefined) return '';
  if (dias <= 0) return 'perigo';
  if (dias <= 7) return 'aviso';
  return '';
}
export function chipContagem(dias) {
  return h('span', { class: `chip chip-mono ${nivelPrazo(dias) ? `chip-${nivelPrazo(dias)}` : ''}`, text: contagem(dias) });
}
/** "amanhã", "segunda, 30/11", "ontem" relativo a hoje. */
export function rotuloDia(dia, hoje) {
  const d = diasEntre(hoje, dia);
  if (d === 0) return 'hoje';
  if (d === 1) return 'amanhã';
  if (d === -1) return 'ontem';
  return fmtDiaLongo(dia);
}
export function proximaSegunda(hoje) {
  const w = diaSemana(hoje);
  return somarDias(hoje, ((8 - w) % 7) || 7);
}
export function saudacao(agora = new Date()) {
  const hr = agora.getHours();
  if (hr >= 5 && hr < 12) return 'Bom dia';
  if (hr >= 12 && hr < 18) return 'Boa tarde';
  return 'Boa noite';
}

// ---------- pilha de diálogos (para toasts e menus funcionarem por cima de modais) ----------

const pilha = [];
let regiao = null;
const regiaoToasts = () => (regiao ||= document.getElementById('toasts'));
export function hospedeiro() { return pilha[pilha.length - 1] || document.body; }

export function abrirDialogo(dlg) {
  if (!dlg.isConnected) document.body.append(dlg);
  dlg.showModal();
  pilha.push(dlg);
  const aoFechar = () => {
    const i = pilha.indexOf(dlg);
    if (i >= 0) pilha.splice(i, 1);
    // devolve toasts/menus que estavam dentro do diálogo
    const reg = regiaoToasts();
    if (reg && dlg.contains(reg)) hospedeiro().append(reg);
    fecharMenu();
  };
  dlg.addEventListener('close', aoFechar, { once: true });
  // clique no fundo escuro fecha (ouvintes registrados uma vez só, mesmo se o diálogo for reaberto)
  if (dlg.dataset.pronto) return;
  dlg.dataset.pronto = '1';
  dlg.addEventListener('mousedown', (e) => { if (e.target === dlg) dlg.dataset.fundo = '1'; });
  dlg.addEventListener('click', (e) => {
    if (e.target === dlg && dlg.dataset.fundo === '1') dlg.close('cancelar');
    delete dlg.dataset.fundo;
  });
}

// ---------- adiamento (debounce) por chave ----------

const agendados = new Map();
/** Roda `fn` depois de `ms` sem novas chamadas com a mesma chave (setas do teclado em select/slider). */
export function agendar(chave, fn, ms = 500) {
  clearTimeout(agendados.get(chave));
  agendados.set(chave, setTimeout(() => { agendados.delete(chave); fn(); }, ms));
}

/**
 * Campo de data que só salva quando a data está completa e confirmada:
 * ao sair do campo, ao apertar Enter ou ao escolher no calendário (mouse).
 * Digitar segmento a segmento NÃO salva a cada segmento.
 */
export function campoData({ valor = '', aoConfirmar, ...attrs }) {
  const inicial = dataValida(valor) ? valor : '';
  let enviado = inicial;
  let ultimaTecla = 0;
  const confirmar = (el, deBlur) => {
    if (!blurDoUsuario(el)) return; // removido por um redesenho: não foi ação do usuário
    const v = el.value;
    if (v && !dataValida(v)) {
      if (deBlur) { el.value = enviado; toast('Data inválida. Use dia/mês/ano com 4 dígitos.', { erro: true }); }
      return;
    }
    if (v === enviado) return;
    enviado = v;
    aoConfirmar(v);
  };
  return h('input', {
    type: 'date', value: inicial, ...attrs,
    onkeydown: (e) => {
      ultimaTecla = Date.now();
      if (e.key === 'Enter') { e.preventDefault(); confirmar(e.target, true); }
    },
    onchange: (e) => { if (Date.now() - ultimaTecla > 400) confirmar(e.target, false); },
    onblur: (e) => confirmar(e.target, true),
  });
}

// ---------- toasts ----------

let timerToast = null;
let desfazerAtual = null;

export function toast(msg, { desfazer = null, erro = false } = {}) {
  const reg = regiaoToasts();
  if (!reg) return;
  if (reg.parentNode !== hospedeiro()) hospedeiro().append(reg);
  clearTimeout(timerToast);
  desfazerAtual = desfazer;
  const fechar = () => { clearTimeout(timerToast); reg.replaceChildren(); desfazerAtual = null; };
  const el = h('div', { class: `toast ${erro ? 'toast-erro' : ''}`, role: erro ? 'alert' : null },
    h('span', { class: 'toast-ic' }, icone(erro ? 'alerta' : 'check', 16)),
    h('span', { class: 'toast-msg', text: msg }),
    desfazer && h('button', {
      type: 'button', class: 'toast-acao', title: 'Desfazer (Ctrl+Z)',
      onclick: () => { const f = desfazerAtual; fechar(); if (f) f(); },
    }, icone('desfazer', 15), 'Desfazer'),
    h('button', { type: 'button', class: 'btn-icone toast-x', 'aria-label': 'Fechar aviso', onclick: fechar }, icone('x', 15)));
  reg.replaceChildren(el);
  const tempo = erro ? 8000 : desfazer ? 7000 : 4000;
  const agendar = () => { clearTimeout(timerToast); timerToast = setTimeout(fechar, tempo); };
  el.addEventListener('mouseenter', () => clearTimeout(timerToast));
  el.addEventListener('mouseleave', agendar);
  el.addEventListener('focusin', () => clearTimeout(timerToast));
  el.addEventListener('focusout', agendar);
  agendar();
}

export function desfazerUltimo() {
  if (!desfazerAtual) return false;
  const f = desfazerAtual;
  desfazerAtual = null;
  clearTimeout(timerToast);
  regiaoToasts()?.replaceChildren();
  f();
  return true;
}

// ---------- modais ----------

let seqModal = 0;

/**
 * Abre um modal. `botoes`: [{rotulo, valor, tipo:'pri'|'perigo'|'sec', submit?}]
 * O botão com submit:true dispara `validar()` (retorne null para manter aberto).
 * Resolve com o valor escolhido, ou null se cancelado (Esc / fundo / Cancelar).
 */
export function modal({ titulo, descricao, corpo, botoes, validar, foco, largo = false }) {
  return new Promise((resolve) => {
    const id = `modal-t-${++seqModal}`;
    let resultado = null;
    const dlg = h('dialog', { class: `modal ${largo ? 'modal-largo' : ''}`, 'aria-labelledby': id });
    const rodape = h('div', { class: 'modal-rodape' });
    const form = h('form', {
      class: 'modal-form', novalidate: true,
      onsubmit: (e) => {
        e.preventDefault();
        const b = botoes.find((x) => x.submit) || botoes[0];
        const v = validar ? validar() : b.valor;
        if (v === null || v === undefined) return;
        resultado = v;
        dlg.close();
      },
    },
    h('div', { class: 'modal-topo' },
      h('h2', { id, class: 'modal-titulo', text: titulo }),
      h('button', { type: 'button', class: 'btn-icone', 'aria-label': 'Fechar', onclick: () => dlg.close() }, icone('x', 17))),
    descricao && h('p', { class: 'modal-desc', text: descricao }),
    corpo || null,
    rodape);
    for (const b of botoes) {
      rodape.append(h('button', {
        type: b.submit ? 'submit' : 'button',
        class: `btn ${b.tipo === 'pri' ? 'btn-pri' : b.tipo === 'perigo' ? 'btn-perigo' : 'btn-sec'}`,
        'data-valor': String(b.valor),
        onclick: b.submit ? null : () => { resultado = b.valor; dlg.close(); },
      }, b.rotulo));
    }
    dlg.append(form);
    dlg.addEventListener('close', () => { dlg.remove(); resolve(resultado); }, { once: true });
    abrirDialogo(dlg);
    const alvo = (foco && form.querySelector(foco)) || form.querySelector('[autofocus]') || form.querySelector('input:not([type=hidden]),textarea,select') || rodape.querySelector('button');
    alvo?.focus();
  });
}

export async function confirmar({ titulo, texto, ok = 'Excluir', perigo = true }) {
  const v = await modal({
    titulo,
    descricao: texto,
    botoes: [
      { rotulo: 'Cancelar', valor: false, tipo: 'sec' },
      { rotulo: ok, valor: true, tipo: perigo ? 'perigo' : 'pri' },
    ],
    foco: '.btn-sec',
  });
  return v === true;
}

export function campo(rotulo, controle, ajuda) {
  return h('label', { class: 'campo' },
    h('span', { class: 'campo-rot' }, rotulo, ajuda ? h('span', { class: 'campo-ajuda', text: ` · ${ajuda}` }) : null),
    controle);
}

// ---------- menu suspenso simples ----------

let menuAberto = null;

export function fecharMenu(devolverFoco = false) {
  if (!menuAberto) return;
  const { el, ancora, limpar } = menuAberto;
  menuAberto = null;
  limpar();
  el.remove();
  ancora?.setAttribute('aria-expanded', 'false');
  if (devolverFoco && ancora?.isConnected) ancora.focus();
}

/** Abre um menu ancorado num botão. `conteudo` é um array de nós (botões .menu-item etc.). */
export function abrirMenu(ancora, rotulo, conteudo) {
  const jaEra = menuAberto && menuAberto.ancora === ancora;
  fecharMenu();
  if (jaEra) return;
  const el = h('div', { class: 'menu', role: 'group', 'aria-label': rotulo }, conteudo);
  hospedeiro().append(el);
  ancora.setAttribute('aria-expanded', 'true');
  const r = ancora.getBoundingClientRect();
  const larg = el.offsetWidth;
  const alt = el.offsetHeight;
  let top = r.bottom + 6;
  if (top + alt > window.innerHeight - 8) top = Math.max(8, r.top - alt - 6);
  let left = r.right - larg;
  if (left < 8) left = 8;
  el.style.top = `${top}px`;
  el.style.left = `${left}px`;
  const fora = (e) => { if (!el.contains(e.target) && e.target !== ancora && !ancora.contains(e.target)) fecharMenu(); };
  const tecla = (e) => {
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); fecharMenu(true); return; }
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      const itens = [...el.querySelectorAll('button, input')];
      const i = itens.indexOf(document.activeElement);
      const n = e.key === 'ArrowDown' ? (i + 1) % itens.length : (i - 1 + itens.length) % itens.length;
      if (document.activeElement?.type !== 'date') { e.preventDefault(); itens[n]?.focus(); }
    }
  };
  const rolar = () => fecharMenu();
  setTimeout(() => document.addEventListener('mousedown', fora), 0);
  el.addEventListener('keydown', tecla);
  window.addEventListener('resize', rolar);
  document.addEventListener('scroll', rolar, true);
  menuAberto = {
    el, ancora,
    limpar: () => {
      document.removeEventListener('mousedown', fora);
      window.removeEventListener('resize', rolar);
      document.removeEventListener('scroll', rolar, true);
    },
  };
  el.querySelector('button, input')?.focus();
}

export function itemMenu(ic, rotulo, detalhe, acao) {
  return h('button', { type: 'button', class: 'menu-item', onclick: () => { fecharMenu(true); acao(); } },
    icone(ic, 16), h('span', { class: 'menu-item-rot', text: rotulo }), detalhe && h('span', { class: 'menu-item-det', text: detalhe }));
}
