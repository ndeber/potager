import {tmpdir} from 'node:os';
import assert from 'node:assert/strict';
import test from 'node:test';
import fs from 'node:fs/promises';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
import {deflateSync} from 'node:zlib';
import {downloadCropPhotos} from '../public/crop-photos/download.mjs';

function png() {
  const chunk = (name, data) => {
    const body = Buffer.concat([Buffer.from(name), data]);
    let crc = 0xffffffff;
    for (const byte of body) { crc ^= byte; for (let bit = 0; bit < 8; bit += 1) crc = (crc >>> 1) ^ ((crc & 1) ? 0xedb88320 : 0); }
    const size = Buffer.alloc(4), sum = Buffer.alloc(4); size.writeUInt32BE(data.length); sum.writeUInt32BE((crc ^ 0xffffffff) >>> 0);
    return Buffer.concat([size, body, sum]);
  };
  const header = Buffer.alloc(13); header.writeUInt32BE(64); header.writeUInt32BE(64, 4); header[8] = 8; header[9] = 2;
  return Buffer.concat([Buffer.from([137,80,78,71,13,10,26,10]), chunk('IHDR', header), chunk('IDAT', deflateSync(Buffer.alloc(64 * (1 + 64 * 3)))), chunk('IEND', Buffer.alloc(0))]);
}
async function fixture(t, keys = ['alpha', 'beta']) {
  const root = await fs.mkdtemp(path.join(tmpdir(), 'potager-photo-retry-'));
  t.after(() => fs.rm(root, {recursive: true, force: true}));
  const baseDir = path.join(root, 'crop-photos'); await fs.mkdir(baseDir);
  const manifest = {cropToPhoto: {}, photos: {}};
  for (const key of keys) {
    manifest.cropToPhoto[`book-${key}`] = key;
    manifest.photos[key] = {key, file: `${key}.png`, alt: `${key} — illustration témoin`, commonsTitle: `File:${key}.png`, author: 'Test', credit: 'Test · CC0', source: `https://commons.wikimedia.org/wiki/File:${key}.png`, license: 'CC0', licenseUrl: 'https://creativecommons.org/publicdomain/zero/1.0/', downloaded: false};
  }
  await fs.writeFile(path.join(baseDir, 'manifest.json'), JSON.stringify(manifest));
  let time = Date.UTC(2026, 10, 17, 12);
  const sleeps = [];
  return {root, baseDir, manifest, sleeps, bytes: png(), now: () => time, sleep: async ms => { sleeps.push(ms); time += ms; }, options: {baseDir, log: () => {}}};
}
function response(url, body, {status = 200, headers = {}} = {}) {
  const value = new Response(body, {status, headers}); Object.defineProperty(value, 'url', {value: String(url)}); return value;
}
function metadata(url) {
  return {query: {pages: new URL(url).searchParams.get('titles').split('|').reverse().map(title => ({title, imageinfo: [{url: `https://upload.wikimedia.org/${title.slice(5)}`, thumburl: `https://upload.wikimedia.org/thumb/${title.slice(5)}`, extmetadata: {LicenseShortName: {value: 'CC0'}}}]}))}};
}

test('A 429 respects Retry-After, then completes sequentially using one metadata batch and preserves existing photos', async t => {
  const f = await fixture(t, ['alpha', 'beta', 'gamma']);
  await fs.writeFile(path.join(f.baseDir, 'alpha.png'), f.bytes);
  const requests = []; let apiCalls = 0, active = 0, maxActive = 0;
  const result = await downloadCropPhotos({...f.options, now: f.now, sleep: f.sleep, fetchImpl: async url => {
    requests.push({url: String(url), at: f.now()}); active += 1; maxActive = Math.max(maxActive, active); await Promise.resolve(); active -= 1;
    if (String(url).includes('/w/api.php')) {
      apiCalls += 1;
      assert.deepEqual(new URL(url).searchParams.get('titles').split('|').sort(), ['File:beta.png', 'File:gamma.png']);
      if (apiCalls === 1) return response(url, '', {status: 429, headers: {'Retry-After': new Date(f.now() + 45_000).toUTCString()}});
      return response(url, JSON.stringify(metadata(url)), {headers: {'Content-Type': 'application/json'}});
    }
    return response(url, f.bytes, {headers: {'Content-Type': 'image/png'}});
  }});
  assert.equal(result.available, 3); assert.equal(result.received, 2); assert.equal(result.alreadyPresent, 1); assert.deepEqual(result.failures, []);
  assert.equal(apiCalls, 2, 'Only the rate-limited batch is retried'); assert.equal(maxActive, 1);
  assert.deepEqual(f.sleeps, [45_000, 5_000, 5_000]);
  assert(requests.slice(1).every((item, i) => item.at - requests[i].at >= 5_000));
  assert.deepEqual(await fs.readFile(path.join(f.baseDir, 'alpha.png')), f.bytes);
  const module = await import(pathToFileURL(path.join(f.root, 'crop-photos.mjs')).href);
  assert.equal(module.cropPhotoStatus.available, 3); assert(module.cropPhoto({id: 'book-beta'})); assert.equal(module.cropPhoto({id: 'new'}), null);
  const again = await downloadCropPhotos({...f.options, fetchImpl: () => { throw new Error('No new request expected'); }});
  assert.equal(again.alreadyPresent, 3); assert.equal(again.received, 0); assert.deepEqual(again.failures, []);
});

