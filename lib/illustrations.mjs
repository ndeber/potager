import fs from 'node:fs/promises';
import path from 'node:path';

export function photoDetails(photo, dimensions) {
  return {
    url: `/crop-photos/${photo.file}`, alt: photo.alt, credit: photo.credit,
    source: photo.source, license: photo.license, licenseUrl: photo.licenseUrl,
    width: dimensions.width, height: dimensions.height,
    ...(photo.sourceType ? {sourceType: photo.sourceType} : {}),
    ...(photo.frame ? {frame: {...photo.frame}} : {}),
    changes: photo.sourceType === 'generated' ? 'Illustration créée avec l’IA ; cadrage de l’atlas.' : photo.sourceType === 'supplier' ? 'Photo conservée telle que fournie ; cadrage possible dans l’interface.' : 'Redimensionnement Wikimedia ; cadrage possible dans l’interface.',
  };
}

export async function illustrationIndex(directory) {
  let manifest;
  try {
    manifest = JSON.parse(await fs.readFile(path.join(directory, 'manifest.json'), 'utf8'));
  } catch (error) {
    if (error.code === 'ENOENT') return {mapping: {}, photos: {}, planned: 0};
    throw error;
  }
  const photos = Object.create(null);
  for (const [key, photo] of Object.entries(manifest.photos)) {
    if (photo.downloaded && photo.localDimensions) photos[key] = photoDetails(photo, photo.localDimensions);
  }
  return {mapping: manifest.cropToPhoto, photos, planned: Object.keys(manifest.photos).length};
}
