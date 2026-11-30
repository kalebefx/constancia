// Aba Aparência: foto do wallpaper (com arrastar e soltar), escurecimento e prévia ao vivo.
import { h, icone, cabecalho, dica, toast, confirmar } from '../ui.js';
import { estado, api, executar, recarregar } from '../estado.js';

const TIPOS_OK = ['image/jpeg', 'image/png', 'image/webp'];
const LIMITE = 15 * 1024 * 1024;
const MAX_ESCURECER = 0.85;

let enviando = false;
let versaoFoto = Date.now();
let timer = null;
let antesDoArraste = null;
let iframe = null;
let observador = null;
let refs = {};

export function iniciar() {}

export function aoSair() {
  observador?.disconnect();
  observador = null;
}

// ---------- ações ----------

async function enviarFoto(arquivo) {
  if (!arquivo) return;
  if (!TIPOS_OK.includes(arquivo.type)) { toast('Use uma imagem JPG, PNG ou WebP.', { erro: true }); return; }
  if (arquivo.size > LIMITE) { toast('Essa imagem passa de 15 MB. Tente uma versão menor.', { erro: true }); return; }
  enviando = true;
  atualizar();
  try {
    await api.foto(arquivo);
    versaoFoto = Date.now();
    await recarregar();
    toast('Foto nova no wallpaper!');
  } catch (e) {
    toast(`Não consegui enviar a foto: ${e.message}`, { erro: true });
  }
  enviando = false;
  atualizar();
}

async function removerFoto() {
  const foto = estado.dados.aparencia.foto;
  if (!foto) return;
  const ok = await confirmar({
    titulo: 'Remover a foto do wallpaper?',
    texto: 'O wallpaper volta para o fundo escuro liso. O arquivo da foto continua guardado na pasta de dados.',
    ok: 'Remover foto',
  });
  if (!ok) return;
  await executar('definirAparencia', { foto: null }, { msg: 'Foto removida.', desfazer: [['definirAparencia', { foto }]] });
}

