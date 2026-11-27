/** Public Commons illustrations only: no garden or personal data is read or sent. */
import fs from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

import {cropImages} from '../../lib/paths.mjs';
import {photoDetails} from '../../lib/illustrations.mjs';
const USER_AGENT = 'PotagerLocal/22 (personal garden application; public species illustrations; Commons attribution retained)';
const MAX_BYTES = 12 * 1024 * 1024;
const REQUEST_GAP_MS = 5_000;
const RATE_LIMIT_MIN_MS = 30_000;
const MAX_INLINE_WAIT_MS = 60_000;
const MAX_ATTEMPTS = 3;
const WIDTH = 600;
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));

function localFile(baseDir, name) {
  if (!/^[a-z0-9-]+\.(jpg|png|webp)$/.test(name)) throw new Error('Nom de photo non valide');
  return path.join(baseDir, name);
}

function imageSize(bytes) {
  if (bytes.length > 24 && bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))) {
    return {width: bytes.readUInt32BE(16), height: bytes.readUInt32BE(20), format: 'png'};
  }
  if (bytes[0] === 0xff && bytes[1] === 0xd8) {
    let offset = 2;
    while (offset + 9 < bytes.length) {
      if (bytes[offset] !== 0xff) { offset += 1; continue; }
      while (offset < bytes.length && bytes[offset] === 0xff) offset += 1;
      const marker = bytes[offset++];
      if (offset + 2 > bytes.length) break;
      if ([0xd8, 0xd9, 0x01].includes(marker) || (marker >= 0xd0 && marker <= 0xd7)) continue;
      const length = bytes.readUInt16BE(offset);
      if (length < 2 || offset + length > bytes.length) break;
      if ([0xc0, 0xc1, 0xc2, 0xc3, 0xc5, 0xc6, 0xc7, 0xc9, 0xca, 0xcb, 0xcd, 0xce, 0xcf].includes(marker) && length >= 7) {
        return {width: bytes.readUInt16BE(offset + 5), height: bytes.readUInt16BE(offset + 3), format: 'jpg'};
      }
      offset += length;
    }
  }
  return null;
}

async function checkLocal(baseDir, photo) {
  try {
    const bytes = await fs.readFile(localFile(baseDir, photo.file));
    const dimensions = imageSize(bytes);
    if (!dimensions || dimensions.width < 60 || dimensions.height < 60 || bytes.length > MAX_BYTES) return null;
    return {...dimensions, bytes: bytes.length};
  } catch { return null; }
}

function allowedUrl(url, isApi = false) {
  const parsed = new URL(url);
  const hosts = isApi ? ['commons.wikimedia.org'] : ['upload.wikimedia.org', 'thumb.wikimedia.org'];
  if (parsed.protocol !== 'https:' || !hosts.includes(parsed.hostname)) throw new Error('Hôte photo non autorisé');
  return parsed;
}

function retryDelay(header, now) {
  const value = String(header || '').trim();
  const requested = /^\d+(?:\.\d+)?$/.test(value) ? Number(value) * 1_000 : Date.parse(value) - now;
  return Math.max(RATE_LIMIT_MIN_MS, Number.isFinite(requested) ? requested : 0);
}

