// Servidor HTTP local: API JSON, SSE, arquivos estáticos e inicialização.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { randomBytes } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { loadConfig } from './config.js';
import { localDate, addDays, localIsoTimestamp } from './dates.js';
import { OpError, tarefasDoDia, visaoWallpaper, resumoInicio, normalizarAparencia, nomeDeFotoValido, MAX_FOTOS } from './ops.js';
import { createStore } from './store.js';
import { createGithub } from './github.js';
import { caminhosDe, migrarLayout, garantirEstrutura } from './caminhos.js';
import { listarDocs, lerDoc, salvarDoc, DocError } from './docs.js';
import { renomearComRetentativa } from './arquivos.js';

const RAIZ = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const PUBLICO = path.join(RAIZ, 'public');
const VERSAO = JSON.parse(fs.readFileSync(path.join(RAIZ, 'package.json'), 'utf8')).version;

const LIMITE_JSON = 1024 * 1024;
const LIMITE_FOTO = 15 * 1024 * 1024;
const PING_MS = 25_000;

const TIPOS = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.json': 'application/json; charset=utf-8',
  '.woff2': 'font/woff2',
};
const EXT_FOTO = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' };
// Operações que mexem em arquivos de foto: só pelas rotas próprias (POST/DELETE /api/foto).
const OPS_SO_POR_ROTA = new Set(['adicionarFoto', 'removerFoto']);

class HttpErro extends Error {
  constructor(status, mensagem) {
    super(mensagem);
    this.status = status;
  }
}

export function aoErroDeEscuta(err) {
  return err && err.code === 'EADDRINUSE' ? 'ja-rodando' : 'outro';
}

function enviarJson(res, status, corpo) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(corpo));
}

function lerCorpo(req, limite) {
  return new Promise((resolve, reject) => {
    const partes = [];
    let total = 0;
    let estourou = false;
    req.on('data', (c) => {
      total += c.length;
      if (total > limite) {
        estourou = true;
        partes.length = 0;
      } else if (!estourou) {
        partes.push(c);
      }
    });
    req.on('end', () => (estourou ? reject(new HttpErro(413, 'Corpo grande demais.')) : resolve(Buffer.concat(partes))));
    req.on('error', reject);
  });
}

async function lerJson(req) {
  const tipo = String(req.headers['content-type'] || '').split(';')[0].trim().toLowerCase();
  if (tipo !== 'application/json') throw new HttpErro(415, 'Content-Type deve ser application/json.');
  const buf = await lerCorpo(req, LIMITE_JSON);
  if (buf.length === 0) return {};
  try {
    return JSON.parse(buf.toString('utf8'));
  } catch {
    throw new HttpErro(400, 'JSON inválido.');
  }
}

function servirArquivo(res, abs, cache = 'no-cache') {
  let st;
  try { st = fs.statSync(abs); } catch { st = null; }
  if (!st || !st.isFile()) return enviarJson(res, 404, { erro: 'Não encontrado.' });
  const tipo = TIPOS[path.extname(abs).toLowerCase()] || 'application/octet-stream';
  res.writeHead(200, { 'Content-Type': tipo, 'Content-Length': st.size, 'Cache-Control': cache });
  fs.createReadStream(abs).on('error', () => res.destroy()).pipe(res);
}

function servirEstatico(res, pathname) {
  let rel;
  try { rel = decodeURIComponent(pathname); } catch { throw new HttpErro(400, 'Caminho inválido.'); }
  if (rel.includes('\0') || rel.includes('\\')) throw new HttpErro(400, 'Caminho inválido.');
  if (rel.endsWith('/')) rel += 'index.html';
  const abs = path.resolve(PUBLICO, '.' + rel);
  const relativo = path.relative(PUBLICO, abs);
  if (relativo.startsWith('..') || path.isAbsolute(relativo)) throw new HttpErro(400, 'Caminho inválido.');
  servirArquivo(res, abs);
}

/** Linha no .constancia/logs/constancia.log da pasta de dados (o processo oculto não tem console). */
export function registrarNoLog(dataDir, msg) {
  try {
    if (!fs.existsSync(dataDir)) return; // pasta errada: não inventa uma
    const { log } = caminhosDe(dataDir);
    fs.mkdirSync(path.dirname(log), { recursive: true });
    fs.appendFileSync(log, `${localIsoTimestamp()} ${msg}\n`);
  } catch { /* log nunca derruba */ }
}

