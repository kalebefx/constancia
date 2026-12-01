// Layout da pasta de dados (spec 8.1) e migração do layout da versão 1.
import fs from 'node:fs';
import path from 'node:path';

export function caminhosDe(dataDir, docsDir = '') {
  const raiz = path.resolve(dataDir);
  const interno = path.join(raiz, '.constancia');
  return {
    raiz,
    dados: path.join(raiz, 'dados.json'),
    registro: path.join(raiz, 'registro.jsonl'),
    leiame: path.join(raiz, 'LEIA-ME.md'),
    documentos: docsDir ? path.resolve(docsDir) : path.join(raiz, 'documentos'),
    relatorios: path.join(raiz, 'relatorios'),
    fotos: path.join(raiz, 'fotos'),
    interno,
    cacheGithub: path.join(interno, 'cache', 'github.json'),
    cacheSistemas: path.join(interno, 'cache', 'sistemas.json'),
    log: path.join(interno, 'logs', 'constancia.log'),
    backups: path.join(interno, 'backups'),
  };
}

// Nome livre ao lado de `destino`: foto.jpg -> foto-2.jpg, foto-3.jpg...
function destinoLivre(destino) {
  if (!fs.existsSync(destino)) return destino;
  const { dir, name, ext } = path.parse(destino);
  for (let i = 2; ; i++) {
    const candidato = path.join(dir, `${name}-${i}${ext}`);
    if (!fs.existsSync(candidato)) return candidato;
  }
}

function mover(origem, destino) {
  try {
    fs.renameSync(origem, destino);
  } catch (e) {
    if (e.code !== 'EXDEV') throw e;
    fs.copyFileSync(origem, destino, fs.constants.COPYFILE_EXCL);
    fs.rmSync(origem);
  }
}

/**
 * Leva a pasta do layout v1 para o v2. Nunca sobrescreve: em conflito guarda os dois (sufixo -2).
 * Idempotente. Devolve a lista do que foi movido.
 */
export function migrarLayout(dataDir, log = () => {}) {
  const c = caminhosDe(dataDir);
  const movidos = [];
  if (!fs.existsSync(c.raiz)) return movidos;
  const rel = (p) => path.relative(c.raiz, p).split(path.sep).join('/');
  const registrar = (de, para) => {
    const msg = `${rel(de)} -> ${rel(para)}`;
    movidos.push(msg);
    try { log(`[migração] ${msg}`); } catch { /* log nunca derruba */ }
  };
  const arquivo = (p) => { try { return fs.statSync(p).isFile(); } catch { return false; } };
  const tentar = (de, fn) => {
    try { fn(); } catch (e) { try { log(`[migração] não consegui mover ${rel(de)} (${e.code || e.message})`); } catch { /* idem */ } }
  };

  // Arquivos soltos de nome fixo.
  const unico = [[path.join(c.raiz, 'github-cache.json'), c.cacheGithub]];
  for (const [de, para] of unico) {
    if (!arquivo(de)) continue;
    tentar(de, () => {
      fs.mkdirSync(path.dirname(para), { recursive: true });
      const alvo = destinoLivre(para);
      mover(de, alvo);
      registrar(de, alvo);
    });
  }

  // Log antigo: acrescenta ao novo (se existir) para não perder a ordem do histórico.
  const logVelho = path.join(c.raiz, 'painel-dev.log');
  if (arquivo(logVelho)) {
    tentar(logVelho, () => {
      fs.mkdirSync(path.dirname(c.log), { recursive: true });
      if (fs.existsSync(c.log)) {
        fs.appendFileSync(c.log, fs.readFileSync(logVelho));
        fs.rmSync(logVelho);
      } else {
        mover(logVelho, c.log);
      }
      registrar(logVelho, c.log);
    });
  }

  // Cópias de segurança soltas na raiz.
  let nomes = [];
  try { nomes = fs.readdirSync(c.raiz); } catch { /* sem leitura: nada a migrar */ }
  for (const n of nomes) {
    if (!/^dados\.json\.(invalido|antes)-/.test(n)) continue;
    const de = path.join(c.raiz, n);
    if (!arquivo(de)) continue;
    tentar(de, () => {
      fs.mkdirSync(c.backups, { recursive: true });
      const alvo = destinoLivre(path.join(c.backups, n));
      mover(de, alvo);
      registrar(de, alvo);
    });
  }

  // wallpaper/ -> fotos/
  const velhaFotos = path.join(c.raiz, 'wallpaper');
  let fotos = [];
  try { fotos = fs.readdirSync(velhaFotos, { withFileTypes: true }); } catch { /* não existe */ }
  for (const e of fotos) {
    if (!e.isFile()) continue;
    const de = path.join(velhaFotos, e.name);
    tentar(de, () => {
      fs.mkdirSync(c.fotos, { recursive: true });
      const alvo = destinoLivre(path.join(c.fotos, e.name));
      mover(de, alvo);
      registrar(de, alvo);
    });
  }
  try { fs.rmdirSync(velhaFotos); } catch { /* vazia só se tudo saiu; senão fica */ }

  return movidos;
}

const LEIA_ME = `# Pasta de dados do Constância

Esta pasta guarda tudo o que o Constância sabe sobre você. Os arquivos são seus: pode abrir, copiar e editar à mão.

- **dados.json**: projetos, etapas, prazos, tarefas e aparência. É o arquivo principal. Se editar à mão, mantenha o JSON válido; se ficar com erro, o painel guarda uma cópia antes de gravar por cima.
- **registro.jsonl**: uma linha por alteração feita pelo painel ou pelo assistente (histórico).
- **documentos/**: suas anotações em Markdown (.md), mostradas na aba de documentos do painel.
- **relatorios/**: relatórios gerados pelo Constância (por exemplo, o resumo da semana).
- **fotos/**: imagens da galeria do papel de parede.
- **.constancia/**: arquivos internos (cache, logs e cópias de segurança). Não precisa mexer aqui.
  - **cache/**: respostas guardadas de GitHub e sistemas, para o painel abrir rápido.
  - **logs/**: o log do servidor (constancia.log), útil para investigar problemas.
  - **backups/**: cópias de segurança do dados.json.

Para fazer backup, copie esta pasta inteira.
`;

/** Cria o que falta do layout (e o LEIA-ME, só se ainda não existir). */
export function garantirEstrutura(dataDir, docsDir = '') {
  const c = caminhosDe(dataDir, docsDir);
  const dirs = [c.relatorios, c.fotos, path.dirname(c.cacheGithub), path.dirname(c.log), c.backups];
  if (!docsDir) dirs.push(c.documentos);
  for (const d of dirs) fs.mkdirSync(d, { recursive: true });
  try {
    fs.writeFileSync(c.leiame, LEIA_ME, { flag: 'wx' });
  } catch (e) {
    if (e.code !== 'EEXIST') throw e;
  }
}
