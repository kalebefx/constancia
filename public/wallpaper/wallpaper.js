// Wallpaper do painel-dev: relógio, constância do GitHub, projetos e prazos.
// Leve de propósito: sem loop de animação; o relógio atualiza a cada 15 s,
// alinhado ao minuto, e os dados só são buscados quando o servidor avisa (SSE).
'use strict';

const DIAS = ['domingo', 'segunda-feira', 'terça-feira', 'quarta-feira', 'quinta-feira', 'sexta-feira', 'sábado'];
const MESES = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];
const SEMANAS = 53;
const PASSO_RELOGIO = 15_000;
const FADE_MS = 260;
const CROSSFADE_MS = 600;
const ESPERA_MIN = 1_000;
const ESPERA_MAX = 30_000;

const $ = (id) => document.getElementById(id);
const reduzMovimento = window.matchMedia('(prefers-reduced-motion: reduce)');

// ---------- utilidades ----------

function el(tag, classe, texto) {
  const n = document.createElement(tag);
  if (classe) n.className = classe;
  if (texto !== undefined && texto !== null) n.textContent = String(texto);
  return n;
}

const pad2 = (n) => String(n).padStart(2, '0');

/** Data local AAAA-MM-DD (nunca toISOString, que é UTC). */
function dataLocal(d) {
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
}

function ddmm(iso) {
  const [, m, d] = String(iso).split('-');
  return `${d}/${m}`;
}

const numero = (n) => Number(n || 0).toLocaleString('pt-BR');

/**
 * Troca o conteúdo de um bloco com um fade curto, só se algo mudou.
 * `construir` devolve a lista de nós novos (lista vazia = bloco some).
 */
function trocar(bloco, chave, construir) {
  if (bloco.dataset.chave === chave) return;
  bloco.dataset.chave = chave;
  clearTimeout(bloco._fade);
  const aplicar = () => {
    bloco.replaceChildren(...construir());
    void bloco.offsetWidth; // garante que o "saindo" foi computado antes de voltar
    bloco.classList.remove('saindo');
  };
  if (reduzMovimento.matches) {
    bloco.replaceChildren(...construir());
    bloco.classList.remove('saindo');
    return;
  }
  if (bloco.childElementCount === 0) {
    bloco.classList.add('saindo');
    aplicar();
    return;
  }
  bloco.classList.add('saindo');
  bloco._fade = setTimeout(aplicar, FADE_MS);
}

// ---------- relógio ----------

let diaAtual = dataLocal(new Date());
let timerRelogio = null;

function tick() {
  const agora = new Date();
  $('hh').textContent = pad2(agora.getHours());
  $('mm').textContent = pad2(agora.getMinutes());
  $('date').textContent = `${DIAS[agora.getDay()]}, ${agora.getDate()} de ${MESES[agora.getMonth()]}`;

  const hoje = dataLocal(agora);
  if (hoje !== diaAtual) {
    // virou o dia: a grade anda uma casa e os prazos mudam a contagem
    diaAtual = hoje;
    if (ultimo) renderGrade(ultimo.github);
    carregar();
  }
  agendarTick();
}

function agendarTick() {
  clearTimeout(timerRelogio);
  // próximo múltiplo de 15 s (00, 15, 30, 45): a troca de minuto aparece na hora certa
  const espera = PASSO_RELOGIO - (Date.now() % PASSO_RELOGIO) + 25;
  timerRelogio = setTimeout(tick, espera);
}

// ---------- grade de constância (GitHub) ----------

