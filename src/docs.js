import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { renomearComRetentativa } from './arquivos.js';

export class DocError extends Error {
  constructor(mensagem) {
    super(mensagem);
    this.name = 'DocError';
  }
}

// Nomes de dispositivo do Windows (com ou sem extensão) não podem ser arquivos.
const RESERVADOS = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(\..*)?$/i;

function resolverCaminho(root, caminho) {
  if (typeof caminho !== 'string' || caminho === '' || caminho.includes('\0')) {
    throw new DocError('Caminho inválido.');
  }
  if (/^[a-zA-Z]:/.test(caminho) || caminho.startsWith('/') || caminho.startsWith('\\')) {
    throw new DocError('Caminho absoluto não é permitido.');
  }
  const partes = caminho.split(/[\\/]/);
  for (const p of partes) {
    if (p === '' || p === '.' || p === '..' || p.startsWith('.')) {
      throw new DocError('Caminho inválido.');
    }
    if (/[:<>"|?*]/.test(p) || RESERVADOS.test(p)) {
      throw new DocError('Nome de arquivo não permitido.');
    }
  }
  if (!partes[partes.length - 1].toLowerCase().endsWith('.md')) {
    throw new DocError('Só arquivos .md são permitidos.');
  }
  const rootAbs = path.resolve(root);
  const resolvido = path.resolve(rootAbs, ...partes);
  const rel = path.relative(rootAbs, resolvido);
  if (rel === '' || rel.startsWith('..') || path.isAbsolute(rel)) {
    throw new DocError('Caminho fora da pasta de documentos.');
  }
  return { abs: resolvido, rootAbs };
}

// Resolve links simbólicos/junções e garante que o destino real segue dentro da raiz real.
function realDentro(rootAbs, abs) {
  let rootReal;
  let real;
  try {
    rootReal = fs.realpathSync(rootAbs);
    real = fs.realpathSync(abs);
  } catch (e) {
    if (e.code === 'ENOENT' || e.code === 'ENOTDIR') throw new DocError('Documento não encontrado.');
    throw new DocError('Não foi possível acessar o documento.');
  }
  const rel = path.relative(rootReal, real);
  if (rel === '' || rel.startsWith('..') || path.isAbsolute(rel)) {
    throw new DocError('Caminho fora da pasta de documentos.');
  }
  return real;
}

export function listarDocs(root) {
  const achados = [];
  function varrer(dirAbs, prefixo) {
    for (const e of fs.readdirSync(dirAbs, { withFileTypes: true })) {
      if (e.isDirectory()) {
        if (e.name.startsWith('.') || e.name === 'node_modules') continue;
        varrer(path.join(dirAbs, e.name), prefixo ? `${prefixo}/${e.name}` : e.name);
      } else if (e.isFile() && !e.name.startsWith('.') && e.name.toLowerCase().endsWith('.md')) {
        achados.push({ caminho: prefixo ? `${prefixo}/${e.name}` : e.name, pasta: prefixo });
      }
    }
  }
  varrer(path.resolve(root), '');
  return achados.sort((a, b) => (a.caminho < b.caminho ? -1 : a.caminho > b.caminho ? 1 : 0));
}

export function lerDoc(root, caminho) {
  const { abs, rootAbs } = resolverCaminho(root, caminho);
  const real = realDentro(rootAbs, abs);
  try {
    return fs.readFileSync(real, 'utf8');
  } catch (e) {
    if (e.code === 'ENOENT') throw new DocError('Documento não encontrado.');
    throw new DocError('Não foi possível ler o documento.');
  }
}

export function salvarDoc(root, caminho, texto) {
  const { abs, rootAbs } = resolverCaminho(root, caminho);
  if (typeof texto !== 'string') throw new DocError('Texto inválido.');
  const real = realDentro(rootAbs, abs);
  if (!fs.statSync(real).isFile()) throw new DocError('Documento não encontrado.');
  const tmp = path.join(path.dirname(real), `.${path.basename(real)}.${crypto.randomBytes(6).toString('hex')}.tmp`);
  let trocado = false;
  try {
    fs.writeFileSync(tmp, texto, 'utf8');
    renomearComRetentativa(tmp, real);
    trocado = true;
  } finally {
    if (!trocado) fs.rmSync(tmp, { force: true });
  }
}
