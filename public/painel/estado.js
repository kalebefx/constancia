// Estado compartilhado, acesso à API, normalização defensiva dos dados e ações com "desfazer".
import { toast, localDate, diasEntre, dataValida } from './ui.js';

// ---------- domínio ----------

export const CORES = {
  verde: { hex: '#22C55E', nome: 'Verde' },
  azul: { hex: '#60A5FA', nome: 'Azul' },
  roxo: { hex: '#A78BFA', nome: 'Roxo' },
  laranja: { hex: '#FB923C', nome: 'Laranja' },
  rosa: { hex: '#F472B6', nome: 'Rosa' },
  ciano: { hex: '#22D3EE', nome: 'Ciano' },
};
export const STATUS = {
  ativo: 'Ativo',
  aguardando: 'Aguardando',
  ideia: 'Ideia',
  concluido: 'Concluído',
  arquivado: 'Arquivado',
};
export const TIPOS = {
  etapas: { nome: 'Etapas', explica: 'Uma lista de passos. O progresso sobe conforme você marca cada um.' },
  contagem: { nome: 'Contagem', explica: 'X de Y, tipo “4 de 17 sprints” ou “3 de 10 temas”.' },
  manual: { nome: 'Porcentagem', explica: 'Você mesmo diz quanto está pronto, de 0 a 100%.' },
  periodo: { nome: 'Período', explica: 'Anda sozinho do início ao fim, por datas. Bom para semestre ou curso.' },
};

const tem = (o, k) => typeof k === 'string' && Object.hasOwn(o, k);
export const corDe = (p) => (tem(CORES, p?.cor) ? CORES[p.cor] : CORES.verde).hex;

const lista = (v) => (Array.isArray(v) ? v : []);
const obj = (v) => (v && typeof v === 'object' && !Array.isArray(v) ? v : null);
const str = (v, padrao = '') => (typeof v === 'string' ? v : v === undefined || v === null ? padrao : String(v));

/** Deixa os dados num formato previsível: campos opcionais ausentes ganham valores padrão. */
export function normalizar(d) {
  const o = obj(d) || {};
  const projetos = lista(o.projetos).filter((p) => obj(p) && p.id).map((p) => ({
    ...p,
    id: str(p.id),
    nome: str(p.nome, str(p.id)) || str(p.id),
    nota: str(p.nota),
    status: tem(STATUS, p.status) ? p.status : 'ativo',
    cor: tem(CORES, p.cor) ? p.cor : 'verde',
    mostrarNoWallpaper: p.mostrarNoWallpaper !== false,
    progresso: obj(p.progresso) && tem(TIPOS, p.progresso.tipo) ? p.progresso : { tipo: 'manual' },
    etapas: lista(p.etapas).filter((e) => obj(e) && e.id).map((e) => ({ ...e, texto: str(e.texto), feita: !!e.feita })),
    prazos: lista(p.prazos).filter((x) => obj(x) && x.id).map((x) => ({ ...x, texto: str(x.texto), feito: x.feito === true })),
    sistema: normalizarSistema(p.sistema),
  }));
  const tarefas = lista(o.tarefas).filter((t) => obj(t) && t.id).map((t) => ({
    ...t,
    texto: str(t.texto),
    feita: !!t.feita,
    prioridade: t.prioridade === 'alta' ? 'alta' : 'normal',
    adiamentos: Number.isInteger(t.adiamentos) && t.adiamentos > 0 ? t.adiamentos : 0,
  }));
  const recorrentes = lista(o.recorrentes).filter((r) => obj(r) && r.id).map((r) => ({
    ...r,
    texto: str(r.texto),
    dias: lista(r.dias).filter((n) => Number.isInteger(n) && n >= 0 && n <= 6),
  }));
  const ap = obj(o.aparencia) || {};
  return {
    ...o,
    projetos,
    tarefas,
    recorrentes,
    recorrentesFeitas: obj(o.recorrentesFeitas) || {},
    aparencia: normalizarAparencia(ap),
  };
}

