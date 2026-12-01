// Aba Aparência: galeria de fundos (várias fotos, troca automática), escurecimento, quais blocos aparecem,
// posição dos blocos (prévia em modo edição + modelos prontos) e as configurações do primeiro uso.
import { h, icone, cabecalho, dica, toast, confirmar, vazio, barra, trocarConteudo } from '../ui.js';
import { estado, api, executar, recarregar, BLOCOS, LAYOUT_PADRAO } from '../estado.js';
import { iconeExtra, iconeBloco, abrir as abrirConfiguracoes } from './boas-vindas.js';

const TIPOS_OK = ['image/jpeg', 'image/png', 'image/webp'];
const LIMITE = 15 * 1024 * 1024;
const MAX_FOTOS = 30;
const MAX_ESCURECER = 0.85;

const TROCAS = [
  { id: 'desligada', rotulo: 'Desligada', explica: 'O wallpaper mostra sempre a foto selecionada (a que tem a marca de visto).' },
  { id: 'diaria', rotulo: 'Todo dia', explica: 'Uma foto diferente da galeria a cada dia, em sequência.' },
  { id: 'horaria', rotulo: 'A cada hora', explica: 'A foto muda a cada hora, em sequência pela galeria.' },
];

let envio = null; // { atual, total } durante o envio
let timer = null;
let antesDoArraste = null;
let iframe = null;
let observador = null;
let refs = {};
let fotoNoAr = null; // aparencia.fotoAtual de /api/wallpaper (o que está na tela agora)
let trocaDoNoAr = null; // aparencia.troca na mesma resposta: se a troca mudou, fotoNoAr está velha
let seqNoAr = 0; // só a resposta do pedido mais recente vale
let relogio = null;
let ativo = false;
let config = null; // GET /api/configuracao -> atual { nome, githubUser, dataDir }

// Modelos prontos de posição (x/y em % da tela; a escala de cada bloco é mantida).
const pos = (x, y, alinhar) => ({ x, y, alinhar });
const MODELOS = [
  {
    id: 'centro', nome: 'Centro', explica: 'Relógio e constância no meio da tela. É o padrão.',
    layout: Object.fromEntries(Object.entries(LAYOUT_PADRAO).map(([k, l]) => [k, pos(l.x, l.y, l.alinhar)])),
  },
  {
    id: 'cantos', nome: 'Cantos', explica: 'Tudo nos cantos: o meio fica livre para a arte do fundo.',
    layout: {
      relogio: pos(4, 8, 'esquerda'), constancia: pos(4, 86, 'esquerda'), sistemas: pos(4, 94, 'esquerda'),
      projetos: pos(96.8, 6, 'direita'), prazos: pos(96.8, 88, 'direita'), midia: pos(50, 3, 'centro'),
    },
  },
  {
    id: 'direita', nome: 'Lado direito', explica: 'Tudo empilhado na borda direita, um embaixo do outro.',
    layout: {
      midia: pos(96.8, 2, 'direita'), projetos: pos(96.8, 12, 'direita'), relogio: pos(96.8, 38, 'direita'),
      constancia: pos(96.8, 56, 'direita'), sistemas: pos(96.8, 68, 'direita'), prazos: pos(96.8, 90, 'direita'),
    },
  },
];

export function iniciar() {
  // a prévia em modo edição avisa cada bloco movido/redimensionado: vira um toast com "Desfazer"
  window.addEventListener('message', aoMensagemDaPrevia);
}

export function aoEntrar() {
  ativo = true;
  buscarConfig();
  clearInterval(relogio);
  // a troca diária/horária muda a foto sem mudar dados: confere de minuto em minuto
  relogio = setInterval(buscarFotoNoAr, 60_000);
}

export function aoSair() {
  ativo = false;
  clearInterval(relogio);
  relogio = null;
  observador?.disconnect();
  observador = null;
}