function aoMoverSlider(e) {
  const v = Number(e.target.value) / 100;
  if (antesDoArraste === null) antesDoArraste = estado.dados.aparencia.escurecer;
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
      class: 'previa-frame', src: '/wallpaper/', title: 'Prévia do wallpaper', tabindex: '-1', 'aria-hidden': 'true',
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

// ---------- desenho ----------

function zonaFoto() {
  const input = h('input', {
    type: 'file', id: 'ap-arquivo', class: 'sr', accept: TIPOS_OK.join(','),
    onchange: (e) => { enviarFoto(e.target.files?.[0]); e.target.value = ''; },
  });
  const zona = h('div', {
    class: 'zona-foto',
    ondragover: (e) => { e.preventDefault(); zona.classList.add('arrastando'); },
    ondragleave: () => zona.classList.remove('arrastando'),
    ondrop: (e) => { e.preventDefault(); zona.classList.remove('arrastando'); enviarFoto(e.dataTransfer?.files?.[0]); },
  },
  h('span', { class: 'zona-ic' }, icone('upload', 22)),
  h('p', { class: 'zona-tit', id: 'ap-zona-tit' }),
  h('p', { class: 'zona-sub', text: 'JPG, PNG ou WebP, até 15 MB. Fotos escuras ou com o lado esquerdo mais “vazio” deixam o texto mais legível.' }),
  input,
  h('button', { type: 'button', class: 'btn btn-pri', id: 'ap-escolher', onclick: () => { if (!enviando) input.click(); } },
    icone('aparencia', 16), 'Escolher foto…'));
  refs.zona = zona;
  return zona;
}

function fotoAtual() {
  const caixa = h('div', { class: 'foto-atual' });
  refs.fotoAtual = caixa;
  return caixa;
}

function desenharFotoAtual() {
  const caixa = refs.fotoAtual;
  if (!caixa) return;
  const ap = estado.dados.aparencia;
  if (!ap.foto) {
    caixa.replaceChildren(h('div', { class: 'foto-thumb foto-thumb-vazia' }, h('span', { text: 'Sem foto: fundo escuro liso' })));
    return;
  }
  const veu = h('span', { class: 'foto-veu', style: `opacity:${ap.escurecer}` });
  refs.veu = veu;
  caixa.replaceChildren(
    h('div', { class: 'foto-thumb' },
      h('img', { src: `/fundo?v=${versaoFoto}-${encodeURIComponent(ap.foto)}`, alt: 'Foto atual do wallpaper', decoding: 'async' }),
      veu),
    h('div', { class: 'foto-info' },
      h('span', { class: 'linha-sub', text: 'Foto atual' }),
      h('button', { type: 'button', class: 'btn btn-fantasma btn-sm', onclick: removerFoto }, icone('lixo', 15), 'Remover foto')));
}

export function atualizar() {
  const ap = estado.dados.aparencia;
  const tit = document.getElementById('ap-zona-tit');
  if (tit) tit.textContent = enviando ? 'Enviando a foto…' : ap.foto ? 'Arraste outra foto aqui para trocar' : 'Arraste uma foto aqui';
  refs.zona?.classList.toggle('enviando', enviando);
  const btn = document.getElementById('ap-escolher');
  if (btn) btn.setAttribute('aria-disabled', String(enviando));
  desenharFotoAtual();
  // só sincroniza o slider se o usuário não estiver mexendo nele agora
  if (refs.slider && timer === null && document.activeElement !== refs.slider) {
    refs.slider.value = String(Math.round(Math.min(ap.escurecer, MAX_ESCURECER) * 100));
    pintarEscurecer(Math.min(ap.escurecer, MAX_ESCURECER));
  } else if (refs.slider) {
    pintarEscurecer(Number(refs.slider.value) / 100);
  }
}

export function render() {
  refs = {};
  const ap = estado.dados.aparencia;
  const valor = Math.round(Math.min(ap.escurecer, MAX_ESCURECER) * 100);
  const slider = h('input', {
    type: 'range', class: 'slider', id: 'ap-escurecer', min: 0, max: MAX_ESCURECER * 100, step: 1, value: valor,
    oninput: aoMoverSlider,
  });
  refs.slider = slider;
  refs.valor = h('output', { class: 'slider-val', for: 'ap-escurecer', text: `${valor}%` });
  const caixaPrevia = h('div', { class: 'previa-caixa' }, obterIframe());
  const view = h('div', { class: 'view' },
    cabecalho('Aparência', 'A foto de fundo e o quanto ela escurece para o texto ficar legível.'),
    h('div', { class: 'grade-ap' },
      h('section', { class: 'card', 'aria-labelledby': 'ap-foto' },
        h('h3', { class: 'card-titulo', id: 'ap-foto' }, icone('aparencia', 17), 'Foto de fundo'),
        zonaFoto(),
        fotoAtual(),
        h('div', { class: 'escurecer' },
          h('div', { class: 'escurecer-topo' },
            h('label', { class: 'campo-rot', for: 'ap-escurecer' }, 'Escurecer a foto'),
            dica('Uma camada escura por cima da foto. Quanto mais alto, mais fácil de ler o relógio e os projetos.'),
            refs.valor),
          slider,
          h('div', { class: 'escurecer-marcas', 'aria-hidden': 'true' }, h('span', { text: 'foto viva' }), h('span', { text: 'bem escuro' })))),
      h('section', { class: 'card', 'aria-labelledby': 'ap-previa' },
        h('div', { class: 'card-topo' },
          h('h3', { class: 'card-titulo', id: 'ap-previa' }, icone('monitor', 17), 'Prévia ao vivo'),
          h('a', { class: 'link-seta', href: '/wallpaper/', target: '_blank', rel: 'noopener' }, 'Abrir em tela cheia', icone('seta', 15))),
        caixaPrevia,
        h('p', { class: 'nota-rodape', text: 'É o wallpaper de verdade, em miniatura. Ele se atualiza sozinho quando algo muda.' }))));
  pintarEscurecer(valor / 100);
  queueMicrotask(() => { escalar(caixaPrevia); atualizar(); });
  return view;
}
