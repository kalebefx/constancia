// Servidor HTTP local: API JSON, SSE, arquivos estáticos e inicialização.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { randomBytes } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { loadConfig, configExiste, gravarConfig, pastaDocumentos, CAMINHO_CONFIG } from './config.js';
import { localDate, addDays, localIsoTimestamp } from './dates.js';
import { OpError, tarefasDoDia, visaoWallpaper, resumoInicio, normalizarAparencia, nomeDeFotoValido, MAX_FOTOS } from './ops.js';
import { createStore } from './store.js';
import { createGithub } from './github.js';
import { createSistemas } from './sistemas.js';
import { interpretarCaptura } from './captura.js';
import { resumoSemana, relatorioMarkdown } from './semana.js';
import { dadosIniciais } from '../scripts/seed.js';
import { caminhosDe, migrarLayout, garantirEstrutura } from './caminhos.js';
import { listarDocs, lerDoc, salvarDoc, DocError } from './docs.js';
import { renomearComRetentativa } from './arquivos.js';
import { createMidia } from './midia.js';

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

function enviarJson(res, status, corpo, extra = {}) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...extra });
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

const utf8Estrito = new TextDecoder('utf-8', { fatal: true });
function decodificarUtf8(buf) {
  try { return utf8Estrito.decode(buf); } catch { throw new HttpErro(400, 'corpo não é UTF-8 válido'); }
}

async function lerJson(req) {
  const tipo = String(req.headers['content-type'] || '').split(';')[0].trim().toLowerCase();
  if (tipo !== 'application/json') throw new HttpErro(415, 'Content-Type deve ser application/json.');
  const buf = await lerCorpo(req, LIMITE_JSON);
  if (buf.length === 0) return {};
  const textoJson = decodificarUtf8(buf);
  try {
    return JSON.parse(textoJson);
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
    if (!dataDir || !fs.existsSync(dataDir)) return; // pasta errada: não inventa uma
    const { log } = caminhosDe(dataDir);
    fs.mkdirSync(path.dirname(log), { recursive: true });
    fs.appendFileSync(log, `${localIsoTimestamp()} ${msg}\n`);
  } catch { /* log nunca derruba */ }
}

const BLOCOS_CHAVES = Object.keys(normalizarAparencia({}).blocos);
const RE_GITHUB = /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})$/;
const MSG_PENDENTE = { erro: 'configuração pendente', configurar: true, tentarEmMs: 30000 };

// O que o verificador de sistemas precisa saber de cada projeto que tem `sistema`.
function listaDeSistemas(dados) {
  return (dados.projetos || [])
    .filter((p) => p && p.sistema && (p.status ?? 'ativo') !== 'arquivado')
    .map((p) => ({
      projetoId: p.id,
      urls: Array.isArray(p.sistema.urls) ? p.sistema.urls : [],
      ...(p.sistema.repo ? { repo: p.sistema.repo } : {}),
    }));
}

function padraoDaConfiguracao() {
  return {
    nome: '',
    githubUser: '',
    dataDir: path.join(pastaDocumentos(), 'Constância'),
    exemplo: false,
    blocos: Object.fromEntries(BLOCOS_CHAVES.map((k) => [k, true])),
  };
}

