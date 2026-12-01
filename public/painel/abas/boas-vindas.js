// Assistente de boas-vindas (primeiro uso, servidor sem config.json) e "Configurações" (refazer depois).
// Primeiro uso: olá → nome → GitHub (opcional, testado na hora) → pasta de dados → exemplo ou vazio → blocos → revisar → pronto.
// Refazer (Aparência → Configurações): os mesmos passos, sem o "olá"; "exemplo ou vazio" só aparece se a pasta mudar.
import { h, icone, abrirDialogo, saudacao, toast } from '../ui.js';
import { estado, api, BLOCOS, LAYOUT_PADRAO } from '../estado.js';

// ---------- ícones extras (traço no mesmo estilo dos de ui.js; conteúdo estático) ----------

const EXTRA = {
  github: '<path d="M9 19c-4.3 1.4-4.3-2.5-6-3m12 5v-3.5c0-1 .1-1.4-.5-2 2.8-.3 5.5-1.4 5.5-6a4.6 4.6 0 0 0-1.3-3.2 4.2 4.2 0 0 0-.1-3.2s-1.1-.3-3.5 1.3a12.3 12.3 0 0 0-6.2 0C6.5 2.8 5.4 3.1 5.4 3.1a4.2 4.2 0 0 0-.1 3.2A4.6 4.6 0 0 0 4 9.5c0 4.6 2.7 5.7 5.5 6-.6.6-.6 1.2-.5 2V21"/>',
  servidor: '<rect x="3" y="3.5" width="18" height="7" rx="2"/><rect x="3" y="13.5" width="18" height="7" rx="2"/><path d="M7 7h.01M7 17h.01M11 7h6M11 17h6"/>',
  globo: '<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18"/>',
  musica: '<path d="M9 18V5l11-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="17" cy="16" r="3"/>',
  grade: '<rect x="3" y="3" width="5" height="5" rx="1"/><rect x="10" y="3" width="5" height="5" rx="1"/><rect x="17" y="3" width="4" height="5" rx="1"/><rect x="3" y="10" width="5" height="5" rx="1"/><rect x="10" y="10" width="5" height="5" rx="1"/><rect x="17" y="10" width="4" height="5" rx="1"/><rect x="3" y="17" width="5" height="4" rx="1"/><rect x="10" y="17" width="5" height="4" rx="1"/>',
  engrenagem: '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/>',
  pessoa: '<circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/>',
  mover: '<path d="M12 3v18M3 12h18M9 6l3-3 3 3M9 18l3 3 3-3M6 9l-3 3 3 3M18 9l3 3-3 3"/>',
  cadeado: '<rect x="4" y="11" width="16" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/>',
  commit: '<circle cx="12" cy="12" r="3.5"/><path d="M3 12h5.5M15.5 12H21"/>',
  teclado: '<rect x="2.5" y="6" width="19" height="12" rx="2"/><path d="M6 10h.01M10 10h.01M14 10h.01M18 10h.01M7 14h10"/>',
  restaurar: '<path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><path d="M3 3v5h5"/>',
};

/** Ícone que não está em ui.js (mesmo tamanho, traço e acessibilidade). */
export function iconeExtra(nome, tam = 18) {
  const svg = icone('x', tam);
  svg.innerHTML = EXTRA[nome] || '';
  return svg;
}

/** Ícone de cada bloco do wallpaper. */
export function iconeBloco(id, tam = 17) {
  const nome = { relogio: 'relogio', projetos: 'projetos', prazos: 'metas' }[id];
  if (nome) return icone(nome, tam);
  return iconeExtra({ constancia: 'grade', sistemas: 'servidor', midia: 'musica' }[id] || 'sparkle', tam);
}

// ---------- estado do assistente ----------

const RE_GITHUB = /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})$/;
const caminhoAbsoluto = (s) => /^[A-Za-z]:[\\/]/.test(s) || s.startsWith('/');
const mesmaPasta = (a, b) => String(a || '').replace(/[\\/]+$/, '').toLowerCase() === String(b || '').replace(/[\\/]+$/, '').toLowerCase();

let dlg = null;
let st = null;
let seq = 0;

