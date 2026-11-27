import {startServer} from './server.mjs';
import {downloadCropPhotos} from './public/crop-photos/download.mjs';
import {fileURLToPath} from 'node:url';
import {realpath} from 'node:fs/promises';
import {applyPendingCatalogueUpdate} from './lib/catalogue-updates.mjs';

export async function prepareCropPhotos({installPhotos = downloadCropPhotos, log = console.log} = {}) {
  try {
    const local = await installPhotos({download: false, log: () => {}});
    if (local.available === local.expected) return local;
    log('Installation des photos publiques des légumes depuis Wikimedia Commons.');
    log('Aucune donnée personnelle du potager n’est envoyée. Ce premier chargement peut prendre quelques minutes.');
    const result = await installPhotos({log});
    if (result.available < result.expected) {
      log('Certaines photos restent à télécharger. Potager va s’ouvrir ; une prochaine relance reprendra uniquement les photos manquantes.');
    }
    return result;
  } catch (error) {
    log(`Installation des photos reportée : ${error.message}`);
    log('Potager va s’ouvrir avec les illustrations déjà disponibles.');
    return null;
  }
}

export async function runPotager({start = startServer, installPhotos = downloadCropPhotos, log = console.log, runtime = process} = {}) {
  await prepareCropPhotos({installPhotos, log});
  const app = await start({port: Number(runtime.env.POTAGER_PORT || 4317), dataDir: runtime.env.POTAGER_DATA_DIR});
  log(`Potager est disponible sur ${app.url}`);
  log('Gardez cette fenêtre ouverte. Ctrl+C pour arrêter. Les données sont conservées.');
  let closing = false;
  const stop = async () => {
    if (closing) return;
    closing = true;
    try { await app.close(); runtime.exit(0); }
    catch (error) { log(`Arrêt de Potager : ${error.message}`); runtime.exit(1); }
  };
  for (const signal of ['SIGINT', 'SIGTERM']) runtime.once(signal, stop);
  return app;
}

if (process.argv[1] && await realpath(process.argv[1]).catch(() => null) === fileURLToPath(import.meta.url)) {
  await applyPendingCatalogueUpdate({dataDir:process.env.POTAGER_DATA_DIR});
  await runPotager();
}