// Pastas onde nunca se guarda dados: raiz de disco, Windows, Arquivos de Programas, a pasta do código e caminhos de rede.
function pastaProibida(bruto, abs) {
  if (bruto.includes('\0')) return 'caminho inválido';
  if (/^[\\/]{2}/.test(bruto)) return 'caminhos de rede (\\\\servidor) não são aceitos; use uma pasta deste computador';
  if (bruto.split(/[\\/]+/).includes('..')) return 'o caminho não pode ter ".."';
  if (path.parse(abs).root === abs) return 'não use a raiz do disco; crie uma pasta (ex.: Documentos\\Constância)';
  // Confere o caminho como digitado e o caminho real (nomes 8.3 como PROGRA~1 e junções/links não escapam).
  const reais = [abs, realDoMaisProximo(abs)];
  const dentroDe = (base) => {
    if (!base) return false;
    const bases = [path.resolve(base), realDoMaisProximo(path.resolve(base))];
    return reais.some((r) => bases.some((b) => {
      const rel = path.relative(b, r);
      return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel));
    }));
  };
  const e = process.env;
  const sistema = [e.SystemRoot, e.windir, e.ProgramFiles, e['ProgramFiles(x86)'], e.ProgramW6432, e.ProgramData];
  if (sistema.some(dentroDe)) return 'pasta do sistema (Windows ou Arquivos de Programas) não serve para guardar dados';
  if (dentroDe(RAIZ)) return 'não use a pasta do código do Constância; escolha outra';
  return null;
}

// realpath do ancestral mais próximo que já existe + o resto do caminho (a pasta pode ainda não existir).
function realDoMaisProximo(abs) {
  let atual = abs;
  const resto = [];
  for (;;) {
    try {
      return path.join(fs.realpathSync.native(atual), ...resto.reverse());
    } catch {
      const pai = path.dirname(atual);
      if (pai === atual) return abs;
      resto.push(path.basename(atual));
      atual = pai;
    }
  }
}

// Confere o corpo do assistente / da reconfiguração; devolve os valores já limpos.
// Com `atual` (já configurado), o que faltar no corpo fica como está.
function validarConfiguracao(a, atual = null) {
  if (!a || typeof a !== 'object' || Array.isArray(a)) throw new HttpErro(400, 'Corpo inválido.');
  const nome = a.nome === undefined ? (atual ? atual.nome : '') : a.nome;
  if (typeof nome !== 'string') throw new HttpErro(400, 'nome deve ser texto.');
  const gh = a.githubUser === undefined ? (atual ? atual.githubUser : '') : (a.githubUser === null ? '' : a.githubUser);
  if (typeof gh !== 'string') throw new HttpErro(400, 'githubUser deve ser texto.');
  const usuario = gh.trim();
  if (usuario && !RE_GITHUB.test(usuario)) throw new HttpErro(400, 'Usuário do GitHub inválido (só letras, números e hífen).');
  let dataDir;
  if (a.dataDir === undefined && atual) {
    dataDir = atual.dataDir;
  } else {
    const bruto = typeof a.dataDir === 'string' ? a.dataDir.trim() : '';
    if (!bruto || bruto.includes('\0') || !path.isAbsolute(bruto)) {
      throw new HttpErro(400, 'Escolha uma pasta de dados com caminho completo (ex.: C:\\Users\\voce\\Documents\\Constância).');
    }
    dataDir = path.resolve(bruto);
    const proibida = pastaProibida(bruto, dataDir);
    if (proibida) throw new HttpErro(400, `Pasta de dados não aceita: ${proibida}.`);
  }
  const exemplo = a.exemplo === undefined ? false : a.exemplo;
  if (typeof exemplo !== 'boolean') throw new HttpErro(400, 'exemplo deve ser verdadeiro ou falso.');
  let blocos;
  if (a.blocos !== undefined) {
    if (!a.blocos || typeof a.blocos !== 'object' || Array.isArray(a.blocos)) throw new HttpErro(400, 'blocos deve ser um objeto.');
    blocos = {};
    for (const [k, v] of Object.entries(a.blocos)) {
      if (!BLOCOS_CHAVES.includes(k)) throw new HttpErro(400, `Bloco desconhecido: ${k}.`);
      if (typeof v !== 'boolean') throw new HttpErro(400, `blocos.${k} deve ser verdadeiro ou falso.`);
      blocos[k] = v;
    }
  }
  return { nome: nome.trim().slice(0, 40), githubUser: usuario, dataDir, exemplo, blocos };
}

