import path from 'node:path';
import {fileURLToPath} from 'node:url';

export function gardenDirectory(directory = process.env.POTAGER_DATA_DIR) {
  return path.resolve(directory || fileURLToPath(new URL('../../data/', import.meta.url)));
}

export function cropImages(directory) {
  return path.join(gardenDirectory(directory), 'illustrations', 'crop-photos');
}
