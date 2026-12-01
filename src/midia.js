// "Tocando agora": conversa com o ajudante PowerShell (scripts/midia.ps1), que lê a sessão de mídia
// do Windows (SMTC). Nada aqui lança para fora: ajudante ausente, caído ou com saída torta
// só deixa o estado como indisponível. Em outros sistemas o objeto é inerte.

import { spawn as spawnPadrao } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const SCRIPT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'scripts', 'midia.ps1');
const COMANDOS = new Set(['tocarPausar', 'proxima', 'anterior']);
const MAX_LINHA = 1024 * 1024; // capa em base64 cabe folgado (limite do ajudante: ~300 KB)
const MAX_CAPA_B64 = 512 * 1024; // capa maior que isso é descartada
const SILENCIO_MS = 60_000; // sem nenhuma linha do ajudante (nem batimento) por tanto tempo: reinicia
const ATRASOS_MS = [1000, 2000, 5000, 10_000, 30_000];

const INDISPONIVEL = Object.freeze({
  disponivel: false, tocando: false, app: null, titulo: null, artista: null, album: null,
  posicaoS: 0, duracaoS: 0, temCapa: false, capaVersao: 0, atualizadoEm: 0,
});

const texto = (v) => (typeof v === 'string' && v.trim() ? v.slice(0, 300) : null);
const numero = (v) => (Number.isFinite(v) && v >= 0 ? v : 0);

function tipoDaImagem(buf) {
  if (buf.length > 3 && buf[0] === 0xff && buf[1] === 0xd8) return 'image/jpeg';
  if (buf.length > 4 && buf[0] === 0x89 && buf[1] === 0x50) return 'image/png';
  if (buf.length > 2 && buf[0] === 0x42 && buf[1] === 0x4d) return 'image/bmp';
  if (buf.length > 3 && buf[0] === 0x47 && buf[1] === 0x49) return 'image/gif';
  return null;
}