const urlFoto = (nome) => `/fundo/${encodeURIComponent(nome)}`;
const ap = () => estado.dados.aparencia;

/** Foto no ar só vale se veio com a mesma troca que está nos dados agora. */
const noArAtual = () => (trocaDoNoAr === ap().troca ? fotoNoAr : null);

async function buscarFotoNoAr() {
  if (!ativo) return;
  const meu = ++seqNoAr;
  try {
    const r = await api.get('/api/wallpaper');
    if (meu !== seqNoAr) return; // chegou depois de um pedido mais novo: descarta
    const nome = r?.aparencia?.fotoAtual;
    const novo = typeof nome === 'string' && nome ? nome : null;
    const troca = typeof r?.aparencia?.troca === 'string' ? r.aparencia.troca : null;
    if (novo !== fotoNoAr || troca !== trocaDoNoAr) {
      fotoNoAr = novo;
      trocaDoNoAr = troca;
      desenharGaleria();
      desenharAjustes();
    }
  } catch { /* sem servidor: mantém o último */ }
}

// ---------- ações ----------

async function enviarFotos(lista) {
  const arquivos = [...(lista || [])];
  if (!arquivos.length || envio) return;
  if (ap().fotos.length >= MAX_FOTOS) {
    toast(`A galeria já tem ${MAX_FOTOS} fotos, o máximo. Apague alguma para colocar novas.`, { erro: true });
    return;
  }
  const validos = arquivos.filter((a) => TIPOS_OK.includes(a.type) && a.size > 0 && a.size <= LIMITE);
  const pulados = arquivos.length - validos.length;
  if (!validos.length) {
    toast('Nenhuma imagem válida. Use JPG, PNG ou WebP de até 15 MB.', { erro: true });
    return;
  }
  envio = { atual: 0, total: validos.length };
  desenharGaleria();
  let enviadas = 0;
  let limite = false;
  let falhas = 0;
  let falha = null; // mensagem da última falha
  for (const arq of validos) {
    envio.atual += 1;
    desenharProgresso();
    try {
      await api.foto(arq);
      enviadas += 1;
    } catch (e) {
      if (e.status === 409) { limite = true; break; }
      falhas += 1;
      falha = e.message;
    }
  }
  envio = null;
  await recarregar(); // o redesenho (atualizar) já confere a foto no ar
  if (limite) {
    toast(`A galeria chegou ao limite de ${MAX_FOTOS} fotos${enviadas ? ` (${enviadas} ${enviadas === 1 ? 'foi adicionada' : 'foram adicionadas'})` : ''}. Apague alguma para colocar novas.`, { erro: true });
  } else if (falha && !enviadas) {
    toast(`Não consegui enviar: ${falha}`, { erro: true });
  } else {
    const partes = [`${enviadas === 1 ? '1 foto adicionada' : `${enviadas} fotos adicionadas`}. A última já está selecionada.`];
    if (pulados) partes.push(`${pulados} ${pulados === 1 ? 'arquivo foi ignorado' : 'arquivos foram ignorados'} (formato ou tamanho).`);
    if (falhas) partes.push(`${falhas === 1 ? 'Uma falhou' : `${falhas} falharam`}: ${falha}`);
    toast(partes.join(' '), { erro: !!falha });
  }
}

function selecionar(nome) {
  const antes = ap().foto;
  if (nome === antes) return;
  const troca = ap().troca;
  executar('definirAparencia', { foto: nome }, {
    msg: troca === 'desligada' ? 'Foto selecionada. Já está no wallpaper.' : 'Foto selecionada. Com a troca ligada, ela volta a valer quando você desligar a troca.',
    desfazer: [['definirAparencia', { foto: antes }]],
  });
}

function mudarTroca(troca) {
  const antes = ap().troca;
  if (troca === antes) return;
  const t = TROCAS.find((x) => x.id === troca);
  executar('definirAparencia', { troca }, {
    msg: `Troca automática: ${t.rotulo.toLowerCase()}.`,
    desfazer: [['definirAparencia', { troca: antes }]],
  });
}

