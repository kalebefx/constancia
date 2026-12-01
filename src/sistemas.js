// Status ao vivo dos sistemas: pinga as urls de cada projeto e lê o último commit no GitHub.
// Falhas (DNS, timeout, 5xx, limite do GitHub) nunca propagam erro nem travam requisições;
// "fora" só depois de 2 rodadas seguidas com falha. Resultados ficam em cache atômico no disco.

import fs from 'node:fs';
import { renomearComRetentativa } from './arquivos.js';

const CINCO_MIN = 5 * 60 * 1000;
const MEIA_HORA = 30 * 60 * 1000;
const OITO_S = 8000;
const REPO_VALIDO = /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/;

function ehLocal(url) {
  try {
    const h = new URL(url).hostname;
    return h === 'localhost' || h === '127.0.0.1' || h === '[::1]';
  } catch { return false; }
}

export function createSistemas({
  cacheFile,
  fetchFn = fetch,
  log = console.warn,
  intervaloUrlMs = CINCO_MIN,
  intervaloRepoMs = MEIA_HORA,
  timeoutMs = OITO_S,
  agora = () => Date.now(),
} = {}) {
  let lista = [];
  const estados = new Map(); // projetoId -> resultado público
  const falhas = new Map(); // projetoId -> rodadas seguidas com falha
  const adiarRepoAte = new Map(); // projetoId -> instante mínimo da próxima consulta (após 403/429)
  const ouvintesQuebrados = new WeakSet();
  const ouvintes = [];
  let timerUrl = null;
  let timerRepo = null;
  let emVoo = null;
  let cacheFalhando = false;

  const iso = () => new Date(agora()).toISOString();

  function carregarCache() {
    try {
      const c = JSON.parse(fs.readFileSync(cacheFile, 'utf8'));
      if (!c || typeof c !== 'object' || Array.isArray(c)) return;
      for (const [id, v] of Object.entries(c)) {
        if (v && typeof v === 'object' && !estados.has(id)) estados.set(id, v);
      }
    } catch { /* sem cache */ }
  }

  function gravarCache() {
    if (!cacheFile) return;
    try {
      const tmp = `${cacheFile}.tmp`;
      fs.writeFileSync(tmp, JSON.stringify(Object.fromEntries(estados)));
      renomearComRetentativa(tmp, cacheFile);
      cacheFalhando = false;
    } catch (e) {
      if (!cacheFalhando) log(`sistemas: não foi possível gravar o cache (${e.message})`);
      cacheFalhando = true;
    }
  }

  // Um GET com prazo próprio: vale mesmo se o fetch ignorar o AbortSignal.
  async function pingar(url) {
    const inicio = agora();
    let timer;
    const prazo = new Promise((_, rej) => {
      timer = setTimeout(() => rej(new Error('tempo esgotado')), timeoutMs);
      timer.unref?.();
    });
    try {
      const r = await Promise.race([fetchFn(url, { method: 'GET', signal: AbortSignal.timeout(timeoutMs) }), prazo]);
      try { await r.body?.cancel?.(); } catch { /* ignora */ }
      // 4xx = o servidor respondeu (ex.: API sem rota raiz); 5xx = com problema.
      if (!(r.status < 500)) return { url, ok: false };
      return { url, ok: true, ms: Math.max(0, agora() - inicio) };
    } catch {
      return { url, ok: false };
    } finally {
      clearTimeout(timer);
    }
  }

  async function checarUrls(item) {
    const urls = (Array.isArray(item.urls) ? item.urls : []).filter((u) => typeof u === 'string' && u !== '');
    if (urls.length === 0) return;
    const rs = await Promise.all(urls.map(pingar));
    const id = item.projetoId;
    const atual = estados.get(id) ?? { estado: 'verificando' };
    const falhou = rs.find((r) => !r.ok);
    if (!falhou) {
      falhas.set(id, 0);
      const { falhaEm, ...resto } = atual;
      estados.set(id, {
        ...resto,
        estado: urls.some(ehLocal) ? 'local' : 'online',
        ms: Math.max(...rs.map((r) => r.ms)),
        verificadoEm: iso(),
      });
      return;
    }
    const n = (falhas.get(id) ?? 0) + 1;
    falhas.set(id, n);
    // Primeira falha mantém o estado anterior; só a segunda seguida vira "fora".
    if (n >= 2) estados.set(id, { ...atual, estado: 'fora', falhaEm: falhou.url, verificadoEm: iso() });
  }

  async function checarRepo(item) {
    const id = item.projetoId;
    if (typeof item.repo !== 'string' || !REPO_VALIDO.test(item.repo)) return;
    if (agora() < (adiarRepoAte.get(id) ?? 0)) return;
    try {
      const r = await fetchFn(`https://api.github.com/repos/${item.repo}/commits?per_page=1`, {
        headers: { 'User-Agent': 'constancia', Accept: 'application/vnd.github+json' },
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (r.status === 403 || r.status === 429) {
        adiarRepoAte.set(id, agora() + intervaloRepoMs); // limite: mantém o cache e só volta no próximo ciclo
        log(`sistemas: limite do GitHub (${r.status}) em ${item.repo}; mantendo cache`);
        return;
      }
      if (!r.ok) return;
      const data = (await r.json())?.[0]?.commit?.committer?.date;
      if (typeof data !== 'string' || Number.isNaN(Date.parse(data))) return;
      const atual = estados.get(id) ?? { estado: 'verificando' };
      estados.set(id, { ...atual, commitEm: data });
    } catch { /* offline ou resposta inesperada: mantém o commit anterior */ }
  }

  async function rodada(urls, repos) {
    await Promise.all(lista.map(async (item) => {
      try {
        if (urls) await checarUrls(item);
        if (repos) await checarRepo(item);
      } catch (e) { log(`sistemas: falha ao checar ${item.projetoId} (${e.message})`); }
    }));
    gravarCache();
    for (const cb of ouvintes) {
      try { cb(get()); } catch (e) {
        if (!ouvintesQuebrados.has(cb)) log(`sistemas: ouvinte de atualização falhou (${e.message})`);
        ouvintesQuebrados.add(cb);
      }
    }
  }

  function executar(urls, repos) {
    emVoo ??= rodada(urls, repos).catch((e) => log(`sistemas: ${e.message}`)).finally(() => { emVoo = null; });
    return emVoo;
  }

  function get() {
    const out = {};
    for (const { projetoId } of lista) out[projetoId] = estados.get(projetoId) ?? { estado: 'verificando' };
    return out;
  }

  return {
    definir(nova) {
      lista = (Array.isArray(nova) ? nova : []).filter((i) => i && typeof i.projetoId === 'string' && i.projetoId !== '');
      const ids = new Set(lista.map((i) => i.projetoId));
      for (const m of [estados, falhas, adiarRepoAte]) for (const id of [...m.keys()]) if (!ids.has(id)) m.delete(id);
    },
    get,
    atualizar: () => executar(true, true),
    onAtualizado(cb) { ouvintes.push(cb); },
    iniciar() {
      carregarCache();
      if (!timerUrl) {
        timerUrl = setInterval(() => executar(true, false), intervaloUrlMs);
        timerUrl.unref?.();
        timerRepo = setInterval(() => executar(false, true), intervaloRepoMs);
        timerRepo.unref?.();
      }
      executar(true, true);
    },
    parar() {
      clearInterval(timerUrl);
      clearInterval(timerRepo);
      timerUrl = timerRepo = null;
    },
  };
}