test('Three thumbnail 429 responses stop the whole run without another photo or original fallback', async t => {
  const f = await fixture(t);
  f.manifest.photos.beta.originalUrlVerified = true; f.manifest.photos.beta.originalUrl = 'https://upload.wikimedia.org/original-beta.png';
  await fs.writeFile(path.join(f.baseDir, 'manifest.json'), JSON.stringify(f.manifest));
  const requests = [];
  const result = await downloadCropPhotos({...f.options, now: f.now, sleep: f.sleep, fetchImpl: async url => {
    requests.push(String(url));
    return String(url).includes('/w/api.php') ? response(url, JSON.stringify(metadata(url))) : response(url, '', {status: 429, headers: {'Retry-After': '1'}});
  }});
  assert.equal(requests.length, 4); assert.equal(requests.filter(url => url.includes('/thumb/alpha.png')).length, 3);
  assert(requests.every(url => !url.includes('/thumb/beta.png') && !url.includes('/original-beta.png')));
  assert.deepEqual(f.sleeps, [5_000, 30_000, 30_000]);
  assert.equal(result.available, 0); assert.equal(result.failures.length, 2);
  const saved = JSON.parse(await fs.readFile(path.join(f.baseDir, 'manifest.json'), 'utf8'));
  assert(Date.parse(saved.downloadRetryAfter) >= f.now() + 30_000);
  const module = await import(pathToFileURL(path.join(f.root, 'crop-photos.mjs')).href);
  assert.equal(module.cropPhoto({id: 'book-alpha'}), null);
});

test('A long Retry-After postpones the run without shortening the requested delay', async t => {
  const f = await fixture(t);
  let requests = 0;
  const result = await downloadCropPhotos({...f.options, now: f.now, sleep: f.sleep, fetchImpl: async url => {
    requests += 1; return response(url, '', {status: 429, headers: {'Retry-After': '120'}});
  }});
  assert.equal(requests, 1); assert.deepEqual(f.sleeps, []); assert.equal(result.failures.length, 2);
  const saved = JSON.parse(await fs.readFile(path.join(f.baseDir, 'manifest.json'), 'utf8'));
  assert.equal(Date.parse(saved.downloadRetryAfter), f.now() + 120_000);
  await downloadCropPhotos({...f.options, now: f.now, sleep: f.sleep, fetchImpl: () => { throw new Error('Retry-After must be respected across runs'); }});
  assert.deepEqual(f.sleeps, []);
});

test('Replacing an illustration downloads its new filename while keeping the old asset intact', async t => {
  const f = await fixture(t, ['alpha']);
  await fs.writeFile(path.join(f.baseDir, 'alpha.png'), f.bytes);
  f.manifest.photos.alpha.file = 'alpha-v2.png';
  await fs.writeFile(path.join(f.baseDir, 'manifest.json'), JSON.stringify(f.manifest));
  const result = await downloadCropPhotos({...f.options, now: f.now, sleep: f.sleep, fetchImpl: async url => {
    if (String(url).includes('/w/api.php')) {
      assert.equal(new URL(url).searchParams.get('iiprop'), 'url|size', 'Already reviewed attribution does not need expensive metadata requests');
      return response(url, JSON.stringify(metadata(url)));
    }
    return response(url, f.bytes, {headers: {'Content-Type': 'image/png'}});
  }});
  assert.equal(result.received, 1); assert.equal(result.alreadyPresent, 0);
  assert.deepEqual(await fs.readFile(path.join(f.baseDir, 'alpha.png')), f.bytes);
  assert.deepEqual(await fs.readFile(path.join(f.baseDir, 'alpha-v2.png')), f.bytes);
  const saved = JSON.parse(await fs.readFile(path.join(f.baseDir, 'manifest.json'), 'utf8'));
  assert.equal(saved.photos.alpha.file, 'alpha-v2.png');
});

