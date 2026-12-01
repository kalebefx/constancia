// Aba Documentos: árvore de arquivos .md, editor com Ctrl+S, marcador de "não salvo" e prévia em Markdown.
import { h, icone, cabecalho, vazio, toast, modal } from '../ui.js';
import { api } from '../estado.js';
import { renderMarkdown } from '../markdown.js';

let redesenhar = () => {};
let lista = null; // null = carregando
let erroLista = null;
let atual = null;
let original = '';
let texto = '';
let modo = 'editar';
let filtro = '';
let carregandoDoc = false;
let salvando = false;
let ativo = false;
let pedido = null; // arquivo pedido pela rota, aberto assim que a lista chegar

const CHAVE_ULTIMO = 'painel.docAtual';

export const temAlteracoes = () => atual !== null && texto !== original;

export function iniciar(ctx) {
  redesenhar = ctx.redesenhar;
  document.addEventListener('keydown', (e) => {
    if (!ativo) return;
    if ((e.ctrlKey || e.metaKey) && !e.altKey && e.key.toLowerCase() === 's') {
      e.preventDefault();
      salvar();
    }
  });
  // ao voltar para a janela, pega mudanças feitas fora (ex.: pelo Claude) se não houver edição pendente
  window.addEventListener('focus', () => { if (ativo) atualizarDoDisco(); });
}

/** `sub` (ex.: #documentos/relatorios/2026-12-06.md) abre aquele arquivo direto. */
export function aoEntrar(sub) {
  ativo = true;
  pedido = typeof sub === 'string' && sub ? sub : null;
  carregarLista();
  if (atual && !pedido) atualizarDoDisco();
}
export function aoSair() { ativo = false; }

// Os documentos não dependem de dados.json: quando ele muda, não redesenha (preserva a rolagem do editor).
export function atualizar() {}

async function carregarLista() {
  try {
    const r = await api.docs();
    lista = Array.isArray(r) ? r.filter((d) => d && typeof d.caminho === 'string') : [];
    erroLista = null;
  } catch (e) {
    erroLista = e.message;
    lista = lista || [];
  }
  if (pedido) {
    const alvo = pedido;
    pedido = null;
    if (lista.some((d) => d.caminho === alvo)) {
      if (alvo === atual) { modo = 'ver'; await atualizarDoDisco(); redesenhar(); return; }
      await abrir(alvo, { modoNovo: 'ver' });
      return;
    }
  }
  if (!atual && lista.length) {
    let ultimo = null;
    try { ultimo = localStorage.getItem(CHAVE_ULTIMO); } catch { /* sem storage */ }
    const escolhido = lista.find((d) => d.caminho === ultimo) || lista.find((d) => d.caminho === 'PERFIL.md') || lista[0];
    await abrir(escolhido.caminho, { semGuarda: true });
    return;
  }
  redesenhar();
}

async function atualizarDoDisco() {
  if (!atual || temAlteracoes() || salvando) return;
  try {
    const t = await api.lerDoc(atual);
    if (t !== original && !temAlteracoes()) { original = t; texto = t; redesenhar(); }
  } catch { /* arquivo sumiu: mantém o que está na tela */ }
}

async function abrir(caminho, { semGuarda = false, modoNovo = null } = {}) {
  if (caminho === atual) return;
  if (!semGuarda && temAlteracoes()) {
    const escolha = await modal({
      titulo: 'Salvar antes de trocar?',
      descricao: `Você mudou ${nomeAmigavel(atual)} e ainda não salvou.`,
      botoes: [
        { rotulo: 'Continuar editando', valor: 'ficar', tipo: 'sec' },
        { rotulo: 'Descartar', valor: 'descartar', tipo: 'perigo' },
        { rotulo: 'Salvar e abrir', valor: 'salvar', tipo: 'pri' },
      ],
      foco: '[data-valor="salvar"]',
    });
    if (!escolha || escolha === 'ficar') return;
    if (escolha === 'salvar' && !(await salvar())) return;
  }
  if (modoNovo) modo = modoNovo; // só depois de confirmada a troca (guarda de alterações)
  carregandoDoc = true;
  atual = caminho;
  redesenhar();
  try {
    const t = await api.lerDoc(caminho);
    original = t;
    texto = t;
    try { localStorage.setItem(CHAVE_ULTIMO, caminho); } catch { /* ignora */ }
  } catch (e) {
    toast(`Não consegui abrir ${nomeAmigavel(caminho)}: ${e.message}`, { erro: true });
    atual = null;
    original = '';
    texto = '';
  }
  carregandoDoc = false;
  redesenhar();
}