function publicReader({fetchImpl, sleep, now, log, maxAttempts = MAX_ATTEMPTS, deadline = Infinity}) {
  let previousRequest = null;
  let nextAllowed = 0;
  return async function readPublic(url, {json = false} = {}) {
    allowedUrl(url, json);
    for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
      const wait = Math.max(0, nextAllowed - now(), previousRequest === null ? 0 : previousRequest + REQUEST_GAP_MS - now());
      if (now() + wait >= deadline) { const error = new Error('Durée maximale de téléchargement atteinte.'); error.budgetExceeded = true; throw error; }
      if (wait) await sleep(wait);
      previousRequest = now();
      const response = await fetchImpl(url, {
        headers: {'User-Agent': USER_AGENT, Accept: json ? 'application/json' : 'image/jpeg,image/png'},
        signal: AbortSignal.timeout(Math.max(1, Math.min(20_000, Math.ceil(deadline - now())))),
      });
      allowedUrl(response.url, json);
      if (response.status === 429) {
        const delay = retryDelay(response.headers.get('retry-after'), now());
        nextAllowed = now() + delay;
        try { await response.body?.cancel(); } catch {}
        if (attempt === maxAttempts || delay > MAX_INLINE_WAIT_MS) {
          const error = new Error('Wikimedia limite encore les téléchargements (429) ; reprise reportée.');
          error.status = 429;
          error.retryAt = nextAllowed;
          error.requestUrl = String(url);
          error.retryAfterHeader = response.headers.get('retry-after');
          throw error;
        }
        log(`Wikimedia demande une pause : attente de ${Math.ceil(delay / 1_000)} secondes avant une nouvelle tentative (${attempt + 1}/${maxAttempts}).`);
        continue;
      }
      if (!response.ok) { const error = new Error(`Réponse publique indisponible (${response.status})`); error.status = response.status; error.requestUrl = String(url); throw error; }
      if (json) return response.json();
      if (!/^image\/(jpeg|png)(?:;|$)/i.test(response.headers.get('content-type') || '')) throw new Error('Le fichier reçu n’est pas une photo JPEG/PNG');
      if (Number(response.headers.get('content-length')) > MAX_BYTES) throw new Error('Photo trop volumineuse');
      const bytes = Buffer.from(await response.arrayBuffer());
      if (bytes.length > MAX_BYTES) throw new Error('Photo trop volumineuse');
      return bytes;
    }
  };
}

const normalizeTitle = value => String(value).replaceAll('_', ' ').normalize('NFC');
async function resolvePublicImages(photos, readPublic) {
  const images = new Map();
  // One Commons API request for all 38 illustrations, or only those still missing.
  for (let offset = 0; offset < photos.length; offset += 50) {
    const batch = photos.slice(offset, offset + 50);
    const params = new URLSearchParams({
      action: 'query', format: 'json', formatversion: '2', titles: batch.map(photo => photo.commonsTitle).join('|'),
      prop: 'imageinfo', iiprop: 'url|size', iiurlwidth: String(WIDTH), redirects: '1',
    });
    const result = await readPublic(`https://commons.wikimedia.org/w/api.php?${params}`, {json: true});
    if (result.error) throw new Error('Les références des photos sont temporairement indisponibles.');
    const aliases = new Map([...(result.query?.normalized || []), ...(result.query?.redirects || [])].map(item => [normalizeTitle(item.from), normalizeTitle(item.to)]));
    const byTitle = new Map((result.query?.pages || []).map(page => [normalizeTitle(page.title), page.imageinfo?.[0]]));
    for (const photo of batch) {
      let title = normalizeTitle(photo.commonsTitle);
      for (let hop = 0; aliases.has(title) && hop < 5; hop += 1) title = aliases.get(title);
      const info = byTitle.get(title);
      if (!info?.url) continue;
      images.set(photo.key, {
        url: info.thumburl || info.url,
        originalUrl: info.url,
        metadata: {
          license: info.extmetadata?.LicenseShortName?.value || null,
          licenseUrl: info.extmetadata?.LicenseUrl?.value || null,
        },
      });
    }
  }
  return images;
}

async function atomicWrite(file, content) {
  const temporary = `${file}.part`;
  await fs.writeFile(temporary, content);
  await fs.rename(temporary, file);
}