export function criarServidor({ dataDir, docsDir = '', githubUser = '', nome = '', port, fetchFn } = {}) {
  const caminhos = caminhosDe(dataDir, docsDir);
  const log = (msg) => registrarNoLog(dataDir, msg);

  const store = createStore(dataDir, { log, backupsDir: caminhos.backups });
  // Layout v1 -> v2 e pastas que faltam: só com dados.json carregado (pasta errada ou arquivo quebrado não são tocados).
  if (!store.erro()) {
    try {
      const avisos = [];
      const movidos = migrarLayout(dataDir, (m) => avisos.push(m));
      for (const m of avisos) log(m); // depois da migração: o log antigo já está no lugar novo
      if (movidos.length) log(`layout migrado: ${movidos.length} item(ns) movido(s) para a estrutura nova`);
      garantirEstrutura(dataDir, docsDir);
    } catch (e) { log(`aviso: migração/estrutura não concluída (${e.message})`); }
  }
  // Limpeza no início, sem derrubar nada: fotos órfãs (sobra de um DELETE que falhou ou de uma queda)
  // e *.tmp velhos de gravações interrompidas.
  // Só roda se dados.json carregou bem (sem erro/ausente): senão a galeria parece vazia e apagaria tudo.
  try {
    if (store.erro()) throw new Error(`dados não carregados (${store.erro()})`);
    const pasta = caminhos.fotos;
    const na = new Set(normalizarAparencia(store.get().aparencia).fotos);
    const apagar = (dir, n, oque) => {
      try { fs.rmSync(path.join(dir, n), { force: true }); } catch (e) { log(`aviso: ${oque} ${n} não apagado (${e.code || e.message})`); }
    };
    for (const n of fs.existsSync(pasta) ? fs.readdirSync(pasta) : []) {
      if (/^fundo-.+\.(jpg|png|webp)$/.test(n) && !na.has(n)) apagar(pasta, n, 'arquivo órfão');
      else if (n.endsWith('.tmp')) apagar(pasta, n, 'temporário');
    }
    for (const e of fs.readdirSync(dataDir, { withFileTypes: true })) {
      if (e.isFile() && e.name.endsWith('.tmp')) apagar(dataDir, e.name, 'temporário');
    }
  } catch (e) { log(`aviso: limpeza inicial não feita (${e.message})`); }
  const github = createGithub({
    user: githubUser,
    cacheFile: caminhos.cacheGithub,
    fetchFn,
    log,
  });
  const clientes = new Set();
  const avisar = () => {
    for (const res of clientes) {
      try { res.write('event: mudou\ndata: {}\n\n'); } catch { clientes.delete(res); }
    }
  };
  store.onChange(avisar);
  github.onAtualizado(avisar);

  const ping = setInterval(() => {
    for (const res of clientes) {
      try { res.write(': ping\n\n'); } catch { clientes.delete(res); }
    }
  }, PING_MS);
  ping.unref();

  function eventos(req, res) {
    res.writeHead(200, {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-store',
      Connection: 'keep-alive',
    });
    res.write('retry: 3000\n\n');
    clientes.add(res);
    const sair = () => clientes.delete(res);
    req.on('close', sair);
    res.on('close', sair);
  }

  async function foto(req, res) {
    const tipo = String(req.headers['content-type'] || '').split(';')[0].trim().toLowerCase();
    const ext = EXT_FOTO[tipo];
    if (!ext) throw new HttpErro(415, 'Envie uma imagem JPEG, PNG ou WebP.');
    const buf = await lerCorpo(req, LIMITE_FOTO);
    if (buf.length === 0) throw new HttpErro(400, 'Imagem vazia.');
    // Pasta de dados errada/ausente: não cria nada (o store recusa pelo mesmo motivo).
    if (!fs.existsSync(dataDir)) throw new HttpErro(400, `Pasta de dados não encontrada (${dataDir}): confira o config.json ou rode npm run seed.`);
    if (normalizarAparencia(store.get().aparencia).fotos.length >= MAX_FOTOS) {
      throw new HttpErro(409, `A galeria já tem o máximo de ${MAX_FOTOS} fotos. Remova alguma antes de adicionar outra.`);
    }
    const pasta = caminhos.fotos;
    fs.mkdirSync(pasta, { recursive: true });
    const nome = `fundo-${randomBytes(4).toString('hex')}.${ext}`;
    const destino = path.join(pasta, nome);
    fs.writeFileSync(`${destino}.tmp`, buf);
    renomearComRetentativa(`${destino}.tmp`, destino);
    let dados;
    try {
      dados = store.aplicar('adicionarFoto', { nome });
    } catch (e) {
      fs.rmSync(destino, { force: true });
      throw e;
    }
    enviarJson(res, 200, { dados, nome });
  }

  // Nome vindo da URL só vale se estiver na galeria (e for só um nome de arquivo).
  function arquivoDaGaleria(nome) {
    if (typeof nome !== 'string' || !nomeDeFotoValido(nome)) return null;
    if (!normalizarAparencia(store.get().aparencia).fotos.includes(nome)) return null;
    return path.join(caminhos.fotos, nome);
  }

  function removerFoto(url, res) {
    const nome = url.searchParams.get('nome');
    if (!arquivoDaGaleria(nome)) throw new HttpErro(400, 'Foto não encontrada na galeria.');
    const dados = store.aplicar('removerFoto', { nome });
    try {
      fs.rmSync(path.join(caminhos.fotos, nome), { force: true });
    } catch (e) {
      log(`aviso: não consegui apagar ${nome} (${e.code || e.message}); fica órfã até a próxima inicialização`);
    }
    enviarJson(res, 200, { dados });
  }

  async function rotear(req, res, url) {
    const { pathname } = url;
    const metodo = req.method;

    if (metodo === 'GET' && pathname === '/') {
      res.writeHead(302, { Location: '/painel/' });
      return res.end();
    }
    if (metodo === 'GET' && (pathname === '/painel' || pathname === '/wallpaper')) {
      res.writeHead(302, { Location: `${pathname}/` });
      return res.end();
    }
    if (metodo === 'GET' && (pathname.startsWith('/painel/') || pathname.startsWith('/wallpaper/'))) {
      return servirEstatico(res, pathname);
    }
    if (metodo === 'GET' && pathname === '/api/saude') return enviarJson(res, 200, { ok: true, versao: VERSAO });
    if (metodo === 'GET' && pathname === '/api/config') return enviarJson(res, 200, { nome });
    if (metodo === 'GET' && pathname === '/api/dados') {
      return enviarJson(res, 200, { dados: store.get(), erro: store.erro() });
    }
    if (metodo === 'GET' && pathname === '/api/hoje') {
      const dia = url.searchParams.get('dia') || localDate();
      if (!/^\d{4}-\d{2}-\d{2}$/.test(dia)) throw new HttpErro(400, 'Parâmetro "dia" inválido.');
      const dados = store.get();
      const fim = addDays(dia, 7);
      const proximos = (dados.tarefas || [])
        .filter((t) => t.data > dia && t.data <= fim)
        .sort((a, b) => (a.data < b.data ? -1 : a.data > b.data ? 1 : 0));
      return enviarJson(res, 200, { dia, tarefas: tarefasDoDia(dados, dia), proximos });
    }
    if (metodo === 'GET' && pathname === '/api/inicio') return enviarJson(res, 200, resumoInicio(store.get(), localDate()));
    if (metodo === 'GET' && pathname === '/api/wallpaper') {
      return enviarJson(res, 200, {
        ...visaoWallpaper(store.get(), localDate()),
        github: github.get(),
        erro: store.erro(),
      });
    }
    if (metodo === 'POST' && pathname.startsWith('/api/op/')) {
      let op;
      try { op = decodeURIComponent(pathname.slice('/api/op/'.length)); } catch { throw new HttpErro(400, 'Caminho inválido.'); }
      const args = await lerJson(req);
      if (OPS_SO_POR_ROTA.has(op)) throw new HttpErro(400, `A operação ${op} só funciona pela rota /api/foto.`);
      const dados = store.aplicar(op, args && typeof args === 'object' ? args : {});
      return enviarJson(res, 200, { dados });
    }
    if (metodo === 'GET' && pathname === '/api/docs') return enviarJson(res, 200, listarDocs(caminhos.documentos));
    if (metodo === 'GET' && pathname === '/api/doc') {
      const texto = lerDoc(caminhos.documentos, url.searchParams.get('caminho'));
      res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' });
      return res.end(texto);
    }
    if (metodo === 'PUT' && pathname === '/api/doc') {
      const buf = await lerCorpo(req, LIMITE_JSON * 4);
      salvarDoc(caminhos.documentos, url.searchParams.get('caminho'), buf.toString('utf8'));
      res.writeHead(204);
      return res.end();
    }
    if (metodo === 'POST' && pathname === '/api/foto') return foto(req, res);
    if (metodo === 'DELETE' && pathname === '/api/foto') return removerFoto(url, res);
    if (metodo === 'GET' && pathname.startsWith('/fundo/')) {
      let arq;
      try { arq = decodeURIComponent(pathname.slice('/fundo/'.length)); } catch { arq = null; }
      const abs = arquivoDaGaleria(arq);
      if (!abs) return enviarJson(res, 404, { erro: 'Foto não encontrada.' });
      return servirArquivo(res, abs, 'public, max-age=86400');
    }
    if (metodo === 'GET' && pathname === '/api/eventos') return eventos(req, res);
    return enviarJson(res, 404, { erro: 'Rota não encontrada.' });
  }

  const server = http.createServer(async (req, res) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    try {
      const porta = server.address().port;
      const hostOk = [`127.0.0.1:${porta}`, `localhost:${porta}`];
      if (!hostOk.includes(String(req.headers.host || '').toLowerCase())) {
        throw new HttpErro(403, 'Host não permitido.');
      }
      const origem = req.headers.origin;
      if (req.method !== 'GET' && req.method !== 'HEAD' && origem !== undefined
        && !hostOk.some((h) => origem === `http://${h}`)) {
        throw new HttpErro(403, 'Origem não permitida.');
      }
      let url;
      try { url = new URL(req.url, 'http://127.0.0.1'); } catch { throw new HttpErro(400, 'URL inválida.'); }
      await rotear(req, res, url);
    } catch (e) {
      const status = e instanceof HttpErro ? e.status
        : (e instanceof OpError || e instanceof DocError) ? 400 : 500;
      if (status === 500) log(`erro: ${e.stack || e.message}`);
      if (res.headersSent) return res.end();
      enviarJson(res, status, { erro: status === 500 ? 'Erro interno.' : e.message });
    }
  });

  let fechou = false;
  const fechar = () => {
    if (fechou) return Promise.resolve();
    fechou = true;
    clearInterval(ping);
    for (const res of clientes) { try { res.end(); } catch { /* ignora */ } }
    clientes.clear();
    github.parar();
    store.fechar();
    return new Promise((resolve) => {
      server.close(() => resolve());
      server.closeAllConnections?.();
    });
  };

  return new Promise((resolve, reject) => {
    server.once('error', (err) => {
      clearInterval(ping);
      github.parar();
      store.fechar();
      reject(err);
    });
    server.listen(port, '127.0.0.1', () => {
      const url = `http://127.0.0.1:${server.address().port}/`;
      github.iniciar();
      log(`servidor iniciado em ${url} (dados em ${dataDir})`);
      resolve({ url, fechar });
    });
  });
}

// ---------- execução direta ----------
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const cfg = loadConfig();
  // Rodando oculto (wscript) não há console: qualquer erro não tratado vai para o log antes de sair.
  const fatal = (tipo) => (e) => {
    registrarNoLog(cfg.dataDir, `erro fatal (${tipo}): ${e?.stack || e}`);
    console.error(`painel-dev: erro fatal (${tipo})`, e);
    process.exit(1);
  };
  process.on('uncaughtException', fatal('uncaughtException'));
  process.on('unhandledRejection', fatal('unhandledRejection'));
  try {
    const srv = await criarServidor(cfg);
    console.log(`painel-dev em ${srv.url}`);
    const sair = () => srv.fechar().finally(() => process.exit(0));
    process.on('SIGINT', sair);
    process.on('SIGTERM', sair);
  } catch (e) {
    if (aoErroDeEscuta(e) === 'ja-rodando') {
      const msg = `painel-dev já está rodando na porta ${cfg.port}`;
      console.log(msg);
      registrarNoLog(cfg.dataDir, msg);
      process.exit(0);
    }
    registrarNoLog(cfg.dataDir, `falha ao iniciar (${e.message})`);
    console.error(`painel-dev: falha ao iniciar (${e.message})`);
    process.exit(1);
  }
}
