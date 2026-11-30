import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadConfig } from '../src/config.js';
import { localDate, addDays } from '../src/dates.js';

const etapas = (lista) => lista.map(([texto, feita, prazo], i) => {
  const e = { id: `e${i + 1}`, texto, feita };
  if (prazo) e.prazo = prazo;
  return e;
});

/**
 * Dados de EXEMPLO (genéricos) para o primeiro uso: mostram cada recurso do painel.
 * As datas são relativas a `hoje`, para o exemplo fazer sentido em qualquer dia.
 * Edite ou apague tudo pelo painel depois.
 */
export function dadosIniciais(hoje = localDate()) {
  const dia = (n) => addDays(hoje, n);
  return {
    versao: 1,
    projetos: [
      {
        id: 'exemplo', nome: 'Projeto Exemplo',
        nota: 'Um projeto de exemplo para conhecer o painel. Edite ou apague quando quiser.',
        status: 'ativo', mostrarNoWallpaper: true,
        progresso: { tipo: 'etapas' },
        etapas: etapas([
          ['Definir o escopo', true],
          ['Montar um protótipo', true],
          ['Revisar o protótipo', false, hoje],
          ['Publicar a primeira versão', false],
        ]),
        prazos: [{ id: 'p1', texto: 'Versão 1.0 no ar', data: dia(30) }],
      },
      {
        id: 'estudos', nome: 'Estudos', nota: '', status: 'ativo', mostrarNoWallpaper: true,
        progresso: { tipo: 'contagem', feitos: 3, total: 10, unidade: 'temas' },
        prazos: [{ id: 'p1', texto: 'Revisar os 10 temas', data: dia(21) }],
      },
      {
        id: 'site-cliente', nome: 'Site de um cliente',
        nota: 'Pronto e publicado. Aguardando o cliente mandar os textos e as fotos finais.',
        status: 'aguardando', mostrarNoWallpaper: true,
        progresso: { tipo: 'manual', manual: 80 },
      },
      {
        id: 'semestre', nome: 'Semestre', nota: '', status: 'ativo', mostrarNoWallpaper: true,
        progresso: { tipo: 'periodo', inicio: dia(-60), fim: dia(60) },
      },
      {
        id: 'projeto-oculto', nome: 'Projeto fora do wallpaper',
        nota: 'Aparece no painel, mas não no wallpaper (opção "mostrar no wallpaper" desligada).',
        status: 'ativo', mostrarNoWallpaper: false,
        progresso: { tipo: 'manual', manual: 10 },
        prazos: [{ id: 'p1', texto: 'Primeira entrega', data: dia(45) }],
      },
      {
        id: 'ideia', nome: 'Ideia para depois', nota: 'Uma ideia guardada para quando sobrar tempo.',
        status: 'ideia', mostrarNoWallpaper: false,
        progresso: { tipo: 'etapas' }, etapas: [],
      },
    ],
    tarefas: [
      { id: 't1', texto: 'Conhecer o painel', data: hoje, projetoId: 'exemplo', feita: false },
    ],
    recorrentes: [
      { id: 'r1', texto: 'Estudar 30 minutos', dias: [0, 1, 2, 3, 4, 5, 6], projetoId: 'estudos', desde: hoje },
    ],
    recorrentesFeitas: {},
    aparencia: { fotos: [], foto: null, escurecer: 0.45, troca: 'desligada' },
  };
}

/** Grava dados.json em dataDir só se não existir. Retorna true se gravou. */
export function semear(dataDir) {
  const arquivo = path.join(dataDir, 'dados.json');
  fs.mkdirSync(dataDir, { recursive: true });
  try {
    fs.writeFileSync(arquivo, JSON.stringify(dadosIniciais(), null, 2) + '\n', { flag: 'wx' });
    return true;
  } catch (e) {
    if (e.code === 'EEXIST') return false;
    throw e;
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const dir = loadConfig().dataDir;
  console.log(semear(dir) ? `dados.json criado em ${dir}` : 'dados.json já existe, nada feito');
}
