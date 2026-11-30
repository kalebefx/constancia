import { randomUUID } from 'node:crypto';
import { localDate, daysBetween, weekday } from './dates.js';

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
  if (typeof v !== 'string' || !RE_DATA.test(v) || Number.isNaN(Date.parse(v))) {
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
const STATUS = ['ativo', 'aguardando', 'arquivado'];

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

export function visaoWallpaper(d, hoje) {
  const ativos = (d.projetos || []).filter((p) => p.status !== 'arquivado');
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
    for (const pr of p.prazos || []) todos.push({ texto: pr.texto, data: pr.data });
  }
  const prazos = todos
    .map((x) => {
      const dias = daysBetween(hoje, x.data);
      return { texto: x.texto, data: x.data, dias, nivel: nivelDoPrazo(dias) };
    })
    .sort((a, b) => (a.data < b.data ? -1 : a.data > b.data ? 1 : 0))
    .slice(0, 4);
  return { projetos, prazos, aparencia: d.aparencia };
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
    return mutar(d, (n) => {
      const projetoId = checarProjetoOpcional(n, a.projetoId);
      const item = { id: novoId(), texto: t, data: dia, feita: false };
      if (projetoId) item.projetoId = projetoId;
      (n.tarefas ||= []).push(item);
      return `nova tarefa: ${t} (${dia})`;
    });
  },

  marcarTarefa(d, a = {}) {
    const feita = bool(a.feita, 'feita');
    return mutar(d, (n) => {
      const t = achar(n.tarefas, a.id, 'tarefa');
      t.feita = feita;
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
    return mutar(d, (n) => {
      const projetoId = checarProjetoOpcional(n, a.projetoId);
      const item = { id: novoId(), texto: t, dias: [...new Set(a.dias)].sort(), desde: localDate() };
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
    return mutar(d, (n) => {
      const lista = (n.projetos ||= []);
      const base = slug(nome);
      let id = base;
      for (let i = 2; lista.some((p) => p.id === id); i++) id = `${base}-${i}`;
      lista.push({
        id,
        nome,
        nota: '',
        status: 'ativo',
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
    const permitidos = ['nome', 'nota', 'status', 'mostrarNoWallpaper', 'progresso'];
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
    if ('mostrarNoWallpaper' in campos) novos.mostrarNoWallpaper = bool(campos.mostrarNoWallpaper, 'mostrarNoWallpaper');
    if ('progresso' in campos) novos.progresso = progressoValido(campos.progresso);
    return mutar(d, (n) => {
      const p = projeto(n, a.id);
      Object.assign(p, novos);
      return `editou projeto: ${p.nome}`;
    });
  },

  adicionarEtapa(d, a = {}) {
    const t = texto(a.texto);
    const prazo = dataOpcional(a.prazo, 'prazo');
    return mutar(d, (n) => {
      const p = projeto(n, a.projetoId);
      const e = { id: novoId(), texto: t, feita: false };
      if (prazo) e.prazo = prazo;
      (p.etapas ||= []).push(e);
      return `nova etapa: ${t} (${p.nome})`;
    });
  },

  marcarEtapa(d, a = {}) {
    const feita = bool(a.feita, 'feita');
    return mutar(d, (n) => {
      const p = projeto(n, a.projetoId);
      const e = achar(p.etapas, a.etapaId, 'etapa');
      e.feita = feita;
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
    return mutar(d, (n) => {
      const p = projeto(n, a.projetoId);
      (p.prazos ||= []).push({ id: novoId(), texto: t, data: dia });
      return `novo prazo: ${t} (${dia}) (${p.nome})`;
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
    if (a.foto === undefined && a.escurecer === undefined) throw new OpError('informe foto e/ou escurecer');
    if (a.foto !== undefined && a.foto !== null && typeof a.foto !== 'string') throw new OpError('foto deve ser texto ou nulo');
    if (a.escurecer !== undefined && (typeof a.escurecer !== 'number' || !(a.escurecer >= 0 && a.escurecer <= 1))) {
      throw new OpError('escurecer deve ser um número de 0 a 1');
    }
    return mutar(d, (n) => {
      const ap = (n.aparencia ||= { foto: null, escurecer: 0.45 });
      if (a.foto !== undefined) ap.foto = a.foto;
      if (a.escurecer !== undefined) ap.escurecer = a.escurecer;
      return 'ajustou aparência do wallpaper';
    });
  },
};