async function apagar(nome, n) {
  const ok = await confirmar({
    titulo: `Apagar a foto ${n}?`,
    texto: 'O arquivo é apagado de vez da pasta de dados e isso não pode ser desfeito. Se ela estava selecionada, a próxima da galeria entra no lugar.',
    ok: 'Apagar de vez',
  });
  if (!ok) return;
  try {
    await api.removerFoto(nome);
    toast('Foto apagada.');
  } catch (e) {
    toast(`Não consegui apagar: ${e.message}`, { erro: true });
  }
  await recarregar(); // o redesenho (atualizar) já confere a foto no ar
  // foco vai para a foto que ficou no lugar (ou para "Adicionar fotos" se a galeria esvaziou)
  const botoes = document.querySelectorAll('.thumb-btn');
  (botoes[Math.min(n - 1, botoes.length - 1)] || refs.adicionar)?.focus();
}

function aoMoverSlider(e) {
  const v = Number(e.target.value) / 100;
  if (antesDoArraste === null) antesDoArraste = ap().escurecer;
  pintarEscurecer(v);
  clearTimeout(timer);
  timer = setTimeout(() => {
    const antes = antesDoArraste;
    antesDoArraste = null;
    timer = null;
    if (Math.abs(antes - v) < 0.001) return;
    executar('definirAparencia', { escurecer: v }, {
      msg: `Escurecimento: ${Math.round(v * 100)}%.`,
      desfazer: [['definirAparencia', { escurecer: antes }]],
    });
  }, 300);
}

function pintarEscurecer(v) {
  if (refs.valor) refs.valor.textContent = `${Math.round(v * 100)}%`;
  if (refs.veu) refs.veu.style.opacity = String(v);
  if (refs.slider) refs.slider.style.setProperty('--v', `${(v / MAX_ESCURECER) * 100}%`);
}

// ---------- prévia do wallpaper (iframe persistente: não recarrega a cada mudança) ----------

function obterIframe() {
  if (!iframe) {
    iframe = h('iframe', {
      class: 'previa-frame', src: '/wallpaper/?editar=1', tabindex: '-1',
      title: 'Prévia do wallpaper em modo edição: arraste os blocos com o mouse',
    });
  }
  return iframe;
}

function escalar(caixa) {
  const W = Math.max(800, window.screen?.width || 1920);
  const H = Math.max(450, window.screen?.height || 1080);
  caixa.style.aspectRatio = `${W} / ${H}`;
  const f = obterIframe();
  f.style.width = `${W}px`;
  f.style.height = `${H}px`;
  const aplicar = () => { f.style.transform = `scale(${caixa.clientWidth / W})`; };
  aplicar();
  observador?.disconnect();
  observador = new ResizeObserver(aplicar);
  observador.observe(caixa);
}

// ---------- blocos do wallpaper (liga/desliga) ----------

function alternarBloco(id) {
  const b = BLOCOS.find((x) => x.id === id);
  const antes = ap().blocos[id];
  executar('definirAparencia', { blocos: { [id]: !antes } }, {
    msg: antes ? `${b.nome}: escondido do wallpaper.` : `${b.nome}: aparece no wallpaper.`,
    desfazer: [['definirAparencia', { blocos: { [id]: antes } }]],
  });
}

function conteudoBlocos() {
  const { blocos } = ap();
  const semGithub = config && !config.githubUser;
  return h('ul', { class: 'blocos-lista' }, BLOCOS.map((b) => h('li', null,
    h('button', {
      type: 'button', role: 'switch', class: 'bloco-chave', 'aria-checked': String(blocos[b.id]), 'data-k': `ap-bloco-${b.id}`,
      onclick: () => alternarBloco(b.id),
    },
    h('span', { class: 'bloco-chave-ic' }, iconeBloco(b.id, 17)),
    h('span', { class: 'bloco-chave-tx' },
      h('strong', null, b.nome, b.id === 'constancia' && semGithub && blocos[b.id] ? h('span', { class: 'chip chip-aviso bloco-aviso', text: 'sem GitHub' }) : null),
      h('span', { text: b.explica })),
    h('span', { class: 'switch-trilho', 'aria-hidden': 'true' }, h('span', { class: 'switch-bola' }))))));
}

