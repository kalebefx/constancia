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
  let atualRodada = null; // { urls, repos } da rodada em andamento
  let pendente = { urls: false, repos: false, forcar: false };
  let seguinte = null;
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
      fs.writeFileSync(tmp, JSON.stringify(get())); // só projetos da lista atual
      renomearComRetentativa(tmp, cacheFile);
      cacheFalhando = false;
    } catch (e) {
      if (!cacheFalhando) log(`sistemas: não foi possível gravar o cache (${e.message})`);
      cacheFalhando = true;
    }
  }

  // Prazo próprio para qualquer operação assíncrona: vale mesmo se o fetch ignorar o AbortSignal.
  async function comPrazo(op) {
    let timer;
    const prazo = new Promise((_, rej) => {
      timer = setTimeout(() => rej(new Error('tempo esgotado')), timeoutMs);
      timer.unref?.();
    });
    try {
      return await Promise.race([op(), prazo]);
    } finally {
      clearTimeout(timer);
    }
  }

  async function pingar(url) {
    const inicio = agora();
    try {
      const r = await comPrazo(() => fetchFn(url, { method: 'GET', signal: AbortSignal.timeout(timeoutMs) }));
      try { await r.body?.cancel?.(); } catch { /* ignora */ }
      // 4xx = o servidor respondeu (ex.: API sem rota raiz); 5xx = com problema.
      if (!(r.status < 500)) return { url, ok: false };
      return { url, ok: true, ms: Math.max(0, agora() - inicio) };
    } catch {
      return { url, ok: false };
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

  async function checarRepo(item, forcar) {
    const id = item.projetoId;
    if (typeof item.repo !== 'string' || !REPO_VALIDO.test(item.repo)) return;
    if (agora() < (adiarRepoAte.get(id) ?? 0)) return;
    const atual = estados.get(id) ?? { estado: 'verificando' };
    // Reinícios não gastam a cota do GitHub: commit verificado há pouco é reaproveitado.
    const idade = agora() - Date.parse(atual.commitVerificadoEm ?? '');
    if (!forcar && Number.isFinite(idade) && idade >= 0 && idade < intervaloRepoMs) return;
    try {
      const res = await comPrazo(async () => {
        const r = await fetchFn(`https://api.github.com/repos/${item.repo}/commits?per_page=1`, {
          headers: { 'User-Agent': 'constancia', Accept: 'application/vnd.github+json' },
          signal: AbortSignal.timeout(timeoutMs),
        });
        if (r.status === 403 || r.status === 429) return { limite: r.status };
        if (!r.ok) {
          try { await r.body?.cancel?.(); } catch { /* ignora */ }
          return {};
        }
        return { json: await r.json() };
      });
      if (res.limite) {
        adiarRepoAte.set(id, agora() + intervaloRepoMs); // limite: mantém o cache e só volta no próximo ciclo
        log(`sistemas: limite do GitHub (${res.limite}) em ${item.repo}; mantendo cache`);
        return;
      }
      const data = res.json?.[0]?.commit?.committer?.date;
      if (typeof data !== 'string' || Number.isNaN(Date.parse(data))) return;
      estados.set(id, { ...(estados.get(id) ?? atual), commitEm: data, commitVerificadoEm: iso() });
    } catch { /* offline, travado ou resposta inesperada: mantém o commit anterior */ }
  }

  async function rodada(urls, repos, forcar) {
    await Promise.all(lista.map(async (item) => {
      try {
        if (urls) await checarUrls(item);
        if (repos) await checarRepo(item, forcar);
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

  // Uma rodada por vez. Pedido que chega no meio de outra rodada (ou de tipo diferente) não se perde:
  // vira uma rodada seguinte, juntando os pedidos acumulados.
  function executar(urls, repos, forcar = false) {
    if (!emVoo) {
      atualRodada = { urls, repos };
      emVoo = rodada(urls, repos, forcar)
        .catch((e) => log(`sistemas: ${e.message}`))
        .finally(() => { emVoo = null; atualRodada = null; });
      return emVoo;
    }
    if (!forcar && (!urls || atualRodada.urls) && (!repos || atualRodada.repos)) return emVoo;
    pendente = { urls: pendente.urls || urls, repos: pendente.repos || repos, forcar: pendente.forcar || forcar };
    seguinte ??= emVoo.then(() => {
      const p = pendente;
      pendente = { urls: false, repos: false, forcar: false };
      seguinte = null;
      return executar(p.urls, p.repos, p.forcar);
    });
    return seguinte;
  }

  function get() {
    const out = {};
    for (const { projetoId } of lista) out[projetoId] = estados.get(projetoId) ?? { estado: 'verificando' };
    return out;
  }

  return {
    definir(nova) {
      const antes = new Map(lista.map((i) => [i.projetoId, JSON.stringify(i.urls ?? [])]));
      lista = (Array.isArray(nova) ? nova : []).filter((i) => i && typeof i.projetoId === 'string' && i.projetoId !== '');
      const ids = new Set(lista.map((i) => i.projetoId));
      for (const i of lista) {
        if (antes.has(i.projetoId) && antes.get(i.projetoId) !== JSON.stringify(i.urls ?? [])) {
          // Endereços mudaram: o resultado antigo não vale mais (o commit continua valendo).
          falhas.delete(i.projetoId);
          const { commitEm, commitVerificadoEm } = estados.get(i.projetoId) ?? {};
          estados.set(i.projetoId, { estado: 'verificando', ...(commitEm ? { commitEm, commitVerificadoEm } : {}) });
        }
      }
      for (const m of [estados, falhas, adiarRepoAte]) for (const id of [...m.keys()]) if (!ids.has(id)) m.delete(id);
    },
    get,
    atualizar: ({ forcar = false } = {}) => executar(true, true, forcar),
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
