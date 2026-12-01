import fs from 'node:fs';
import path from 'node:path';
import { OPS, OpError, normalizarAparencia } from './ops.js';
import { localIsoTimestamp } from './dates.js';
import { renomearComRetentativa } from './arquivos.js';
import { caminhosDe } from './caminhos.js';

const MSG_SUMIU = 'dados.json sumiu — a próxima ação recria o arquivo';
const CARENCIA_SUMIU_MS = 1500;
const INTERVALO_OBSERVAR_MS = 10_000;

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

// Sufixo da cópia de segurança: 2026-11-29T15:42:10-03:00 -> 20261129-154210.
function carimbo() {
  return localIsoTimestamp().slice(0, 19).replace(/[-:]/g, '').replace('T', '-');
}

/**
 * Opções:
 * - `log(msg)`: recebe os avisos (o servidor passa o logger do painel-dev.log);
 * - `backupsDir`: onde ficam as cópias do dados.json com erro (padrão .constancia/backups);
 * - `carenciaSumiuMs`: tolerância antes de avisar que o arquivo sumiu (rename atômico de editores);
 * - `intervaloObservarMs`: intervalo das novas tentativas de observar uma pasta que ainda não existe.
 */
export function createStore(dataDir, {
  log = (msg) => console.warn(msg),
  carenciaSumiuMs = CARENCIA_SUMIU_MS,
  intervaloObservarMs = INTERVALO_OBSERVAR_MS,
  backupsDir = caminhosDe(dataDir).backups,
} = {}) {
  const aviso = (msg) => { try { log(`[store] ${msg}`); } catch { /* log nunca derruba */ } };
  const MSG_AUSENTE = `dados.json não encontrado em ${dataDir} — confira o config.json ou rode npm run seed`;
  const arquivo = path.join(dataDir, 'dados.json');
  const tmp = `${arquivo}.tmp`;
  const registro = path.join(dataDir, 'registro.jsonl');
  const ouvintes = new Set();
  let dados = vazio();
  let erro = null;
  let ultimoRaw = null; // último conteúdo bruto visto/escrito (evita eventos duplicados e ecos); null = nunca carregou
  let timer = null;
  let timerSumiu = null;
  let timerObservar = null;
  let watcher = null;
  let fechado = false;

  const emitir = () => {
    for (const cb of [...ouvintes]) {
      try { cb(dados); } catch (e) { aviso(`erro em ouvinte: ${e.message}`); }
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
            timerSumiu = setTimeout(verificarSumiu, carenciaSumiuMs);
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
      aviso(`${erro} (mantendo últimos dados válidos)`);
    }
    return true;
  }

  // Guarda o arquivo quebrado (editado à mão) antes de gravar por cima: nada se perde.
  function guardarCopia(conteudo) {
    try { fs.mkdirSync(backupsDir, { recursive: true }); } catch { /* o writeFileSync abaixo reporta */ }
    const baseNome = `dados.json.invalido-${carimbo()}`;
    for (let i = 1; i < 100; i++) {
      const nome = i === 1 ? baseNome : `${baseNome}-${i}`;
      try {
        fs.writeFileSync(path.join(backupsDir, nome), conteudo, { flag: 'wx' });
        aviso(`dados.json estava com erro; cópia guardada em .constancia/backups/${nome} antes de gravar por cima`);
        return;
      } catch (e) {
        if (e.code === 'EEXIST') continue;
        aviso(`não consegui guardar a cópia do dados.json com erro (${e.code || e.message}); nada foi gravado`);
        throw new OpError('O dados.json está com erro e não consegui guardar uma cópia dele, então nada foi gravado. Corrija o arquivo e tente de novo.');
      }
    }
    throw new OpError('Cópias demais do dados.json com erro neste segundo; tente de novo.');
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
    try { mudou = carregar(); } catch (e) { aviso(`falha ao reler dados.json: ${e.message}`); }
    if (mudou) emitir();
  }

  function agendar() {
    clearTimeout(timer);
    timer = setTimeout(aoMudarArquivo, 200);
  }

  // Observa a pasta. Se ela não existe (config errado, pasta movida) ou some depois,
  // tenta de novo a cada `intervaloObservarMs` e, ao conseguir, relê o dados.json.
  function observar() {
    try {
      watcher = fs.watch(dataDir, (_tipo, nome) => {
        if (nome === null || nome === undefined || nome === 'dados.json') agendar();
      });
    } catch (e) {
      watcher = null;
      return e;
    }
    watcher.on('error', (e) => {
      aviso(`watcher: ${e.message}`);
      try { watcher.close(); } catch { /* já fechado */ }
      watcher = null;
      tentarObservarDepois();
    });
    return null;
  }

  function tentarObservarDepois() {
    if (fechado || timerObservar) return;
    timerObservar = setInterval(() => {
      if (fechado || observar()) return; // ainda não deu: tenta no próximo intervalo
      clearInterval(timerObservar);
      timerObservar = null;
      aviso('pasta de dados disponível; observando de novo');
      aoMudarArquivo(); // o dados.json pode ter chegado junto com a pasta
    }, intervaloObservarMs);
    timerObservar.unref?.();
  }

  carregar();
  const falhaObservar = observar();
  if (falhaObservar) {
    aviso(`não foi possível observar a pasta (${falhaObservar.code || falhaObservar.message}); nova tentativa a cada ${Math.round(intervaloObservarMs / 1000)} s`);
    tentarObservarDepois();
  }

  return {
    get: () => dados,
    erro: () => erro,

    aplicar(opName, args = {}) {
      const op = Object.hasOwn(OPS, opName) ? OPS[opName] : null;
      if (typeof op !== 'function') throw new OpError(`operação desconhecida: ${opName}`);
      let adotou = false;
      let ausente = false;
      let quebrado = null; // conteúdo inválido no disco: ganha uma cópia antes de ser sobrescrito
      let raw = null;
      try {
        raw = fs.readFileSync(arquivo, 'utf8');
      } catch (e) {
        if (e.code === 'ENOENT') ausente = true;
      }
      if (raw !== null) {
        // Edição externa dentro da janela de debounce: adota antes de aplicar para não sobrescrevê-la.
        try {
          const lido = parsear(raw);
          if (raw !== ultimoRaw) {
            dados = lido;
            ultimoRaw = raw;
            erro = null;
            adotou = true;
          }
        } catch {
          quebrado = raw; // inválido: segue com os últimos dados válidos
        }
      }
      // Nunca carregou nada (pasta errada ou sem seed): não inventa uma pasta nem um arquivo vazio.
      if (ausente && ultimoRaw === null) throw new OpError(MSG_AUSENTE);
      if (adotou) emitir(); // clientes precisam saber da edição externa mesmo se a op falhar
      const { data: novo, resumo } = op(dados, args);
      const texto = JSON.stringify(novo, null, 2) + '\n';
      if (quebrado !== null) guardarCopia(quebrado);
      fs.mkdirSync(dataDir, { recursive: true }); // só faz algo no caso "sumiu depois de carregado"
      fs.writeFileSync(tmp, texto);
      renomearComRetentativa(tmp, arquivo);
      ultimoRaw = texto;
      dados = novo;
      erro = null;
      cancelarSumiu();
      try {
        fs.appendFileSync(registro, JSON.stringify({ em: localIsoTimestamp(), op: opName, resumo, args }) + '\n');
      } catch (e) {
        aviso(`não foi possível gravar o registro: ${e.message}`);
      }
      emitir();
      return dados;
    },

    onChange(cb) {
      ouvintes.add(cb);
      return () => { ouvintes.delete(cb); }; // cancela a inscrição
    },

    fechar() {
      fechado = true;
      clearTimeout(timer);
      clearInterval(timerObservar);
      timerObservar = null;
      cancelarSumiu();
      if (watcher) watcher.close();
      ouvintes.clear();
    },
  };
}
