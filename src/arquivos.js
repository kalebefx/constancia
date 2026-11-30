// Utilitários de arquivo compartilhados: rename atômico com novas tentativas.
import fs from 'node:fs';

// No Windows, antivírus, indexador ou um editor aberto seguram o arquivo por instantes.
const TEMPORARIOS = new Set(['EPERM', 'EBUSY', 'EACCES']);

function esperarSync(ms) {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
}

/**
 * Renomeia `tmp` para `destino`, tentando de novo em erros passageiros do Windows.
 * Se não der certo, apaga o `tmp` e repassa o erro.
 */
export function renomearComRetentativa(tmp, destino, { tentativas = 5, esperaMs = 75, renameSync = fs.renameSync } = {}) {
  for (let i = 1; ; i++) {
    try {
      renameSync(tmp, destino);
      return;
    } catch (e) {
      if (i < tentativas && TEMPORARIOS.has(e.code)) {
        esperarSync(esperaMs);
        continue;
      }
      try { fs.rmSync(tmp, { force: true }); } catch { /* melhor esforço */ }
      throw e;
    }
  }
}