function desenharBlocos() {
  if (refs.blocos?.isConnected) trocarConteudo(refs.blocos, conteudoBlocos);
}

// ---------- posição dos blocos ----------

const mesmaPos = (a, b) => Math.abs(a.x - b.x) < 0.01 && Math.abs(a.y - b.y) < 0.01 && a.alinhar === b.alinhar;
const copiaLayout = (l) => Object.fromEntries(Object.entries(l).map(([k, v]) => [k, { ...v }]));

function aplicarModelo(m) {
  const antes = copiaLayout(ap().layout);
  executar('definirAparencia', { layout: m.layout }, {
    msg: `Modelo “${m.nome}” aplicado. Ajuste o que quiser arrastando na prévia.`,
    desfazer: [['definirAparencia', { layout: antes }]],
  });
}

function restaurarPosicoes() {
  const antes = copiaLayout(ap().layout);
  executar('definirAparencia', { layout: null }, {
    msg: 'Posições e tamanhos restaurados ao padrão.',
    desfazer: [['definirAparencia', { layout: antes }]],
  });
}

function miniModelo(layout) {
  return h('span', { class: 'modelo-mini', 'aria-hidden': 'true' }, BLOCOS.map((b) => {
    const l = layout[b.id];
    const tx = l.alinhar === 'centro' ? '-50%' : l.alinhar === 'direita' ? '-100%' : '0';
    return h('i', { class: `modelo-bl modelo-bl-${b.id}`, style: `left:${l.x}%;top:${l.y}%;transform:translate(${tx}, -${l.y}%)` });
  }));
}

function conteudoModelos() {
  const atual = ap().layout;
  const padrao = Object.keys(LAYOUT_PADRAO).every((k) => mesmaPos(atual[k], LAYOUT_PADRAO[k]) && atual[k].escala === 1);
  return h('div', { class: 'modelos-in' },
    MODELOS.map((m) => {
      const ativoAgora = Object.keys(m.layout).every((k) => mesmaPos(atual[k], m.layout[k]));
      return h('button', {
        type: 'button', class: 'modelo', 'aria-pressed': String(ativoAgora), 'data-k': `ap-modelo-${m.id}`,
        onclick: () => (ativoAgora ? null : aplicarModelo(m)),
      }, miniModelo(m.layout), h('span', { class: 'modelo-tx' }, h('strong', { text: m.nome }), h('span', { text: m.explica })));
    }),
    h('button', {
      type: 'button', class: 'btn btn-sec modelo-restaurar', 'data-k': 'ap-restaurar', disabled: padrao,
      title: padrao ? 'Já está tudo no padrão' : 'Volta todos os blocos para a posição e o tamanho padrão',
      onclick: restaurarPosicoes,
    }, iconeExtra('restaurar', 16), 'Restaurar posições'));
}

function desenharModelos() {
  if (refs.modelos?.isConnected) trocarConteudo(refs.modelos, conteudoModelos);
}

const numeroOk = (v, a, b) => typeof v === 'number' && Number.isFinite(v) && v >= a && v <= b;