test('Patient helper honors the full two-minute pause, progresses through the queue, then retries the deferred photo', async t => {
  const f = await fixture(t);
  const requests = [], messages = []; let alphaAttempts = 0, apiCalls = 0;
  const result = await downloadCropPhotos({...f.options, waitForRateLimit: true, now: f.now, sleep: f.sleep, log: message => messages.push(message), fetchImpl: async url => {
    requests.push({url: String(url), at: f.now()});
    if (String(url).includes('/w/api.php')) { apiCalls += 1; return response(url, JSON.stringify(metadata(url))); }
    if (String(url).includes('alpha.png') && ++alphaAttempts === 1) return response(url, '', {status: 429, headers: {'Retry-After': '120'}});
    if (String(url).includes('alpha.png')) {
      const checkpoint = JSON.parse(await fs.readFile(path.join(f.baseDir, 'manifest.json'), 'utf8'));
      assert.equal(checkpoint.photos.beta.downloaded, true, 'Successful photos are saved before the next cycle');
    }
    return response(url, f.bytes, {headers: {'Content-Type': 'image/png'}});
  }});
  assert.equal(result.available, 2); assert.deepEqual(result.failures, []); assert.equal(apiCalls, 1);
  assert.deepEqual(requests.slice(1).map(item => item.url.split('/').at(-1)), ['alpha.png', 'beta.png', 'alpha.png']);
  assert.deepEqual(requests.map(item => item.at - requests[0].at), [0, 5_000, 125_000, 130_000]);
  assert.deepEqual(f.sleeps, [5_000, 30_000, 30_000, 30_000, 30_000, 5_000]);
  assert(messages.some(message => /120 secondes/.test(message)));
  const saved = JSON.parse(await fs.readFile(path.join(f.baseDir, 'manifest.json'), 'utf8'));
  assert.equal(saved.photos.alpha.resolvedImageUrl, 'https://upload.wikimedia.org/thumb/alpha.png');
  assert.equal(saved.downloadRetryAfter, undefined);
});

test('Patient helper makes at most three attempts per rate-limited photo and keeps other successful downloads', async t => {
  const f = await fixture(t);
  f.manifest.photos.alpha.originalUrlVerified = true; f.manifest.photos.alpha.originalUrl = 'https://upload.wikimedia.org/alternate-alpha.png';
  await fs.writeFile(path.join(f.baseDir, 'manifest.json'), JSON.stringify(f.manifest));
  const requests = [];
  const result = await downloadCropPhotos({...f.options, waitForRateLimit: true, now: f.now, sleep: f.sleep, fetchImpl: async url => {
    requests.push({url: String(url), at: f.now()});
    if (String(url).includes('/w/api.php')) return response(url, JSON.stringify(metadata(url)));
    if (String(url).endsWith('/alpha.png')) return response(url, '', {status: 429, headers: {'Retry-After': '120'}});
    return response(url, f.bytes, {headers: {'Content-Type': 'image/png'}});
  }});
  assert.equal(result.available, 1); assert.equal(result.failures.length, 1); assert.equal(result.failures[0].key, 'alpha');
  assert.equal(requests.filter(item => item.url.endsWith('/alpha.png')).length, 3);
  assert.equal(requests.filter(item => item.url.endsWith('/beta.png')).length, 1);
  assert(requests.every(item => !item.url.includes('/alternate-alpha.png')));
  for (let i = 1; i < requests.length - 1; i += 1) if (requests[i].url.endsWith('/alpha.png')) assert(requests[i + 1].at - requests[i].at >= 120_000);
  const saved = JSON.parse(await fs.readFile(path.join(f.baseDir, 'manifest.json'), 'utf8'));
  assert.equal(saved.photos.beta.downloaded, true); assert.equal(saved.photos.alpha.lastHttpStatus, 429);
  assert.equal(saved.photos.alpha.lastRetryAfterHeader, '120');
  assert.equal(saved.photos.alpha.lastRequestedUrl, 'https://upload.wikimedia.org/thumb/alpha.png');
  assert.equal(Date.parse(saved.downloadRetryAfter), f.now() + 120_000);
});

test('Patient helper never sends an early request when Retry-After exceeds the remaining duration budget', async t => {
  const f = await fixture(t); const requests = [];
  const result = await downloadCropPhotos({...f.options, waitForRateLimit: true, maxDurationMs: 90_000, now: f.now, sleep: f.sleep, fetchImpl: async url => {
    requests.push(String(url));
    if (String(url).includes('/w/api.php')) return response(url, JSON.stringify(metadata(url)));
    return response(url, '', {status: 429, headers: {'Retry-After': '120'}});
  }});
  assert.equal(requests.length, 2); assert.equal(result.available, 0); assert.equal(result.failures.length, 2);
  assert.deepEqual(f.sleeps, [5_000]);
  const saved = JSON.parse(await fs.readFile(path.join(f.baseDir, 'manifest.json'), 'utf8'));
  assert.equal(Date.parse(saved.downloadRetryAfter), f.now() + 120_000);
});

