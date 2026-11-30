import fs from 'node:fs';
import path from 'node:path';
import { OPS, OpError } from './ops.js';
import { localIsoTimestamp } from './dates.js';

const MSG_AUSENTE = 'dados.json não encontrado: rode npm run seed';

const vazio = () => ({
  versao: 1,
  projetos: [],
  tarefas: [],
  recorrentes: [],
  recorrentesFeitas: {},
  aparencia: { foto: null, escurecer: 0.45 },
});

function parsear(raw) {
  const obj = JSON.parse(raw);
  if (obj === null || typeof obj !== 'object' || Array.isArray(obj) || obj.versao === undefined) {
    throw new Error('campo "versao" ausente');
  }
  return obj;
}

export function createStore(dataDir) {
  const arquivo = path.join(dataDir, 'dados.json');
  const tmp = `${arquivo}.tmp`;
  const registro = path.join(dataDir, 'registro.jsonl');
  const ouvintes = new Set();
  let dados = vazio();
  let erro = null;
  let ultimoRaw = null; // último conteúdo bruto visto/escrito (evita eventos duplicados e ecos)
  let timer = null;
  let watcher = null;
  let fechado = false;

  const emitir = () => {
    for (const cb of [...ouvintes]) {
      try { cb(dados); } catch (e) { console.warn('[store] erro em ouvinte:', e.message); }
    }
  };

  function carregar() {
    let raw;
    try {
      raw = fs.readFileSync(arquivo, 'utf8');
    } catch (e) {
      if (e.code === 'ENOENT') {
        if (ultimoRaw === null && erro === MSG_AUSENTE) return false;
        // Ausência transitória (rename atômico) após já ter dados: ignora.
        if (ultimoRaw !== null) return false;
        erro = MSG_AUSENTE;
        return true;
      }
      throw e;
    }
    if (raw === ultimoRaw) return false;
    ultimoRaw = raw;
    try {
      dados = parsear(raw);
      erro = null;
    } catch (e) {
      erro = `dados.json com erro: ${e.message}`;
      console.warn(`[store] ${erro} (mantendo últimos dados válidos)`);
    }
    return true;
  }

  function aoMudarArquivo() {
    if (fechado) return;
    let mudou = false;
    try { mudou = carregar(); } catch (e) { console.warn('[store] falha ao reler dados.json:', e.message); }
    if (mudou) emitir();
  }

  function agendar() {
    clearTimeout(timer);
    timer = setTimeout(aoMudarArquivo, 200);
  }

  carregar();

  try {
    watcher = fs.watch(dataDir, (_tipo, nome) => {
      if (nome === null || nome === undefined || nome === 'dados.json') agendar();
    });
    watcher.on('error', (e) => console.warn('[store] watcher:', e.message));
  } catch (e) {
    console.warn('[store] não foi possível observar a pasta:', e.message);
  }

  return {
    get: () => dados,
    erro: () => erro,

    aplicar(opName, args = {}) {
      const op = Object.hasOwn(OPS, opName) ? OPS[opName] : null;
      if (typeof op !== 'function') throw new OpError(`operação desconhecida: ${opName}`);
      const { data: novo, resumo } = op(dados, args);
      const texto = JSON.stringify(novo, null, 2) + '\n';
      fs.mkdirSync(dataDir, { recursive: true });
      fs.writeFileSync(tmp, texto);
      fs.renameSync(tmp, arquivo);
      ultimoRaw = texto;
      dados = novo;
      erro = null;
      fs.appendFileSync(registro, JSON.stringify({ em: localIsoTimestamp(), op: opName, resumo, args }) + '\n');
      emitir();
      return dados;
    },

    onChange(cb) { ouvintes.add(cb); },

    fechar() {
      fechado = true;
      clearTimeout(timer);
      if (watcher) watcher.close();
      ouvintes.clear();
    },
  };
}