function aoMensagemDaPrevia(e) {
  if (e.origin !== location.origin || !iframe || e.source !== iframe.contentWindow) return;
  const d = e.data;
  if (!d || d.tipo !== 'constancia:layout' || typeof d.bloco !== 'string' || !Object.hasOwn(LAYOUT_PADRAO, d.bloco)) return;
  const a = d.antes || {};
  if (!numeroOk(a.x, 0, 100) || !numeroOk(a.y, 0, 100) || !numeroOk(a.escala, 0.5, 1.6) || !['esquerda', 'centro', 'direita'].includes(a.alinhar)) return;
  const antes = { x: a.x, y: a.y, escala: a.escala, alinhar: a.alinhar };
  const depois = d.depois && typeof d.depois === 'object' ? d.depois : null;
  const nome = BLOCOS.find((b) => b.id === d.bloco)?.nome || d.bloco;
  let oque = 'posição salva';
  if (depois && depois.escala !== antes.escala) oque = `tamanho salvo (${Math.round(Number(depois.escala) * 100)}%)`;
  else if (depois && depois.alinhar !== antes.alinhar) oque = `alinhado ${depois.alinhar === 'centro' ? 'ao centro' : `à ${depois.alinhar}`}`;
  const refazer = depois && numeroOk(depois.x, 0, 100) && numeroOk(depois.y, 0, 100) && numeroOk(depois.escala, 0.5, 1.6)
    && ['esquerda', 'centro', 'direita'].includes(depois.alinhar)
    ? { x: depois.x, y: depois.y, escala: depois.escala, alinhar: depois.alinhar } : null;
  toast(`${nome}: ${oque}.`, {
    desfazer: () => executar('definirAparencia', { layout: { [d.bloco]: antes } }, {
      msg: 'Pronto, desfeito.',
      desfazer: refazer ? [['definirAparencia', { layout: { [d.bloco]: refazer } }]] : null,
    }),
  });
}

// ---------- configurações (nome, GitHub, pasta) ----------

async function buscarConfig() {
  try {
    const r = await api.configuracao();
    config = r?.atual || null;
  } catch { config = null; }
  desenharConfig();
  desenharBlocos();
}

function conteudoConfig() {
  if (!config) return h('p', { class: 'card-sub', text: 'Carregando…' });
  const linha = (ic, rot, valor, vazioTx, mono) => h('div', { class: 'config-linha' },
    h('span', { class: 'config-ic' }, ic),
    h('span', { class: 'config-rot', text: rot }),
    valor ? h('span', { class: `config-val ${mono ? 'config-mono' : ''}`, text: valor }) : h('span', { class: 'config-val config-vazio', text: vazioTx }));
  return h('div', { class: 'config-grade' },
    linha(iconeExtra('pessoa', 16), 'Nome', config.nome, 'sem nome'),
    linha(iconeExtra('github', 16), 'GitHub', config.githubUser ? `@${config.githubUser}` : '', 'não informado (a grade de constância fica vazia)'),
    linha(icone('pasta', 16), 'Pasta de dados', config.dataDir, '—', true));
}

function desenharConfig() {
  if (refs.config?.isConnected) trocarConteudo(refs.config, conteudoConfig);
}

// ---------- galeria ----------

function escolherArquivos() {
  if (!envio) refs.input?.click();
}

function desenharProgresso() {
  if (!refs.progresso) return;
  if (!envio) { refs.progresso.replaceChildren(); refs.progresso.hidden = true; return; }
  refs.progresso.hidden = false;
  const pct = Math.round(((envio.atual - 1) / envio.total) * 100);
  refs.progresso.replaceChildren(
    h('span', { class: 'spinner', 'aria-hidden': 'true' }),
    h('span', { class: 'galeria-prog-tx', text: `Enviando ${envio.atual} de ${envio.total}…` }),
    barra(pct, 'Progresso do envio'));
}