async function writeModule(manifest, baseDir) {
  const localPhotos = {};
  for (const [key, photo] of Object.entries(manifest.photos)) {
    const dimensions = await checkLocal(baseDir, photo);
    photo.downloaded = Boolean(dimensions);
    if (!dimensions) continue;
    photo.localDimensions = {width: dimensions.width, height: dimensions.height};
    photo.bytes = dimensions.bytes;
    localPhotos[key] = photoDetails(photo, dimensions);
  }
  const source = `// Photographies publiques présentes localement ; aucune donnée personnelle.\nconst CROP_PHOTO_KEYS = Object.freeze(${JSON.stringify(manifest.cropToPhoto, null, 2)});\nconst LOCAL_PHOTOS = Object.freeze(${JSON.stringify(localPhotos, null, 2)});\n\nexport function cropPhoto(crop) {\n  if (!crop || (typeof crop === 'object' && crop.illustrationHidden === true)) return null;\n  const id = typeof crop === 'string' ? crop : crop.id;\n  const parentId = typeof crop === 'object' ? crop.parentId : null;\n  const key = CROP_PHOTO_KEYS[id] || CROP_PHOTO_KEYS[parentId];\n  return key && LOCAL_PHOTOS[key] ? { ...LOCAL_PHOTOS[key], ...(LOCAL_PHOTOS[key].frame ? { frame: { ...LOCAL_PHOTOS[key].frame } } : {}) } : null;\n}\n\nexport const cropPhotoStatus = Object.freeze(${JSON.stringify({available: Object.keys(localPhotos).length, planned: Object.keys(manifest.photos).length, crops: Object.keys(manifest.cropToPhoto).length})});\n`;
  await atomicWrite(path.join(baseDir, '..', 'crop-photos.mjs'), source);
  return Object.keys(localPhotos).length;
}