const TROCAS = ['desligada', 'diaria', 'horaria'];

/** Blocos do wallpaper, na ordem em que aparecem nas telas de configuração. */
export const BLOCOS = [
  { id: 'relogio', nome: 'Relógio e data', explica: 'A hora grande e o dia de hoje.' },
  { id: 'constancia', nome: 'Constância', explica: 'A grade dos seus commits no GitHub (precisa do usuário do GitHub).' },
  { id: 'sistemas', nome: 'Sistemas', explica: 'Se os seus sites e APIs estão no ar.' },
  { id: 'projetos', nome: 'Projetos', explica: 'A barra de progresso dos projetos ativos.' },
  { id: 'prazos', nome: 'Prazos', explica: 'Os próximos prazos, com quantos dias faltam.' },
  { id: 'midia', nome: 'Tocando agora', explica: 'A música que está tocando no computador.' },
];
/** Mesmo padrão de src/ops.js (LAYOUT_PADRAO): x/y em % da tela, escala 0.5–1.6. */
export const LAYOUT_PADRAO = {
  relogio: { x: 50, y: 40, escala: 1, alinhar: 'centro' },
  constancia: { x: 50, y: 62, escala: 1, alinhar: 'centro' },
  sistemas: { x: 50, y: 74, escala: 1, alinhar: 'centro' },
  projetos: { x: 96.8, y: 6, escala: 1, alinhar: 'direita' },
  prazos: { x: 96.8, y: 88, escala: 1, alinhar: 'direita' },
  midia: { x: 50, y: 3, escala: 1, alinhar: 'centro' },
};
const ALINHAR = ['esquerda', 'centro', 'direita'];
const entre = (v, a, b) => typeof v === 'number' && Number.isFinite(v) && v >= a && v <= b;

function normalizarLayout(l) {
  const src = obj(l) || {};
  const out = {};
  for (const [k, padrao] of Object.entries(LAYOUT_PADRAO)) {
    const e = obj(src[k]) || {};
    out[k] = {
      x: entre(e.x, 0, 100) ? e.x : padrao.x,
      y: entre(e.y, 0, 100) ? e.y : padrao.y,
      escala: entre(e.escala, 0.5, 1.6) ? e.escala : padrao.escala,
      alinhar: ALINHAR.includes(e.alinhar) ? e.alinhar : padrao.alinhar,
    };
  }
  return out;
}

/** Galeria: { fotos[], foto (uma das fotos ou null), escurecer 0..1, troca }. Aceita o formato antigo (só `foto`). */
function normalizarAparencia(ap) {
  const fotos = [...new Set(lista(ap.fotos).filter((n) => typeof n === 'string' && n))];
  if (!fotos.length && typeof ap.foto === 'string' && ap.foto) fotos.push(ap.foto);
  const b = obj(ap.blocos) || {};
  return {
    ...ap,
    fotos,
    foto: fotos.includes(ap.foto) ? ap.foto : null,
    escurecer: typeof ap.escurecer === 'number' && ap.escurecer >= 0 && ap.escurecer <= 1 ? ap.escurecer : 0.45,
    troca: TROCAS.includes(ap.troca) ? ap.troca : 'desligada',
    blocos: Object.fromEntries(BLOCOS.map(({ id }) => [id, b[id] !== false])),
    layout: normalizarLayout(ap.layout),
  };
}

export const FASES = {
  ideia: { nome: 'Ideia', curto: 'ideia', explica: 'Ainda no papel.' },
  dev: { nome: 'Em desenvolvimento', curto: 'em dev', explica: 'Você está construindo.' },
  beta: { nome: 'Beta', curto: 'em beta', explica: 'Já dá pra usar, ainda em teste.' },
  producao: { nome: 'No ar', curto: 'no ar', explica: 'Pronto e sendo usado.' },
};