export function createMidia({
  spawnFn = spawnPadrao,
  log = () => {},
  plataforma = process.platform,
  script = SCRIPT,
  atrasosMs = ATRASOS_MS,
  timeoutComandoMs = 5000,
  silencioMs = SILENCIO_MS,
  agora = () => Date.now(),
} = {}) {
  const ouvintes = [];
  const inerte = plataforma !== 'win32';
  let estado = { ...INDISPONIVEL };
  let capa = null; // Buffer
  let tipoCapa = 'image/jpeg';
  let proc = null;
  let rodando = false;
  let timerReinicio = null;
  let timerSilencio = null;
  let tentativa = 0;
  let proximoId = 1;
  const pendentes = new Map(); // id -> { resolve, timer }
  const seguro = (f) => {
    try { return f(); } catch (e) { try { log(`mídia: ${e?.message || e}`); } catch { /* ignora */ } return undefined; }
  };

  const get = () => ({ ...estado });
  const avisar = () => { for (const cb of [...ouvintes]) seguro(() => cb(get())); };

  function definir(novo) {
    const antes = JSON.stringify({ ...estado, atualizadoEm: 0 });
    estado = { ...novo };
    if (JSON.stringify({ ...estado, atualizadoEm: 0 }) !== antes) avisar();
  }

  function aoEstado(m) {
    let versao = estado.capaVersao;
    if ('capa' in m) {
      let buf = null;
      if (typeof m.capa === 'string' && m.capa && m.capa.length <= MAX_CAPA_B64) {
        try { buf = Buffer.from(m.capa, 'base64'); } catch { buf = null; }
        const tipo = buf && buf.length ? tipoDaImagem(buf) : null;
        if (tipo) tipoCapa = tipo; else buf = null;
      }
      capa = buf;
      versao += 1;
    }
    const titulo = texto(m.titulo);
    const app = texto(m.app);
    definir({
      disponivel: true,
      tocando: m.tocando === true && !!(titulo || app),
      app,
      titulo,
      artista: texto(m.artista),
      album: texto(m.album),
      posicaoS: numero(m.posicaoS),
      duracaoS: numero(m.duracaoS),
      temCapa: !!capa,
      capaVersao: versao,
      atualizadoEm: agora(),
    });
  }

  function aoRetorno(m, ok) {
    const id = m.id;
    let p = null;
    if (id !== undefined && id !== null && pendentes.has(id)) p = [id, pendentes.get(id)];
    else if (pendentes.size) p = pendentes.entries().next().value; // ajudante sem eco do id: o mais antigo
    if (!p) return;
    clearTimeout(p[1].timer);
    pendentes.delete(p[0]);
    p[1].resolve({ ok, msg: texto(m.msg) || (ok ? 'feito' : 'falhou') });
  }

  function aoLinha(linha) {
    const l = linha.trim();
    if (!l) return;
    let m;
    try { m = JSON.parse(l); } catch { return; }
    if (!m || typeof m !== 'object' || Array.isArray(m)) return;
    if (m.tipo === 'vivo') return;
    if (m.tipo === 'estado') { tentativa = 0; aoEstado(m); } else if (m.tipo === 'ok') aoRetorno(m, true);
    else if (m.tipo === 'erro') aoRetorno(m, false);
  }

  function falharPendentes(msg) {
    for (const [id, p] of pendentes) { clearTimeout(p.timer); p.resolve({ ok: false, msg }); pendentes.delete(id); }
  }

  function aoCair(meu, motivo) {
    if (proc !== meu) return;
    clearTimeout(timerSilencio);
    proc = null;
    capa = null;
    falharPendentes('mídia indisponível');
    definir({ ...INDISPONIVEL, capaVersao: estado.capaVersao + 1 });
    if (!rodando) return;
    const atraso = atrasosMs[Math.min(tentativa, atrasosMs.length - 1)];
    tentativa += 1;
    seguro(() => log(`mídia: ajudante parou (${motivo}); nova tentativa em ${atraso} ms`));
    timerReinicio = setTimeout(() => { timerReinicio = null; subir(); }, atraso);
    timerReinicio.unref?.();
  }

  function subir() {
    if (!rodando || proc) return;
    let filho = null;
    try {
      filho = spawnFn('powershell.exe',
        ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', script],
        { stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true });
    } catch (e) { seguro(() => log(`mídia: não iniciou (${e?.message || e})`)); }
    if (!filho) {
      const f = { fantasma: true };
      proc = f;
      aoCair(f, 'não iniciou');
      return;
    }
    proc = filho;
    const vigiar = () => {
      clearTimeout(timerSilencio);
      timerSilencio = setTimeout(() => {
        if (proc !== filho) return;
        seguro(() => filho.kill?.());
        aoCair(filho, 'sem sinal');
      }, silencioMs);
      timerSilencio.unref?.();
    };
    vigiar();
    let resto = '';
    filho.stdout?.setEncoding?.('utf8');
    filho.stdout?.on?.('data', (d) => {
      if (proc !== filho) return;
      vigiar();
      resto += String(d);
      let i = resto.indexOf('\n');
      while (i >= 0) {
        const linha = resto.slice(0, i);
        resto = resto.slice(i + 1);
        seguro(() => aoLinha(linha));
        i = resto.indexOf('\n');
      }
      if (resto.length > MAX_LINHA) resto = ''; // linha absurda: descarta
    });
    filho.stderr?.on?.('data', () => {});
    filho.stdin?.on?.('error', () => {});
    filho.on?.('error', (e) => aoCair(filho, e?.message || 'erro'));
    filho.on?.('exit', (c) => aoCair(filho, `código ${c}`));
  }

  function iniciar() {
    if (inerte || rodando) return;
    rodando = true;
    tentativa = 0;
    seguro(subir);
  }

  function parar() {
    rodando = false;
    clearTimeout(timerReinicio);
    timerReinicio = null;
    clearTimeout(timerSilencio);
    falharPendentes('mídia parada');
    const p = proc;
    proc = null;
    if (p && !p.fantasma) {
      seguro(() => p.stdin?.end());
      // Rede de segurança: o ajudante sai sozinho ao fechar a entrada; se não sair, mata.
      const t = setTimeout(() => seguro(() => p.kill?.()), 1500);
      t.unref?.();
      p.on?.('exit', () => clearTimeout(t));
    }
    capa = null;
    estado = { ...INDISPONIVEL };
  }

  function comando(nome) {
    return new Promise((resolve) => {
      try {
        if (!COMANDOS.has(nome)) return resolve({ ok: false, msg: 'comando desconhecido' });
        if (inerte || !proc || proc.fantasma || !estado.disponivel) return resolve({ ok: false, msg: 'mídia indisponível' });
        const id = proximoId++;
        const timer = setTimeout(() => { pendentes.delete(id); resolve({ ok: false, msg: 'sem resposta do player' }); }, timeoutComandoMs);
        timer.unref?.();
        pendentes.set(id, { resolve, timer });
        try {
          proc.stdin.write(`${JSON.stringify({ cmd: nome, id })}\n`);
        } catch {
          clearTimeout(timer);
          pendentes.delete(id);
          resolve({ ok: false, msg: 'mídia indisponível' });
        }
      } catch { resolve({ ok: false, msg: 'mídia indisponível' }); }
    });
  }

  function onMudou(cb) {
    if (typeof cb !== 'function') return () => {};
    ouvintes.push(cb);
    return () => { const i = ouvintes.indexOf(cb); if (i >= 0) ouvintes.splice(i, 1); };
  }

  return {
    get,
    capa: () => (capa ? { tipo: tipoCapa, bytes: capa } : null),
    comando,
    iniciar,
    parar,
    onMudou,
  };
}
