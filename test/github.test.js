import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { parseContributions, createGithub } from '../src/github.js';

const html = fs.readFileSync(new URL('./fixtures/contributions.html', import.meta.url), 'utf8');

function tmpCache() {
  return path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'gh-')), 'github-cache.json');
}
const resp = (body, status = 200) => ({ ok: status === 200, status, text: async () => body });

test('parseContributions: dias, total e sequência', () => {
  const r = parseContributions(html, '2026-11-29');
  assert.equal(r.dias.length, 7);
  assert.deepEqual(r.dias[2], { data: '2026-11-25', nivel: 2, qtd: 4 });
  assert.deepEqual(r.dias[3], { data: '2026-11-26', nivel: 1, qtd: 1 });
  assert.deepEqual(r.dias[6], { data: '2026-11-29', nivel: 0, qtd: 0 });
  assert.equal(r.total, 15);
  assert.equal(r.sequencia, 4); // hoje sem commits, conta até ontem
});

test('parseContributions: sequência conta o dia de hoje quando há contribuição', () => {
  assert.equal(parseContributions(html, '2026-11-28').sequencia, 4);
  assert.equal(parseContributions(html, '2026-11-24').sequencia, 0);
});

test('parseContributions: HTML sem data-date lança', () => {
  assert.throws(() => parseContributions('<html><body>Not Found</body></html>'));
});

test('atualizar: sucesso grava cache, notifica e get() devolve', async () => {
  const cacheFile = tmpCache();
  const g = createGithub({ user: 'x', cacheFile, fetchFn: async () => resp(html), log: () => {} });
  let n = 0;
  g.onAtualizado(() => n++);
  await g.atualizar();
  assert.equal(g.get().total, 15);
  assert.equal(n, 1);
  assert.equal(JSON.parse(fs.readFileSync(cacheFile, 'utf8')).total, 15);
});

test('atualizar: fetch rejeitado mantém cache, não lança, loga uma vez', async () => {
  const cacheFile = tmpCache();
  const ok = createGithub({ user: 'x', cacheFile, fetchFn: async () => resp(html), log: () => {} });
  await ok.atualizar();
  const logs = [];
  const g = createGithub({ user: 'x', cacheFile, fetchFn: async () => { throw new Error('offline'); }, log: (m) => logs.push(m) });
  g.iniciar(); g.parar();
  assert.equal(g.get().total, 15); // carregado do cache
  await g.atualizar();
  await g.atualizar();
  assert.equal(g.get().total, 15);
  assert.equal(logs.length, 1);
});

test('atualizar: status não-200 e HTML irreconhecível mantêm cache', async () => {
  const cacheFile = tmpCache();
  const logs = [];
  const g = createGithub({ user: 'x', cacheFile, fetchFn: async () => resp(html), log: (m) => logs.push(m) });
  await g.atualizar();
  for (const r of [resp('', 500), resp('<html>mudou</html>')]) {
    const g2 = createGithub({ user: 'x', cacheFile, fetchFn: async () => r, log: (m) => logs.push(m) });
    g2.iniciar(); g2.parar();
    await g2.atualizar();
    assert.equal(g2.get().total, 15);
  }
  assert.equal(logs.length, 2);
});

test('get() é null sem cache e com falha', async () => {
  const g = createGithub({ user: 'x', cacheFile: tmpCache(), fetchFn: async () => { throw new Error('x'); }, log: () => {} });
  await g.atualizar();
  assert.equal(g.get(), null);
});

const semTooltips = html.replace(/<tool-tip[\s\S]*?<\/tool-tip>\n?/g, '');

test('parseContributions: células sem tooltips lança (não vira total 0)', () => {
  assert.ok(semTooltips.includes('data-date'));
  assert.throws(() => parseContributions(semTooltips, '2026-11-29'));
});

test('atualizar: HTML com células mas sem tooltips mantém o cache anterior', async () => {
  const cacheFile = tmpCache();
  const ok = createGithub({ user: 'x', cacheFile, fetchFn: async () => resp(html), log: () => {} });
  await ok.atualizar();
  const logs = [];
  const g = createGithub({ user: 'x', cacheFile, fetchFn: async () => resp(semTooltips), log: (m) => logs.push(m) });
  g.iniciar(); g.parar();
  await g.atualizar();
  assert.equal(g.get().total, 15);
  assert.equal(JSON.parse(fs.readFileSync(cacheFile, 'utf8')).total, 15);
  assert.equal(logs.length, 1);
});

test('parseContributions: tooltips em ordem diferente das células ainda casam por id', () => {
  const tips = [...html.matchAll(/<tool-tip[\s\S]*?<\/tool-tip>/g)].map((m) => m[0]);
  const semTips = html.replace(/<tool-tip[\s\S]*?<\/tool-tip>\n?/g, '');
  const embaralhado = semTips.replace('</tbody>', `${[...tips].reverse().join('\n')}</tbody>`);
  assert.notEqual(embaralhado, html);
  const r = parseContributions(embaralhado, '2026-11-29');
  assert.deepEqual(r, parseContributions(html, '2026-11-29'));
  assert.deepEqual(r.dias[2], { data: '2026-11-25', nivel: 2, qtd: 4 });
  assert.equal(r.total, 15);
});

test('parseContributions: separador de milhar (1,234 e 1.234)', () => {
  for (const [texto, esperado] of [['1,234 contributions', 1234], ['1.234 contributions', 1234], ['12,345 contributions', 12345]]) {
    const h = html.replace('4 contributions on November 25th.', `${texto} on November 25th.`);
    assert.equal(parseContributions(h, '2026-11-29').dias[2].qtd, esperado, texto);
  }
});

test('parseContributions: célula com nível > 0 e texto do tooltip irreconhecível lança', () => {
  const reescrito = html.replace('4 contributions on November 25th.', 'Quatro contribuições em 25 de novembro.');
  assert.throws(() => parseContributions(reescrito, '2026-11-29'), /tooltip/i);
});

test('parseContributions: célula com nível > 0 e quantidade 0 lança', () => {
  const zero = html.replace('4 contributions on November 25th.', '0 contributions on November 25th.');
  assert.throws(() => parseContributions(zero, '2026-11-29'), /tooltip/i);
});

test('atualizar: tooltip reescrito mantém o cache anterior', async () => {
  const cacheFile = tmpCache();
  const ok = createGithub({ user: 'x', cacheFile, fetchFn: async () => resp(html), log: () => {} });
  await ok.atualizar();
  const reescrito = html.replace('4 contributions on November 25th.', 'Quatro contribuições em 25 de novembro.');
  const logs = [];
  const g = createGithub({ user: 'x', cacheFile, fetchFn: async () => resp(reescrito), log: (m) => logs.push(m) });
  g.iniciar(); g.parar();
  await g.atualizar();
  assert.equal(g.get().total, 15);
  assert.equal(logs.length, 1);
});