/** Bloco `sistema` do projeto num formato previsível, ou null. */
function normalizarSistema(s) {
  const o = obj(s);
  if (!o) return null;
  return {
    ...o,
    descricao: str(o.descricao),
    fase: tem(FASES, o.fase) ? o.fase : 'dev',
    urls: lista(o.urls).filter((u) => typeof u === 'string' && u),
    repo: typeof o.repo === 'string' ? o.repo : '',
    noWallpaper: o.noWallpaper === true,
  };
}

export function progressoDe(p, hoje) {
  const g = p.progresso || {};
  let pct = null;
  let rotulo = '';
  if (g.tipo === 'etapas') {
    const et = p.etapas || [];
    if (et.length) {
      const f = et.filter((e) => e.feita).length;
      pct = Math.round((f / et.length) * 100);
      rotulo = `${f}/${et.length} etapas`;
    } else rotulo = 'nenhuma etapa ainda';
  } else if (g.tipo === 'contagem') {
    if (Number(g.total) > 0) {
      const f = Number(g.feitos) || 0;
      pct = Math.round(Math.min(1, f / g.total) * 100);
      rotulo = `${f}/${g.total} ${str(g.unidade)}`.trim();
    } else rotulo = 'defina o total';
  } else if (g.tipo === 'manual') {
    if (typeof g.manual === 'number') {
      pct = Math.round(g.manual);
      rotulo = `${pct}%`;
    } else rotulo = 'sem porcentagem';
  } else if (g.tipo === 'periodo') {
    const total = diasEntre(g.inicio, g.fim);
    if (total > 0) {
      const bruto = (diasEntre(g.inicio, hoje) / total) * 100;
      pct = Math.round(Math.min(100, Math.max(0, bruto)));
      rotulo = `${pct}% do período`;
    } else rotulo = 'defina início e fim';
  }
  return { pct, rotulo };
}

/** Próxima meta (prazo não concluído) ou, na falta, próxima etapa com prazo. */
export function proximaMetaDe(p, hoje) {
  const metas = p.prazos.filter((x) => !x.feito && dataValida(x.data)).sort((a, b) => (a.data < b.data ? -1 : 1));
  if (metas.length) return { texto: metas[0].texto, data: metas[0].data, dias: diasEntre(hoje, metas[0].data), tipo: 'meta' };
  const et = p.etapas.filter((e) => !e.feita && dataValida(e.prazo)).sort((a, b) => (a.prazo < b.prazo ? -1 : 1));
  if (et.length) return { texto: et[0].texto, data: et[0].prazo, dias: diasEntre(hoje, et[0].prazo), tipo: 'etapa' };
  return null;
}

export const projetoPorId = (id) => estado.dados.projetos.find((p) => p.id === id) || null;

const ORDEM_STATUS = ['ativo', 'aguardando', 'ideia', 'concluido', 'arquivado'];
/** Projetos que fazem sentido num seletor de "projeto" (sem arquivados nem concluídos). */
export function projetosSelecionaveis(status = ['ativo', 'aguardando', 'ideia']) {
  return estado.dados.projetos
    .filter((p) => status.includes(p.status))
    .sort((a, b) => ORDEM_STATUS.indexOf(a.status) - ORDEM_STATUS.indexOf(b.status) || a.nome.localeCompare(b.nome, 'pt-BR'));
}

// ---------- estado ----------

export const estado = {
  dados: normalizar({}),
  erro: null,
  hoje: { dia: localDate(), tarefas: [], proximos: [] },
  inicio: null,
  dia: localDate(),
  carregado: false,
  semConexao: false,
  nome: '', // nome do usuário (config.json); vazio = sem nome nas mensagens
  configurar: false, // servidor em modo configuração (primeiro uso, sem config.json)
};

/** Servidor sem config.json: abre o assistente de boas-vindas (rota #boas-vindas). */
function precisaConfigurar() {
  estado.configurar = true;
  if (location.hash !== '#boas-vindas') location.hash = '#boas-vindas';
}

const ouvintes = new Set();
export const aoMudar = (fn) => ouvintes.add(fn);
export function notificar() {
  for (const fn of [...ouvintes]) {
    try { fn(); } catch (e) { console.error('[painel] erro ao redesenhar:', e); }
  }
}