async function salvar() {
  if (!atual || salvando) return false;
  if (!temAlteracoes()) { toast('Nada novo pra salvar.'); return true; }
  salvando = true;
  marcarEstado();
  const caminho = atual;
  const conteudo = texto;
  const antes = original;
  try {
    // se o arquivo mudou no disco desde que foi aberto (ex.: o Claude editou), pergunta antes de sobrescrever
    const noDisco = await api.lerDoc(caminho).catch(() => antes);
    if (noDisco !== antes) {
      const v = await modal({
        titulo: 'O arquivo mudou fora do painel',
        descricao: `${nomeAmigavel(caminho)} foi alterado por outro programa (talvez o Claude) desde que você abriu. Salvar agora substitui aquela versão pela sua.`,
        botoes: [
          { rotulo: 'Cancelar', valor: null, tipo: 'sec' },
          { rotulo: 'Ficar com a versão do disco', valor: 'disco', tipo: 'perigo' },
          { rotulo: 'Salvar a minha', valor: 'minha', tipo: 'pri' },
        ],
        foco: '.btn-sec',
      });
      if (v === 'disco') { original = noDisco; texto = noDisco; salvando = false; redesenhar(); return false; }
      if (v !== 'minha') { salvando = false; marcarEstado(); return false; }
    }
    await api.salvarDoc(caminho, conteudo);
    if (atual === caminho) original = conteudo;
    salvando = false;
    marcarEstado();
    toast(`${nomeAmigavel(caminho)} salvo.`, {
      desfazer: async () => {
        try {
          await api.salvarDoc(caminho, noDisco);
          if (atual === caminho && !temAlteracoes()) { original = noDisco; texto = noDisco; }
          toast('Pronto, voltei a versão anterior.');
          redesenhar();
        } catch (e) { toast(`Não consegui desfazer: ${e.message}`, { erro: true }); }
      },
    });
    if (modo === 'ver') redesenhar();
    return true;
  } catch (e) {
    salvando = false;
    marcarEstado();
    toast(`Não consegui salvar: ${e.message}`, { erro: true });
    return false;
  }
}

/** Atualiza só o marcador "não salvo" e o botão, sem redesenhar o editor. */
function marcarEstado() {
  const sujo = temAlteracoes();
  const marc = document.getElementById('doc-estado');
  if (marc) {
    marc.className = `doc-estado ${sujo ? 'sujo' : ''}`;
    marc.textContent = salvando ? 'salvando…' : sujo ? 'não salvo' : 'salvo';
  }
  const btn = document.getElementById('doc-salvar');
  if (btn) btn.disabled = !sujo || salvando;
  const item = document.querySelector('.doc-item[aria-current="true"]');
  if (item) item.classList.toggle('sujo', sujo);
}

// ---------- nomes amigáveis ----------

function legivel(base) {
  const limpo = base.replace(/[-_]+/g, ' ').replace(/\s+/g, ' ').trim();
  if (!limpo) return '';
  if (limpo === limpo.toUpperCase()) return limpo.charAt(0) + limpo.slice(1).toLowerCase();
  return limpo.charAt(0).toUpperCase() + limpo.slice(1);
}

