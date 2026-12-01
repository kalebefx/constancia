import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { caminhosDe, migrarLayout, garantirEstrutura } from '../src/caminhos.js';

const criados = [];
after(() => { for (const d of criados) fs.rmSync(d, { recursive: true, force: true }); });
function tmp() {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'caminhos-'));
  criados.push(d);
  return d;
}
const ler = (...p) => fs.readFileSync(path.join(...p));

function layoutV1(d) {
  fs.writeFileSync(path.join(d, 'github-cache.json'), '{"a":1}');
  fs.writeFileSync(path.join(d, 'painel-dev.log'), 'linha antiga\n');
  fs.mkdirSync(path.join(d, 'wallpaper'));
  fs.writeFileSync(path.join(d, 'wallpaper', 'fundo-a1b2c3d4.jpg'), Buffer.from([1, 2, 3, 255]));
  fs.writeFileSync(path.join(d, 'dados.json.invalido-20261130-101010'), '{ quebrado');
  fs.writeFileSync(path.join(d, 'dados.json.antes-20261130-101010'), '{"antes":1}');
  fs.writeFileSync(path.join(d, 'dados.json'), '{"versao":1}');
}

test('caminhosDe monta todos os caminhos absolutos', () => {
  const c = caminhosDe('C:/x', 'C:/y');
  assert.equal(c.documentos, path.resolve('C:/y'));
  const r = path.resolve('C:/x');
  assert.equal(c.raiz, r);
  assert.equal(c.dados, path.join(r, 'dados.json'));
  assert.equal(c.registro, path.join(r, 'registro.jsonl'));
  assert.equal(c.leiame, path.join(r, 'LEIA-ME.md'));
  assert.equal(c.relatorios, path.join(r, 'relatorios'));
  assert.equal(c.fotos, path.join(r, 'fotos'));
  assert.equal(c.interno, path.join(r, '.constancia'));
  assert.equal(c.cacheGithub, path.join(r, '.constancia', 'cache', 'github.json'));
  assert.equal(c.cacheSistemas, path.join(r, '.constancia', 'cache', 'sistemas.json'));
  assert.equal(c.log, path.join(r, '.constancia', 'logs', 'constancia.log'));
  assert.equal(c.backups, path.join(r, '.constancia', 'backups'));
});

test('caminhosDe sem docsDir usa <raiz>/documentos', () => {
  const c = caminhosDe('C:/x');
  assert.equal(c.documentos, path.join(path.resolve('C:/x'), 'documentos'));
  assert.equal(caminhosDe('C:/x', '').documentos, path.join(path.resolve('C:/x'), 'documentos'));
});

test('migrarLayout move os arquivos do layout v1 sem perder bytes e é idempotente', () => {
  const d = tmp();
  layoutV1(d);
  const c = caminhosDe(d);
  const msgs = [];
  const movidos = migrarLayout(d, (m) => msgs.push(m));
  assert.equal(movidos.length, 5);
  assert.equal(msgs.length, 5);
  assert.equal(ler(c.cacheGithub).toString(), '{"a":1}');
  assert.equal(ler(c.log).toString(), 'linha antiga\n');
  assert.deepEqual([...ler(c.fotos, 'fundo-a1b2c3d4.jpg')], [1, 2, 3, 255]);
  assert.equal(ler(c.backups, 'dados.json.invalido-20261130-101010').toString(), '{ quebrado');
  assert.equal(ler(c.backups, 'dados.json.antes-20261130-101010').toString(), '{"antes":1}');
  for (const velho of ['github-cache.json', 'painel-dev.log', 'wallpaper', 'dados.json.invalido-20261130-101010', 'dados.json.antes-20261130-101010']) {
    assert.equal(fs.existsSync(path.join(d, velho)), false, velho);
  }
  assert.ok(fs.existsSync(path.join(d, 'dados.json')), 'dados.json fica');
  assert.deepEqual(migrarLayout(d), []);
});

test('migrarLayout em pasta sem nada antigo devolve [] e não quebra', () => {
  assert.deepEqual(migrarLayout(tmp()), []);
  assert.deepEqual(migrarLayout(path.join(tmp(), 'nao-existe')), []);
});

test('migrarLayout: conflito mantém os dois com sufixo -2; log vai por append', () => {
  const d = tmp();
  const c = caminhosDe(d);
  fs.mkdirSync(path.dirname(c.cacheGithub), { recursive: true });
  fs.mkdirSync(path.dirname(c.log), { recursive: true });
  fs.mkdirSync(c.fotos, { recursive: true });
  fs.writeFileSync(c.cacheGithub, 'novo');
  fs.writeFileSync(c.log, 'log novo\n');
  fs.writeFileSync(path.join(c.fotos, 'fundo-a1b2c3d4.jpg'), 'foto nova');
  fs.writeFileSync(path.join(d, 'github-cache.json'), 'velho');
  fs.writeFileSync(path.join(d, 'painel-dev.log'), 'log velho\n');
  fs.mkdirSync(path.join(d, 'wallpaper'));
  fs.writeFileSync(path.join(d, 'wallpaper', 'fundo-a1b2c3d4.jpg'), 'foto velha');
  migrarLayout(d);
  assert.equal(ler(c.cacheGithub).toString(), 'novo');
  assert.equal(ler(path.dirname(c.cacheGithub), 'github-2.json').toString(), 'velho');
  assert.equal(ler(c.fotos, 'fundo-a1b2c3d4.jpg').toString(), 'foto nova');
  assert.equal(ler(c.fotos, 'fundo-a1b2c3d4-2.jpg').toString(), 'foto velha');
  assert.equal(ler(c.log).toString(), 'log novo\nlog velho\n');
  assert.equal(fs.existsSync(path.join(d, 'painel-dev.log')), false);
});

test('migrarLayout wallpaper/ inteira vai para fotos/, inclusive .tmp e arquivos estranhos', () => {
  const d = tmp();
  fs.mkdirSync(path.join(d, 'wallpaper'));
  fs.writeFileSync(path.join(d, 'wallpaper', 'fundo-aaaaaaaa.png.tmp'), 'x');
  fs.writeFileSync(path.join(d, 'wallpaper', 'outro.txt'), 'y');
  migrarLayout(d);
  assert.deepEqual(fs.readdirSync(caminhosDe(d).fotos).sort(), ['fundo-aaaaaaaa.png.tmp', 'outro.txt']);
});

test('garantirEstrutura cria pastas e LEIA-ME uma vez, sem sobrescrever edição', () => {
  const d = tmp();
  const c = caminhosDe(d);
  garantirEstrutura(d);
  for (const p of [c.documentos, c.relatorios, c.fotos, c.backups, path.dirname(c.log), path.dirname(c.cacheGithub)]) {
    assert.ok(fs.statSync(p).isDirectory(), p);
  }
  const texto = fs.readFileSync(c.leiame, 'utf8');
  for (const item of ['dados.json', 'registro.jsonl', 'documentos', 'relatorios', 'fotos', '.constancia']) assert.ok(texto.includes(item), item);
  fs.writeFileSync(c.leiame, 'editado por mim');
  garantirEstrutura(d);
  assert.equal(fs.readFileSync(c.leiame, 'utf8'), 'editado por mim');
});

test('garantirEstrutura com docsDir não cria documentos/ dentro da raiz', () => {
  const d = tmp();
  const docs = tmp();
  garantirEstrutura(d, docs);
  assert.equal(fs.existsSync(path.join(d, 'documentos')), false);
  assert.ok(fs.existsSync(path.join(d, 'relatorios')));
});
