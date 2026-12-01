// Entrada do painel: navegação por hash, cabeçalho, banner de erro, tempo real (SSE) e atalhos.
import { h, icone, saudacao, fmtExtenso, localDate, desfazerUltimo, trocarConteudo, ehDigitavel } from './ui.js';
import { estado, recarregar, aoMudar, api } from './estado.js';
import { diasEntre } from './ui.js';
import * as inicio from './abas/inicio.js';
import * as hoje from './abas/hoje.js';
import * as projetos from './abas/projetos.js';
import * as metas from './abas/metas.js';
import * as documentos from './abas/documentos.js';
import * as aparencia from './abas/aparencia.js';
import * as boasVindas from './abas/boas-vindas.js';
import * as semana from './abas/semana.js';
import * as captura from './captura.js';

// Rotas antigas que continuam funcionando (links salvos): #metas -> #prazos.
const APELIDOS = { metas: 'prazos' };

const ABAS = [
  { id: 'inicio', rotulo: 'Início', icone: 'inicio', mod: inicio },
  { id: 'hoje', rotulo: 'Hoje', icone: 'hoje', mod: hoje },
  { id: 'projetos', rotulo: 'Projetos', icone: 'projetos', mod: projetos },
  { id: 'prazos', rotulo: 'Prazos', icone: 'metas', mod: metas },
  { id: 'semana', rotulo: 'Semana', icone: 'trofeu', mod: semana },
  { id: 'documentos', rotulo: 'Documentos', icone: 'documentos', mod: documentos },
  { id: 'aparencia', rotulo: 'Aparência', icone: 'aparencia', mod: aparencia },
];

const $ = (id) => document.getElementById(id);
let abaAtiva = null;
let abaDesenhada = null;

// ---------- nome do usuário (config.json -> GET /api/config) ----------

const tituloDa = (aba) => `${aba.rotulo} · Painel${estado.nome ? ` · ${estado.nome}` : ''}`;
/** "~/<nome em minúsculas, sem acento>" ou "~/painel" sem nome. */
function marcaDe(nome) {
  const slug = nome.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
    .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
  return `~/${slug || 'painel'}`;
}

let configCarregada = false;
async function carregarConfig() {
  if (configCarregada) return;
  try {
    const c = await api.get('/api/config');
    estado.nome = typeof c?.nome === 'string' ? c.nome.trim() : '';
    configCarregada = true;
  } catch { return; } // servidor fora: tenta de novo quando o SSE reconectar
  $('marca-nome').textContent = marcaDe(estado.nome);
  if (abaAtiva) document.title = tituloDa(abaAtiva);
  desenharCabecalho();
}

// ---------- rota ----------

function lerRota() {
  let bruto = location.hash.slice(1);
  try { bruto = decodeURIComponent(bruto); } catch { /* hash estranho: ignora */ }
  const [idBruto, ...resto] = bruto.split('/');
  const apelido = Object.hasOwn(APELIDOS, idBruto);
  const id = apelido ? APELIDOS[idBruto] : idBruto;
  return { aba: ABAS.find((a) => a.id === id) || ABAS[0], sub: resto.join('/') || null, apelido };
}

/** Fecha a gaveta de projeto aberta (trocar de aba não pode deixá-la por cima da aba nova). */
function fecharGaveta() {
  document.querySelectorAll('dialog.drawer[open]').forEach((d) => d.close());
}

function mudarRota({ inicial = false } = {}) {
  const { aba, sub, apelido } = lerRota();
  const trocou = aba !== abaAtiva;
  if (trocou) {
    abaAtiva?.mod.aoSair?.();
    abaAtiva = aba;
    document.title = tituloDa(aba);
    // #projetos/<id> reaproveita a gaveta aberta (fechar agora atropelaria a reabertura)
    if (!(aba.id === 'projetos' && sub)) fecharGaveta();
  }
  if (sub || apelido) history.replaceState(null, '', `#${aba.id}`);
  desenharNav();
  fecharMenuMobile();
  if (trocou) {
    abaDesenhada = null;
    desenhar();
    if (!inicial) {
      window.scrollTo(0, 0);
      $('conteudo').focus({ preventScroll: true });
    }
  }
  aba.mod.aoEntrar?.(sub);
}

