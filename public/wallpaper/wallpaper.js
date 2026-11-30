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
const CHECAGEM_FOTO_MS = 5 * 60_000; // troca horária/diária muda sem mexer nos dados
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
  const m = /^\d{4}-(\d{2})-(\d{2})$/.exec(String(iso ?? ''));
  return m ? `${m[2]}/${m[1]}` : '';
}

/** Roda um passo do render isolado: um item ruim não impede os outros blocos. */
function seguro(passo) {
  try { passo(); } catch (e) { console.warn('wallpaper:', e); }
}

const numero = (n) => Number(n || 0).toLocaleString('pt-BR');

/**
 * Troca o conteúdo de um bloco com um fade curto, só se algo mudou.
 * `construir` devolve a lista de nós novos (lista vazia = bloco some).
 * Os nós são montados antes do fade: se a montagem falhar, o conteúdo atual fica.
 */
function trocar(bloco, chave, construir) {
  if (bloco.dataset.chave === chave) return;
  const nos = construir();
  bloco.dataset.chave = chave;
  clearTimeout(bloco._fade);
  const aplicar = () => {
    bloco.replaceChildren(...nos);
    void bloco.offsetWidth; // garante que o "saindo" foi computado antes de voltar
    bloco.classList.remove('saindo');
  };
  if (reduzMovimento.matches) {
    bloco.replaceChildren(...nos);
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
  try {
    const agora = new Date();
    $('hh').textContent = pad2(agora.getHours());
    $('mm').textContent = pad2(agora.getMinutes());
    $('date').textContent = `${DIAS[agora.getDay()]}, ${agora.getDate()} de ${MESES[agora.getMonth()]}`;

    const hoje = dataLocal(agora);
    if (hoje !== diaAtual) {
      // virou o dia: a grade anda uma casa e os prazos mudam a contagem
      diaAtual = hoje;
      if (ultimo) seguro(() => renderGrade(ultimo.github));
      carregar();
    }
  } finally {
    agendarTick(); // o relógio nunca para
  }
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

    // O GitHub data os dias em UTC (à noite já pode existir "amanhã"); a grade termina
    // no dia LOCAL, então um dia futuro no cache simplesmente não aparece.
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
      if (!p || typeof p !== 'object') continue; // item estranho não derruba a lista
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
      if (!p || typeof p !== 'object') continue;
      const dias = p.dias === null || p.dias === undefined || p.dias === '' ? NaN : Number(p.dias);
      const data = ddmm(p.data);
      const comData = (em) => (data ? [`${data} · `, em] : [em]);
      let classe = 'dl';
      const quando = el('span', 'when');
      if (!Number.isFinite(dias)) {
        quando.append(data); // sem contagem confiável: mostra só a data
      } else if (dias < 0) {
        classe += ' late';
        quando.append(...comData(el('em', null, 'atrasado')));
      } else if (dias === 0) {
        classe += ' now';
        quando.append(el('em', null, 'hoje'));
      } else {
        if (p.nivel === 'hoje') classe += ' now';
        else if (p.nivel === 'perto') classe += ' soon';
        quando.append(...comData(el('em', null, `${Math.round(dias)}d`)));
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
let urlMostrada = null;  // URL que está na tela; null = gradiente
let urlFoto = null;      // URL mostrada ou sendo carregada agora
let pedidoFoto = 0;
let escurecer = 0.45;
let timerSaida = null;

/**
 * Mostra a foto de `url` com crossfade; null volta ao gradiente.
 * Trocar de foto = trocar esta URL. A mesma URL não baixa nada de novo.
 */
function mostrarFoto(url) {
  if (url === urlFoto) return;
  urlFoto = url;
  const pedido = ++pedidoFoto;
  if (!url) {
    for (const c of camadas) c.classList.remove('ativa');
    camadaAtiva = null;
    urlMostrada = null;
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
    urlMostrada = url;
    aplicarVeu();
    // a de baixo só some depois que a nova cobriu a tela (sem "piscar" o gradiente)
    clearTimeout(timerSaida);
    if (anterior) {
      timerSaida = setTimeout(() => {
        if (camadaAtiva !== anterior) anterior.classList.remove('ativa');
      }, reduzMovimento.matches ? 0 : CROSSFADE_MS + 50);
    }
  }).catch(() => {
    // a foto falhou (404, arquivo ruim, servidor caiu): a foto atual fica na tela;
    // o próximo aviso tenta essa URL de novo
    if (pedido === pedidoFoto) urlFoto = urlMostrada;
  });
}

function aplicarVeu() {
  $('veu').style.opacity = camadaAtiva ? String(escurecer) : '0';
}

/**
 * Cada foto tem nome próprio (a galeria da 8b grava `fundo-<hex>.<ext>` e manda
 * `aparencia.fotoAtual`), então a versão da URL é o id/nome da foto: nada é baixado
 * só para descobrir se ela mudou.
 */
function renderFundo(ap) {
  const aparencia = ap && typeof ap === 'object' ? ap : {};
  const e = Number(aparencia.escurecer);
  escurecer = Number.isFinite(e) ? Math.max(0, Math.min(1, e)) : 0.45;
  const versao = aparencia.fotoAtual || aparencia.foto;
  // URL cacheável com o nome exato: decode e CSS reusam o mesmo download e não há troca no meio
  mostrarFoto(versao ? `/fundo/${encodeURIComponent(String(versao))}` : null);
  aplicarVeu();
}

// ---------- dados ----------

let ultimo = null;
let emVoo = null;
let deNovo = false;

function render(d) {
  seguro(() => renderGrade(d.github));
  seguro(() => renderProjetos(d.projetos));
  seguro(() => renderPrazos(d.prazos));
  seguro(() => renderFundo(d.aparencia));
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

// a primeira carga vem do `open` do SSE (e de novo a cada reconexão)
tick();
conectar();
// A troca automática de fotos acontece só com o passar do tempo (sem aviso do servidor):
// a cada 5 min rebusca o JSON (barato) e, se `fotoAtual` mudou, o crossfade roda.
// A imagem só é baixada quando o nome muda; oculto = não busca.
setInterval(() => { if (!document.hidden) carregar(); }, CHECAGEM_FOTO_MS);
document.addEventListener('visibilitychange', () => {
  // oculto: pausa o brilho e o piscar (CSS); visível: o relógio acerta na hora
  document.documentElement.classList.toggle('oculto', document.hidden);
  if (!document.hidden) { tick(); carregar(); }
});
