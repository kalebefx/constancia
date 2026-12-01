// Wallpaper da Constância: relógio, constância do GitHub, sistemas, projetos e prazos.
// Leve de propósito: sem loop de animação; o relógio atualiza a cada 15 s,
// alinhado ao minuto, e os dados só são buscados quando o servidor avisa (SSE).
// Cada bloco é posicionado por aparencia.layout; com ?editar=1 (prévia do painel)
// os blocos podem ser arrastados, redimensionados e realinhados.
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

const BLOCOS = ['relogio', 'constancia', 'sistemas', 'projetos', 'prazos', 'midia'];
// Igual ao LAYOUT_PADRAO de src/ops.js: vale se o servidor ainda não mandar `layout`.
const LAYOUT_PADRAO = {
  relogio: { x: 50, y: 40, escala: 1, alinhar: 'centro' },
  constancia: { x: 50, y: 62, escala: 1, alinhar: 'centro' },
  sistemas: { x: 50, y: 74, escala: 1, alinhar: 'centro' },
  projetos: { x: 96.8, y: 6, escala: 1, alinhar: 'direita' },
  prazos: { x: 96.8, y: 88, escala: 1, alinhar: 'direita' },
  midia: { x: 50, y: 3, escala: 1, alinhar: 'centro' },
};
const ALINHAMENTOS = ['esquerda', 'centro', 'direita'];
const ANCORA_X = { esquerda: 0, centro: 50, direita: 100 };
const FASES = { producao: 'produção', beta: 'beta', dev: 'em dev', ideia: 'ideia' };