// ---------- desenho ----------

function desenhar() {
  desenharCabecalho();
  desenharBanner();
  desenharNav();
  const main = $('conteudo');
  if (!estado.carregado) {
    if (estado.semConexao) {
      main.replaceChildren(h('div', { class: 'carregando' }, icone('alerta', 20), 'Não consegui falar com o servidor do painel. Tentando de novo…'));
    }
    return;
  }
  if (abaDesenhada === abaAtiva.id && abaAtiva.mod.atualizar) {
    abaAtiva.mod.atualizar();
    return;
  }
  trocarConteudo(main, () => abaAtiva.mod.render());
  abaDesenhada = abaAtiva.id;
}

function redesenharAba(id) {
  if (abaAtiva?.id !== id || !estado.carregado) return;
  trocarConteudo($('conteudo'), () => abaAtiva.mod.render());
  abaDesenhada = id;
}

function contarBadges() {
  const pend = estado.hoje.tarefas.filter((t) => !t.feita).length;
  let atrasadas = 0;
  for (const p of estado.dados.projetos) {
    if (p.status !== 'ativo' && p.status !== 'aguardando') continue;
    for (const pr of p.prazos) {
      const d = diasEntre(estado.dia, pr.data);
      if (!pr.feito && d !== null && d < 0) atrasadas++;
    }
  }
  return { hoje: pend ? { n: pend, rot: `${pend} pendente${pend > 1 ? 's' : ''}` } : null,
    prazos: atrasadas ? { n: atrasadas, rot: `${atrasadas} atrasado${atrasadas > 1 ? 's' : ''}`, perigo: true } : null };
}

function desenharNav() {
  const badges = estado.carregado ? contarBadges() : {};
  $('nav').replaceChildren(...ABAS.map((a) => {
    const b = badges[a.id];
    return h('li', null, h('a', {
      href: `#${a.id}`, class: 'nav-item', 'aria-current': a === abaAtiva ? 'page' : null, title: a.rotulo,
    },
    h('span', { class: 'nav-ic' }, icone(a.icone, 19)),
    h('span', { class: 'nav-rot', text: a.rotulo }),
    b ? h('span', { class: `nav-badge ${b.perigo ? 'nav-badge-perigo' : ''}` },
      h('span', { 'aria-hidden': 'true', text: String(b.n) }),
      h('span', { class: 'sr', text: ` (${b.rot})` })) : null));
  }));
}

function desenharCabecalho() {
  const agora = new Date();
  $('saudacao').textContent = estado.nome ? `${saudacao(agora)}, ${estado.nome}` : saudacao(agora);
  const d = fmtExtenso(localDate(agora));
  $('data-hoje').textContent = d.charAt(0).toUpperCase() + d.slice(1);
}

function desenharBanner() {
  const b = $('banner');
  if (estado.erro) {
    b.hidden = false;
    b.className = 'banner banner-perigo';
    b.setAttribute('role', 'alert');
    b.replaceChildren(
      icone('alerta', 20),
      h('div', null,
        h('strong', { text: 'O arquivo dados.json está com erro.' }),
        h('p', { text: 'Estou mostrando a última versão boa. Corrija o arquivo (ou peça ao Claude): assim que ele voltar ao normal, este aviso some sozinho. Atenção: qualquer mudança feita aqui regrava o arquivo com os dados mostrados.' }),
        h('code', { class: 'banner-det', text: estado.erro })));
  } else if (estado.semConexao && estado.carregado) {
    b.hidden = false;
    b.className = 'banner banner-aviso';
    b.setAttribute('role', 'status');
    b.replaceChildren(icone('alerta', 20), h('div', null,
      h('strong', { text: 'Sem conexão com o servidor do painel.' }),
      h('p', { text: 'Mostrando o que foi carregado por último. Assim que o servidor voltar, tudo atualiza sozinho.' })));
  } else {
    b.hidden = true;
    b.replaceChildren();
  }
}

