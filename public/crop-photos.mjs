// The browser loads the illustration index for the currently selected garden.
const empty = {mapping: {}, photos: {}, planned: 0};
const index = typeof window === 'undefined' ? empty
  : await fetch('/api/illustrations').then(response => {
    if (!response.ok) throw new Error('Impossible de lire l’index des illustrations.');
    return response.json();
  }).catch(error => {
    console.warn(error.message);
    return empty;
  });

export function cropPhoto(crop) {
  if (!crop || crop.illustrationHidden) return null;
  const id = typeof crop === 'string' ? crop : crop.id;
  const key = index.mapping[id] || index.mapping[crop.parentId];
  return Object.hasOwn(index.photos, key) ? structuredClone(index.photos[key]) : null;
}

export const cropPhotoStatus = Object.freeze({
  available: Object.keys(index.photos).length,
  planned: index.planned,
  crops: Object.keys(index.mapping).length,
});