// ---------- API ----------

async function pedir(url, opcoes = {}) {
  const r = await fetch(url, { cache: 'no-store', ...opcoes });
  const tipo = r.headers.get('content-type') || '';
  const corpo = tipo.includes('application/json') ? await r.json().catch(() => null) : await r.text();
  if (!r.ok) {
    if (r.status === 503 && corpo && corpo.configurar === true) precisaConfigurar();
    const erro = new Error((corpo && corpo.erro) || `erro ${r.status}`);
    erro.status = r.status;
    throw erro;
  }
  return corpo;
}

export const api = {
  get: (url) => pedir(url),
  op: (nome, args) => pedir(`/api/op/${encodeURIComponent(nome)}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(args || {}),
  }),
  docs: () => pedir('/api/docs'),
  lerDoc: (caminho) => pedir(`/api/doc?caminho=${encodeURIComponent(caminho)}`),
  salvarDoc: (caminho, texto) => pedir(`/api/doc?caminho=${encodeURIComponent(caminho)}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'text/plain; charset=utf-8' },
    body: texto,
  }),
  foto: (arquivo) => pedir('/api/foto', { method: 'POST', headers: { 'Content-Type': arquivo.type }, body: arquivo }),
  removerFoto: (nome) => pedir(`/api/foto?nome=${encodeURIComponent(nome)}`, { method: 'DELETE' }),
  saude: () => pedir('/api/saude'),
  configuracao: () => pedir('/api/configuracao'),
  configurar: (corpo) => pedir('/api/configuracao', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(corpo || {}),
  }),
  sistemas: () => pedir('/api/sistemas'),
};

let emVoo = null;
let deNovo = false;

/** Busca dados, o dia e o resumo do início. Chamadas simultâneas são agrupadas. */
export function recarregar() {
  if (emVoo) { deNovo = true; return emVoo; }
  emVoo = (async () => {
    do {
      deNovo = false;
      const dia = localDate();
      try {
        const [d, hj, ini] = await Promise.all([
          api.get('/api/dados'),
          api.get(`/api/hoje?dia=${dia}`),
          api.get('/api/inicio'),
        ]);
        estado.dados = normalizar(d && d.dados);
        estado.erro = (d && d.erro) || null;
        estado.hoje = {
          dia: hj?.dia || dia,
          tarefas: lista(hj?.tarefas).filter((t) => obj(t) && t.id),
          proximos: lista(hj?.proximos).filter((t) => obj(t) && t.id),
        };
        estado.inicio = obj(ini);
        estado.dia = dia;
        estado.carregado = true;
        estado.semConexao = false;
      } catch (e) {
        console.warn('[painel] falha ao carregar:', e.message);
        estado.semConexao = true;
      }
    } while (deNovo);
  })().finally(() => { emVoo = null; notificar(); });
  return emVoo;
}

async function aplicarLista(passos) {
  for (const [nome, args] of passos) await api.op(nome, args);
}

/**
 * Executa uma operação, recarrega e mostra um toast.
 * `desfazer`: lista de [op, args] que revertem a mudança (vira o botão "Desfazer").
 * Retorna true se deu certo.
 */
export async function executar(nome, args, { msg, desfazer } = {}) {
  return executarLote([[nome, args]], { msg, desfazer });
}

export async function executarLote(passos, { msg, desfazer } = {}) {
  try {
    await aplicarLista(passos);
  } catch (e) {
    toast(`Não deu certo: ${e.message}`, { erro: true });
    await recarregar();
    return false;
  }
  await recarregar();
  if (msg) {
    toast(msg, {
      desfazer: desfazer && desfazer.length ? async () => {
        try {
          await aplicarLista(desfazer);
          toast('Pronto, desfeito.');
        } catch (e) {
          toast(`Não consegui desfazer: ${e.message}`, { erro: true });
        }
        await recarregar();
      } : null,
    });
  }
  return true;
}