// ---------- tempo real ----------

function sync(estadoSync) {
  const el = $('sync');
  el.dataset.estado = estadoSync;
  el.querySelector('.sync-txt').textContent = {
    conectando: 'conectando…', ok: 'sincronizado', offline: 'reconectando…', atualizou: 'atualizado agora',
  }[estadoSync];
}

let timerSync = null;
function conectar() {
  if (!('EventSource' in window)) { sync('ok'); return; }
  const es = new EventSource('/api/eventos');
  es.addEventListener('open', () => { sync('ok'); recarregar(); carregarConfig(); });
  es.addEventListener('error', () => sync('offline'));
  es.addEventListener('mudou', () => {
    recarregar();
    sync('atualizou');
    clearTimeout(timerSync);
    timerSync = setTimeout(() => sync('ok'), 2500);
  });
}

// ---------- menu no celular ----------

const ehMobile = () => window.matchMedia('(max-width: 640px)').matches;

/** No celular, a lateral fechada sai da ordem do Tab; aberta, o resto da página fica inerte (foco preso no menu). */
function ajustarLateral() {
  const aberta = $('lateral').classList.contains('aberta');
  $('lateral').inert = ehMobile() && !aberta;
  document.querySelector('.principal').inert = ehMobile() && aberta;
}

function abrirMenuMobile() {
  $('lateral').classList.add('aberta');
  ajustarLateral();
  $('fundo-menu').hidden = false;
  $('menu-btn').setAttribute('aria-expanded', 'true');
  $('nav').querySelector('a')?.focus();
}
function fecharMenuMobile() {
  if (!$('lateral').classList.contains('aberta')) return;
  $('lateral').classList.remove('aberta');
  ajustarLateral();
  $('fundo-menu').hidden = true;
  $('menu-btn').setAttribute('aria-expanded', 'false');
}

// ---------- início ----------

function iniciar() {
  $('menu-btn').append(icone('menu', 20));
  $('ic-wallpaper').append(icone('monitor', 19));
  $('menu-btn').addEventListener('click', () => ($('lateral').classList.contains('aberta') ? fecharMenuMobile() : abrirMenuMobile()));
  $('fundo-menu').addEventListener('click', fecharMenuMobile);
  $('pular').addEventListener('click', (e) => { e.preventDefault(); $('conteudo').focus(); });
  window.matchMedia('(max-width: 640px)').addEventListener('change', () => { if (!ehMobile()) fecharMenuMobile(); ajustarLateral(); });
  ajustarLateral();

  for (const a of ABAS) a.mod.iniciar?.({ redesenhar: () => redesenharAba(a.id) });
  captura.iniciar();

  aoMudar(desenhar);
  window.addEventListener('hashchange', () => mudarRota());

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && $('lateral').classList.contains('aberta')) { fecharMenuMobile(); $('menu-btn').focus(); }
    const digitando = ehDigitavel(e.target);
    // captura rápida: Ctrl+K em qualquer lugar; "/" quando não se está digitando (no teclado ABNT o "/" pode vir com AltGr)
    if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === 'k') {
      e.preventDefault();
      captura.abrir();
      return;
    }
    if (e.key === '/' && !digitando && !e.metaKey && !e.defaultPrevented) {
      e.preventDefault();
      captura.abrir();
      return;
    }
    if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === 'z' && !digitando) {
      if (desfazerUltimo()) e.preventDefault();
    }
  });

  window.addEventListener('beforeunload', (e) => {
    if (documentos.temAlteracoes()) { e.preventDefault(); e.returnValue = ''; }
  });

  // vira o dia / atualiza a saudação
  setInterval(() => {
    desenharCabecalho();
    if (localDate() !== estado.dia) recarregar();
  }, 30_000);

  desenharCabecalho();
  mudarRota({ inicial: true });
  carregarConfig();
  recarregar();
  // primeiro uso (sem config.json): abre o assistente de boas-vindas e não liga o tempo real
  boasVindas.iniciar().then((pendente) => { if (!pendente) conectar(); });
}

iniciar();