function conteudoGaleria() {
  const { fotos, foto, troca } = ap();
  const fotoNoArAgora = noArAtual();
  if (!fotos.length) {
    return vazio({
      icone: 'aparencia',
      titulo: 'Sua galeria está vazia.',
      texto: 'Arraste fotos para cá ou clique em “Adicionar fotos”. Pode mandar várias de uma vez: a última vira o fundo do wallpaper.',
      botao: { rotulo: 'Adicionar fotos', icone: 'upload', acao: escolherArquivos },
    });
  }
  return h('ul', { class: 'galeria-grade', 'aria-label': 'Fotos da galeria' }, fotos.map((nome, i) => {
    const n = i + 1;
    const sel = nome === foto;
    const noAr = troca !== 'desligada' && nome === fotoNoArAgora;
    return h('li', { class: `thumb ${sel ? 'sel' : ''} ${noAr ? 'no-ar' : ''}` },
      h('button', {
        type: 'button', class: 'thumb-btn', 'aria-pressed': String(sel), 'data-k': `thumb-${nome}`,
        'aria-label': `Foto ${n}${sel ? ', selecionada' : ''}${noAr ? ', no ar agora' : ''}. ${sel ? '' : 'Clique para selecionar.'}`.trim(),
        onclick: () => selecionar(nome),
      },
      h('img', { src: urlFoto(nome), alt: '', loading: 'lazy', decoding: 'async' }),
      sel ? h('span', { class: 'thumb-check', 'aria-hidden': 'true' }, icone('check', 15)) : null,
      noAr ? h('span', { class: 'thumb-noar', 'aria-hidden': 'true' }, h('span', { class: 'thumb-noar-ponto' }), 'no ar agora') : null),
      h('button', {
        type: 'button', class: 'thumb-del', 'aria-label': `Apagar a foto ${n}`, title: 'Apagar foto', 'data-k': `thumb-del-${nome}`,
        onclick: () => apagar(nome, n),
      }, icone('lixo', 15)));
  }));
}

function desenharGaleria() {
  if (!refs.galeria?.isConnected) return;
  trocarConteudo(refs.galeria, conteudoGaleria);
  const n = ap().fotos.length;
  if (refs.contador) refs.contador.textContent = `${n} de ${MAX_FOTOS}`;
  if (refs.adicionar) {
    refs.adicionar.disabled = !!envio || n >= MAX_FOTOS;
    refs.adicionar.title = n >= MAX_FOTOS ? `Limite de ${MAX_FOTOS} fotos: apague alguma para adicionar` : 'Adicionar fotos';
  }
  desenharProgresso();
}

function secaoGaleria() {
  refs.input = h('input', {
    type: 'file', class: 'sr', accept: TIPOS_OK.join(','), multiple: true, tabindex: '-1', 'aria-hidden': 'true',
    onchange: (e) => { const fs = e.target.files; enviarFotos(fs); e.target.value = ''; },
  });
  refs.contador = h('span', { class: 'contador' });
  refs.adicionar = h('button', { type: 'button', class: 'btn btn-pri', 'data-k': 'ap-adicionar', onclick: escolherArquivos }, icone('upload', 16), 'Adicionar fotos');
  refs.progresso = h('div', { class: 'galeria-prog', role: 'status', hidden: true });
  refs.galeria = h('div', { class: 'galeria-corpo' });
  const card = h('section', {
    class: 'card galeria', 'aria-labelledby': 'ap-galeria',
    ondragover: (e) => { if (e.dataTransfer?.types?.includes('Files')) { e.preventDefault(); card.classList.add('arrastando'); } },
    ondragleave: (e) => { if (!card.contains(e.relatedTarget)) card.classList.remove('arrastando'); },
    ondrop: (e) => { e.preventDefault(); card.classList.remove('arrastando'); enviarFotos(e.dataTransfer?.files); },
  },
  h('div', { class: 'card-topo' },
    h('h3', { class: 'card-titulo', id: 'ap-galeria' }, icone('aparencia', 17), 'Galeria de fundos', refs.contador,
      dica('Clique numa foto para usá-la no wallpaper. Você pode arrastar várias fotos para este quadro de uma vez.')),
    refs.adicionar),
  refs.progresso,
  refs.galeria,
  h('p', { class: 'nota-rodape', text: 'JPG, PNG ou WebP, até 15 MB cada. Fotos escuras ou com o lado esquerdo mais “vazio” deixam o texto mais legível.' }),
  refs.input,
  h('div', { class: 'galeria-solte', 'aria-hidden': 'true' }, icone('upload', 22), 'Solte para adicionar'));
  return card;
}

