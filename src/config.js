import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join, dirname } from 'node:path';
import os from 'node:os';

const RAIZ = join(dirname(fileURLToPath(import.meta.url)), '..');

const padrao = () => ({
  dataDir: join(os.homedir(), 'Desktop', 'Assistente Pessoal'),
  port: 3000,
  githubUser: '', // vazio = bloco do GitHub desligado
  nome: '', // vazio = saudação sem nome
  docsDir: '', // vazio = <dataDir>/documentos
});

function lerArquivo(caminho) {
  try {
    const obj = JSON.parse(readFileSync(caminho, 'utf8'));
    return obj && typeof obj === 'object' && !Array.isArray(obj) ? obj : {};
  } catch {
    return {};
  }
}

const texto = (v) => (typeof v === 'string' ? v.trim() : '');

export function loadConfig(env = process.env, caminho = join(RAIZ, 'config.json')) {
  const arq = lerArquivo(caminho);
  const PADRAO = padrao();
  const dataDir = env.PAINEL_DATA_DIR || arq.dataDir || PADRAO.dataDir;
  const portaBruta = env.PAINEL_PORT ?? arq.port ?? PADRAO.port;
  const port = Number.parseInt(portaBruta, 10);
  return {
    dataDir,
    port: Number.isInteger(port) && port > 0 && port < 65536 ? port : PADRAO.port,
    githubUser: texto(arq.githubUser),
    nome: texto(arq.nome).slice(0, 40),
    docsDir: texto(arq.docsDir),
  };
}
