import { randomUUID } from 'node:crypto';
import { localDate, daysBetween, weekday, addDays } from './dates.js';

export class OpError extends Error {
  constructor(message) {
    super(message);
    this.name = 'OpError';
  }
}

// ---------- helpers ----------

const RE_DATA = /^\d{4}-\d{2}-\d{2}$/;
const novoId = () => randomUUID().slice(0, 8);
const clone = (x) => structuredClone(x);

function texto(v, campo = 'texto') {
  if (typeof v !== 'string' || !v.trim()) throw new OpError(`${campo} é obrigatório`);
  return v.trim();
}

function data(v, campo = 'data') {
  if (typeof v !== 'string' || !RE_DATA.test(v) || Number.isNaN(Date.parse(v)) || addDays(v, 0) !== v) {
    throw new OpError(`${campo} inválida (use AAAA-MM-DD)`);
  }
  return v;
}

function dataOpcional(v, campo) {
  return v === undefined || v === null || v === '' ? undefined : data(v, campo);
}

function bool(v, campo) {
  if (typeof v !== 'boolean') throw new OpError(`${campo} deve ser verdadeiro ou falso`);
  return v;
}

function achar(lista, id, rotulo) {
  const item = (lista || []).find((x) => x.id === id);
  if (!item) throw new OpError(`${rotulo} não encontrado: ${id}`);
  return item;
}

function projeto(d, id) {
  return achar(d.projetos, id, 'projeto');
}

function checarProjetoOpcional(d, projetoId) {
  if (projetoId === undefined || projetoId === null || projetoId === '') return undefined;
  projeto(d, projetoId);
  return projetoId;
}

const TIPOS = ['etapas', 'manual', 'contagem', 'periodo'];
const STATUS = ['ativo', 'aguardando', 'ideia', 'concluido', 'arquivado'];
const CORES = ['verde', 'azul', 'roxo', 'laranja', 'rosa', 'ciano'];
const PRIORIDADES = ['alta', 'normal'];
const NO_PAINEL = ['ativo', 'aguardando'];

function opcao(v, lista, campo) {
  if (!lista.includes(v)) throw new OpError(`${campo} deve ser um de: ${lista.join(', ')}`);
  return v;
}

function idOpcional(v) {
  if (v === undefined) return undefined;
  if (typeof v !== 'string' || !/^[\w.-]{1,64}$/.test(v)) throw new OpError('id inválido');
  return v;
}

function inteiroNaoNegativo(v, campo) {
  if (!Number.isInteger(v) || v < 0) throw new OpError(`${campo} deve ser um inteiro maior ou igual a 0`);
  return v;
}

function idLivre(lista, id, rotulo) {
  if (id !== undefined && (lista || []).some((x) => x.id === id)) throw new OpError(`${rotulo} já existe: ${id}`);
  return id ?? novoId();
}

function pctInt(v, campo) {
  if (typeof v !== 'number' || !Number.isFinite(v) || v < 0 || v > 100) {
    throw new OpError(`${campo} deve ser um número de 0 a 100`);
  }
  return v;
}

function progressoValido(p) {
  if (!p || typeof p !== 'object' || !TIPOS.includes(p.tipo)) {
    throw new OpError(`progresso.tipo deve ser um de: ${TIPOS.join(', ')}`);
  }
  const out = { tipo: p.tipo };
  if (p.tipo === 'manual' && p.manual !== undefined) out.manual = pctInt(p.manual, 'progresso.manual');
  if (p.tipo === 'contagem') {
    for (const k of ['feitos', 'total']) {
      if (p[k] !== undefined) {
        if (!Number.isFinite(p[k]) || p[k] < 0) throw new OpError(`progresso.${k} inválido`);
        out[k] = p[k];
      }
    }
    if (p.unidade !== undefined) out.unidade = String(p.unidade);
  }
  if (p.tipo === 'periodo') {
    if (p.inicio !== undefined) out.inicio = data(p.inicio, 'progresso.inicio');
    if (p.fim !== undefined) out.fim = data(p.fim, 'progresso.fim');
  }
  return out;
}

function slug(nome) {
  const s = nome
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return s || novoId();
}

const FASES = ['producao', 'beta', 'dev', 'ideia'];
const BLOCOS = ['relogio', 'constancia', 'sistemas', 'projetos', 'prazos', 'midia'];

const ordemFase = (f) => (FASES.includes(f) ? FASES.indexOf(f) : FASES.length);

