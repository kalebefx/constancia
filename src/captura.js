// Interpretador da captura rápida: uma linha em português -> { op, args } para OPS.
// Módulo puro: sem I/O, nunca lança; entrada estranha vira { ok: false, motivo }.
import { addDays, weekday } from './dates.js';

const RE_HOJE = /^\d{4}-\d{2}-\d{2}$/;
const PREFIXOS = { prazo: 'prazo', etapa: 'etapa', ideia: 'ideia', rotina: 'rotina', nota: 'nota' };
const RE_PREFIXO = /^\s*(prazo|etapa|ideia|ideía|rotina|nota)\s*:\s*/i;

const NOMES_DIA = ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sab'];
const DIA_POR_TOKEN = {
  dom: 0, domingo: 0, seg: 1, segunda: 1, ter: 2, terca: 2, qua: 3, quarta: 3,
  qui: 4, quinta: 4, sex: 5, sexta: 5, sab: 6, sabado: 6,
};

const sem = (s) => String(s).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
const pad = (n) => String(n).padStart(2, '0');
const dm = (iso) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}`;
const semPontuacao = (s) => sem(s).replace(/^[(]+/, '').replace(/[,.;:!?)]+$/, '');
const CONECTORES = new Set(['na', 'no', 'dia', 'ate', 'proxima', 'proximo', 'essa', 'esta']);

function tokenDia(t) {
  const k = semPontuacao(t).replace(/-feira$/, '');
  return Object.hasOwn(DIA_POR_TOKEN, k) ? DIA_POR_TOKEN[k] : undefined;
}

function proximoDia(hoje, alvo) {
  let n = (alvo - weekday(hoje) + 7) % 7;
  if (n === 0) n = 7;
  return addDays(hoje, n);
}

function dataValida(a, m, d) {
  if (m < 1 || m > 12 || d < 1 || d > 31 || a < 1) return null;
  const iso = `${String(a).padStart(4, '0')}-${pad(m)}-${pad(d)}`;
  return addDays(iso, 0) === iso ? iso : null;
}

// Tenta ler uma data a partir de tokens[i]. Retorna { data | invalida, usados } ou null.
function lerData(tokens, i, hoje, ambiguaOk) {
  const t = semPontuacao(tokens[i]);
  const t1 = tokens[i + 1] !== undefined ? semPontuacao(tokens[i + 1]) : '';
  const t2 = tokens[i + 2] !== undefined ? semPontuacao(tokens[i + 2]) : '';
  if (t === 'depois' && t1 === 'de' && t2 === 'amanha') return { data: addDays(hoje, 2), usados: 3 };
  if (t === 'hoje') return { data: hoje, usados: 1 };
  if (t === 'amanha') return { data: addDays(hoje, 1), usados: 1 };
  if (t === 'em' && /^\d+$/.test(t1) && (t2 === 'dias' || t2 === 'dia')) {
    const n = Number(t1);
    return n > 3650 ? { invalida: true, usados: 3 } : { data: addDays(hoje, n), usados: 3 };
  }
  const dia = tokenDia(tokens[i]);
  if (dia !== undefined) return !ambiguaOk ? null : { data: proximoDia(hoje, dia), usados: 1 };
  const m = /^(\d{1,2})\/(\d{1,2})(?:\/(\d{4}))?$/.exec(t);
  if (m && (m[3] || ambiguaOk)) {
    const d = Number(m[1]);
    const mes = Number(m[2]);
    if (m[3]) {
      const iso = dataValida(Number(m[3]), mes, d);
      return iso ? { data: iso, usados: 1 } : { invalida: true, usados: 1 };
    }
    // Sem ano: próxima ocorrência (hoje conta). Procura alguns anos para cobrir 29/02.
    const ano = Number(hoje.slice(0, 4));
    for (let a = ano; a <= ano + 8; a++) {
      const iso = dataValida(a, mes, d);
      if (iso && iso >= hoje) return { data: iso, usados: 1 };
    }
    return { invalida: true, usados: 1 };
  }
  return null;
}

function acharProjeto(termo, projetos) {
  const t = sem(termo);
  const exato = projetos.filter((p) => sem(p.id ?? '') === t);
  if (exato.length === 1) return { projeto: exato[0] };
  const achados = projetos.filter((p) => {
    if (sem(p.id ?? '') === t) return true;
    return sem(p.nome ?? '').split(/[^a-z0-9]+/).some((w) => w && w.startsWith(t));
  });
  if (achados.length === 1) return { projeto: achados[0] };
  if (achados.length === 0) return { erro: `projeto não encontrado: #${termo}` };
  return { erro: `projeto ambíguo: #${termo} pode ser ${achados.map((p) => p.nome ?? p.id).join(', ')}` };
}