test('Patient helper respects a previously recorded cooldown before even asking for metadata', async t => {
  const f = await fixture(t, ['alpha']);
  const firstAllowed = f.now() + 120_000;
  f.manifest.downloadRetryAfter = new Date(firstAllowed).toISOString();
  await fs.writeFile(path.join(f.baseDir, 'manifest.json'), JSON.stringify(f.manifest));
  const requests = [];
  const result = await downloadCropPhotos({...f.options, waitForRateLimit: true, now: f.now, sleep: f.sleep, fetchImpl: async url => {
    requests.push({url: String(url), at: f.now()}); assert(f.now() >= firstAllowed);
    return String(url).includes('/w/api.php') ? response(url, JSON.stringify(metadata(url))) : response(url, f.bytes, {headers: {'Content-Type': 'image/png'}});
  }});
  assert.equal(result.available, 1); assert.equal(requests[0].at, firstAllowed);
  assert.deepEqual(f.sleeps, [30_000, 30_000, 30_000, 30_000, 5_000]);
});

test('Patient helper keeps completed files and their published module when the next cooldown exceeds its budget', async t => {
  const f = await fixture(t, ['alpha', 'beta', 'gamma']); const requests = [];
  const result = await downloadCropPhotos({...f.options, waitForRateLimit: true, maxDurationMs: 90_000, now: f.now, sleep: f.sleep, fetchImpl: async url => {
    requests.push(String(url));
    if (String(url).includes('/w/api.php')) return response(url, JSON.stringify(metadata(url)));
    if (String(url).endsWith('/alpha.png')) return response(url, f.bytes, {headers: {'Content-Type': 'image/png'}});
    return response(url, '', {status: 429, headers: {'Retry-After': '120'}});
  }});
  assert.equal(result.available, 1); assert.equal(result.received, 1); assert.equal(result.failures.length, 2);
  assert.equal(requests.length, 3); assert(requests.every(url => !url.endsWith('/gamma.png')));
  assert.deepEqual(await fs.readFile(path.join(f.baseDir, 'alpha.png')), f.bytes);
  const saved = JSON.parse(await fs.readFile(path.join(f.baseDir, 'manifest.json'), 'utf8'));
  assert.equal(saved.photos.alpha.downloaded, true); assert.equal(Date.parse(saved.downloadRetryAfter), f.now() + 120_000);
  const module = await import(pathToFileURL(path.join(f.root, 'crop-photos.mjs')).href);
  assert.equal(module.cropPhotoStatus.available, 1); assert(module.cropPhoto({id: 'book-alpha'})); assert.equal(module.cropPhoto({id: 'book-beta'}), null);
});

test('Generated illustrations share a local atlas and retain their own frame and AI attribution without network requests', async t => {
  const f = await fixture(t);
  await fs.writeFile(path.join(f.baseDir, 'illustrations-potager.png'), f.bytes);
  for (const [index, photo] of Object.values(f.manifest.photos).entries()) Object.assign(photo, {
    file: 'illustrations-potager.png', sourceType: 'generated', frame: {column: index, row: 0, columns: 4, rows: 2},
    credit: 'Illustration créée pour Potager avec l’IA', source: null, license: null, licenseUrl: null,
  });
  await fs.writeFile(path.join(f.baseDir, 'manifest.json'), JSON.stringify(f.manifest));
  const result = await downloadCropPhotos({...f.options, download: false, fetchImpl: () => { throw new Error('Local atlas must not cause a network request'); }});
  assert.equal(result.available, 2);
  const module = await import(pathToFileURL(path.join(f.root, 'crop-photos.mjs')).href);
  const alpha = module.cropPhoto({id: 'book-alpha'}), beta = module.cropPhoto({id: 'book-beta'});
  assert.equal(alpha.url, beta.url); assert.equal(alpha.url, '/crop-photos/illustrations-potager.png');
  assert.equal(alpha.sourceType, 'generated'); assert.deepEqual(alpha.frame, {column: 0, row: 0, columns: 4, rows: 2});
  assert.equal(beta.frame.column, 1); assert.equal(alpha.source, null); assert.equal(alpha.licenseUrl, null);
  assert.match(alpha.credit, /avec l’IA/); assert.match(alpha.changes, /créée avec l’IA/);
  alpha.frame.column = 3; assert.equal(module.cropPhoto({id: 'book-alpha'}).frame.column, 0);
});