function hojeDe(a) {
  return a.hoje === undefined ? localDate() : data(a.hoje, 'hoje');
}

function sistemaValido(s) {
  if (!s || typeof s !== 'object' || Array.isArray(s)) throw new OpError('sistema deve ser um objeto ou nulo');
  const descricao = texto(s.descricao, 'sistema.descricao');
  if (descricao.length > 60) throw new OpError('sistema.descricao deve ter até 60 caracteres');
  const out = { descricao, fase: opcao(s.fase, FASES, 'sistema.fase') };
  if (s.urls !== undefined) {
    if (!Array.isArray(s.urls) || s.urls.length > 3) throw new OpError('sistema.urls deve ser uma lista de até 3 endereços');
    out.urls = s.urls.map((u0) => {
      const u = typeof u0 === 'string' ? u0.trim() : '';
      let ok = false;
      try {
        const url = new URL(u);
        ok = ['http:', 'https:'].includes(url.protocol) && !url.username && !url.password && u.length <= 2000;
      } catch { /* inválida */ }
      if (!ok) throw new OpError('sistema.urls aceita só endereços http:// ou https:// (sem usuário/senha, até 2000 caracteres)');
      return u;
    });
    if (new Set(out.urls).size !== out.urls.length) throw new OpError('sistema.urls tem endereços repetidos');
  }
  if (s.repo !== undefined) {
    if (typeof s.repo !== 'string' || !/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(s.repo) || s.repo.split('/').some((x) => x.startsWith('.'))) {
      throw new OpError('sistema.repo deve ser no formato dono/nome');
    }
    out.repo = s.repo;
  }
  out.noWallpaper = bool(s.noWallpaper, 'sistema.noWallpaper');
  return out;
}

// ---------- galeria de fundos ----------

export const TROCAS = ['desligada', 'diaria', 'horaria'];
export const MAX_FOTOS = 30;
// `fundo-<8 hex>.<ext>` (galeria) ou `fundo.<ext>` (arquivo legado de antes da galeria)
const RE_FOTO = /^fundo(-[0-9a-f]{8})?\.(jpg|png|webp)$/;
export const nomeDeFotoValido = (n) => typeof n === 'string' && RE_FOTO.test(n);

// Layout editável do wallpaper: x/y = âncora do bloco em % da tela; alinhar = lado do bloco que fica na âncora.
export const LAYOUT_PADRAO = Object.freeze({
  relogio: Object.freeze({ x: 50, y: 40, escala: 1, alinhar: 'centro' }),
  constancia: Object.freeze({ x: 50, y: 62, escala: 1, alinhar: 'centro' }),
  sistemas: Object.freeze({ x: 50, y: 74, escala: 1, alinhar: 'centro' }),
  projetos: Object.freeze({ x: 96.8, y: 6, escala: 1, alinhar: 'direita' }),
  prazos: Object.freeze({ x: 96.8, y: 88, escala: 1, alinhar: 'direita' }),
  midia: Object.freeze({ x: 50, y: 3, escala: 1, alinhar: 'centro' }),
});
export const ALINHAMENTOS = ['esquerda', 'centro', 'direita'];
const LAYOUT_CAMPOS = Object.freeze({ __proto__: null,
  x: (v) => Number.isFinite(v) && v >= 0 && v <= 100,
  y: (v) => typeof v === 'number' && v >= 0 && v <= 100,
  escala: (v) => typeof v === 'number' && v >= 0.5 && v <= 1.6,
  alinhar: (v) => ALINHAMENTOS.includes(v),
});

function normalizarLayout(l) {
  const src = l && typeof l === 'object' && !Array.isArray(l) ? l : {};
  const out = {};
  for (const k of BLOCOS) {
    const e = src[k] && typeof src[k] === 'object' && !Array.isArray(src[k]) ? src[k] : {};
    out[k] = { ...LAYOUT_PADRAO[k] };
    for (const [c, ok] of Object.entries(LAYOUT_CAMPOS)) if (ok(e[c])) out[k][c] = e[c];
  }
  return out;
}