// ---------- ajustes: troca automática + escurecer ----------

function conteudoTroca() {
  const { troca, fotos } = ap();
  const t = TROCAS.find((x) => x.id === troca) || TROCAS[0];
  const linhas = [h('p', { class: 'troca-explica', text: t.explica })];
  if (troca !== 'desligada') {
    linhas.push(h('p', { class: 'troca-explica', text: fotos.length < 2
      ? 'Com uma foto só não há o que trocar: adicione mais fotos à galeria.'
      : 'A foto no ar é escolhida sozinha (marcada com “no ar agora”). A selecionada volta a valer se você desligar a troca.' }));
  }
  return h('div', null,
    h('div', { class: 'seg', role: 'group', 'aria-label': 'Troca automática' },
      TROCAS.map((x) => h('button', {
        type: 'button', class: 'seg-btn', 'aria-pressed': String(troca === x.id), 'data-k': `ap-troca-${x.id}`,
        onclick: () => mudarTroca(x.id),
      }, x.rotulo))),
    linhas);
}

function desenharAjustes() {
  if (refs.troca?.isConnected) trocarConteudo(refs.troca, conteudoTroca);
  // miniatura da foto no ar com o véu do escurecer (resposta instantânea ao slider)
  if (refs.miniatura?.isConnected) {
    const { foto, troca, escurecer } = ap();
    const nome = troca === 'desligada' ? foto : (noArAtual() || foto);
    const v = timer !== null && refs.slider ? Number(refs.slider.value) / 100 : Math.min(escurecer, MAX_ESCURECER);
    if (refs.miniNome === nome && refs.veu?.isConnected) {
      refs.veu.style.opacity = String(v); // mesma foto: não troca a imagem (sem piscar nem baixar de novo)
    } else {
      refs.miniNome = nome;
      refs.veu = h('span', { class: 'foto-veu', style: `opacity:${v}` });
      refs.miniatura.replaceChildren(nome
        ? h('div', { class: 'foto-thumb' }, h('img', { src: urlFoto(nome), alt: 'Foto no ar com o escurecimento', decoding: 'async' }), refs.veu)
        : h('div', { class: 'foto-thumb foto-thumb-vazia' }, h('span', { text: 'Sem foto: fundo escuro liso' })),
      nome ? h('span', { class: 'linha-sub', text: 'Foto no ar, já com o escurecimento.' }) : null);
    }
  }
}

export function atualizar() {
  desenharGaleria();
  desenharAjustes();
  desenharBlocos();
  desenharModelos();
  desenharConfig();
  // só sincroniza o slider se o usuário não estiver mexendo nele agora
  const esc = Math.min(ap().escurecer, MAX_ESCURECER);
  if (refs.slider && timer === null && document.activeElement !== refs.slider) {
    refs.slider.value = String(Math.round(esc * 100));
    pintarEscurecer(esc);
  } else if (refs.slider) {
    pintarEscurecer(Number(refs.slider.value) / 100);
  }
  buscarFotoNoAr();
}