function renderGrade(gh) {
  const bloco = $('streak');
  const valido = gh && Array.isArray(gh.dias);
  const chave = valido ? `${diaAtual}|${gh.total}|${gh.sequencia}|${JSON.stringify(gh.dias)}` : '';
  trocar(bloco, chave, () => {
    if (!valido) return [];
    const area = el('div', 'gh-area');

    const total = Number(gh.total) || 0;
    const seq = Number(gh.sequencia) || 0;
    const rotulo = el('div', 'label');
    rotulo.append(
      'constância · ', el('b', null, numero(total)),
      total === 1 ? ' commit no último ano · sequência ' : ' commits no último ano · sequência ',
      el('b', null, numero(seq)),
      seq === 1 ? ' dia' : ' dias',
    );

    const nivelDe = new Map();
    for (const d of gh.dias) {
      if (d && typeof d.data === 'string') nivelDe.set(d.data, Math.max(0, Math.min(4, Math.round(Number(d.nivel) || 0))));
    }
    const grade = el('div', 'gh');
    grade.setAttribute('role', 'img');
    grade.setAttribute('aria-label', 'Grade de contribuições do último ano');
    const [a, m, d] = diaAtual.split('-').map(Number);
    const hoje = new Date(a, m - 1, d);
    const indiceHoje = (SEMANAS - 1) * 7 + hoje.getDay(); // colunas = semanas de domingo a sábado
    for (let i = 0; i <= indiceHoje; i++) {
      const dia = new Date(a, m - 1, d - (indiceHoje - i));
      const nivel = nivelDe.get(dataLocal(dia)) || 0;
      const c = el('i', nivel ? `n${nivel}` : null);
      if (i === indiceHoje) c.classList.add('today');
      grade.append(c);
    }

    area.append(rotulo, grade);
    return [area];
  });
}

// ---------- projetos ----------

function renderProjetos(lista) {
  const projetos = Array.isArray(lista) ? lista : [];
  trocar($('projetos'), JSON.stringify(projetos), () => {
    if (!projetos.length) return [];
    const nos = [el('div', 'label section-title', 'projetos')];
    for (const p of projetos) {
      const espera = !!p.aguardando;
      const linha = el('div', 'row');
      linha.append(
        el('span', 'name', p.nome),
        el('span', espera ? 'val wait' : 'val', espera ? 'aguardando' : p.rotulo || ''),
      );
      const barra = el('div', 'line');
      const preenchido = el('b', espera ? 'wait' : null);
      const pct = Number(p.pct);
      preenchido.style.width = `${Number.isFinite(pct) ? Math.max(0, Math.min(100, pct)) : 0}%`;
      barra.append(preenchido);
      const proj = el('div', 'proj');
      proj.append(linha, barra);
      nos.push(proj);
    }
    return nos;
  });
}

// ---------- prazos ----------

function renderPrazos(lista) {
  const prazos = Array.isArray(lista) ? lista : [];
  trocar($('prazos'), JSON.stringify(prazos), () => {
    if (!prazos.length) return [];
    const nos = [el('div', 'label section-title', 'próximos prazos')];
    for (const p of prazos) {
      const dias = Number(p.dias);
      let classe = 'dl';
      const quando = el('span', 'when');
      if (dias < 0) {
        classe += ' late';
        quando.append(`${ddmm(p.data)} · `, el('em', null, 'atrasado'));
      } else if (dias === 0) {
        classe += ' now';
        quando.append(el('em', null, 'hoje'));
      } else {
        if (p.nivel === 'hoje') classe += ' now';
        else if (p.nivel === 'perto') classe += ' soon';
        quando.append(`${ddmm(p.data)} · `, el('em', null, `${dias}d`));
      }
      const linha = el('div', classe);
      linha.append(el('span', 'what', p.texto), quando);
      nos.push(linha);
    }
    return nos;
  });
}

// ---------- fundo (foto + escurecer, com crossfade) ----------

const camadas = [$('fotoA'), $('fotoB')];
let camadaAtiva = null;
let urlFoto = null;      // URL mostrada (ou pedida) agora; null = gradiente
let pedidoFoto = 0;
let escurecer = 0.45;
let timerSaida = null;

/** Mostra a foto de `url` com crossfade; null volta ao gradiente. Trocar foto = trocar esta URL. */
function mostrarFoto(url) {
  if (url === urlFoto) return;
  urlFoto = url;
  const pedido = ++pedidoFoto;
  if (!url) {
    for (const c of camadas) c.classList.remove('ativa');
    camadaAtiva = null;
    aplicarVeu();
    return;
  }
  const img = new Image();
  img.src = url;
  const pronto = img.decode ? img.decode() : new Promise((ok, erro) => { img.onload = ok; img.onerror = erro; });
  pronto.then(() => {
    if (pedido !== pedidoFoto) return;
    const anterior = camadaAtiva;
    const proxima = anterior === camadas[0] ? camadas[1] : camadas[0];
    proxima.style.backgroundImage = `url("${url}")`;
    proxima.classList.add('topo');
    if (anterior) anterior.classList.remove('topo');
    void proxima.offsetWidth;
    proxima.classList.add('ativa');
    camadaAtiva = proxima;
    aplicarVeu();
    // a de baixo só some depois que a nova cobriu a tela (sem "piscar" o gradiente)
    clearTimeout(timerSaida);
    if (anterior) {
      timerSaida = setTimeout(() => {
        if (camadaAtiva !== anterior) anterior.classList.remove('ativa');
      }, reduzMovimento.matches ? 0 : CROSSFADE_MS + 50);
    }
  }).catch(() => {
    if (pedido === pedidoFoto) urlFoto = null; // tenta de novo no próximo aviso
  });
}

