/** Local-only preparation. Run --apply only after the photo worker has finished. */
import fs from 'node:fs/promises';
import path from 'node:path';
import {cropImages} from '../../lib/paths.mjs';

const directory = cropImages();
const manifestPath = path.join(directory, 'manifest.json');
const original = await fs.readFile(manifestPath, 'utf8');
const manifest = JSON.parse(original);
const file = 'illustrations-potager.png';
const bytes = await fs.readFile(path.join(directory, file));
if (!bytes.subarray(0, 8).equals(Buffer.from([137,80,78,71,13,10,26,10]))) throw new Error('Atlas PNG attendu');
const width = bytes.readUInt32BE(16), height = bytes.readUInt32BE(20);
if (width / height !== 2 || width < 800) throw new Error('Atlas attendu : quatre colonnes et deux lignes carrées');
const selections = [
  ['persil', 'Persil'], ['roquette', 'Roquette'], ['pissenlit', 'Pissenlit'], ['poiree', 'Poirée'],
  ['piment-poivron', 'Poivrons'], ['estragon', 'Estragon'], ['betterave', 'Betterave'], ['chou-rave', 'Chou-rave'],
];
for (const [index, [key, label]] of selections.entries()) {
  const photo = manifest.photos[key];
  if (!photo) throw new Error(`Illustration inconnue : ${key}`);
  const previous = {...photo}; delete previous.previousVersions;
  if (photo.sourceType !== 'generated' || photo.file !== file) photo.previousVersions = [...(photo.previousVersions || []), previous];
  for (const property of ['commonsTitle', 'originalUrl', 'originalUrlVerified', 'thumbnailUrl', 'apiMetadata', 'lastDownloadError', 'lastHttpStatus', 'lastRetryAfter', 'lastRetryAfterHeader', 'lastRequestedUrl', 'lastAttemptAt', 'resolvedImageUrl', 'resolvedOriginalUrl', 'downloadedAt', 'sourceMetadataReviewed']) delete photo[property];
  Object.assign(photo, {
    sourceType: 'generated', file, url: `/crop-photos/${file}`,
    frame: {column: index % 4, row: Math.floor(index / 4), columns: 4, rows: 2},
    alt: `${label} — illustration créée avec l’IA`,
    credit: 'Illustration créée pour Potager avec l’IA', author: null, source: null, license: null, licenseUrl: null,
    originalDimensions: {width, height}, localDimensions: {width, height}, bytes: bytes.length,
    downloaded: true, visuallyChecked: true, reviewedAt: '2026-11-17', generatedAt: '2026-11-17',
    visualReview: {status: 'validated', checkedAt: '2026-11-17', note: 'Atlas inspecté : espèce illustrative lisible, sans marque, prix ni filigrane.'},
    note: 'Illustration créée avec l’IA pour identifier l’espèce. Elle ne représente ni une plante réellement cultivée ni une variété précise.',
  });
}
const note = 'Huit illustrations créées avec l’IA remplacent les sources indisponibles ou visuellement inadaptées. Les anciennes photos et attributions restent conservées dans previousVersions.';
if (!manifest.selectionNotes.includes(note)) manifest.selectionNotes.push(note);
console.log(`Atlas local : ${width} × ${height}. Huit illustrations prêtes ; ${Object.keys(manifest.photos).length} entrées pour ${Object.keys(manifest.cropToPhoto).length} fiches.`);
if (!process.argv.includes('--apply')) {
  console.log('Préparation uniquement. Aucun manifeste modifié.');
} else {
  if (await fs.readFile(manifestPath, 'utf8') !== original) throw new Error('Le manifeste a changé pendant la préparation ; intégration annulée.');
  await fs.writeFile(`${manifestPath}.part`, `${JSON.stringify(manifest, null, 2)}\n`);
  await fs.rename(`${manifestPath}.part`, manifestPath);
  const lines = ['# Illustrations du potager', '', 'Les images identifient les espèces ; elles ne garantissent pas une variété précise. Les huit illustrations créées avec l’IA sont signalées comme telles dans l’application. Aucune image personnelle du jardin n’est concernée.', '', 'Les sources remplacées et leurs crédits restent conservés dans previousVersions ou retiredPhotos du manifeste.', '', '| Illustration | Crédit | Licence | Source |', '| --- | --- | --- | --- |'];
  for (const photo of Object.values(manifest.photos)) lines.push(`| ${photo.alt.split(' — ')[0]} | ${photo.credit} | ${photo.license ? `[${photo.license}](${photo.licenseUrl})` : '—'} | ${photo.source ? `[Wikimedia Commons](${photo.source})` : 'Créée pour Potager avec l’IA'} |`);
  lines.push('', 'Les photographies Commons conservent leurs licences respectives. L’atlas créé avec l’IA ne reçoit pas de licence Commons par attribution implicite.', '', 'Les fichiers sont conservés localement. Les reprises Commons utilisent un seul lot de références puis des appels espacés de cinq secondes, en respectant entièrement les pauses demandées par le service.');
  await fs.writeFile(path.join(directory, 'CREDITS.md'), `${lines.join('\n')}\n`);
  console.log('Manifeste mis à jour localement. Les anciens fichiers restent intacts.');
}