function passos() {
  if (st.modo === 'primeiro') return ['ola', 'nome', 'github', 'pasta', 'inicio', 'blocos', 'revisar'];
  const mudou = !mesmaPasta(st.v.dataDir, st.atual.dataDir);
  return ['nome', 'github', 'pasta', ...(mudou ? ['inicio'] : []), 'blocos', 'revisar'];
}

/** Aceita "usuario", "@usuario" ou um link do GitHub e devolve só o usuário. */
function limparUsuario(bruto) {
  let s = String(bruto || '').trim();
  const m = s.match(/github\.com\/([^/?#\s]+)/i);
  if (m) s = m[1];
  return s.replace(/^@/, '');
}

// ---------- abrir / fechar ----------

/**
 * Liga a rota #boas-vindas e confere se o servidor está em modo configuração.
 * Resolve true quando falta configurar (o painel então não abre o tempo real).
 */
export async function iniciar() {
  window.addEventListener('hashchange', () => { if (location.hash === '#boas-vindas') abrir(); });
  let pendente = false;
  try {
    const s = await api.saude();
    pendente = s?.configurado === false;
  } catch { /* servidor fora: o painel mostra o aviso de conexão */ }
  if (pendente) {
    estado.configurar = true;
    if (location.hash !== '#boas-vindas') location.hash = '#boas-vindas'; // o hashchange abre
    else abrir();
  } else if (location.hash === '#boas-vindas') abrir();
  return pendente;
}

/** Abre o assistente. Já configurado = modo "Configurações" (preenchido com o que está valendo). */
export async function abrir() {
  if (dlg?.open) return;
  const meu = ++seq;
  let cfg;
  try {
    cfg = await api.configuracao();
  } catch (e) {
    toast(`Não consegui abrir as configurações: ${e.message}`, { erro: true });
    return;
  }
  if (meu !== seq || dlg?.open) return;
  const padrao = cfg?.padrao || {};
  const blocosPadrao = Object.fromEntries(BLOCOS.map(({ id }) => [id, padrao.blocos?.[id] !== false]));
  if (cfg?.configurado) {
    const atual = cfg.atual || {};
    const blocosAtuais = atual.blocos || estado.dados.aparencia.blocos || blocosPadrao;
    st = {
      modo: 'refazer',
      atual: { nome: atual.nome || '', githubUser: atual.githubUser || '', dataDir: atual.dataDir || '', blocos: { ...blocosAtuais } },
      padrao,
      v: { nome: atual.nome || '', githubUser: atual.githubUser || '', dataDir: atual.dataDir || '', exemplo: false, blocos: { ...blocosPadrao, ...blocosAtuais } },
    };
  } else {
    st = {
      modo: 'primeiro',
      atual: null,
      padrao,
      v: { nome: '', githubUser: '', dataDir: padrao.dataDir || '', exemplo: false, blocos: blocosPadrao },
    };
  }
  Object.assign(st, { passo: 0, gh: { estado: '', info: null, testado: '' }, erroCampo: '', erro: null, enviando: false, resultado: null });
  if (st.modo === 'refazer' && st.v.githubUser) st.gh = { estado: 'ok', info: null, testado: st.v.githubUser };

  dlg = h('dialog', { class: 'bv', 'aria-labelledby': 'bv-titulo' });
  dlg.addEventListener('cancel', (e) => {
    e.preventDefault(); // Esc: no primeiro uso não há para onde voltar
    if (st?.modo === 'refazer' && !st.enviando) fechar();
  });
  dlg.addEventListener('close', () => {
    dlg?.remove();
    dlg = null;
    if (location.hash === '#boas-vindas' && !estado.configurar) location.hash = '#aparencia';
  });
  desenhar();
  abrirDialogo(dlg);
  focarPasso();
}

function fechar() {
  if (dlg?.open) dlg.close();
}

// ---------- navegação ----------

const passoAtual = () => (st.resultado ? 'pronto' : passos()[Math.min(st.passo, passos().length - 1)]);

function irPara(nome) {
  const i = passos().indexOf(nome);
  if (i < 0) return;
  st.passo = i;
  st.erroCampo = '';
  desenhar();
  focarPasso();
}

function voltar() {
  if (st.passo <= 0) return;
  st.passo -= 1;
  st.erroCampo = '';
  desenhar();
  focarPasso();
}

async function avancar() {
  if (st.enviando) return;
  const p = passoAtual();
  if (p === 'pronto') { terminar(); return; }
  if (!(await validarPasso(p))) return;
  if (p === 'revisar') { await enviar(); return; }
  st.passo += 1;
  st.erroCampo = '';
  desenhar();
  focarPasso();
}

async function validarPasso(p) {
  if (p === 'github') {
    const u = st.v.githubUser;
    if (!u) return true;
    if (!RE_GITHUB.test(u)) { st.erroCampo = 'Use só letras, números e hífen, sem espaços (ex.: octocat).'; desenhar(); focarPasso(); return false; }
    if (st.gh.testado !== u) {
      await testarGithub();
      // não encontrado: mostra o aviso uma vez; clicar de novo em Continuar segue mesmo assim
      if (st.gh.estado === 'nao') return false;
    }
    return true;
  }
  if (p === 'pasta') {
    const d = st.v.dataDir.trim();
    st.v.dataDir = d;
    if (!d || !caminhoAbsoluto(d)) {
      st.erroCampo = 'Use o caminho completo da pasta, começando pela unidade (ex.: C:\\Users\\voce\\Documents\\Constância).';
      desenhar();
      focarPasso();
      return false;
    }
  }
  return true;
}

function focarPasso() {
  queueMicrotask(() => {
    if (!dlg) return;
    // o campo do passo; sem campo, o botão principal (Enter segue em frente)
    const alvo = dlg.querySelector('.bv-corpo [data-foco]') || dlg.querySelector('.bv-corpo input:checked, .bv-corpo [role=switch]') || dlg.querySelector('.bv-avancar') || dlg.querySelector('#bv-titulo');
    alvo?.focus({ preventScroll: true });
  });
}

// ---------- GitHub (testado na hora, direto na API pública) ----------

async function testarGithub() {
  const u = st.v.githubUser;
  if (!u || !RE_GITHUB.test(u)) return;
  st.gh = { estado: 'testando', info: null, testado: '' };
  desenharCorpo();
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 8000);
  let novo;
  try {
    const r = await fetch(`https://api.github.com/users/${encodeURIComponent(u)}`, {
      headers: { Accept: 'application/vnd.github+json' }, signal: ctrl.signal, cache: 'no-store', credentials: 'omit', referrerPolicy: 'no-referrer',
    });
    if (r.status === 404) novo = { estado: 'nao', info: null, testado: u };
    else if (r.ok) {
      const j = await r.json();
      novo = { estado: 'ok', info: { login: String(j.login || u), nome: typeof j.name === 'string' ? j.name : '', repos: Number(j.public_repos) || 0, avatar: typeof j.avatar_url === 'string' && j.avatar_url.startsWith('https://') ? j.avatar_url : '' }, testado: u };
    } else novo = { estado: 'offline', info: null, testado: u };
  } catch {
    novo = { estado: 'offline', info: null, testado: u };
  } finally {
    clearTimeout(timer);
  }
  if (st && st.v.githubUser === u) {
    st.gh = novo;
    desenharCorpo();
  }
}

// ---------- concluir ----------

async function enviar() {
  st.enviando = true;
  st.erro = null;
  desenhar();
  const v = st.v;
  let corpo;
  if (st.modo === 'primeiro') {
    corpo = { nome: v.nome.trim(), githubUser: v.githubUser, dataDir: v.dataDir, exemplo: v.exemplo, blocos: v.blocos };
  } else {
    corpo = { nome: v.nome.trim(), githubUser: v.githubUser, blocos: v.blocos };
    if (!mesmaPasta(v.dataDir, st.atual.dataDir)) { corpo.dataDir = v.dataDir; corpo.exemplo = v.exemplo; }
  }
  try {
    const r = await api.configurar(corpo);
    st.resultado = r || { configurado: true };
    estado.configurar = false;
  } catch (e) {
    if (e.status === 409) {
      st.erro = st.modo === 'refazer'
        ? 'Esta versão do servidor ainda não aceita mudar as configurações por aqui. Os blocos do wallpaper você muda direto em Aparência; para nome, GitHub ou pasta, edite o config.json e reinicie o Constância.'
        : 'O Constância já foi configurado (talvez em outra janela). Recarregue a página para abrir o painel.';
    } else if (e.status === 400) {
      st.erro = e.message;
    } else {
      st.erro = `Não consegui falar com o servidor (${e.message}). Confira se ele está rodando e tente de novo.`;
    }
  } finally {
    st.enviando = false;
  }
  desenhar();
  focarPasso();
}

function terminar() {
  // recarrega tudo (nome, tempo real e dados da pasta escolhida) a partir do servidor já configurado
  if (st.modo === 'primeiro') location.hash = '#inicio';
  else if (location.hash === '#boas-vindas') location.hash = '#aparencia';
  location.reload();
}

// ---------- desenho ----------

function desenhar() {
  if (!dlg) return;
  const p = passoAtual();
  const lista = passos();
  const contaveis = lista.filter((x) => x !== 'ola');
  const n = contaveis.indexOf(p) + 1;
  const titulo = st.modo === 'primeiro' ? 'Boas-vindas' : 'Configurações';
  const topo = h('header', { class: 'bv-topo' },
    h('span', { class: 'bv-marca' }, h('span', { class: 'marca-logo', 'aria-hidden': 'true' }), h('span', { text: 'Constância' })),
    h('span', { class: 'bv-sep', 'aria-hidden': 'true' }),
    h('span', { class: 'bv-modo', text: titulo }),
    h('span', { class: 'bv-passo', text: p === 'pronto' ? 'concluído' : n > 0 ? `passo ${n} de ${contaveis.length}` : '' }),
    st.modo === 'refazer' && p !== 'pronto'
      ? h('button', { type: 'button', class: 'btn-icone bv-fechar', 'aria-label': 'Fechar sem salvar', title: 'Fechar sem salvar', onclick: fechar }, icone('x', 18))
      : null);
  const progresso = h('ol', { class: 'bv-trilha', 'aria-hidden': 'true' },
    contaveis.map((x, i) => h('li', { class: p === 'pronto' || i < n - 1 ? 'feito' : i === n - 1 ? 'atual' : '' })));
  const corpo = h('div', { class: 'bv-corpo' });
  const rodape = h('footer', { class: 'bv-rodape' });
  const form = h('form', { class: 'bv-cartao', novalidate: true, onsubmit: (e) => { e.preventDefault(); avancar(); } },
    topo, progresso, corpo, rodape);
  dlg.replaceChildren(h('div', { class: 'bv-tela' }, h('div', { class: 'bv-brilho', 'aria-hidden': 'true' }), form));
  desenharCorpo();
}

function desenharCorpo() {
  if (!dlg) return;
  const corpo = dlg.querySelector('.bv-corpo');
  const rodape = dlg.querySelector('.bv-rodape');
  if (!corpo || !rodape) return;
  const p = passoAtual();
  const ativo = document.activeElement;
  const chave = ativo && corpo.contains(ativo) ? ativo.dataset.k : null;
  corpo.replaceChildren(h('div', { class: `bv-passo-${p} bv-anima` }, PASSOS[p]()));
  corpo.dataset.passo = p;
  rodape.replaceChildren(...botoes(p));
  if (chave) corpo.querySelector(`[data-k="${CSS.escape(chave)}"]`)?.focus({ preventScroll: true });
}

function botoes(p) {
  const primeiro = st.passo === 0;
  const out = [];
  if (p !== 'pronto' && !primeiro && p !== 'ola') {
    out.push(h('button', { type: 'button', class: 'btn btn-fantasma bv-voltar', onclick: voltar, disabled: st.enviando }, 'Voltar'));
  }
  out.push(h('span', { class: 'bv-espaco' }));
  if (p === 'github' && !st.v.githubUser) {
    out.push(h('button', { type: 'submit', class: 'btn btn-sec' }, 'Pular por enquanto'));
    return out;
  }
  const rotulo = {
    ola: 'Vamos começar',
    revisar: st.modo === 'primeiro' ? 'Concluir' : 'Salvar configurações',
    pronto: st.modo === 'primeiro' ? 'Abrir meu painel' : 'Voltar ao painel',
  }[p] || (p === 'github' && st.gh.estado === 'nao' ? 'Usar mesmo assim' : 'Continuar');
  out.push(h('button', { type: 'submit', class: 'btn btn-pri bv-avancar', disabled: st.enviando, 'data-k': 'bv-avancar' },
    st.enviando ? [h('span', { class: 'spinner', 'aria-hidden': 'true' }), 'Salvando…'] : [rotulo, p === 'pronto' || p === 'revisar' ? null : icone('seta', 16)]));
  return out;
}

const tituloPasso = (texto) => h('h2', { class: 'bv-titulo', id: 'bv-titulo', tabindex: '-1', text: texto });
const texto = (t) => h('p', { class: 'bv-texto', text: t });
const erroCampo = () => h('p', { class: 'campo-erro bv-erro-campo', role: 'alert', text: st.erroCampo || '' });

const PASSOS = {
  ola() {
    return [
      h('div', { class: 'bv-selo', 'aria-hidden': 'true' }, h('span', { class: 'marca-logo bv-selo-logo' })),
      tituloPasso('Boas-vindas ao Constância'),
      texto('Um painel para organizar o seu dia e um wallpaper que mostra seus projetos, prazos e a sua constância. Tudo roda no seu computador: sem conta, sem nuvem.'),
      h('ul', { class: 'bv-lista' },
        h('li', null, h('span', { class: 'bv-lista-ic' }, icone('hoje', 18)), h('span', null, h('strong', { text: 'Tarefas, projetos e prazos' }), ' num lugar só, com desfazer em tudo.')),
        h('li', null, h('span', { class: 'bv-lista-ic' }, icone('monitor', 18)), h('span', null, h('strong', { text: 'Wallpaper ao vivo' }), ' no fundo da tela, que se atualiza sozinho.')),
        h('li', null, h('span', { class: 'bv-lista-ic' }, iconeExtra('cadeado', 18)), h('span', null, h('strong', { text: 'Seus dados são seus:' }), ' ficam numa pasta que você escolhe.'))),
      h('p', { class: 'bv-nota', text: 'Leva menos de um minuto. Tudo isso dá para mudar depois em Aparência → Configurações.' }),
    ];
  },

  nome() {
    const previa = h('span', { class: 'bv-previa-tx' });
    const pintar = () => {
      const n = st.v.nome.trim();
      previa.textContent = n ? `${saudacao()}, ${n}` : saudacao();
    };
    pintar();
    return [
      tituloPasso('Como podemos te chamar?'),
      texto('Aparece na saudação do painel e nas mensagens de parabéns. É opcional.'),
      h('label', { class: 'campo' },
        h('span', { class: 'campo-rot', text: 'Seu nome ou apelido' }),
        h('input', {
          class: 'input bv-input', value: st.v.nome, maxlength: 40, autocomplete: 'given-name', placeholder: 'Ex.: Ana', 'data-foco': '', 'data-k': 'bv-nome',
          oninput: (e) => { st.v.nome = e.target.value; pintar(); },
        })),
      h('div', { class: 'bv-previa', 'aria-hidden': 'true' }, h('span', { class: 'bv-previa-rot', text: 'prévia' }), previa),
    ];
  },

  github() {
    const g = st.gh;
    let resultado = null;
    if (g.estado === 'testando') resultado = h('div', { class: 'bv-gh', role: 'status' }, h('span', { class: 'spinner', 'aria-hidden': 'true' }), 'Procurando no GitHub…');
    else if (g.estado === 'ok' && g.info) {
      resultado = h('div', { class: 'bv-gh bv-gh-ok', role: 'status' },
        g.info.avatar ? h('img', { class: 'bv-gh-foto', src: g.info.avatar, alt: '', width: 40, height: 40, referrerpolicy: 'no-referrer' }) : h('span', { class: 'bv-gh-foto' }, iconeExtra('github', 20)),
        h('span', null,
          h('strong', { text: g.info.nome || g.info.login }), ` @${g.info.login}`,
          h('span', { class: 'bv-gh-sub', text: `${g.info.repos} ${g.info.repos === 1 ? 'repositório público' : 'repositórios públicos'} · encontrado` })),
        h('span', { class: 'bv-gh-check' }, icone('check', 16)));
    } else if (g.estado === 'ok') {
      resultado = h('div', { class: 'bv-gh bv-gh-ok', role: 'status' }, icone('check', 16), 'Esse é o usuário que está valendo agora.');
    } else if (g.estado === 'nao') {
      resultado = h('div', { class: 'bv-gh bv-gh-aviso', role: 'alert' }, icone('alerta', 16),
        h('span', null, 'Não encontrei ', h('strong', { text: `@${g.testado}` }), ' no GitHub. Confira a grafia, ou siga mesmo assim.'));
    } else if (g.estado === 'offline') {
      resultado = h('div', { class: 'bv-gh bv-gh-neutro', role: 'status' }, icone('alerta', 16),
        'Não consegui falar com o GitHub agora (sem internet?). Tudo bem: dá para seguir e a grade aparece quando a conexão voltar.');
    }
    return [
      tituloPasso('Seu usuário do GitHub'),
      texto('Com ele, o wallpaper mostra a grade de constância: um quadradinho por dia, mais forte nos dias com mais commits. Só lemos dados públicos, sem senha. É opcional.'),
      h('div', { class: 'campo' },
        h('label', { class: 'campo-rot', for: 'bv-gh', text: 'Usuário' }),
        h('div', { class: 'bv-gh-linha' },
          h('div', { class: 'bv-prefixo' },
            h('span', { class: 'bv-prefixo-tx', 'aria-hidden': 'true', text: 'github.com/' }),
            h('input', {
              class: 'input bv-input', id: 'bv-gh', value: st.v.githubUser, maxlength: 80, autocomplete: 'off', spellcheck: 'false', placeholder: 'seu-usuario', 'data-foco': '', 'data-k': 'bv-gh',
              oninput: (e) => {
                const limpo = limparUsuario(e.target.value);
                st.v.githubUser = limpo;
                if (st.gh.estado && st.gh.testado !== limpo) { st.gh = { estado: '', info: null, testado: '' }; }
                st.erroCampo = '';
                if (limpo !== e.target.value && /github\.com|^@/i.test(e.target.value)) e.target.value = limpo;
                desenharRodape();
                const res = dlg.querySelector('.bv-gh'); if (res && !st.gh.estado) res.remove();
                const err = dlg.querySelector('.bv-erro-campo'); if (err) err.textContent = '';
              },
            })),
          h('button', {
            type: 'button', class: 'btn btn-sec', 'data-k': 'bv-gh-testar', disabled: g.estado === 'testando',
            onclick: () => {
              if (!st.v.githubUser) { st.erroCampo = 'Escreva o usuário para testar.'; desenharCorpo(); return; }
              if (!RE_GITHUB.test(st.v.githubUser)) { st.erroCampo = 'Use só letras, números e hífen, sem espaços (ex.: octocat).'; desenharCorpo(); return; }
              st.erroCampo = '';
              testarGithub();
            },
          }, iconeExtra('github', 16), 'Testar'))),
      erroCampo(),
      resultado,
      h('p', { class: 'bv-nota', text: 'Pode colar o link do seu perfil, que eu separo o usuário.' }),
    ];
  },

  pasta() {
    const refazer = st.modo === 'refazer';
    const extra = h('div', { class: 'bv-pasta-extra' });
    // atualiza só os atalhos e o aviso (redesenhar o campo no meio do Enter cancelaria o envio)
    const pintarExtra = () => {
      const padrao = st.padrao.dataDir || '';
      const mudou = refazer && !mesmaPasta(st.v.dataDir, st.atual.dataDir);
      const usar = (valor) => () => {
        st.v.dataDir = valor;
        st.erroCampo = '';
        desenharCorpo();
        dlg?.querySelector('[data-k="bv-pasta"]')?.focus();
      };
      extra.replaceChildren(
        h('div', { class: 'bv-acoes-pasta' },
          padrao && !mesmaPasta(st.v.dataDir, padrao)
            ? h('button', { type: 'button', class: 'link-btn', onclick: usar(padrao) }, `Usar a pasta padrão (${padrao})`)
            : null,
          mudou ? h('button', { type: 'button', class: 'link-btn', onclick: usar(st.atual.dataDir) }, 'Manter a pasta atual') : null),
        h('div', { class: 'bv-caixa' }, icone('pasta', 18), h('p', null, refazer
          ? (mudou
            ? 'Mudar a pasta não copia nada: o painel passa a usar os dados que estiverem na pasta nova. Se ela estiver vazia, começa do zero. A pasta antiga fica intacta.'
            : 'Esta é a pasta que está valendo agora.')
          : 'Se a pasta não existir, ela é criada. Se já tiver dados do Constância, eles são mantidos.')));
    };
    pintarExtra();
    return [
      tituloPasso(refazer ? 'Pasta de dados' : 'Onde guardar seus dados?'),
      texto('Uma pasta no seu computador com o arquivo dados.json, as fotos do wallpaper e suas notas. Numa pasta sincronizada (OneDrive, Google Drive, Dropbox), você ganha backup sem fazer nada.'),
      h('label', { class: 'campo' },
        h('span', { class: 'campo-rot' }, iconeExtra('servidor', 14), 'Caminho completo da pasta'),
        h('input', {
          class: 'input bv-input bv-mono', value: st.v.dataDir, spellcheck: 'false', autocomplete: 'off', 'data-foco': '', 'data-k': 'bv-pasta',
          oninput: (e) => {
            st.v.dataDir = e.target.value;
            st.erroCampo = '';
            const err = dlg?.querySelector('.bv-erro-campo');
            if (err) err.textContent = '';
            pintarExtra();
            desenharRodape();
          },
        })),
      erroCampo(),
      extra,
    ];
  },

  inicio() {
    const op = (valor, tituloOp, explica, ic) => h('label', { class: 'bv-opcao' },
      h('input', {
        type: 'radio', name: 'bv-exemplo', class: 'sr', checked: st.v.exemplo === valor, 'data-k': `bv-ex-${valor}`,
        onchange: () => { st.v.exemplo = valor; },
      }),
      h('span', { class: 'bv-opcao-box' },
        h('span', { class: 'bv-opcao-ic' }, ic),
        h('strong', { text: tituloOp }),
        h('span', { text: explica }),
        h('span', { class: 'bv-opcao-marca', 'aria-hidden': 'true' }, icone('check', 14))));
    return [
      tituloPasso('Como você quer começar?'),
      texto(st.modo === 'refazer'
        ? 'Vale só se a pasta nova ainda não tiver dados do Constância.'
        : 'Escolha um ponto de partida. Nada disso é definitivo.'),
      h('div', { class: 'bv-opcoes', role: 'radiogroup', 'aria-label': 'Como começar' },
        op(false, 'Do zero', 'Painel limpo. Você cria seus projetos e tarefas no seu ritmo.', icone('sparkle', 20)),
        op(true, 'Com um exemplo', 'Alguns projetos, tarefas e prazos de mentira para ver tudo funcionando. Apague quando quiser.', icone('projetos', 20))),
    ];
  },

  blocos() {
    const mini = h('div', { class: 'bv-mini', 'aria-hidden': 'true' },
      BLOCOS.map((b) => {
        const l = LAYOUT_PADRAO[b.id];
        const tx = l.alinhar === 'centro' ? '-50%' : l.alinhar === 'direita' ? '-100%' : '0';
        return h('span', {
          class: `bv-mini-bloco bv-mini-${b.id} ${st.v.blocos[b.id] ? '' : 'off'}`,
          // mesma âncora do wallpaper: x conforme o alinhamento; y anda junto (0 = topo, 100 = base)
          style: `left:${l.x}%;top:${l.y}%;transform:translate(${tx}, -${l.y}%)`,
        }, iconeBloco(b.id, 12), b.nome);
      }));
    return [
      tituloPasso('O que aparece no wallpaper?'),
      texto('Ligue só o que te ajuda. Depois, em Aparência, dá para esconder, mover e mudar o tamanho de cada bloco.'),
      h('div', { class: 'bv-blocos' },
        mini,
        h('ul', { class: 'bv-chaves' }, BLOCOS.map((b) => h('li', null,
          h('button', {
            type: 'button', role: 'switch', class: 'bv-chave', 'aria-checked': String(st.v.blocos[b.id]), 'data-k': `bv-bl-${b.id}`,
            onclick: () => { st.v.blocos[b.id] = !st.v.blocos[b.id]; desenharCorpo(); },
          },
          h('span', { class: 'bv-chave-ic' }, iconeBloco(b.id, 17)),
          h('span', { class: 'bv-chave-tx' }, h('strong', { text: b.nome }), h('span', { text: b.explica })),
          h('span', { class: 'switch-trilho', 'aria-hidden': 'true' }, h('span', { class: 'switch-bola' }))))))),
    ];
  },

  revisar() {
    const v = st.v;
    const ligados = BLOCOS.filter((b) => v.blocos[b.id]).map((b) => b.nome);
    const mudouPasta = st.modo === 'refazer' && !mesmaPasta(v.dataDir, st.atual.dataDir);
    const linha = (rot, valor, passo, mono) => h('div', { class: 'bv-resumo-linha' },
      h('dt', { text: rot }),
      h('dd', { class: mono ? 'bv-mono' : '' }, valor),
      h('button', { type: 'button', class: 'link-btn', onclick: () => irPara(passo), 'aria-label': `Mudar: ${rot}` }, 'Mudar'));
    return [
      tituloPasso(st.modo === 'primeiro' ? 'Tudo certo?' : 'Revise antes de salvar'),
      texto(st.modo === 'primeiro' ? 'Confira e conclua. O painel abre logo em seguida.' : 'Só o que você mudou é alterado.'),
      h('dl', { class: 'bv-resumo' },
        linha('Nome', v.nome.trim() || h('span', { class: 'bv-vazio', text: 'sem nome' }), 'nome'),
        linha('GitHub', v.githubUser ? `@${v.githubUser}` : h('span', { class: 'bv-vazio', text: 'sem GitHub (a grade de constância fica vazia)' }), 'github'),
        linha('Pasta de dados', v.dataDir, 'pasta', true),
        st.modo === 'primeiro' || mudouPasta ? linha('Começar', v.exemplo ? 'com um exemplo' : 'do zero', 'inicio') : null,
        linha('No wallpaper', ligados.length ? ligados.join(', ') : h('span', { class: 'bv-vazio', text: 'nada (só a foto de fundo)' }), 'blocos')),
      st.erro ? h('div', { class: 'bv-falha', role: 'alert' }, icone('alerta', 18), h('p', { text: st.erro })) : null,
    ];
  },

  pronto() {
    const n = st.v.nome.trim();
    const r = st.resultado || {};
    if (st.modo === 'refazer') {
      return [
        h('div', { class: 'bv-ok', 'aria-hidden': 'true' }, icone('check', 34)),
        tituloPasso('Configurações salvas'),
        texto(r.mudouPasta
          ? `O painel agora usa a pasta ${r.dataDir || st.v.dataDir}. Ao voltar, tudo é recarregado a partir dela.`
          : 'Pronto. Ao voltar, o painel recarrega com as mudanças.'),
      ];
    }
    return [
      h('div', { class: 'bv-ok', 'aria-hidden': 'true' }, icone('check', 34)),
      tituloPasso(n ? `Tudo pronto, ${n}!` : 'Tudo pronto!'),
      texto(`Seus dados ficam em ${r.dataDir || st.v.dataDir}. Três dicas para começar:`),
      h('ul', { class: 'bv-lista' },
        h('li', null, h('span', { class: 'bv-lista-ic' }, iconeExtra('teclado', 18)),
          h('span', null, h('strong', { text: 'Ctrl+K' }), ' (ou /) anota qualquer coisa rápido, de qualquer tela.')),
        h('li', null, h('span', { class: 'bv-lista-ic' }, icone('monitor', 18)),
          h('span', null, h('strong', { text: 'Abrir wallpaper' }), ', no menu da esquerda, mostra a página para usar no Lively Wallpaper.')),
        h('li', null, h('span', { class: 'bv-lista-ic' }, icone('aparencia', 18)),
          h('span', null, 'Em ', h('strong', { text: 'Aparência' }), ' você escolhe a foto de fundo e arruma os blocos do wallpaper.'))),
    ];
  },
};

function desenharRodape() {
  const rodape = dlg?.querySelector('.bv-rodape');
  if (rodape) rodape.replaceChildren(...botoes(passoAtual()));
}