function aplicarVeu() {
  $('veu').style.opacity = camadaAtiva ? String(escurecer) : '0';
}

let assinaturaLegada = { foto: null, sig: null };

/**
 * Versão da foto atual para montar `/fundo?v=<versão>`.
 * Com galeria (aparencia.fotoAtual) a versão é o próprio id da foto.
 * Sem ela, o arquivo pode ter sido trocado mantendo o nome (fundo.jpg),
 * então a versão é uma assinatura do conteúdo (só calculada quando há aviso de mudança).
 */
async function versaoDaFoto(ap) {
  if (ap.fotoAtual) return String(ap.fotoAtual);
  try {
    const r = await fetch('/fundo', { cache: 'no-store' });
    if (!r.ok) return null;
    const buf = await r.arrayBuffer();
    let sig = String(buf.byteLength);
    if (window.crypto && crypto.subtle) {
      const h = new Uint8Array(await crypto.subtle.digest('SHA-1', buf));
      sig = Array.from(h.slice(0, 8), (b) => b.toString(16).padStart(2, '0')).join('');
    }
    assinaturaLegada = { foto: ap.foto, sig };
    return `${ap.foto}-${sig}`;
  } catch {
    // servidor caiu no meio: mantém o que já está na tela
    return assinaturaLegada.foto === ap.foto ? `${ap.foto}-${assinaturaLegada.sig}` : undefined;
  }
}

let pedidoFundo = 0;

async function renderFundo(ap) {
  const pedido = ++pedidoFundo;
  const aparencia = ap && typeof ap === 'object' ? ap : {};
  const e = Number(aparencia.escurecer);
  escurecer = Number.isFinite(e) ? Math.max(0, Math.min(1, e)) : 0.45;
  if (!aparencia.foto && !aparencia.fotoAtual) {
    mostrarFoto(null);
    return;
  }
  aplicarVeu();
  const versao = await versaoDaFoto(aparencia);
  if (pedido !== pedidoFundo || versao === undefined) return; // chegou um aviso mais novo
  mostrarFoto(versao === null ? null : `/fundo?v=${encodeURIComponent(versao)}`);
}

// ---------- dados ----------

let ultimo = null;
let emVoo = null;
let deNovo = false;

function render(d) {
  renderGrade(d.github);
  renderProjetos(d.projetos);
  renderPrazos(d.prazos);
  renderFundo(d.aparencia);
}

async function carregar() {
  if (emVoo) { deNovo = true; return emVoo; }
  emVoo = (async () => {
    try {
      const r = await fetch('/api/wallpaper', { cache: 'no-store' });
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      const d = await r.json();
      ultimo = d;
      render(d);
    } catch {
      // servidor fora do ar: fica o último render e o relógio segue
    }
  })();
  await emVoo;
  emVoo = null;
  if (deNovo) { deNovo = false; carregar(); }
}

// ---------- tempo real (SSE com reconexão e backoff) ----------

let fonte = null;
let espera = ESPERA_MIN;
let timerReconexao = null;

function conectar() {
  clearTimeout(timerReconexao);
  if (fonte) fonte.close();
  fonte = new EventSource('/api/eventos');
  fonte.addEventListener('open', () => {
    espera = ESPERA_MIN;
    carregar(); // (re)conectou: pode ter perdido avisos enquanto estava fora
  });
  fonte.addEventListener('mudou', () => carregar());
  fonte.addEventListener('error', () => {
    if (fonte) fonte.close();
    fonte = null;
    timerReconexao = setTimeout(conectar, espera);
    espera = Math.min(espera * 2, ESPERA_MAX);
  });
}

// ---------- início ----------

tick();
carregar();
conectar();
document.addEventListener('visibilitychange', () => {
  if (!document.hidden) tick();
});