// Nomes dos arquivos que a migração deixou em fotos/ (ex.: 'wallpaper/a.png -> fotos/a-2.png').
function fotosMigradas(movidos) {
  return movidos.map((m) => m.slice(m.lastIndexOf(' -> ') + 4)).filter((d) => d.startsWith('fotos/')).map((d) => d.slice(6));
}

function dadosVazios(blocos) {
  return {
    versao: 1,
    projetos: [],
    tarefas: [],
    recorrentes: [],
    recorrentesFeitas: {},
    aparencia: { fotos: [], foto: null, escurecer: 0.45, troca: 'desligada', ...(blocos ? { blocos } : {}) },
  };
}

function gravarDadosNovos(arquivo, dados) {
  const tmp = `${arquivo}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(dados, null, 2) + '\n');
  renomearComRetentativa(tmp, arquivo);
}

// Mídia inerte: o padrão de quem não passa `midia` (testes). Só a execução direta liga o ajudante do Windows.
const MIDIA_INERTE = {
  get: () => ({
    disponivel: false, tocando: false, app: null, titulo: null, artista: null, album: null,
    posicaoS: null, duracaoS: null, temCapa: false, capaVersao: null, atualizadoEm: null,
  }),
  capa: () => null,
  comando: async () => ({ ok: false, msg: 'mídia indisponível' }),
  iniciar() {}, parar() {}, onMudou: () => () => {},
};
const COMANDOS_MIDIA = new Set(['tocarPausar', 'proxima', 'anterior']);

export function criarServidor({ dataDir, docsDir = '', githubUser = '', nome = '', port, fetchFn, configPath, midia = MIDIA_INERTE } = {}) {
  // Valores em uso: o assistente de boas-vindas troca tudo isto sem reiniciar o processo.
  let cfg = { dataDir, docsDir, githubUser, nome };
  // Modo configuração: só quando o chamador informa onde fica o config.json e ele não existe.
  let configurado = !(configPath && !configExiste(configPath));
  let configurando = false;
  let fechou = false;
  let caminhos = null;
  let store = null;
  let github = null;
  let sistemas = null;
  const soltar = []; // cancelamentos das inscrições no store atual
  const log = (msg) => registrarNoLog(cfg.dataDir, msg);

  const clientes = new Set();
  const avisar = () => {
    for (const res of clientes) {
      try { res.write('event: mudou\ndata: {}\n\n'); } catch { clientes.delete(res); }
    }
  };

  // "Tocando agora": evento próprio (`midia`), separado do `mudou`.
  const avisarMidia = (estado) => {
    const msg = `event: midia
data: ${JSON.stringify(estado)}

`;
    for (const res of clientes) {
      try { res.write(msg); } catch { clientes.delete(res); }
    }
  };
  const soltarMidia = midia.onMudou(avisarMidia);

  // Tudo o que depende da pasta de dados. Roda na subida normal ou ao concluir o assistente.
  function iniciarModoNormal(jaMigradosEmFotos = [], migrar = true) {
    const { dataDir, docsDir, githubUser } = cfg;
    caminhos = caminhosDe(dataDir, docsDir);
    store = createStore(dataDir, { log, backupsDir: caminhos.backups });
    // Layout v1 -> v2 e pastas que faltam: só com dados.json carregado (pasta errada ou arquivo quebrado não são tocados).
    const migradosEmFotos = new Set(jaMigradosEmFotos); // não entram na limpeza de órfãs desta subida (ex.: cópia de conflito fundo-xxxx-2.jpg)
    if (!store.erro()) {
      try {
        const avisos = [];
        const movidos = !migrar ? [] : migrarLayout(dataDir, (m) => avisos.push(m));
        for (const m of avisos) log(m); // depois da migração: o log antigo já está no lugar novo
        if (movidos.length) log(`layout migrado: ${movidos.length} item(ns) movido(s) para a estrutura nova`);
        for (const n of fotosMigradas(movidos)) migradosEmFotos.add(n);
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
        if (/^fundo-.+\.(jpg|png|webp)$/.test(n) && !na.has(n) && !migradosEmFotos.has(n)) apagar(pasta, n, 'arquivo órfão');
        else if (n.endsWith('.tmp')) apagar(pasta, n, 'temporário');
      }
      for (const e of fs.readdirSync(dataDir, { withFileTypes: true })) {
        if (e.isFile() && e.name.endsWith('.tmp')) apagar(dataDir, e.name, 'temporário');
      }
    } catch (e) { log(`aviso: limpeza inicial não feita (${e.message})`); }
    github = createGithub({
      user: githubUser,
      cacheFile: caminhos.cacheGithub,
      fetchFn,
      log,
    });
    sistemas = createSistemas({ cacheFile: caminhos.cacheSistemas, fetchFn, log });
    soltar.push(store.onChange(avisar));
    github.onAtualizado(avisar);
    sistemas.onAtualizado(avisar);

    // A lista de sistemas acompanha o dados.json; mudou de verdade -> já confere de novo.
    let assinatura = null;
    const sincronizar = (dados) => {
      const lista = listaDeSistemas(dados || {});
      const nova = JSON.stringify(lista);
      if (nova === assinatura) return;
      const primeira = assinatura === null;
      assinatura = nova;
      sistemas.definir(lista);
      if (!primeira && !fechou) Promise.resolve(sistemas.atualizar()).catch(() => {});
    };
    sincronizar(store.get());
    soltar.push(store.onChange(sincronizar));
  }

  function iniciarServicos() {
    github.iniciar();
    sistemas.iniciar();
    midia.iniciar();
  }

  function pararServicos() {
    for (const f of soltar.splice(0)) { try { f(); } catch { /* ignora */ } }
    sistemas?.parar();
    github?.parar();
    midia.parar();
    store?.fechar();
  }

  if (configurado) iniciarModoNormal();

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
    if (!fs.existsSync(cfg.dataDir)) throw new HttpErro(400, `Pasta de dados não encontrada (${cfg.dataDir}): confira o config.json ou rode npm run seed.`);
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

  // Captura rápida: sempre devolve a interpretação; com confirmar:true e ok, também aplica a operação.
  async function capturar(req, res) {
    const a = await lerJson(req);
    const corpo = a && typeof a === 'object' && !Array.isArray(a) ? a : {};
    const interpretacao = interpretarCaptura(corpo.texto, { projetos: store.get().projetos || [], hoje: localDate() });
    if (corpo.confirmar !== true) return enviarJson(res, 200, { interpretacao });
    if (!interpretacao.ok) throw new HttpErro(400, interpretacao.motivo);
    const dados = store.aplicar(interpretacao.op, interpretacao.args);
    enviarJson(res, 200, { interpretacao, dados });
  }

  // relatorios/<hoje>.md: nunca sobrescreve um relatório que já existe.
  function gerarRelatorio(res) {
    const hoje = localDate();
    const destino = path.join(caminhos.relatorios, `${hoje}.md`);
    if (fs.existsSync(destino)) throw new HttpErro(409, `Já existe o relatório de hoje (relatorios/${hoje}.md).`);
    fs.mkdirSync(caminhos.relatorios, { recursive: true });
    const tmp = `${destino}.tmp`;
    fs.writeFileSync(tmp, relatorioMarkdown(resumoSemana(store.get(), hoje)));
    renomearComRetentativa(tmp, destino);
    enviarJson(res, 200, { caminho: destino, relativo: `relatorios/${hoje}.md` });
  }

  function configuracaoAtual() {
    const padrao = padraoDaConfiguracao();
    return configurado
      ? { configurado: true, atual: { nome: cfg.nome, githubUser: cfg.githubUser, dataDir: cfg.dataDir, blocos: normalizarAparencia(store.get().aparencia).blocos }, padrao }
      : { configurado: false, padrao };
  }

  // Cria o que falta na pasta escolhida. Só migra o layout antigo se a pasta já é uma pasta de dados (tem dados.json).
  function prepararPasta(v) {
    try {
      fs.mkdirSync(v.dataDir, { recursive: true });
      if (!fs.statSync(v.dataDir).isDirectory()) throw new Error('não é uma pasta');
    } catch (e) {
      throw new HttpErro(400, `Não consegui usar a pasta ${v.dataDir} (${e.code || e.message}). Escolha outra.`);
    }
    try {
      const arquivo = path.join(v.dataDir, 'dados.json');
      const tinhaDados = fs.existsSync(arquivo);
      const migrados = tinhaDados ? fotosMigradas(migrarLayout(v.dataDir, (m) => registrarNoLog(v.dataDir, m))) : [];
      garantirEstrutura(v.dataDir);
      // Pasta que já tem dados.json (instalação anterior): mantém, não sobrescreve.
      if (!tinhaDados) {
        const dados = v.exemplo ? dadosIniciais() : dadosVazios();
        if (v.blocos) dados.aparencia = { ...dados.aparencia, blocos: v.blocos };
        gravarDadosNovos(arquivo, dados);
      }
      return { migrados, tinhaDados };
    } catch (e) {
      throw new HttpErro(400, `Não consegui preparar a pasta ${v.dataDir} (${e.code || e.message}).`);
    }
  }

  function gravarConfigDe(c) {
    try {
      gravarConfig(configPath, { nome: c.nome, githubUser: c.githubUser, dataDir: c.dataDir });
    } catch (e) {
      throw new HttpErro(500, `Não consegui gravar o config.json (${e.code || e.message}).`);
    }
  }

  // Para os serviços da pasta atual e sobe os da nova. Se a subida falhar, volta ao estado anterior.
  function ligar(novo, migrados = [], migrar = true) {
    const anterior = cfg;
    pararServicos();
    cfg = novo;
    try {
      iniciarModoNormal(migrados, migrar);
      iniciarServicos();
    } catch (e) {
      log(`erro ao iniciar com a pasta ${novo.dataDir}: ${e.message}`);
      pararServicos();
      cfg = anterior;
      if (configurado) { try { iniciarModoNormal(); iniciarServicos(); } catch { pararServicos(); } }
      throw new HttpErro(500, 'Não consegui iniciar com essa configuração.');
    }
  }

  // Assistente de boas-vindas (primeiro uso) e reconfiguração (já configurado, sem mudar a pasta ou mudando para outra válida).
  async function configurar(req, res) {
    if (fechou) throw new HttpErro(503, 'Servidor encerrando.');
    if (!configPath) throw new HttpErro(409, 'O Constância já está configurado. Para mudar, edite o config.json e reinicie.');
    const corpo = await lerJson(req);
    const v = validarConfiguracao(corpo, configurado ? cfg : null);
    if (configurando) throw new HttpErro(409, 'Configuração em andamento.');
    configurando = true;
    let mudouPasta = false;
    try {
      if (!configurado) {
        const { migrados, tinhaDados } = prepararPasta(v);
        gravarConfigDe(v);
        try {
          ligar({ dataDir: v.dataDir, docsDir: '', githubUser: v.githubUser, nome: v.nome }, migrados, tinhaDados);
        } catch (e) {
          fs.rmSync(configPath, { force: true }); // continua em modo configuração
          throw e;
        }
        configurado = true;
        log(`configuração concluída (dados em ${cfg.dataDir})`);
      } else {
        const anterior = cfg;
        const mesmaPasta = path.relative(anterior.dataDir, v.dataDir) === '';
        const novo = { dataDir: v.dataDir, docsDir: mesmaPasta ? anterior.docsDir : '', githubUser: v.githubUser, nome: v.nome };
        if (!mesmaPasta) {
          const { migrados, tinhaDados } = prepararPasta(v);
          gravarConfigDe(v);
          try { ligar(novo, migrados, tinhaDados); } catch (e) { gravarConfigDe(anterior); throw e; }
          mudouPasta = true;
        } else {
          gravarConfigDe(v);
          if (novo.githubUser !== anterior.githubUser) { // o usuário do GitHub só vale na criação do cliente
            try { ligar(novo); } catch (e) { gravarConfigDe(anterior); throw e; }
          } else cfg = novo;
        }
        if (v.blocos && !store.erro()) store.aplicar('definirAparencia', { blocos: v.blocos });
        log(`configuração atualizada (dados em ${cfg.dataDir})`);
      }
      avisar();
    } finally {
      configurando = false;
    }
    enviarJson(res, 200, { configurado: true, nome: cfg.nome, githubUser: cfg.githubUser, dataDir: cfg.dataDir, mudouPasta });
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
    if (metodo === 'GET' && pathname === '/api/saude') return enviarJson(res, 200, { ok: true, versao: VERSAO, configurado });
    if (pathname === '/api/configuracao') {
      if (metodo === 'GET') return enviarJson(res, 200, configuracaoAtual());
      if (metodo === 'POST') return configurar(req, res);
    }
    // Modo configuração: nada que dependa da pasta de dados funciona ainda.
    if (!configurado && (pathname.startsWith('/api/') || pathname.startsWith('/fundo/'))) {
      return enviarJson(res, 503, MSG_PENDENTE, { 'Retry-After': '30' });
    }
    if (metodo === 'GET' && pathname === '/api/config') return enviarJson(res, 200, { nome: cfg.nome, configurado: true });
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
      const visao = visaoWallpaper(store.get(), localDate());
      const aoVivo = sistemas.get();
      return enviarJson(res, 200, {
        ...visao,
        sistemas: visao.sistemas.map((s) => ({ ...s, ao_vivo: aoVivo[s.projetoId] ?? { estado: 'verificando' } })),
        github: github.get(),
        erro: store.erro(),
      });
    }
    if (metodo === 'GET' && pathname === '/api/midia') return enviarJson(res, 200, midia.get());
    if (metodo === 'GET' && pathname === '/api/midia/capa') {
      const c = midia.capa();
      if (!c) return enviarJson(res, 404, { erro: 'Sem capa.' });
      res.writeHead(200, { 'Content-Type': c.tipo, 'Content-Length': c.bytes.length, 'Cache-Control': 'no-store' });
      return res.end(c.bytes);
    }
    if (metodo === 'POST' && pathname.startsWith('/api/midia/')) {
      const cmd = pathname.slice('/api/midia/'.length);
      if (!COMANDOS_MIDIA.has(cmd)) return enviarJson(res, 404, { erro: 'Comando de mídia desconhecido.' });
      await lerJson(req);
      const r = await midia.comando(cmd);
      return r.ok ? enviarJson(res, 200, { ok: true }) : enviarJson(res, 409, { ok: false, erro: r.msg });
    }
    if (metodo === 'GET' && pathname === '/api/sistemas') return enviarJson(res, 200, { sistemas: sistemas.get() });
    if (metodo === 'GET' && pathname === '/api/semana') return enviarJson(res, 200, resumoSemana(store.get(), localDate()));
    if (metodo === 'POST' && pathname === '/api/semana/relatorio') {
      await lerJson(req);
      return gerarRelatorio(res);
    }
    if (metodo === 'POST' && pathname === '/api/captura') return capturar(req, res);
    if (metodo === 'POST' && pathname.startsWith('/api/op/')) {
      let op;
      try { op = decodeURIComponent(pathname.slice('/api/op/'.length)); } catch { throw new HttpErro(400, 'Caminho inválido.'); }
      const args = await lerJson(req);
      if (OPS_SO_POR_ROTA.has(op)) throw new HttpErro(400, `A operação ${op} só funciona pela rota /api/foto.`);
      const dados = store.aplicar(op, args && typeof args === 'object' ? args : {});
      return enviarJson(res, 200, { dados });
    }
    if (metodo === 'GET' && pathname === '/api/docs') {
      semPastaDocs();
      const lista = listarDocs(caminhos.documentos);
      if (!cfg.docsDir && fs.existsSync(caminhos.relatorios)) {
        for (const d of listarDocs(caminhos.relatorios)) lista.push({ caminho: `relatorios/${d.caminho}`, pasta: d.pasta ? `relatorios/${d.pasta}` : 'relatorios' });
        lista.sort((a, b) => (a.caminho < b.caminho ? -1 : a.caminho > b.caminho ? 1 : 0));
      }
      return enviarJson(res, 200, lista);
    }
    if (metodo === 'GET' && pathname === '/api/doc') {
      semPastaDocs();
      const alvo = alvoDoc(url.searchParams.get('caminho'));
      const texto = lerDoc(alvo.root, alvo.caminho);
      res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' });
      return res.end(texto);
    }
    if (metodo === 'PUT' && pathname === '/api/doc') {
      semPastaDocs();
      const buf = await lerCorpo(req, LIMITE_JSON * 4);
      const alvo = alvoDoc(url.searchParams.get('caminho'));
      salvarDoc(alvo.root, alvo.caminho, decodificarUtf8(buf));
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

  // Com o layout padrão, relatorios/ aparece junto dos documentos (prefixo "relatorios/").
  function alvoDoc(caminho) {
    if (!cfg.docsDir && typeof caminho === 'string' && caminho.startsWith('relatorios/')) {
      return { root: caminhos.relatorios, caminho: caminho.slice('relatorios/'.length) };
    }
    return { root: caminhos.documentos, caminho };
  }
  function semPastaDocs() {
    let ok = false;
    try { ok = fs.statSync(caminhos.documentos).isDirectory(); } catch { ok = false; }
    if (!ok) throw new HttpErro(404, 'A pasta de documentos não foi encontrada. Confira o caminho nas configurações.');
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
      enviarJson(res, status, { erro: status === 500 && !(e instanceof HttpErro) ? 'Erro interno.' : e.message });
    }
  });

  const fechar = () => {
    if (fechou) return Promise.resolve();
    fechou = true;
    clearInterval(ping);
    soltarMidia();
    for (const res of clientes) { try { res.end(); } catch { /* ignora */ } }
    clientes.clear();
    pararServicos();
    return new Promise((resolve) => {
      server.close(() => resolve());
      server.closeAllConnections?.();
    });
  };

  return new Promise((resolve, reject) => {
    server.once('error', (err) => {
      clearInterval(ping);
      soltarMidia();
      pararServicos();
      reject(err);
    });
    server.listen(port, '127.0.0.1', () => {
      const url = `http://127.0.0.1:${server.address().port}/`;
      if (configurado) iniciarServicos();
      log(`servidor iniciado em ${url}${configurado ? ` (dados em ${cfg.dataDir})` : ' (modo configuração)'}`);
      resolve({ url, fechar });
    });
  });
}

// ---------- execução direta ----------
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const cfg = loadConfig();
  // PAINEL_DATA_DIR no ambiente = configuração feita à mão: não entra no modo configuração.
  const configPath = process.env.PAINEL_DATA_DIR ? undefined : CAMINHO_CONFIG;
  // Rodando oculto (wscript) não há console: qualquer erro não tratado vai para o log antes de sair.
  const fatal = (tipo) => (e) => {
    registrarNoLog(cfg.dataDir, `erro fatal (${tipo}): ${e?.stack || e}`);
    console.error(`painel-dev: erro fatal (${tipo})`, e);
    process.exit(1);
  };
  process.on('uncaughtException', fatal('uncaughtException'));
  process.on('unhandledRejection', fatal('unhandledRejection'));
  try {
    const midia = createMidia({ log: (m) => registrarNoLog(cfg.dataDir, m) });
    const srv = await criarServidor({ ...cfg, configPath, midia });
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