const EDITAR = new URLSearchParams(location.search).get('editar') === '1';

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
const limitar = (v, min, max) => Math.min(max, Math.max(min, v));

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
let minutoAtual = -1;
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
    const minuto = Math.floor(agora.getTime() / 60_000);
    if (minuto !== minutoAtual) {
      // "commit há 2h" é calculado aqui, então anda junto com o relógio
      minutoAtual = minuto;
      if (ultimo) seguro(() => renderSistemas(ultimo));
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

// ---------- sistemas ----------

/** "há 5 min", "há 2h", "há 3d", "há 2 meses" a partir de uma data ISO. */
function haQuanto(iso) {
  const t = Date.parse(iso);
  if (!Number.isFinite(t)) return '';
  const min = Math.max(0, Math.floor((Date.now() - t) / 60_000));
  if (min < 1) return 'agora';
  if (min < 60) return `há ${min} min`;
  const h = Math.floor(min / 60);
  if (h < 24) return `há ${h}h`;
  const d = Math.floor(h / 24);
  if (d < 60) return `há ${d}d`;
  const meses = Math.floor(d / 30);
  return meses < 24 ? `há ${meses} meses` : `há ${Math.floor(d / 365)} anos`;
}

function hostDe(url) {
  try { return new URL(String(url)).hostname; } catch { return ''; }
}

/** Cor da bolinha e texto da linha de detalhe de um sistema. */
function estadoDoSistema(s) {
  const v = s.ao_vivo && typeof s.ao_vivo === 'object' ? s.ao_vivo : {};
  const partes = [];
  let cor = 'espera';
  if (s.temUrl && v.estado === 'online') {
    cor = 'ok';
    const ms = Number(v.ms);
    partes.push(Number.isFinite(ms) ? `online · ${Math.round(ms)} ms` : 'online');
  } else if (s.temUrl && v.estado === 'local') {
    cor = 'ok';
    partes.push('local');
  } else if (s.temUrl && v.estado === 'fora') {
    cor = 'fora';
    const host = hostDe(v.falhaEm);
    partes.push(host ? `fora do ar · ${host}` : 'fora do ar');
  } else if (s.temUrl) {
    partes.push('verificando…');
  } else {
    // sem endereço: mostra a fase (e a sprint, se o projeto conta sprints)
    if (s.fase === 'dev' || s.fase === 'beta') cor = 'dev';
    partes.push(FASES[s.fase] || String(s.fase || ''));
    if (s.sprint) partes.push(String(s.sprint));
  }
  if (v.commitEm) {
    const ha = haQuanto(v.commitEm);
    if (ha) partes.push(`commit ${ha}`);
  }
  return { cor, detalhe: partes.filter(Boolean).join(' · ') };
}

function renderSistemas(d) {
  const lista = (Array.isArray(d.sistemas) ? d.sistemas : []).filter((s) => s && typeof s === 'object');
  const extras = Math.max(0, Math.round(Number(d.sistemasExtras) || 0));
  const itens = lista.slice(0, 4).map((s) => ({ nome: String(s.nome ?? ''), descricao: String(s.descricao ?? ''), ...estadoDoSistema(s) }));
  trocar($('sistemas'), JSON.stringify([itens, extras]), () => {
    if (!itens.length) return [];
    const nos = itens.map((i) => {
      const item = el('div', 'sis');
      const nome = el('div', 'sis-nome', i.nome);
      if (i.descricao) nome.append(el('span', 'desc', ` · ${i.descricao}`));
      const texto = el('div');
      texto.append(nome, el('div', i.cor === 'fora' ? 'sis-det fora' : 'sis-det', i.detalhe));
      item.append(el('i', `dot ${i.cor}`), texto);
      return item;
    });
    if (extras) nos.push(el('span', 'sis-mais', `+${extras}`));
    return nos;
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

// ---------- posição dos blocos (aparencia.layout) ----------

const posDe = {};
for (const n of document.querySelectorAll('.pos[data-bloco]')) posDe[n.dataset.bloco] = n;

const layout = {};
for (const b of BLOCOS) layout[b] = { ...LAYOUT_PADRAO[b] };
const ligado = Object.fromEntries(BLOCOS.map((b) => [b, true]));
// blocos sendo arrastados/salvos no modo edição: o que chega do servidor não os sobrescreve
const protegidos = new Set();

const numeroEntre = (v, min, max) => typeof v === 'number' && Number.isFinite(v) && v >= min && v <= max;

function layoutDe(bruto, b) {
  const e = bruto && typeof bruto === 'object' && bruto[b] && typeof bruto[b] === 'object' ? bruto[b] : {};
  const p = LAYOUT_PADRAO[b];
  return {
    x: numeroEntre(e.x, 0, 100) ? e.x : p.x,
    y: numeroEntre(e.y, 0, 100) ? e.y : p.y,
    escala: numeroEntre(e.escala, 0.5, 1.6) ? e.escala : p.escala,
    alinhar: ALINHAMENTOS.includes(e.alinhar) ? e.alinhar : p.alinhar,
  };
}

const VISIVEL_MIN = 0.1; // pelo menos 10% da largura do bloco fica sempre na tela

/**
 * x (em %) ajustado para o bloco não sair da tela pela esquerda/direita: com
 * alinhar 'direita' e x perto de 0 (ou 'esquerda' e x perto de 100) o bloco
 * sumiria e não daria mais para pegá-lo no modo edição. Na vertical não há risco:
 * o ponto de âncora acompanha o y. Usa offsetWidth (sem transform) × escala, então
 * não depende de transições em andamento.
 */
function xNaTela(b, x) {
  const n = posDe[b];
  const l = layout[b];
  const W = innerWidth;
  const w = n ? n.offsetWidth * l.escala : 0;
  if (!W || !w) return x;
  const ax = ANCORA_X[l.alinhar] / 100;
  const min = (((ax - 1 + VISIVEL_MIN) * w) / W) * 100;
  const max = ((W - VISIVEL_MIN * w + ax * w) / W) * 100;
  return limitar(x, Math.max(0, min), Math.min(100, max));
}

function aplicarPos(b) {
  const n = posDe[b];
  const l = layout[b];
  if (!n) return;
  n.style.setProperty('--x', String(xNaTela(b, l.x)));
  n.style.setProperty('--y', String(l.y));
  n.style.setProperty('--escala', String(l.escala));
  n.style.setProperty('--ax', String(ANCORA_X[l.alinhar]));
  n.dataset.alinhar = l.alinhar;
  n.classList.toggle('desligado', !ligado[b]);
  if (EDITAR) {
    n.dataset.info = `${n.dataset.nome}${ligado[b] ? '' : ' · oculto'} · ${l.alinhar} · ${Math.round(l.escala * 100)}%`;
  }
}

function renderLayout(d) {
  const bruto = d.layout ?? d.aparencia?.layout;
  const blocos = d.blocos && typeof d.blocos === 'object' ? d.blocos : {};
  for (const b of BLOCOS) {
    ligado[b] = blocos[b] !== false;
    if (!protegidos.has(b)) layout[b] = layoutDe(bruto, b);
    aplicarPos(b);
  }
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
 * Cada foto tem nome próprio (a galeria grava `fundo-<hex>.<ext>` e manda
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
  seguro(() => renderLayout(d));
  seguro(agendarProgresso); // blocos.midia pode ter mudado
  seguro(() => renderGrade(d.github));
  seguro(() => renderSistemas(d));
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
    carregarMidia(); // o evento "midia" não manda o estado ao conectar
  });
  fonte.addEventListener('mudou', () => carregar());
  fonte.addEventListener('midia', (ev) => {
    try { aplicarMidia(JSON.parse(ev.data)); } catch { /* aviso estranho: ignora */ }
  });
  fonte.addEventListener('error', () => {
    if (fonte) fonte.close();
    fonte = null;
    timerReconexao = setTimeout(conectar, espera);
    espera = Math.min(espera * 2, ESPERA_MAX);
  });
}

// ---------- tocando agora (controles de mídia do Windows) ----------
// Recolhido: "♪ Título — Artista" + linha fina de progresso. Com o mouse em cima
// (Lively com entrada de mouse), abre capa, título, artista e ⏮ ⏯ ⏭.
// O progresso é estimado aqui entre os avisos do servidor: um passo por segundo só
// enquanto toca e a página está visível; parado ou oculto, nenhum timer roda.

const SOME_PARADO_MS = 30_000; // pausado/parado por 30 s: o bloco some
const ICONES = {
  anterior: 'M6 6h2v12H6zM9.5 12 18 6v12z',
  proxima: 'M16 6h2v12h-2zM6 18l8.5-6L6 6z',
  tocar: 'M8 5v14l11-7z',
  pausar: 'M6 5h4v14H6zm8 0h4v14h-4z',
};

const midia = {
  estado: { disponivel: false },
  recebidoEm: 0,
  ultimoTocandoEm: 0,
  visivel: false,
  capa: null,
  timerProgresso: null,
  timerSumir: null,
  ui: null,
};

function icone(d) {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('aria-hidden', 'true');
  const p = document.createElementNS(ns, 'path');
  p.setAttribute('d', d);
  svg.append(p);
  return svg;
}

function montarMidia() {
  const botao = (cmd, rotulo, d) => {
    const b = el('button', 'mid-btn');
    b.type = 'button';
    b.title = rotulo;
    b.setAttribute('aria-label', rotulo);
    b.append(icone(d));
    b.addEventListener('click', (e) => { e.stopPropagation(); comandoMidia(cmd); });
    return b;
  };
  const barra = () => { const p = el('div', 'mid-prog'); p.append(el('b')); return p; };

  // recolhido
  const txt = el('span', 'mid-txt');
  const progCurta = barra();
  const linha = el('div', 'mid-linha');
  linha.append(txt, progCurta);
  const curtaIn = el('div', 'mid-dobra');
  curtaIn.append(linha);
  const curta = el('div', 'mid-curta');
  curta.append(curtaIn);

  // aberto
  const img = new Image();
  img.alt = '';
  img.decoding = 'async';
  const capa = el('div', 'mid-capa');
  capa.append(img);
  img.addEventListener('error', () => capa.classList.remove('com-capa'));
  const titulo = el('div', 'mid-titulo');
  const artista = el('div', 'mid-artista');
  const tocar = botao('tocarPausar', 'Tocar ou pausar', ICONES.pausar);
  tocar.classList.add('mid-tocar');
  const botoes = el('div', 'mid-botoes');
  botoes.append(botao('anterior', 'Anterior', ICONES.anterior), tocar, botao('proxima', 'Próxima', ICONES.proxima));
  const info = el('div', 'mid-info');
  info.append(titulo, artista, botoes);
  const topo = el('div', 'mid-topo');
  topo.append(capa, info);
  const progCheia = barra();
  const cheiaIn = el('div', 'mid-dobra');
  cheiaIn.append(topo, progCheia);
  const cheia = el('div', 'mid-cheia');
  cheia.append(cheiaIn);

  const raiz = el('div', 'mid');
  raiz.append(curta, cheia);
  return {
    raiz, txt, img, capa, titulo, artista, tocar,
    tocarPath: tocar.querySelector('path'),
    barras: [progCurta, progCheia],
  };
}

/** Posição atual em segundos, andando a partir do último estado se está tocando. */
function posicaoAgora() {
  const e = midia.estado;
  let p = Number(e.posicaoS) || 0;
  if (e.tocando) {
    // atualizadoEm é do relógio do servidor (mesmo PC); se parecer errado, usa a chegada
    const a = Number(e.atualizadoEm);
    const base = Number.isFinite(a) && Math.abs(a - midia.recebidoEm) < 5 * 60_000 ? a : midia.recebidoEm;
    p += Math.max(0, (Date.now() - base) / 1000);
  }
  const d = Number(e.duracaoS) || 0;
  return d > 0 ? limitar(p, 0, d) : p;
}

function atualizarProgresso() {
  const u = midia.ui;
  if (!u) return;
  const d = Number(midia.estado.duracaoS) || 0;
  const fracao = d > 0 ? posicaoAgora() / d : 0;
  for (const p of u.barras) {
    p.hidden = !(d > 0); // stream sem duração: sem barra
    p.firstChild.style.transform = `scaleX(${fracao.toFixed(4)})`;
  }
}

function agendarProgresso() {
  const e = midia.estado;
  const deve = midia.visivel && e.tocando && Number(e.duracaoS) > 0 && !document.hidden && ligado.midia;
  if (deve && !midia.timerProgresso) {
    atualizarProgresso();
    midia.timerProgresso = setInterval(atualizarProgresso, 1000);
  } else if (!deve && midia.timerProgresso) {
    clearInterval(midia.timerProgresso);
    midia.timerProgresso = null;
  }
}

function deveMostrarMidia() {
  const e = midia.estado;
  if (!e.disponivel || !e.titulo) return false;
  return !!e.tocando || Date.now() - midia.ultimoTocandoEm < SOME_PARADO_MS;
}

function atualizarMidia() {
  clearTimeout(midia.timerSumir);
  const e = midia.estado;
  const bloco = $('midia');
  if (deveMostrarMidia()) {
    if (!midia.ui) midia.ui = montarMidia();
    const u = midia.ui;
    const titulo = String(e.titulo);
    const artista = e.artista ? String(e.artista) : '';
    u.txt.textContent = `♪ ${artista ? `${titulo} — ${artista}` : titulo}`;
    u.titulo.textContent = titulo;
    u.artista.textContent = artista || (e.album ? String(e.album) : '');
    u.tocarPath.setAttribute('d', e.tocando ? ICONES.pausar : ICONES.tocar);
    const rotulo = e.tocando ? 'Pausar' : 'Tocar';
    u.tocar.title = rotulo;
    u.tocar.setAttribute('aria-label', rotulo);
    // capa: só baixa quando a versão muda
    const versao = e.temCapa ? String(e.capaVersao ?? '') : null;
    if (versao !== midia.capa) {
      midia.capa = versao;
      if (versao !== null) {
        u.img.src = `/api/midia/capa?v=${encodeURIComponent(versao)}`;
        u.capa.classList.add('com-capa');
      } else {
        u.img.removeAttribute('src');
        u.capa.classList.remove('com-capa');
      }
    }
    if (!midia.visivel) {
      midia.visivel = true;
      clearTimeout(bloco._fade);
      bloco.classList.add('saindo');
      bloco.replaceChildren(u.raiz);
      void bloco.offsetWidth;
      bloco.classList.remove('saindo');
    }
    atualizarProgresso();
    if (!e.tocando) {
      const resta = SOME_PARADO_MS - (Date.now() - midia.ultimoTocandoEm);
      midia.timerSumir = setTimeout(atualizarMidia, Math.max(0, resta) + 50);
    }
  } else if (midia.visivel) {
    if (e.disponivel && e.titulo && posDe.midia?.matches(':hover')) {
      // pausado há 30 s mas com o mouse em cima: espera sair para sumir
      midia.timerSumir = setTimeout(atualizarMidia, 5000);
    } else {
      midia.visivel = false;
      clearTimeout(bloco._fade);
      bloco.classList.add('saindo');
      bloco._fade = setTimeout(() => {
        if (midia.visivel) return;
        bloco.replaceChildren();
        bloco.classList.remove('saindo');
      }, reduzMovimento.matches ? 0 : FADE_MS);
    }
  }
  agendarProgresso();
}

function aplicarMidia(s) {
  midia.estado = s && typeof s === 'object' ? s : { disponivel: false };
  midia.recebidoEm = Date.now();
  if (midia.estado.tocando) midia.ultimoTocandoEm = midia.recebidoEm;
  atualizarMidia();
}

async function carregarMidia() {
  try {
    const r = await fetch('/api/midia', { cache: 'no-store' });
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    aplicarMidia(await r.json());
  } catch {
    aplicarMidia({ disponivel: false }); // servidor sem mídia ou fora do ar: o bloco some
  }
}

async function comandoMidia(cmd) {
  const e = midia.estado;
  if (cmd === 'tocarPausar' && e.titulo) {
    // resposta imediata no botão; o estado real chega pelo SSE em ~1 s
    aplicarMidia({ ...e, posicaoS: posicaoAgora(), atualizadoEm: Date.now(), tocando: !e.tocando });
  }
  try {
    const r = await fetch(`/api/midia/${encodeURIComponent(cmd)}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: '{}',
    });
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
  } catch {
    carregarMidia(); // o player recusou/nada tocando: volta ao estado real
  }
}

// ---------- modo edição (?editar=1, só na prévia do painel) ----------

const ENCAIXE = 1.5;      // a menos de 1,5% do centro, encaixa na linha do centro
const PASSO_ESCALA = 0.05;
const ESPERA_RODA_MS = 400;

function iniciarEdicao() {
  document.documentElement.classList.add('editando');
  const guiaV = el('div', 'guia guia-v');
  const guiaH = el('div', 'guia guia-h');
  guiaV.hidden = guiaH.hidden = true;
  document.body.append(guiaV, guiaH);

  let gesto = null;
  const rodaAntes = {};
  const timerRoda = {};
  const arred = (v, casas) => Math.round(v * 10 ** casas) / 10 ** casas;
  const mesmo = (a, b) => a.x === b.x && a.y === b.y && a.escala === b.escala && a.alinhar === b.alinhar;

  async function salvar(b, antes) {
    const depois = { ...layout[b] };
    if (mesmo(antes, depois)) { liberar(b); return; }
    try {
      const r = await fetch('/api/op/definirAparencia', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ layout: { [b]: depois } }),
      });
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      // o painel (página pai) pode oferecer "desfazer" com o valor anterior
      if (window.parent !== window) {
        window.parent.postMessage({ tipo: 'constancia:layout', bloco: b, antes, depois }, location.origin);
      }
    } catch (e) {
      console.warn('wallpaper: não salvou a posição', e);
      layout[b] = antes;
      aplicarPos(b);
    } finally {
      liberar(b);
      carregar();
    }
  }

  /** Solta a proteção contra o SSE, a não ser que um novo gesto já tenha começado. */
  function liberar(b) {
    if (rodaAntes[b] || (gesto && gesto.b === b)) return;
    protegidos.delete(b);
  }

  /** x mostrado agora (já ajustado para a tela), base dos cálculos dos gestos. */
  const xMostrado = (b) => xNaTela(b, layout[b].x);

  function fimDoGesto(n) {
    n.classList.remove('arrastando');
    guiaV.hidden = guiaH.hidden = true;
    gesto = null;
  }

  for (const b of BLOCOS) {
    const n = posDe[b];
    if (!n) continue;
    const alca = el('i', 'alca');
    alca.title = 'arraste para mudar o tamanho';
    n.append(alca);

    n.addEventListener('pointerdown', (e) => {
      if (e.button !== 0 || gesto) return;
      e.preventDefault();
      try { n.setPointerCapture(e.pointerId); } catch { /* sem captura, o arraste ainda funciona dentro do bloco */ }
      const xBase = xMostrado(b);
      const ancora = { x: (xBase / 100) * innerWidth, y: (layout[b].y / 100) * innerHeight };
      gesto = {
        b, id: e.pointerId, tipo: e.target === alca ? 'escala' : 'mover',
        x0: e.clientX, y0: e.clientY, inicio: { ...layout[b] }, xBase, moveu: false,
        ancora, d0: Math.max(8, Math.hypot(e.clientX - ancora.x, e.clientY - ancora.y)),
      };
      protegidos.add(b);
      n.classList.add('arrastando');
    });

    n.addEventListener('pointermove', (e) => {
      const g = gesto;
      if (!g || g.b !== b || e.pointerId !== g.id) return;
      const dx = e.clientX - g.x0;
      const dy = e.clientY - g.y0;
      if (!g.moveu && Math.hypot(dx, dy) < 3) return; // clique/duplo clique não move
      g.moveu = true;
      if (g.tipo === 'mover') {
        const xLivre = g.xBase + (dx / innerWidth) * 100;
        const yLivre = g.inicio.y + (dy / innerHeight) * 100;
        const noCentroX = Math.abs(xLivre - 50) < ENCAIXE;
        const noCentroY = Math.abs(yLivre - 50) < ENCAIXE;
        layout[b] = {
          ...layout[b],
          x: noCentroX ? 50 : limitar(Math.round(xLivre), 0, 100),
          y: noCentroY ? 50 : limitar(Math.round(yLivre), 0, 100),
        };
        guiaV.hidden = !noCentroX;
        guiaH.hidden = !noCentroY;
      } else {
        const d = Math.hypot(e.clientX - g.ancora.x, e.clientY - g.ancora.y);
        const escala = Math.round(((g.inicio.escala * d) / g.d0) / PASSO_ESCALA) * PASSO_ESCALA;
        layout[b] = { ...layout[b], escala: arred(limitar(escala, 0.5, 1.6), 2) };
      }
      // o que é salvo já é o que está na tela (nunca um bloco fora da tela)
      layout[b].x = arred(xMostrado(b), 1);
      aplicarPos(b);
    });

    n.addEventListener('pointerup', (e) => {
      const g = gesto;
      if (!g || g.b !== b || e.pointerId !== g.id) return;
      fimDoGesto(n);
      if (g.moveu) salvar(b, g.inicio);
      else liberar(b);
    });

    n.addEventListener('pointercancel', (e) => {
      const g = gesto;
      if (!g || g.b !== b || e.pointerId !== g.id) return;
      fimDoGesto(n);
      layout[b] = g.inicio;
      aplicarPos(b);
      liberar(b);
    });

    n.addEventListener('wheel', (e) => {
      e.preventDefault();
      if (gesto) return;
      if (!rodaAntes[b]) rodaAntes[b] = { ...layout[b] };
      protegidos.add(b);
      const passo = e.deltaY < 0 ? PASSO_ESCALA : -PASSO_ESCALA;
      layout[b] = { ...layout[b], escala: arred(limitar(layout[b].escala + passo, 0.5, 1.6), 2) };
      layout[b].x = arred(xMostrado(b), 1);
      aplicarPos(b);
      clearTimeout(timerRoda[b]);
      timerRoda[b] = setTimeout(() => {
        const antes = rodaAntes[b];
        delete rodaAntes[b];
        salvar(b, antes);
      }, ESPERA_RODA_MS);
    }, { passive: false });

    n.addEventListener('dblclick', (e) => {
      e.preventDefault();
      if (gesto || rodaAntes[b]) return;
      // troca o lado da âncora sem tirar o bloco do lugar: só o alinhamento muda
      const antes = { ...layout[b] };
      const prox = ALINHAMENTOS[(ALINHAMENTOS.indexOf(antes.alinhar) + 1) % ALINHAMENTOS.length];
      // posição calculada pelos valores finais (não pela caixa na tela, que pode estar
      // no meio da transição de 450 ms depois de um giro da roda ou de um modelo)
      const largura = ((posDe[b].offsetWidth * antes.escala) / innerWidth) * 100;
      const esquerda = xMostrado(b) - (largura * ANCORA_X[antes.alinhar]) / 100;
      protegidos.add(b);
      layout[b] = { ...antes, alinhar: prox, x: limitar(esquerda + (largura * ANCORA_X[prox]) / 100, 0, 100) };
      layout[b].x = arred(xMostrado(b), 1);
      aplicarPos(b);
      salvar(b, antes);
    });
  }
}

// ---------- início ----------

for (const b of BLOCOS) aplicarPos(b); // posições padrão até chegar o layout salvo
// o limite "não sair da tela" depende da largura do bloco: refaz quando o conteúdo
// ou a janela mudam de tamanho (só dispara em mudança real, sem custo parado)
if ('ResizeObserver' in window) {
  const observador = new ResizeObserver((itens) => { for (const i of itens) aplicarPos(i.target.dataset.bloco); });
  for (const b of BLOCOS) if (posDe[b]) observador.observe(posDe[b]);
}
window.addEventListener('resize', () => { for (const b of BLOCOS) aplicarPos(b); });
if (EDITAR) iniciarEdicao();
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
  if (!document.hidden) { tick(); carregar(); carregarMidia(); }
  agendarProgresso(); // oculto: o passo de 1 s do progresso para
});