async function downloadPatiently({log, download, baseDir, fetchImpl, sleep, now, maxDurationMs}) {
  const manifestPath = path.join(baseDir, 'manifest.json');
  const manifest = JSON.parse(await fs.readFile(manifestPath, 'utf8'));
  const jobs = Object.values(manifest.photos);
  const duration = Number.isFinite(maxDurationMs) && maxDurationMs > 0 ? Math.min(maxDurationMs, 15 * 60_000) : 15 * 60_000;
  const deadline = now() + duration;
  let queue = [], received = 0, alreadyPresent = 0, available = 0, budgetExceeded = false;
  let cooldownUntil = Date.parse(manifest.downloadRetryAfter || '') || 0;
  let images = null;
  for (const photo of jobs) {
    photo.downloaded = Boolean(await checkLocal(baseDir, photo));
    if (photo.downloaded) alreadyPresent += 1;
    else queue.push(photo);
  }
  const readPublic = publicReader({fetchImpl, sleep, now, log, maxAttempts: 1, deadline});
  const checkpoint = async () => {
    available = await writeModule(manifest, baseDir);
    if (cooldownUntil > now()) manifest.downloadRetryAfter = new Date(cooldownUntil).toISOString();
    else delete manifest.downloadRetryAfter;
    manifest.status = available === jobs.length ? 'downloaded-awaiting-visual-review' : available ? 'partially-downloaded' : 'pending-download';
    manifest.lastInstallation = {at: new Date(now()).toISOString(), available, expected: jobs.length, failed: jobs.length - available, mode: 'patient'};
    await atomicWrite(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`);
  };
  const waitForCooldown = async () => {
    if (now() >= deadline || cooldownUntil >= deadline) { budgetExceeded = true; return false; }
    if (cooldownUntil > now()) {
      log(`Pause demandée par Wikimedia : ${Math.ceil((cooldownUntil - now()) / 1_000)} secondes. La reprise est automatique ; laissez cette fenêtre ouverte.`);
      while (cooldownUntil > now()) {
        await sleep(Math.min(30_000, cooldownUntil - now()));
        if (cooldownUntil > now()) log(`Reprise automatique dans ${Math.ceil((cooldownUntil - now()) / 1_000)} secondes.`);
      }
    }
    return now() < deadline;
  };
  const recordFailure = (photo, error) => {
    photo.lastDownloadError = error.name === 'TimeoutError' || error.name === 'AbortError' ? 'délai de réponse dépassé' : error.message;
    if (error.status) photo.lastHttpStatus = error.status;
    if (error.requestUrl) photo.lastRequestedUrl = error.requestUrl;
    if (error.status === 429) {
      cooldownUntil = Math.max(cooldownUntil, error.retryAt);
      photo.lastRetryAfter = new Date(error.retryAt).toISOString();
      photo.lastRetryAfterHeader = error.retryAfterHeader;
    }
    if (error.budgetExceeded) budgetExceeded = true;
  };
  if (download && queue.length) log(`Reprise autonome de ${queue.length} photos : jusqu’à 3 passages, pendant 15 minutes au maximum.`);
  for (let cycle = 1; download && cycle <= 3 && queue.length && !budgetExceeded; cycle += 1) {
    if (!await waitForCooldown()) break;
    log(`Photos : passage ${cycle}/3 (${queue.length} à recevoir).`);
    if (images === null) {
      try { images = await resolvePublicImages(queue, readPublic); }
      catch (error) {
        for (const photo of queue) recordFailure(photo, error);
        await checkpoint();
        if (error.status === 429) continue;
        break;
      }
    }
    const retryQueue = [];
    for (const photo of queue) {
      if (!await waitForCooldown()) break;
      const label = photo.alt.split(' — ')[0];
      try {
        const image = images.get(photo.key);
        if (!image) throw new Error('Photographie absente de Commons');
        // Keep the exact API-provided URL for diagnosis; do not try another origin or fallback.
        photo.resolvedImageUrl = image.url;
        photo.resolvedOriginalUrl = image.originalUrl;
        photo.lastRequestedUrl = image.url;
        photo.lastAttemptAt = new Date(now()).toISOString();
        const bytes = await readPublic(image.url);
        const dimensions = imageSize(bytes);
        if (!dimensions || dimensions.width < 60 || dimensions.height < 60) throw new Error('Photo illisible ou trop petite');
        const filename = `${path.basename(photo.file, path.extname(photo.file))}.${dimensions.format}`;
        await atomicWrite(localFile(baseDir, filename), bytes);
        Object.assign(photo, {
          file: filename, url: `/crop-photos/${filename}`, originalUrl: image.originalUrl, originalUrlVerified: true,
          downloaded: true, downloadedAt: new Date(now()).toISOString(),
          localDimensions: {width: dimensions.width, height: dimensions.height}, bytes: bytes.length, apiMetadata: image.metadata,
        });
        for (const key of ['lastDownloadError', 'lastHttpStatus', 'lastRetryAfter', 'lastRetryAfterHeader']) delete photo[key];
        received += 1;
        log(`Photo installée : ${label}`);
      } catch (error) {
        recordFailure(photo, error);
        if (error.status === 429) {
          retryQueue.push(photo);
          log(`Wikimedia demande une pause pour ${label}. Cette photo sera reprise au passage suivant.`);
        } else log(`Photo non reçue : ${label} (${photo.lastDownloadError})`);
      }
      // Publish every success and its status before continuing or waiting for the service.
      await checkpoint();
      if (budgetExceeded) break;
    }
    queue = retryQueue;
  }
  if (budgetExceeded) log('La durée maximale de cette reprise est atteinte. Les photos reçues sont conservées et aucune requête supplémentaire n’est envoyée.');
  await checkpoint();
  const failures = download ? jobs.filter(photo => !photo.downloaded).map(photo => ({
    key: photo.key, label: photo.alt.split(' — ')[0],
    reason: photo.lastDownloadError || (budgetExceeded ? 'Durée maximale de reprise atteinte.' : 'Photo encore indisponible après cette reprise.'),
  })) : [];
  log(`Illustrations : ${available}/${jobs.length} disponibles (${received} nouvelles, ${alreadyPresent} déjà présentes).`);
  return {available, expected: jobs.length, received, alreadyPresent, failures};
}

export async function downloadCropPhotos({log = console.log, download = true, baseDir = cropImages(), fetchImpl = globalThis.fetch, sleep = pause, now = Date.now, waitForRateLimit = false, maxDurationMs = 15 * 60_000} = {}) {
  try {
    await fs.access(path.join(baseDir, 'manifest.json'));
  } catch (error) {
    if (error.code === 'ENOENT') return {available: 0, expected: 0, received: 0, alreadyPresent: 0, failures: []};
    throw error;
  }
  baseDir = await fs.realpath(baseDir);
  if (waitForRateLimit) return downloadPatiently({log, download, baseDir, fetchImpl, sleep, now, maxDurationMs});
  const manifestPath = path.join(baseDir, 'manifest.json');
  const manifest = JSON.parse(await fs.readFile(manifestPath, 'utf8'));
  const jobs = Object.values(manifest.photos);
  const failures = [], pending = [];
  let alreadyPresent = 0, received = 0, limitedUntil = 0;
  for (const photo of jobs) {
    if (await checkLocal(baseDir, photo)) { photo.downloaded = true; alreadyPresent += 1; }
    else { photo.downloaded = false; pending.push(photo); }
  }
  const readPublic = publicReader({fetchImpl, sleep, now, log});
  let images = new Map(), metadataError = null;
  if (download && pending.length) {
    const previousCooldown = Date.parse(manifest.downloadRetryAfter || '');
    if (previousCooldown > now()) {
      const delay = previousCooldown - now();
      if (delay <= MAX_INLINE_WAIT_MS) {
        log(`Pause demandée précédemment par Wikimedia : encore ${Math.ceil(delay / 1_000)} secondes.`);
        await sleep(delay);
      } else {
        limitedUntil = previousCooldown;
      }
    }
    if (!limitedUntil) {
      log(`Préparation des références de ${pending.length} photos manquantes en un lot.`);
      try { images = await resolvePublicImages(pending, readPublic); }
      catch (error) { metadataError = error; if (error.status === 429) limitedUntil = error.retryAt; }
    }
    for (const photo of pending) {
      const label = photo.alt.split(' — ')[0];
      if (limitedUntil) {
        photo.lastDownloadError = 'Téléchargements reportés pour respecter la limite de Wikimedia (429).';
        failures.push({key: photo.key, label, reason: photo.lastDownloadError});
        continue;
      }
      try {
        let image = images.get(photo.key);
        // A known original is a fallback for missing metadata, never a way around a 429 pause.
        if (!image && photo.originalUrlVerified === true && photo.originalUrl) image = {url: photo.originalUrl, originalUrl: photo.originalUrl, metadata: null};
        if (!image) throw metadataError || new Error('Photographie absente de Commons');
        const bytes = await readPublic(image.url);
        const dimensions = imageSize(bytes);
        if (!dimensions || dimensions.width < 60 || dimensions.height < 60) throw new Error('Photo illisible ou trop petite');
        const filename = `${path.basename(photo.file, path.extname(photo.file))}.${dimensions.format}`;
        await atomicWrite(localFile(baseDir, filename), bytes);
        Object.assign(photo, {
          file: filename, url: `/crop-photos/${filename}`, originalUrl: image.originalUrl, originalUrlVerified: true,
          downloaded: true, downloadedAt: new Date(now()).toISOString(),
          localDimensions: {width: dimensions.width, height: dimensions.height}, bytes: bytes.length, apiMetadata: image.metadata,
        });
        delete photo.lastDownloadError;
        received += 1;
        log(`Photo installée : ${label}`);
      } catch (error) {
        const reason = error.name === 'TimeoutError' || error.name === 'AbortError' ? 'délai de réponse dépassé' : error.message;
        photo.lastDownloadError = reason;
        failures.push({key: photo.key, label, reason});
        log(`Photo à reprendre : ${label} (${reason})`);
        if (error.status === 429) limitedUntil = error.retryAt;
      }
    }
  }
  if (limitedUntil) {
    manifest.downloadRetryAfter = new Date(limitedUntil).toISOString();
    log(`Wikimedia limite encore les téléchargements. Les photos restantes sont conservées pour une reprise après ${new Date(limitedUntil).toLocaleTimeString('fr-FR')}.`);
  } else if (download) delete manifest.downloadRetryAfter;
  const available = await writeModule(manifest, baseDir);
  manifest.status = available === jobs.length ? 'downloaded-awaiting-visual-review' : available ? 'partially-downloaded' : 'pending-download';
  manifest.lastInstallation = {at: new Date(now()).toISOString(), available, expected: jobs.length, failed: failures.length};
  await atomicWrite(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`);
  log(`Illustrations : ${available}/${jobs.length} disponibles (${received} nouvelles, ${alreadyPresent} déjà présentes).`);
  return {available, expected: jobs.length, received, alreadyPresent, failures};
}

if (process.argv[1] && await fs.realpath(process.argv[1]).catch(() => null) === fileURLToPath(import.meta.url)) {
  const result = await downloadCropPhotos({download: !process.argv.includes('--refresh-only'), waitForRateLimit: process.argv.includes('--wait-for-rate-limit')});
  if (result.failures.length) process.exitCode = 1;
}