// "2026-11-29-design" -> { data: '29/11/2026', iso, resto: 'design' }; datas impossíveis não contam.
const RE_COM_DATA = /^(\d{4})-(\d{2})-(\d{2})(?:[-_ ](.*))?$/;
function partesComData(base) {
  const m = RE_COM_DATA.exec(base);
  if (!m) return null;
  const [a, mes, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const dt = new Date(a, mes - 1, d);
  if (dt.getFullYear() !== a || dt.getMonth() !== mes - 1 || dt.getDate() !== d) return null;
  return { data: `${m[3]}/${m[2]}/${m[1]}`, iso: `${m[1]}-${m[2]}-${m[3]}`, resto: m[4] || '' };
}
const baseDe = (caminho) => caminho.split('/').pop().replace(/\.md$/i, '');

const PASTAS = { relatorios: 'Relatórios', documentos: 'Documentos', projetos: 'Projetos', arquivo: 'Arquivo', notas: 'Notas' };

/** Nome para pessoas: "2026-11-29-design.md" -> "Design · 29/11/2026"; "relatorios/2026-12-06.md" -> "Relatório da semana · 06/12/2026". */
export function nomeAmigavel(caminho) {
  if (!caminho) return '';
  const partes = caminho.split('/');
  const base = baseDe(partes.pop());
  const pc = partesComData(base);
  if (pc) {
    const resto = legivel(pc.resto);
    if (resto) return `${resto} · ${pc.data}`;
    return partes[partes.length - 1]?.toLowerCase() === 'relatorios' ? `Relatório da semana · ${pc.data}` : pc.data;
  }
  return legivel(base) || base;
}

function nomePasta(pasta) {
  if (!pasta) return 'Principais';
  return pasta.split('/').map((p) => PASTAS[p.toLowerCase()] || legivel(p) || p).join(' › ');
}

/** Na pasta: primeiro os arquivos sem data (A–Z), depois os datados, do mais novo para o mais antigo. */
function ordemNaPasta(a, b) {
  const da = partesComData(baseDe(a.caminho));
  const db = partesComData(baseDe(b.caminho));
  if (!da && !db) return nomeAmigavel(a.caminho).localeCompare(nomeAmigavel(b.caminho), 'pt-BR');
  if (!da) return -1;
  if (!db) return 1;
  return db.iso.localeCompare(da.iso) || a.caminho.localeCompare(b.caminho);
}

// ---------- desenho ----------

function arvore() {
  if (lista === null) return h('p', { class: 'doc-carregando', text: 'Carregando arquivos…' });
  if (erroLista) return h('p', { class: 'campo-erro', text: `Não consegui listar os arquivos: ${erroLista}` });
  const f = filtro.trim().toLowerCase();
  const visiveis = lista.filter((d) => !f || d.caminho.toLowerCase().includes(f) || nomeAmigavel(d.caminho).toLowerCase().includes(f));
  if (!visiveis.length) return h('p', { class: 'card-sub', text: f ? 'Nenhum arquivo com esse nome.' : 'Nenhum arquivo .md na pasta de dados.' });
  const grupos = new Map();
  for (const d of visiveis) {
    const p = d.pasta || '';
    if (!grupos.has(p)) grupos.set(p, []);
    grupos.get(p).push(d);
  }
  const chaves = [...grupos.keys()].sort((a, b) => (a === '' ? -1 : b === '' ? 1 : a.localeCompare(b)));
  return h('div', { class: 'doc-grupos' }, chaves.map((k) => h('div', { class: 'doc-grupo' },
    h('p', { class: 'doc-pasta' }, icone('pasta', 14), h('span', { text: nomePasta(k) })),
    h('ul', { class: 'doc-lista' }, [...grupos.get(k)].sort(ordemNaPasta).map((d) => {
      const eh = d.caminho === atual;
      return h('li', null, h('button', {
        type: 'button', class: `doc-item ${eh && temAlteracoes() ? 'sujo' : ''}`, 'aria-current': eh ? 'true' : null,
        title: d.caminho, 'data-k': `doc-${d.caminho}`, onclick: () => abrir(d.caminho),
      }, icone('documentos', 15), h('span', { class: 'doc-item-nome', text: nomeAmigavel(d.caminho) })));
    })))));
}

function editor() {
  if (!atual) {
    return h('div', { class: 'card doc-editor' }, vazio({
      icone: 'documentos',
      titulo: lista && lista.length ? 'Escolha um arquivo na lista.' : 'Nenhum documento por aqui.',
      texto: lista && lista.length ? 'Seu perfil, caderno, regras e planos ficam aqui. É só clicar para ler e editar.' : 'Os arquivos .md da sua pasta de dados aparecem aqui.',
    }));
  }
  const sujo = temAlteracoes();
  const segBtn = (m, ic, rot) => h('button', {
    type: 'button', class: 'seg-btn', 'aria-pressed': String(modo === m), 'data-k': `doc-modo-${m}`,
    onclick: () => { modo = m; redesenhar(); },
  }, icone(ic, 15), rot);
  return h('div', { class: 'card doc-editor' },
    h('div', { class: 'doc-topo' },
      h('div', { class: 'doc-titulo' },
        h('h3', { text: nomeAmigavel(atual) }),
        h('span', { class: 'doc-caminho', text: atual }),
        h('span', { id: 'doc-estado', class: `doc-estado ${sujo ? 'sujo' : ''}`, 'aria-live': 'polite', text: salvando ? 'salvando…' : sujo ? 'não salvo' : 'salvo' })),
      h('div', { class: 'doc-acoes' },
        h('div', { class: 'seg', role: 'group', 'aria-label': 'Modo' }, segBtn('editar', 'lapis', 'Editar'), segBtn('ver', 'olho', 'Visualizar')),
        h('button', { type: 'button', class: 'btn btn-pri', id: 'doc-salvar', 'data-k': 'doc-salvar', disabled: !sujo || salvando, onclick: () => salvar(), title: 'Salvar (Ctrl+S)' }, icone('salvar', 15), 'Salvar'))),
    carregandoDoc
      ? h('p', { class: 'doc-carregando', text: 'Abrindo…' })
      : modo === 'editar'
        ? h('textarea', {
          class: 'doc-texto', 'data-k': 'doc-texto', 'data-scroll': 'doc-texto', spellcheck: 'false', value: texto,
          'aria-label': `Conteúdo de ${nomeAmigavel(atual)}`,
          oninput: (e) => { texto = e.target.value; marcarEstado(); },
        })
        : previa(),
    h('p', { class: 'nota-rodape' }, h('kbd', null, 'Ctrl'), '+', h('kbd', null, 'S'), ' salva. São os mesmos arquivos que o Claude lê: o que você mudar aqui, ele vê na próxima conversa.'));
}

function previa() {
  const el = h('div', { class: 'doc-previa md', 'data-scroll': 'doc-previa', tabindex: '0', 'aria-label': 'Prévia do documento' });
  el.innerHTML = renderMarkdown(texto); // renderMarkdown escapa todo o HTML antes de formatar
  return el;
}

export function render() {
  const busca = h('input', {
    class: 'input input-sm', type: 'search', placeholder: 'Buscar arquivo…', 'aria-label': 'Buscar arquivo', value: filtro, 'data-k': 'doc-busca',
    oninput: (e) => {
      filtro = e.target.value;
      const alvo = document.getElementById('doc-arvore');
      if (alvo) alvo.replaceChildren(arvore());
    },
  });
  return h('div', { class: 'view' },
    cabecalho('Documentos', 'Seu perfil, caderno, regras e planos. Edite aqui mesmo.'),
    h('div', { class: 'docs' },
      h('aside', { class: 'card doc-lateral', 'aria-label': 'Arquivos' },
        h('div', { class: 'doc-busca' }, icone('busca', 15), busca),
        h('div', { id: 'doc-arvore', 'data-scroll': 'doc-arvore' }, arvore())),
      editor()));
}