function validarLayout(l) {
  if (!l || typeof l !== 'object' || Array.isArray(l)) throw new OpError('layout deve ser um objeto (ou nulo para restaurar)');
  for (const [k, e] of Object.entries(l)) {
    if (!BLOCOS.includes(k)) throw new OpError(`bloco desconhecido: ${k}`);
    if (!e || typeof e !== 'object' || Array.isArray(e)) throw new OpError(`layout.${k} deve ser um objeto`);
    for (const [c, v] of Object.entries(e)) {
      if (!Object.hasOwn(LAYOUT_CAMPOS, c)) throw new OpError(`campo desconhecido em layout.${k}: ${c}`);
      if (!LAYOUT_CAMPOS[c](v)) {
        const regra = { x: 'um número de 0 a 100', y: 'um número de 0 a 100', escala: 'um número de 0.5 a 1.6', alinhar: 'esquerda, centro ou direita' }[c];
        throw new OpError(`layout.${k}.${c} deve ser ${regra}`);
      }
    }
  }
}

/** Aparência no formato atual; aceita dados antigos (`{ foto, escurecer }`) sem perder nada. */
export function normalizarAparencia(ap) {
  const a = ap && typeof ap === 'object' && !Array.isArray(ap) ? ap : {};
  const fotos = [];
  const lista = Array.isArray(a.fotos) ? a.fotos : [];
  for (const n of lista) if (nomeDeFotoValido(n) && !fotos.includes(n)) fotos.push(n);
  if (!Array.isArray(a.fotos) && nomeDeFotoValido(a.foto)) fotos.push(a.foto);
  const esc = typeof a.escurecer === 'number' && a.escurecer >= 0 && a.escurecer <= 1 ? a.escurecer : 0.45;
  const b = a.blocos && typeof a.blocos === 'object' && !Array.isArray(a.blocos) ? a.blocos : {};
  const blocos = Object.fromEntries(BLOCOS.map((k) => [k, b[k] !== false]));
  return {
    ...a,
    fotos,
    foto: fotos.includes(a.foto) ? a.foto : null,
    escurecer: esc,
    troca: TROCAS.includes(a.troca) ? a.troca : 'desligada',
    blocos,
    layout: normalizarLayout(a.layout),
  };
}

/**
 * Foto que deve estar no fundo agora. Só usa a data/hora locais de `agora`.
 * diaria: dia do ano (1 = 1º de janeiro) % n; horaria: (dias desde 1970 * 24 + hora) % n.
 */
export function fotoAtual(aparencia, agora = new Date()) {
  const ap = normalizarAparencia(aparencia);
  const n = ap.fotos.length;
  if (n === 0) return null;
  if (ap.troca === 'diaria') {
    const doAno = Math.round((Date.UTC(agora.getFullYear(), agora.getMonth(), agora.getDate())
      - Date.UTC(agora.getFullYear(), 0, 1)) / 86400000) + 1;
    return ap.fotos[doAno % n];
  }
  if (ap.troca === 'horaria') {
    const dias = Math.round(Date.UTC(agora.getFullYear(), agora.getMonth(), agora.getDate()) / 86400000);
    return ap.fotos[(dias * 24 + agora.getHours()) % n];
  }
  return ap.foto;
}

// ---------- visões derivadas ----------

export function progressoDe(proj, hoje) {
  const p = proj.progresso || {};
  let pct = null;
  let rotulo = '';
  if (p.tipo === 'etapas') {
    const et = proj.etapas || [];
    if (et.length) {
      const feitas = et.filter((e) => e.feita).length;
      pct = Math.round((feitas / et.length) * 100);
      rotulo = `${feitas}/${et.length} etapas`;
    }
  } else if (p.tipo === 'contagem') {
    if (p.total > 0) {
      const feitos = p.feitos || 0;
      pct = Math.round((feitos / p.total) * 100);
      rotulo = `${feitos}/${p.total} ${p.unidade || ''}`.trim();
    }
  } else if (p.tipo === 'manual') {
    if (typeof p.manual === 'number') {
      pct = Math.round(p.manual);
      rotulo = `${pct}%`;
    }
  } else if (p.tipo === 'periodo') {
    if (p.inicio && p.fim) {
      const total = daysBetween(p.inicio, p.fim);
      if (total > 0) {
        const bruto = (daysBetween(p.inicio, hoje) / total) * 100;
        pct = Math.round(Math.min(100, Math.max(0, bruto)));
        rotulo = `${pct}%`;
      }
    }
  }
  if (proj.status === 'aguardando') rotulo = 'aguardando';
  return { pct, rotulo };
}

