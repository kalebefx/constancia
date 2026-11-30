import fs from 'node:fs';
import path from 'node:path';

export class DocError extends Error {
  constructor(mensagem) {
    super(mensagem);
    this.name = 'DocError';
  }
}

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
  return resolvido;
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
  const abs = resolverCaminho(root, caminho);
  try {
    return fs.readFileSync(abs, 'utf8');
  } catch {
    throw new DocError('Documento não encontrado.');
  }
}

export function salvarDoc(root, caminho, texto) {
  const abs = resolverCaminho(root, caminho);
  if (typeof texto !== 'string') throw new DocError('Texto inválido.');
  if (!fs.existsSync(abs) || !fs.statSync(abs).isFile()) {
    throw new DocError('Documento não encontrado.');
  }
  const tmp = `${abs}.tmp`;
  fs.writeFileSync(tmp, texto, 'utf8');
  fs.renameSync(tmp, abs);
}
