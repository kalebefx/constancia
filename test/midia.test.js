import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { createMidia } from '../src/midia.js';

function filhoFalso() {
  const f = new EventEmitter();
  f.stdout = new EventEmitter();
  f.stdout.setEncoding = () => {};
  f.stderr = new EventEmitter();
  f.escritas = [];
  f.fechou = false;
  f.stdin = new EventEmitter();
  f.stdin.write = (s) => { f.escritas.push(s); return true; };
  f.stdin.end = () => { f.fechou = true; };
  f.kill = () => { f.matou = true; };
  f.linha = (o) => f.stdout.emit('data', `${typeof o === 'string' ? o : JSON.stringify(o)}\n`);
  return f;
}
function fabrica() {
  const filhos = [];
  const chamadas = [];
  const spawnFn = (...a) => { chamadas.push(a); const f = filhoFalso(); filhos.push(f); return f; };
  return { filhos, chamadas, spawnFn };
}
const JPG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]).toString('base64');
const estado = (x = {}) => ({ tipo: 'estado', app: 'Spotify.exe', titulo: 'Faixa', artista: 'Artista', album: 'Álbum', tocando: true, posicaoS: 12.5, duracaoS: 200, ...x });
const esperar = (ms) => new Promise((r) => setTimeout(r, ms));

test('fora do Windows é inerte', async () => {
  const { chamadas, spawnFn } = fabrica();
  const m = createMidia({ spawnFn, plataforma: 'linux' });
  m.iniciar();
  assert.equal(chamadas.length, 0);
  assert.equal(m.get().disponivel, false);
  assert.deepEqual(await m.comando('proxima'), { ok: false, msg: 'mídia indisponível' });
  m.parar();
});

