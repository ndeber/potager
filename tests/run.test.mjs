import assert from 'node:assert/strict';
import test from 'node:test';
import {EventEmitter} from 'node:events';
import {prepareCropPhotos, runPotager} from '../run.mjs';

const settle = () => new Promise(resolve => setImmediate(resolve));
function runtime(env = {}) {
  const instance = new EventEmitter();
  instance.env = env;
  instance.exits = [];
  instance.exit = code => instance.exits.push(code);
  return instance;
}

test('Startup reuses a complete photo installation without another download', async () => {
  const calls = [], messages = [];
  const existing = {available: 38, expected: 38, received: 0, alreadyPresent: 38, failures: []};
  const installPhotos = async options => {
    calls.push(options);
    assert.equal(options.download, false, 'A complete installation must only be checked locally');
    return existing;
  };
  for (let launch = 0; launch < 2; launch += 1) {
    assert.equal(await prepareCropPhotos({installPhotos, log: message => messages.push(message)}), existing);
  }
  assert.equal(calls.length, 2);
  assert.deepEqual(messages, []);
});

test('Startup waits for missing illustrations before opening the app and tolerates partial availability', async () => {
  const trace = [], messages = [];
  const fakeRuntime = runtime({POTAGER_PORT: '4388', POTAGER_DATA_DIR: '/test-only'});
  const app = {url: 'http://potager.test', close: async () => {}};
  let finishDownload;
  const downloading = new Promise(resolve => { finishDownload = resolve; });
  const running = runPotager({
    runtime: fakeRuntime,
    log: message => messages.push(message),
    installPhotos: async options => {
      if (options.download === false) {
        trace.push('local');
        return {available: 2, expected: 38};
      }
      trace.push('download');
      return downloading;
    },
    start: async options => {
      trace.push('server');
      assert.deepEqual(options, {port: 4388, dataDir: '/test-only'});
      return app;
    },
  });
  await settle();
  assert.deepEqual(trace, ['local', 'download'], 'Opening must wait for the photo installation to finish');
  finishDownload({available: 37, expected: 38, failures: [{key: 'persil'}]});
  assert.equal(await running, app);
  assert.deepEqual(trace, ['local', 'download', 'server']);
  assert(messages.some(message => /Wikimedia Commons/.test(message)));
  assert(messages.some(message => /Aucune donnée personnelle/.test(message)));
  assert(messages.some(message => /prochaine relance.*manquantes/.test(message)));
  assert.deepEqual(fakeRuntime.exits, []);
});

test('Photo inspection or download failure never prevents the local app from starting', async () => {
  for (const failurePhase of ['local', 'download']) {
    const messages = [];
    let starts = 0;
    const app = {url: 'http://potager.test', close: async () => {}};
    const result = await runPotager({
      runtime: runtime(),
      log: message => messages.push(message),
      installPhotos: async options => {
        if (options.download === false && failurePhase === 'download') return {available: 0, expected: 38};
        throw new Error('Illustrations temporairement indisponibles');
      },
      start: async options => {
        starts += 1;
        assert.equal(options.port, 4317);
        return app;
      },
    });
    assert.equal(result, app, failurePhase);
    assert.equal(starts, 1, failurePhase);
    assert(messages.some(message => /Installation des photos reportée/.test(message)), failurePhase);
    assert(messages.some(message => /Potager est disponible/.test(message)), failurePhase);
  }
});

test('Ctrl+C and termination close the app once, wait for closure, and report its outcome', async () => {
  for (const closeFails of [false, true]) {
    const fakeRuntime = runtime();
    const messages = [];
    let finishClose, rejectClose, closes = 0;
    const closing = new Promise((resolve, reject) => { finishClose = resolve; rejectClose = reject; });
    await runPotager({
      runtime: fakeRuntime,
      log: message => messages.push(message),
      installPhotos: async () => ({available: 38, expected: 38}),
      start: async () => ({
        url: 'http://potager.test',
        close: () => { closes += 1; return closing; },
      }),
    });
    fakeRuntime.emit('SIGINT');
    fakeRuntime.emit('SIGTERM');
    assert.equal(closes, 1);
    assert.deepEqual(fakeRuntime.exits, [], 'The process must wait for the app to close');
    if (closeFails) rejectClose(new Error('Fermeture interrompue'));
    else finishClose();
    await settle();
    assert.equal(closes, 1);
    assert.deepEqual(fakeRuntime.exits, [closeFails ? 1 : 0]);
    if (closeFails) assert(messages.some(message => /Fermeture interrompue/.test(message)));
  }
});
