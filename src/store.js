import fs from 'node:fs';
import path from 'node:path';
import { OPS, OpError, normalizarAparencia } from './ops.js';
import { localIsoTimestamp } from './dates.js';

const MSG_AUSENTE = 'dados.json não encontrado: rode npm run seed';
const MSG_SUMIU = 'dados.json sumiu — a próxima ação recria o arquivo';
const CARENCIA_SUMIU_MS = 1500;

const vazio = () => ({
  versao: 1,
  projetos: [],
  tarefas: [],
  recorrentes: [],
  recorrentesFeitas: {},
  aparencia: { fotos: [], foto: null, escurecer: 0.45, troca: 'desligada' },
});

function parsear(raw) {
  const obj = JSON.parse(raw);
  if (obj === null || typeof obj !== 'object' || Array.isArray(obj) || obj.versao === undefined) {
    throw new Error('campo "versao" ausente');
  }
  const lista = (k) => {
    if (obj[k] === undefined) return [];
    if (!Array.isArray(obj[k])) throw new Error(`campo "${k}" deve ser uma lista`);
    return obj[k];
  };
  const objeto = (k, padrao) => {
    if (obj[k] === undefined) return padrao;
    if (obj[k] === null || typeof obj[k] !== 'object' || Array.isArray(obj[k])) {
      throw new Error(`campo "${k}" deve ser um objeto`);
    }
    return obj[k];
  };
  return {
    ...obj,
    projetos: lista('projetos'),
    tarefas: lista('tarefas'),
    recorrentes: lista('recorrentes'),
    recorrentesFeitas: objeto('recorrentesFeitas', {}),
    aparencia: normalizarAparencia(objeto('aparencia', {})),
  };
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
  let timerSumiu = null;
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
        // Ausência após já ter dados: tolera a carência (rename atômico) e só então avisa.
        if (ultimoRaw !== null) {
          if (!timerSumiu && erro !== MSG_SUMIU) {
            timerSumiu = setTimeout(verificarSumiu, CARENCIA_SUMIU_MS);
            timerSumiu.unref?.();
          }
          return false;
        }
        erro = MSG_AUSENTE;
        return true;
      }
      throw e;
    }
    cancelarSumiu();
    if (raw === ultimoRaw && erro !== MSG_SUMIU) return false;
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

  function cancelarSumiu() {
    clearTimeout(timerSumiu);
    timerSumiu = null;
  }

  function verificarSumiu() {
    timerSumiu = null;
    if (fechado) return;
    if (fs.existsSync(arquivo)) return aoMudarArquivo();
    erro = MSG_SUMIU;
    emitir();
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
      let adotou = false;
      // Edição externa dentro da janela de debounce: adota antes de aplicar para não sobrescrevê-la.
      try {
        const raw = fs.readFileSync(arquivo, 'utf8');
        if (raw !== ultimoRaw) {
          dados = parsear(raw);
          ultimoRaw = raw;
          erro = null;
          adotou = true;
        }
      } catch { /* ausente ou inválido: segue com os últimos dados válidos */ }
      if (adotou) emitir(); // clientes precisam saber da edição externa mesmo se a op falhar
      const { data: novo, resumo } = op(dados, args);
      const texto = JSON.stringify(novo, null, 2) + '\n';
      fs.mkdirSync(dataDir, { recursive: true });
      fs.writeFileSync(tmp, texto);
      fs.renameSync(tmp, arquivo);
      ultimoRaw = texto;
      dados = novo;
      erro = null;
      cancelarSumiu();
      try {
        fs.appendFileSync(registro, JSON.stringify({ em: localIsoTimestamp(), op: opName, resumo, args }) + '\n');
      } catch (e) {
        console.warn('[store] não foi possível gravar o registro:', e.message);
      }
      emitir();
      return dados;
    },

    onChange(cb) { ouvintes.add(cb); },

    fechar() {
      fechado = true;
      clearTimeout(timer);
      cancelarSumiu();
      if (watcher) watcher.close();
      ouvintes.clear();
    },
  };
}