test('sobe o ajudante com os argumentos certos e lê o estado', () => {
  const { filhos, chamadas, spawnFn } = fabrica();
  const m = createMidia({ spawnFn, plataforma: 'win32' });
  const vistos = [];
  m.onMudou((s) => vistos.push(s));
  m.iniciar();
  const [exe, args, opts] = chamadas[0];
  assert.equal(exe, 'powershell.exe');
  assert.deepEqual(args.slice(0, 5), ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File']);
  assert.match(args[5], /midia\.ps1$/);
  assert.equal(opts.windowsHide, true);
  assert.equal(m.get().disponivel, false); // ainda sem resposta
  filhos[0].linha(estado({ capa: JPG }));
  const s = m.get();
  assert.equal(s.disponivel, true);
  assert.equal(s.tocando, true);
  assert.equal(s.titulo, 'Faixa');
  assert.equal(s.album, 'Álbum');
  assert.equal(s.temCapa, true);
  assert.equal(s.capaVersao, 1);
  assert.equal('capa' in s, false);
  assert.equal(vistos.length, 1);
  assert.equal(m.capa().tipo, 'image/jpeg');
  m.parar();
});

test('linhas quebradas em pedaços e lixo não derrubam; estado sem capa preserva a capa', () => {
  const { filhos, spawnFn } = fabrica();
  const m = createMidia({ spawnFn, plataforma: 'win32' });
  m.iniciar();
  const f = filhos[0];
  f.stdout.emit('data', 'isto não é json\n{"tipo":"estado"');
  f.stdout.emit('data', ',"titulo":"A","tocando":true}\n[1,2]\nnull\n{"tipo":"???"}\n');
  assert.equal(m.get().titulo, 'A');
  f.linha(estado({ capa: JPG }));
  const v = m.get().capaVersao;
  f.linha(estado({ posicaoS: 99 }));
  assert.equal(m.get().capaVersao, v);
  assert.equal(m.get().temCapa, true);
  f.linha(estado({ titulo: 'B', capa: null }));
  assert.equal(m.get().temCapa, false);
  assert.equal(m.capa(), null);
  assert.equal(m.get().capaVersao, v + 1);
  f.linha(estado({ titulo: 'C', capa: 'bm90LWltYWdlbQ==' })); // base64 que não é imagem
  assert.equal(m.get().temCapa, false);
  m.parar();
});

test('nada tocando: disponível mas tocando:false; campos estranhos viram valores seguros', () => {
  const { filhos, spawnFn } = fabrica();
  const m = createMidia({ spawnFn, plataforma: 'win32' });
  m.iniciar();
  filhos[0].linha({ tipo: 'estado', app: null, titulo: null, artista: null, album: null, tocando: true, posicaoS: -4, duracaoS: 'x', capa: null });
  const s = m.get();
  assert.equal(s.disponivel, true);
  assert.equal(s.tocando, false);
  assert.equal(s.titulo, null);
  assert.equal(s.posicaoS, 0);
  assert.equal(s.duracaoS, 0);
  m.parar();
});

test('só avisa quando muda de verdade (ignora atualizadoEm)', () => {
  const { filhos, spawnFn } = fabrica();
  let t = 1000;
  const m = createMidia({ spawnFn, plataforma: 'win32', agora: () => (t += 10) });
  let n = 0;
  m.onMudou(() => { n += 1; });
  m.iniciar();
  filhos[0].linha(estado());
  filhos[0].linha(estado());
  assert.equal(n, 1);
  filhos[0].linha(estado({ tocando: false }));
  assert.equal(n, 2);
  m.parar();
});

test('comando escreve JSON na entrada e resolve com a resposta pelo id', async () => {
  const { filhos, spawnFn } = fabrica();
  const m = createMidia({ spawnFn, plataforma: 'win32' });
  m.iniciar();
  filhos[0].linha(estado());
  const p = m.comando('tocarPausar');
  const enviado = JSON.parse(filhos[0].escritas[0]);
  assert.equal(enviado.cmd, 'tocarPausar');
  filhos[0].linha({ tipo: 'ok', id: enviado.id, msg: 'feito' });
  assert.deepEqual(await p, { ok: true, msg: 'feito' });
  const q = m.comando('proxima');
  const e2 = JSON.parse(filhos[0].escritas[1]);
  filhos[0].linha({ tipo: 'erro', id: e2.id, msg: 'o player recusou o comando' });
  assert.deepEqual(await q, { ok: false, msg: 'o player recusou o comando' });
  m.parar();
});

test('comando inválido, sem ajudante ou sem resposta não lança', async () => {
  const { filhos, spawnFn } = fabrica();
  const m = createMidia({ spawnFn, plataforma: 'win32', timeoutComandoMs: 30 });
  assert.equal((await m.comando('tocarPausar')).ok, false); // não iniciado
  m.iniciar();
  filhos[0].linha(estado());
  assert.deepEqual(await m.comando('apagarTudo'), { ok: false, msg: 'comando desconhecido' });
  assert.equal(filhos[0].escritas.length, 0);
  assert.deepEqual(await m.comando('anterior'), { ok: false, msg: 'sem resposta do player' });
  filhos[0].stdin.write = () => { throw new Error('EPIPE'); };
  assert.equal((await m.comando('anterior')).ok, false);
  m.parar();
});

test('ajudante que morre: fica indisponível, falha comandos pendentes e reinicia com recuo', async () => {
  const { filhos, spawnFn } = fabrica();
  const m = createMidia({ spawnFn, plataforma: 'win32', atrasosMs: [20, 80] });
  m.iniciar();
  filhos[0].linha(estado({ capa: JPG }));
  const p = m.comando('proxima');
  filhos[0].emit('exit', 1);
  assert.equal((await p).ok, false);
  assert.equal(m.get().disponivel, false);
  assert.equal(m.capa(), null);
  await esperar(50);
  assert.equal(filhos.length, 2);
  filhos[1].linha(estado({ titulo: 'Depois' }));
  assert.equal(m.get().titulo, 'Depois');
  filhos[1].emit('exit', 1); // o estado recebido zera o recuo: volta ao primeiro atraso
  await esperar(50);
  assert.equal(filhos.length, 3);
  filhos[2].emit('exit', 1); // morreu sem dar sinal: recuo cresce (80 ms)
  await esperar(30);
  assert.equal(filhos.length, 3);
  await esperar(100);
  assert.equal(filhos.length, 4);
  m.parar();
});

test('spawn que lança ou emite error não derruba e tenta de novo', async () => {
  let n = 0;
  const filhos = [];
  const spawnFn = () => { n += 1; if (n === 1) throw new Error('ENOENT'); const f = filhoFalso(); filhos.push(f); return f; };
  const m = createMidia({ spawnFn, plataforma: 'win32', atrasosMs: [15] });
  m.iniciar();
  await esperar(60);
  assert.equal(n, 2);
  filhos[0].emit('error', new Error('boom'));
  await esperar(60);
  assert.equal(n, 3);
  m.parar();
});

test('parar fecha a entrada do ajudante, não reinicia e é idempotente; iniciar de novo funciona', async () => {
  const { filhos, spawnFn } = fabrica();
  const m = createMidia({ spawnFn, plataforma: 'win32', atrasosMs: [10] });
  m.iniciar();
  m.iniciar();
  assert.equal(filhos.length, 1);
  filhos[0].linha(estado());
  m.parar();
  assert.equal(filhos[0].fechou, true);
  assert.equal(m.get().disponivel, false);
  filhos[0].emit('exit', 0);
  await esperar(40);
  assert.equal(filhos.length, 1);
  m.parar();
  m.iniciar();
  assert.equal(filhos.length, 2);
  m.parar();
});

test('ouvinte que lança não atrapalha os outros; cancelar inscrição funciona', () => {
  const { filhos, spawnFn } = fabrica();
  const m = createMidia({ spawnFn, plataforma: 'win32' });
  let visto = 0;
  m.onMudou(() => { throw new Error('ruim'); });
  const solta = m.onMudou(() => { visto += 1; });
  m.iniciar();
  filhos[0].linha(estado());
  assert.equal(visto, 1);
  solta();
  filhos[0].linha(estado({ titulo: 'Outra' }));
  assert.equal(visto, 1);
  m.parar();
});

test('capa em base64 acima de ~512 KB é descartada', () => {
  const { filhos, spawnFn } = fabrica();
  const m = createMidia({ spawnFn, plataforma: 'win32' });
  m.iniciar();
  const grande = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(600 * 1024)]).toString('base64');
  filhos[0].linha(estado({ capa: grande }));
  assert.equal(m.get().temCapa, false);
  assert.equal(m.capa(), null);
  m.parar();
});

test('batimento "vivo" é aceito e o silêncio do ajudante o reinicia', async () => {
  const { filhos, spawnFn } = fabrica();
  const m = createMidia({ spawnFn, plataforma: 'win32', silencioMs: 60, atrasosMs: [10] });
  m.iniciar();
  filhos[0].linha(estado());
  assert.equal(m.get().disponivel, true);
  await esperar(40);
  filhos[0].linha({ tipo: 'vivo' }); // renova o prazo
  await esperar(40);
  assert.equal(filhos.length, 1);
  await esperar(120);
  assert.equal(filhos[0].matou, true);
  assert.ok(filhos.length >= 2); // subiu outro
  assert.equal(m.get().disponivel, false);
  m.parar();
});
