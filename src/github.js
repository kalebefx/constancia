// Contribuições do GitHub: busca o HTML público, interpreta, guarda em cache no disco.
// Falhas (offline, não-200, formato mudou) mantêm o cache e nunca propagam erro.
// Usuário vazio = bloco desligado: nada é buscado.

import fs from 'node:fs';
import { localDate, addDays } from './dates.js';
import { renomearComRetentativa } from './arquivos.js';

const TRES_HORAS = 3 * 60 * 60 * 1000;
const DEZ_MINUTOS = 10 * 60 * 1000;
const TIMEOUT_MS = 20_000;

function atributo(tag, nome) {
  const m = tag.match(new RegExp(`\\s${nome}="([^"]*)"`));
  return m ? m[1] : null;
}

export function parseContributions(html, hoje = localDate()) {
  // Quantidades vêm das <tool-tip for="id-da-célula">N contributions on …</tool-tip>.
  const qtdPorId = new Map();
  for (const m of html.matchAll(/<tool-tip\b([^>]*)>([^<]*)<\/tool-tip>/g)) {
    const alvo = atributo(m[1], 'for');
    if (!alvo) continue;
    // "N contributions on …" (com separador de milhar opcional: 1,234 / 1.234); null = texto não reconhecido.
    const n = m[2].match(/^\s*(\d[\d.,]*)\s+contributions?\b/i);
    qtdPorId.set(alvo, n ? Number(n[1].replace(/[.,]/g, '')) : null);
  }

  const dias = [];
  for (const m of html.matchAll(/<td\b([^>]*)>/g)) {
    const data = atributo(m[1], 'data-date');
    if (!data || !/^\d{4}-\d{2}-\d{2}$/.test(data)) continue;
    const nivel = Number(atributo(m[1], 'data-level') ?? 0);
    const id = atributo(m[1], 'id');
    const qtd = qtdPorId.get(id) ?? null;
    // Célula colorida precisa de contagem positiva; senão o formato do tooltip mudou.
    if (nivel > 0 && !(qtd > 0)) throw new Error('tooltips de contribuições não reconhecidos');
    dias.push({ data, nivel: Number.isFinite(nivel) ? nivel : 0, qtd: qtd ?? 0 });
  }
  if (dias.length === 0) throw new Error('formato de contribuições não reconhecido');
  if (qtdPorId.size === 0) throw new Error('tooltips de contribuições não reconhecidos');

  dias.sort((a, b) => (a.data < b.data ? -1 : a.data > b.data ? 1 : 0));
  const total = dias.reduce((s, d) => s + d.qtd, 0);

  const qtdDe = new Map(dias.map((d) => [d.data, d.qtd]));
  let dia = (qtdDe.get(hoje) ?? 0) > 0 ? hoje : addDays(hoje, -1);
  let sequencia = 0;
  while ((qtdDe.get(dia) ?? 0) > 0) {
    sequencia++;
    dia = addDays(dia, -1);
  }
  return { dias, total, sequencia };
}

export function createGithub({ user, cacheFile, intervaloMs = TRES_HORAS, retentativaMs = DEZ_MINUTOS, fetchFn = fetch, log = console.warn }) {
  const ligado = typeof user === 'string' && user.trim() !== '';
  let dados = null;
  let timer = null;
  let timerRetentativa = null;
  let emVoo = null;
  let falhando = false;
  let cacheFalhando = false;
  const ouvintesQuebrados = new WeakSet();
  const ouvintes = [];

  function carregarCache() {
    try {
      const c = JSON.parse(fs.readFileSync(cacheFile, 'utf8'));
      if (c && Array.isArray(c.dias)) dados = c;
    } catch { /* sem cache */ }
  }

  function gravarCache() {
    try {
      const tmp = `${cacheFile}.tmp`;
      fs.writeFileSync(tmp, JSON.stringify(dados));
      renomearComRetentativa(tmp, cacheFile);
      cacheFalhando = false;
    } catch (e) {
      if (!cacheFalhando) log(`github: não foi possível gravar o cache (${e.message})`);
      cacheFalhando = true;
    }
  }

  async function buscar() {
    try {
      const r = await fetchFn(`https://github.com/users/${encodeURIComponent(user.trim())}/contributions`, { signal: AbortSignal.timeout(TIMEOUT_MS) });
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      const novo = parseContributions(await r.text());
      dados = novo;
      falhando = false;
      gravarCache();
    } catch (e) {
      if (!falhando) log(`github: falha ao atualizar contribuições (${e.message}); mantendo cache`);
      falhando = true;
      agendarRetentativa();
      return;
    }
    for (const cb of ouvintes) {
      try {
        cb(dados);
      } catch (e) {
        // Ouvinte não derruba a atualização; loga uma vez por ouvinte.
        if (!ouvintesQuebrados.has(cb)) log(`github: ouvinte de atualização falhou (${e.message})`);
        ouvintesQuebrados.add(cb);
      }
    }
  }

  // Depois de uma falha (ex.: sem internet no boot), tenta de novo antes do próximo ciclo normal.
  function agendarRetentativa() {
    if (!timer || timerRetentativa) return; // só com o ciclo ligado (iniciar) e uma por vez
    timerRetentativa = setTimeout(() => { timerRetentativa = null; atualizar(); }, retentativaMs);
    timerRetentativa.unref?.();
  }

  function atualizar() {
    if (!ligado) return Promise.resolve();
    emVoo ??= buscar().finally(() => { emVoo = null; });
    return emVoo;
  }

  return {
    get: () => dados,
    atualizar,
    onAtualizado(cb) { ouvintes.push(cb); },
    iniciar() {
      if (!ligado) return;
      carregarCache();
      if (!timer) {
        timer = setInterval(atualizar, intervaloMs);
        timer.unref?.();
      }
      atualizar();
    },
    parar() {
      if (timer) clearInterval(timer);
      timer = null;
      clearTimeout(timerRetentativa);
      timerRetentativa = null;
    },
  };
}