export function render() {
  refs = {};
  const valor = Math.round(Math.min(ap().escurecer, MAX_ESCURECER) * 100);
  refs.slider = h('input', {
    type: 'range', class: 'slider', id: 'ap-escurecer', min: 0, max: MAX_ESCURECER * 100, step: 1, value: valor,
    oninput: aoMoverSlider,
  });
  refs.valor = h('output', { class: 'slider-val', for: 'ap-escurecer', text: `${valor}%` });
  refs.troca = h('div', { class: 'troca' });
  refs.miniatura = h('div', { class: 'foto-atual' });
  refs.blocos = h('div', { class: 'blocos-wall' });
  refs.modelos = h('div', { class: 'modelos' });
  refs.config = h('div', { class: 'config-corpo' });
  const caixaPrevia = h('div', { class: 'previa-caixa previa-editar' }, obterIframe());
  const view = h('div', { class: 'view' },
    cabecalho('Aparência', 'O fundo do wallpaper, o que aparece nele e onde cada bloco fica. Tudo salva na hora e pode ser desfeito.'),
    secaoGaleria(),
    h('div', { class: 'grade-ap' },
      h('section', { class: 'card', 'aria-labelledby': 'ap-ajustes' },
        h('h3', { class: 'card-titulo', id: 'ap-ajustes' }, icone('relogio', 17), 'Troca automática',
          dica('Liga um rodízio pelas fotos da galeria. Desligada, vale sempre a foto selecionada.')),
        refs.troca,
        h('div', { class: 'escurecer' },
          h('div', { class: 'escurecer-topo' },
            h('label', { class: 'campo-rot', for: 'ap-escurecer' }, 'Escurecer a foto'),
            dica('Uma camada escura por cima da foto. Quanto mais alto, mais fácil de ler o relógio e os projetos.'),
            refs.valor),
          refs.slider,
          h('div', { class: 'escurecer-marcas', 'aria-hidden': 'true' }, h('span', { text: 'foto viva' }), h('span', { text: 'bem escuro' }))),
        refs.miniatura),
      h('section', { class: 'card', 'aria-labelledby': 'ap-blocos' },
        h('h3', { class: 'card-titulo', id: 'ap-blocos' }, icone('monitor', 17), 'O que aparece no wallpaper',
          dica('Desligue o que não te ajuda. O bloco some do wallpaper na hora; ligue de novo quando quiser.')),
        refs.blocos)),
    h('section', { class: 'card card-layout', 'aria-labelledby': 'ap-layout' },
      h('div', { class: 'card-topo' },
        h('h3', { class: 'card-titulo', id: 'ap-layout' }, iconeExtra('mover', 17), 'Posição dos blocos',
          dica('Tire o relógio e a constância do meio para não cobrir a arte do fundo, ou deixe tudo de um lado só.')),
        h('a', { class: 'link-seta', href: '/wallpaper/', target: '_blank', rel: 'noopener' }, 'Abrir em tela cheia', icone('seta', 15))),
      h('ul', { class: 'layout-dicas', 'aria-label': 'Como editar' },
        h('li', null, iconeExtra('mover', 15), h('span', null, h('strong', { text: 'Arraste' }), ' para mover')),
        h('li', null, icone('sparkle', 15), h('span', null, h('strong', { text: 'Role a roda do mouse' }), ' para mudar o tamanho')),
        h('li', null, icone('repetir', 15), h('span', null, h('strong', { text: 'Duplo clique' }), ' troca o alinhamento')),
        h('li', null, icone('check', 15), h('span', { text: 'encaixa nas linhas do centro' }))),
      caixaPrevia,
      h('div', { class: 'layout-acoes' },
        h('span', { class: 'campo-rot', text: 'Modelos prontos' }),
        refs.modelos),
      h('p', { class: 'nota-rodape', text: 'É o wallpaper de verdade, em miniatura. Cada mudança salva na hora e pode ser desfeita. Blocos desligados aparecem apagados aqui, só para você posicionar.' })),
    h('section', { class: 'card card-config', 'aria-labelledby': 'ap-config' },
      h('div', { class: 'card-topo' },
        h('h3', { class: 'card-titulo', id: 'ap-config' }, iconeExtra('engrenagem', 17), 'Configurações'),
        h('button', { type: 'button', class: 'btn btn-sec', 'data-k': 'ap-configuracoes', onclick: () => abrirConfiguracoes() }, iconeExtra('engrenagem', 16), 'Mudar configurações')),
      refs.config));
  pintarEscurecer(valor / 100);
  queueMicrotask(() => { escalar(caixaPrevia); atualizar(); });
  return view;
}