const falha = (tipo, motivo, chips = []) => ({ ok: false, motivo, tipo, chips });

export function interpretarCaptura(textoBruto, ctx = {}) {
  try {
    return interpretar(textoBruto, ctx || {});
  } catch {
    return falha('tarefa', 'não consegui interpretar esta linha');
  }
}

function interpretar(textoBruto, ctx) {
  const projetos = Array.isArray(ctx.projetos) ? ctx.projetos : [];
  const hoje = ctx.hoje;
  if (typeof hoje !== 'string' || !RE_HOJE.test(hoje) || addDays(hoje, 0) !== hoje) {
    return falha('tarefa', 'data de hoje inválida');
  }
  let resto = typeof textoBruto === 'string' ? textoBruto.trim() : '';
  if (!resto) return falha('tarefa', 'digite algo para registrar');

  let tipo = 'tarefa';
  const pre = RE_PREFIXO.exec(resto);
  if (pre) {
    tipo = PREFIXOS[sem(pre[1])];
    resto = resto.slice(pre[0].length);
    if (RE_PREFIXO.test(resto)) return falha(tipo, 'use só um prefixo por linha');
  }

  const tokens = resto.split(/\s+/).filter(Boolean);
  const lerDatas = ['tarefa', 'prazo', 'etapa'].includes(tipo);
  const lerPrioridade = tipo === 'tarefa';
  let ultimo = -1;
  tokens.forEach((t, k) => { if (!t.replace(/^[(]+/, '').startsWith('#') && t !== '!') ultimo = k; });
  let termoProjeto = null;
  let alta = false;
  let data = null;
  let dataInvalida = false;
  let muitasDatas = false;
  let dias = null;
  const palavras = [];

  for (let i = 0; i < tokens.length; i++) {
    const tk = tokens[i];
    const th = tk.replace(/^[(]+/, '');
    if (th.startsWith('#')) {
      if (tipo === 'ideia') return falha(tipo, 'ideia não usa #projeto');
      if (th.length === 1) return falha(tipo, 'falta o nome do projeto depois de #');
      if (termoProjeto !== null) return falha(tipo, 'use só um #projeto por linha');
      termoProjeto = th.slice(1).replace(/[,.;:!?)]+$/, '');
      if (!termoProjeto) return falha(tipo, 'falta o nome do projeto depois de #');
      continue;
    }
    if (tk === '!' && lerPrioridade) {
      alta = true;
      continue;
    }
    if (lerDatas) {
      const apos = i > 0 && CONECTORES.has(semPontuacao(tokens[i - 1])) && palavras.length && palavras[palavras.length - 1] === tokens[i - 1];
      const r = lerData(tokens, i, hoje, i === ultimo || apos);
      if (r) {
        if (data || dataInvalida) muitasDatas = true;
        if (r.usados === 1 && apos) palavras.pop();
        if (r.invalida) dataInvalida = true;
        else data = r.data;
        i += r.usados - 1;
        continue;
      }
    }
    if (tipo === 'rotina') {
      const n = semPontuacao(tk);
      const n1 = tokens[i + 1] !== undefined ? semPontuacao(tokens[i + 1]) : '';
      if (n === 'todo' && n1 === 'dia') {
        dias = [0, 1, 2, 3, 4, 5, 6];
        i += 1;
        continue;
      }
      if (n === 'todos' && n1 === 'os' && semPontuacao(tokens[i + 2] ?? '') === 'dias') {
        dias = [0, 1, 2, 3, 4, 5, 6];
        i += 2;
        continue;
      }
      if (n === 'dias' && n1 === 'uteis') {
        dias = [1, 2, 3, 4, 5];
        i += 1;
        continue;
      }
      const d = tokenDia(tk);
      if (d !== undefined) {
        dias = [...new Set([...(dias || []), d])].sort((a, b) => a - b);
        continue;
      }
      // "seg e qua": o "e" entre dois dias some
      if (n === 'e' && dias && tokenDia(tokens[i + 1] ?? '') !== undefined) continue;
    }
    palavras.push(tk);
  }

  const texto = palavras.join(' ').trim();
  const chips = [{ rotulo: 'Tipo', valor: tipo }];
  const falta = (...itens) => falha(tipo, `falta ${itens.join(' e ')}`, chips);

  if (muitasDatas) return falha(tipo, 'mais de uma data na linha', chips);
  if (dataInvalida) return falha(tipo, 'data inválida', chips);

  let projeto = null;
  if (termoProjeto !== null) {
    const r = acharProjeto(termoProjeto, projetos);
    if (r.erro) return falha(tipo, r.erro, chips);
    projeto = r.projeto;
  }

  const rotuloData = (iso) => `${NOMES_DIA[weekday(iso)]} ${dm(iso)}`;
  const chipTexto = (rot) => chips.push({ rotulo: rot, valor: texto });
  const chipProjeto = () => { if (projeto) chips.push({ rotulo: 'Projeto', valor: projeto.nome ?? projeto.id }); };

  if (tipo === 'tarefa') {
    if (!texto) return falta('o texto');
    chipTexto('Texto');
    chips.push({ rotulo: 'Data', valor: rotuloData(data ?? hoje) });
    chipProjeto();
    if (alta) chips.push({ rotulo: 'Prioridade', valor: 'alta' });
    const args = { texto, data: data ?? hoje };
    if (projeto) args.projetoId = projeto.id;
    if (alta) args.prioridade = 'alta';
    return { ok: true, tipo, op: 'adicionarTarefa', args, chips };
  }

  if (tipo === 'prazo') {
    if (texto) chipTexto('Texto');
    if (data) chips.push({ rotulo: 'Data', valor: rotuloData(data) });
    chipProjeto();
    const faltas = [];
    if (!texto) faltas.push('o texto');
    if (!data) faltas.push('a data');
    if (!projeto) faltas.push('o projeto');
    if (faltas.length) return falta(...faltas);
    return { ok: true, tipo, op: 'adicionarPrazo', args: { projetoId: projeto.id, texto, data }, chips };
  }

  if (tipo === 'etapa') {
    if (texto) chipTexto('Texto');
    if (data) chips.push({ rotulo: 'Prazo', valor: rotuloData(data) });
    chipProjeto();
    const faltas = [];
    if (!texto) faltas.push('o texto');
    if (!projeto) faltas.push('o projeto');
    if (faltas.length) return falta(...faltas);
    const args = { projetoId: projeto.id, texto };
    if (data) args.prazo = data;
    return { ok: true, tipo, op: 'adicionarEtapa', args, chips };
  }

  if (tipo === 'ideia') {
    if (!texto) return falta('o nome da ideia');
    chipTexto('Nome');
    return {
      ok: true, tipo, op: 'adicionarProjeto',
      args: { nome: texto, status: 'ideia', progresso: { tipo: 'manual', manual: 0 } }, chips,
    };
  }

  if (tipo === 'rotina') {
    if (texto) chipTexto('Texto');
    if (dias) {
      chips.push({ rotulo: 'Dias', valor: dias.length === 7 ? 'todo dia' : dias.map((d) => NOMES_DIA[d]).join(' ') });
    }
    chipProjeto();
    const faltas = [];
    if (!texto) faltas.push('o texto');
    if (!dias) faltas.push('os dias (todo dia, dias úteis ou seg qua sex)');
    if (faltas.length) return falta(...faltas);
    const args = { texto, dias, desde: hoje };
    if (projeto) args.projetoId = projeto.id;
    return { ok: true, tipo, op: 'adicionarRecorrente', args, chips };
  }

  // nota
  chipProjeto();
  if (texto) chipTexto('Nota');
  const faltas = [];
  if (!projeto) faltas.push('o projeto');
  if (!texto) faltas.push('o texto da nota');
  if (faltas.length) return falta(...faltas);
  return { ok: true, tipo, op: 'editarProjeto', args: { id: projeto.id, campos: { nota: texto } }, chips };
}