export function tarefasDoDia(d, dia) {
  const dow = weekday(dia);
  const feitasHoje = new Set((d.recorrentesFeitas || {})[dia] || []);
  const unicas = (d.tarefas || [])
    .filter((t) => t.data === dia)
    .map((t) => ({ id: t.id, texto: t.texto, projetoId: t.projetoId, feita: !!t.feita, recorrente: false }));
  const recs = (d.recorrentes || [])
    .filter((r) => (r.dias || []).includes(dow) && (!r.desde || r.desde <= dia))
    .map((r) => ({ id: r.id, texto: r.texto, projetoId: r.projetoId, feita: feitasHoje.has(r.id), recorrente: true }));
  return [...unicas, ...recs];
}

function nivelDoPrazo(dias) {
  if (dias <= 0) return 'hoje';
  if (dias <= 30) return 'perto';
  return 'normal';
}

export function visaoWallpaper(d, hoje, agora = new Date()) {
  const ativos = (d.projetos || []).filter((p) => NO_PAINEL.includes((p.status ?? 'ativo')));
  const projetos = [];
  for (const p of ativos) {
    if (p.mostrarNoWallpaper === false) continue;
    const { pct, rotulo } = progressoDe(p, hoje);
    if (p.progresso?.tipo === 'periodo' && pct === null) continue;
    projetos.push({ nome: p.nome, pct, rotulo, aguardando: p.status === 'aguardando' });
  }
  const todos = [];
  for (const p of ativos) {
    for (const e of p.etapas || []) {
      if (!e.feita && e.prazo) todos.push({ texto: e.texto, data: e.prazo });
    }
    for (const pr of p.prazos || []) if (pr.feito !== true) todos.push({ texto: pr.texto, data: pr.data });
  }
  const prazos = todos
    .map((x) => {
      const dias = daysBetween(hoje, x.data);
      return { texto: x.texto, data: x.data, dias, nivel: nivelDoPrazo(dias) };
    })
    .sort((a, b) => (a.data < b.data ? -1 : a.data > b.data ? 1 : 0))
    .slice(0, 4);
  const aparencia = { ...normalizarAparencia(d.aparencia), fotoAtual: null };
  aparencia.fotoAtual = fotoAtual(aparencia, agora);
  const sistemasTodos = (d.projetos || [])
    .filter((p) => p.sistema?.noWallpaper === true && (p.status ?? 'ativo') !== 'arquivado')
    .sort((x, y) => ordemFase(x.sistema.fase) - ordemFase(y.sistema.fase) || x.nome.localeCompare(y.nome, 'pt-BR'));
  const sistemas = sistemasTodos.slice(0, 4).map((p) => {
    const s = { projetoId: p.id, nome: p.nome, descricao: p.sistema.descricao, fase: p.sistema.fase };
    const feitos = p.progresso?.feitos || 0;
    if (p.progresso?.tipo === 'contagem' && ['dev', 'beta'].includes(p.sistema.fase) && !(feitos >= p.progresso.total)) {
      s.sprint = 'S' + String(feitos + 1).padStart(2, '0');
    }
    s.temUrl = Array.isArray(p.sistema.urls) && p.sistema.urls.length > 0;
    if (p.sistema.repo) s.repo = p.sistema.repo;
    return s;
  });
  return { projetos, prazos, sistemas, sistemasExtras: Math.max(0, sistemasTodos.length - 4), blocos: aparencia.blocos, layout: aparencia.layout, aparencia };
}

export function resumoInicio(d, hoje) {
  const dia = tarefasDoDia(d, hoje);
  const projetos = d.projetos || [];

  const diasFeitos = new Set();
  for (const t of d.tarefas || []) if (t.feita && t.data <= hoje) diasFeitos.add(t.data);
  for (const [k, ids] of Object.entries(d.recorrentesFeitas || {})) {
    if (k <= hoje && Array.isArray(ids) && ids.length) diasFeitos.add(k);
  }
  let cursor = diasFeitos.has(hoje) ? hoje : addDays(hoje, -1);
  let sequenciaDias = 0;
  while (diasFeitos.has(cursor)) {
    sequenciaDias++;
    cursor = addDays(cursor, -1);
  }

  const metas = [];
  for (const p of projetos) {
    if (!NO_PAINEL.includes((p.status ?? 'ativo'))) continue;
    for (const pr of p.prazos || []) {
      if (pr.feito === true) continue;
      metas.push({ id: pr.id, texto: pr.texto, data: pr.data, dias: daysBetween(hoje, pr.data), projetoId: p.id, projetoNome: p.nome });
    }
  }
  metas.sort((a, b) => (a.data < b.data ? -1 : a.data > b.data ? 1 : 0));

  const adiadasMuito = (d.tarefas || [])
    .filter((t) => !t.feita && (t.adiamentos || 0) >= 3)
    .map((t) => ({ id: t.id, texto: t.texto, data: t.data, adiamentos: t.adiamentos, projetoId: t.projetoId }));

  return {
    tarefasHoje: { feitas: dia.filter((t) => t.feita).length, total: dia.length },
    sequenciaDias,
    proximasMetas: metas.slice(0, 5),
    projetosAtivos: projetos.filter((p) => (p.status ?? 'ativo') === 'ativo').length,
    adiadasMuito,
  };
}

// ---------- operações ----------

function mutar(d, fn) {
  const novo = clone(d);
  const resumo = fn(novo);
  return { data: novo, resumo };
}

export const OPS = {
  adicionarTarefa(d, a = {}) {
    const t = texto(a.texto);
    const dia = data(a.data);
    const idPedido = idOpcional(a.id);
    const prioridade = a.prioridade === undefined ? 'normal' : opcao(a.prioridade, PRIORIDADES, 'prioridade');
    const feita = a.feita === undefined ? false : bool(a.feita, 'feita');
    const adiamentos = a.adiamentos === undefined ? 0 : inteiroNaoNegativo(a.adiamentos, 'adiamentos');
    return mutar(d, (n) => {
      const projetoId = checarProjetoOpcional(n, a.projetoId);
      const id = idLivre(n.tarefas, idPedido, 'tarefa');
      const item = { id, texto: t, data: dia, feita, prioridade, adiamentos };
      if (projetoId) item.projetoId = projetoId;
      (n.tarefas ||= []).push(item);
      return `nova tarefa: ${t} (${dia})`;
    });
  },

  editarTarefa(d, a = {}) {
    const novos = {};
    if (a.texto !== undefined) novos.texto = texto(a.texto);
    if (a.data !== undefined) novos.data = data(a.data);
    if (a.prioridade !== undefined) novos.prioridade = opcao(a.prioridade, PRIORIDADES, 'prioridade');
    if (a.adiamentos !== undefined) novos.adiamentos = inteiroNaoNegativo(a.adiamentos, 'adiamentos');
    const temProjeto = a.projetoId !== undefined;
    if (!Object.keys(novos).length && !temProjeto) throw new OpError('informe ao menos um campo para editar');
    return mutar(d, (n) => {
      const t = achar(n.tarefas, a.id, 'tarefa');
      if (temProjeto) {
        const pid = checarProjetoOpcional(n, a.projetoId);
        if (pid) t.projetoId = pid;
        else delete t.projetoId;
      }
      Object.assign(t, novos);
      return `editou tarefa: ${t.texto}`;
    });
  },

  adiarTarefa(d, a = {}) {
    const para = data(a.para, 'para');
    return mutar(d, (n) => {
      const t = achar(n.tarefas, a.id, 'tarefa');
      t.data = para;
      t.adiamentos = (t.adiamentos || 0) + 1;
      return `adiou: ${t.texto} → ${para} (${t.adiamentos}ª vez)`;
    });
  },

  marcarTarefa(d, a = {}) {
    const feita = bool(a.feita, 'feita');
    const hoje = hojeDe(a);
    return mutar(d, (n) => {
      const t = achar(n.tarefas, a.id, 'tarefa');
      const manter = a.hoje === undefined && t.feita === true && t.feitaEm;
      t.feita = feita;
      if (feita) t.feitaEm = manter || hoje;
      else delete t.feitaEm;
      return `${feita ? 'concluiu' : 'desmarcou'}: ${t.texto}`;
    });
  },

  removerTarefa(d, a = {}) {
    return mutar(d, (n) => {
      const t = achar(n.tarefas, a.id, 'tarefa');
      n.tarefas = n.tarefas.filter((x) => x !== t);
      return `removeu tarefa: ${t.texto}`;
    });
  },

  marcarRecorrente(d, a = {}) {
    const dia = data(a.data);
    const feita = bool(a.feita, 'feita');
    return mutar(d, (n) => {
      const r = achar(n.recorrentes, a.id, 'recorrente');
      const mapa = (n.recorrentesFeitas ||= {});
      const lista = new Set(mapa[dia] || []);
      if (feita) lista.add(r.id);
      else lista.delete(r.id);
      if (lista.size) mapa[dia] = [...lista];
      else delete mapa[dia];
      return `${feita ? 'concluiu' : 'desmarcou'}: ${r.texto}`;
    });
  },

  adicionarRecorrente(d, a = {}) {
    const t = texto(a.texto);
    if (!Array.isArray(a.dias) || !a.dias.length || !a.dias.every((x) => Number.isInteger(x) && x >= 0 && x <= 6)) {
      throw new OpError('dias deve ser uma lista de números de 0 (domingo) a 6 (sábado)');
    }
    const idPedido = idOpcional(a.id);
    const desde = a.desde === undefined ? localDate() : data(a.desde, 'desde');
    return mutar(d, (n) => {
      const projetoId = checarProjetoOpcional(n, a.projetoId);
      const id = idLivre(n.recorrentes, idPedido, 'recorrente');
      const item = { id, texto: t, dias: [...new Set(a.dias)].sort((x, y) => x - y), desde };
      if (projetoId) item.projetoId = projetoId;
      (n.recorrentes ||= []).push(item);
      return `nova recorrente: ${t}`;
    });
  },

  removerRecorrente(d, a = {}) {
    return mutar(d, (n) => {
      const r = achar(n.recorrentes, a.id, 'recorrente');
      n.recorrentes = n.recorrentes.filter((x) => x !== r);
      for (const dia of Object.keys(n.recorrentesFeitas || {})) {
        n.recorrentesFeitas[dia] = n.recorrentesFeitas[dia].filter((id) => id !== r.id);
        if (!n.recorrentesFeitas[dia].length) delete n.recorrentesFeitas[dia];
      }
      return `removeu recorrente: ${r.texto}`;
    });
  },

  adicionarProjeto(d, a = {}) {
    const nome = texto(a.nome, 'nome');
    const progresso = progressoValido(a.progresso);
    const status = a.status === undefined ? 'ativo' : opcao(a.status, STATUS, 'status');
    const cor = a.cor === undefined ? 'verde' : opcao(a.cor, CORES, 'cor');
    if (a.nota !== undefined && typeof a.nota !== 'string') throw new OpError('nota deve ser texto');
    return mutar(d, (n) => {
      const lista = (n.projetos ||= []);
      const base = slug(nome);
      let id = base;
      for (let i = 2; lista.some((p) => p.id === id); i++) id = `${base}-${i}`;
      lista.push({
        id,
        nome,
        nota: a.nota ?? '',
        status,
        cor,
        mostrarNoWallpaper: a.mostrarNoWallpaper === undefined ? true : !!a.mostrarNoWallpaper,
        progresso,
        etapas: [],
        prazos: [],
      });
      return `novo projeto: ${nome}`;
    });
  },

  editarProjeto(d, a = {}) {
    const campos = a.campos;
    const permitidos = ['nome', 'nota', 'status', 'cor', 'mostrarNoWallpaper', 'progresso', 'sistema'];
    if (!campos || typeof campos !== 'object' || !Object.keys(campos).length) {
      throw new OpError('campos é obrigatório');
    }
    for (const k of Object.keys(campos)) {
      if (!permitidos.includes(k)) throw new OpError(`campo não editável: ${k}`);
    }
    const novos = {};
    if ('nome' in campos) novos.nome = texto(campos.nome, 'nome');
    if ('nota' in campos) {
      if (typeof campos.nota !== 'string') throw new OpError('nota deve ser texto');
      novos.nota = campos.nota;
    }
    if ('status' in campos) {
      if (!STATUS.includes(campos.status)) throw new OpError(`status deve ser um de: ${STATUS.join(', ')}`);
      novos.status = campos.status;
    }
    if ('cor' in campos) novos.cor = opcao(campos.cor, CORES, 'cor');
    if ('mostrarNoWallpaper' in campos) novos.mostrarNoWallpaper = bool(campos.mostrarNoWallpaper, 'mostrarNoWallpaper');
    if ('progresso' in campos) novos.progresso = progressoValido(campos.progresso);
    const sistema = 'sistema' in campos ? (campos.sistema === null ? null : sistemaValido(campos.sistema)) : undefined;
    return mutar(d, (n) => {
      const p = projeto(n, a.id);
      Object.assign(p, novos);
      if (sistema === null) delete p.sistema;
      else if (sistema) p.sistema = sistema;
      return `editou projeto: ${p.nome}`;
    });
  },

  fecheiPorHoje(d, a = {}) {
    const resumoTxt = texto(a.resumo, 'resumo');
    const temProg = a.progresso !== undefined && a.progresso !== null;
    const temNota = a.nota !== undefined;
    if (temNota && typeof a.nota !== 'string') throw new OpError('nota deve ser texto');
    return mutar(d, (n) => {
      const p = projeto(n, a.projetoId);
      if (temProg) {
        const tipo = p.progresso?.tipo;
        if (!tipo) throw new OpError('o projeto não tem tipo de progresso definido');
        if (tipo === 'contagem') {
          if (!Number.isFinite(a.progresso) || a.progresso < 0) throw new OpError('progresso deve ser um número maior ou igual a 0');
          p.progresso.feitos = a.progresso;
        } else if (tipo === 'manual') {
          p.progresso.manual = pctInt(a.progresso, 'progresso');
        } else {
          throw new OpError(`projeto de tipo "${tipo}" não aceita progresso no fechei`);
        }
      }
      if (temNota) p.nota = a.nota;
      return `fechei: ${p.nome}: ${resumoTxt}`;
    });
  },

  adicionarEtapa(d, a = {}) {
    const t = texto(a.texto);
    const prazo = dataOpcional(a.prazo, 'prazo');
    const idPedido = idOpcional(a.id);
    const feita = a.feita === undefined ? false : bool(a.feita, 'feita');
    return mutar(d, (n) => {
      const p = projeto(n, a.projetoId);
      const e = { id: idLivre(p.etapas, idPedido, 'etapa'), texto: t, feita };
      if (prazo) e.prazo = prazo;
      (p.etapas ||= []).push(e);
      return `nova etapa: ${t} (${p.nome})`;
    });
  },

  marcarEtapa(d, a = {}) {
    const feita = bool(a.feita, 'feita');
    const hoje = hojeDe(a);
    return mutar(d, (n) => {
      const p = projeto(n, a.projetoId);
      const e = achar(p.etapas, a.etapaId, 'etapa');
      const manter = a.hoje === undefined && e.feita === true && e.feitaEm;
      e.feita = feita;
      if (feita) e.feitaEm = manter || hoje;
      else delete e.feitaEm;
      return `${feita ? 'concluiu' : 'desmarcou'} etapa: ${e.texto} (${p.nome})`;
    });
  },

  editarEtapa(d, a = {}) {
    const t = a.texto === undefined ? undefined : texto(a.texto);
    const temPrazo = a.prazo !== undefined;
    const prazo = dataOpcional(a.prazo, 'prazo');
    if (t === undefined && !temPrazo) throw new OpError('informe texto e/ou prazo');
    return mutar(d, (n) => {
      const p = projeto(n, a.projetoId);
      const e = achar(p.etapas, a.etapaId, 'etapa');
      if (t !== undefined) e.texto = t;
      if (temPrazo) {
        if (prazo) e.prazo = prazo;
        else delete e.prazo;
      }
      return `editou etapa: ${e.texto} (${p.nome})`;
    });
  },

  removerEtapa(d, a = {}) {
    return mutar(d, (n) => {
      const p = projeto(n, a.projetoId);
      const e = achar(p.etapas, a.etapaId, 'etapa');
      p.etapas = p.etapas.filter((x) => x !== e);
      return `removeu etapa: ${e.texto} (${p.nome})`;
    });
  },

  adicionarPrazo(d, a = {}) {
    const t = texto(a.texto);
    const dia = data(a.data);
    const idPedido = idOpcional(a.id);
    const feito = a.feito === undefined ? false : bool(a.feito, 'feito');
    return mutar(d, (n) => {
      const p = projeto(n, a.projetoId);
      (p.prazos ||= []).push({ id: idLivre(p.prazos, idPedido, 'prazo'), texto: t, data: dia, feito });
      return `novo prazo: ${t} (${dia}) (${p.nome})`;
    });
  },

  marcarPrazo(d, a = {}) {
    const feito = bool(a.feito, 'feito');
    const hoje = hojeDe(a);
    return mutar(d, (n) => {
      const p = projeto(n, a.projetoId);
      const pr = achar(p.prazos, a.prazoId, 'prazo');
      const manter = a.hoje === undefined && pr.feito === true && pr.feitoEm;
      pr.feito = feito;
      if (feito) pr.feitoEm = manter || hoje;
      else delete pr.feitoEm;
      return `${feito ? 'concluiu' : 'desmarcou'} meta: ${pr.texto} (${p.nome})`;
    });
  },

  editarPrazo(d, a = {}) {
    const t = a.texto === undefined ? undefined : texto(a.texto);
    const dia = a.data === undefined ? undefined : data(a.data);
    if (t === undefined && dia === undefined) throw new OpError('informe texto e/ou data');
    return mutar(d, (n) => {
      const p = projeto(n, a.projetoId);
      const pr = achar(p.prazos, a.prazoId, 'prazo');
      if (t !== undefined) pr.texto = t;
      if (dia !== undefined) pr.data = dia;
      return `editou meta: ${pr.texto} (${p.nome})`;
    });
  },

  removerPrazo(d, a = {}) {
    return mutar(d, (n) => {
      const p = projeto(n, a.projetoId);
      const pr = achar(p.prazos, a.prazoId, 'prazo');
      p.prazos = p.prazos.filter((x) => x !== pr);
      return `removeu prazo: ${pr.texto} (${p.nome})`;
    });
  },

  definirAparencia(d, a = {}) {
    if (a.foto === undefined && a.escurecer === undefined && a.troca === undefined && a.blocos === undefined && a.layout === undefined) {
      throw new OpError('informe foto, escurecer, troca, blocos e/ou layout');
    }
    if (a.blocos !== undefined) {
      if (!a.blocos || typeof a.blocos !== 'object' || Array.isArray(a.blocos)) throw new OpError('blocos deve ser um objeto');
      for (const [k, v] of Object.entries(a.blocos)) {
        if (!BLOCOS.includes(k)) throw new OpError(`bloco desconhecido: ${k}`);
        bool(v, `blocos.${k}`);
      }
    }
    if (a.layout !== undefined && a.layout !== null) validarLayout(a.layout);
    if (a.foto !== undefined && a.foto !== null && typeof a.foto !== 'string') throw new OpError('foto deve ser texto ou nulo');
    if (a.escurecer !== undefined && (typeof a.escurecer !== 'number' || !(a.escurecer >= 0 && a.escurecer <= 1))) {
      throw new OpError('escurecer deve ser um número de 0 a 1');
    }
    if (a.troca !== undefined) opcao(a.troca, TROCAS, 'troca');
    return mutar(d, (n) => {
      const ap = (n.aparencia = normalizarAparencia(n.aparencia));
      if (a.foto !== undefined) {
        if (a.foto !== null && !ap.fotos.includes(a.foto)) throw new OpError(`foto não está na galeria: ${a.foto}`);
        ap.foto = a.foto;
      }
      if (a.escurecer !== undefined) ap.escurecer = a.escurecer;
      if (a.troca !== undefined) ap.troca = a.troca;
      if (a.blocos !== undefined) ap.blocos = { ...ap.blocos, ...a.blocos };
      if (a.layout === null) ap.layout = normalizarLayout(null);
      else if (a.layout !== undefined) {
        for (const [k, e] of Object.entries(a.layout)) ap.layout[k] = { ...ap.layout[k], ...e };
      }
      return 'ajustou aparência do wallpaper';
    });
  },

  adicionarFoto(d, a = {}) {
    if (!nomeDeFotoValido(a.nome)) throw new OpError('nome de foto inválido');
    return mutar(d, (n) => {
      const ap = (n.aparencia = normalizarAparencia(n.aparencia));
      if (ap.fotos.includes(a.nome)) throw new OpError(`foto já está na galeria: ${a.nome}`);
      if (ap.fotos.length >= MAX_FOTOS) throw new OpError(`a galeria já tem o máximo de ${MAX_FOTOS} fotos`);
      ap.fotos.push(a.nome);
      ap.foto = a.nome;
      return `adicionou foto de fundo: ${a.nome}`;
    });
  },

  removerFoto(d, a = {}) {
    return mutar(d, (n) => {
      const ap = (n.aparencia = normalizarAparencia(n.aparencia));
      const i = ap.fotos.indexOf(a.nome);
      if (i < 0) throw new OpError(`foto não encontrada: ${a.nome}`);
      ap.fotos.splice(i, 1);
      if (ap.foto === a.nome) ap.foto = ap.fotos[i] ?? ap.fotos[i - 1] ?? null;
      return `removeu foto de fundo: ${a.nome}`;
    });
  },
};
