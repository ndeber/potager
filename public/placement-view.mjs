// Display geometry only. Physical square identifiers remain unchanged.
export function sharedEdge(cell, other) {
  const column = Math.floor(cell / 3), row = 2 - cell % 3;
  const otherColumn = Math.floor(other / 3), otherRow = 2 - other % 3;
  if (column === otherColumn && otherRow === row - 1) return 'top';
  if (column === otherColumn && otherRow === row + 1) return 'bottom';
  if (row === otherRow && otherColumn === column - 1) return 'left';
  if (row === otherRow && otherColumn === column + 1) return 'right';
  return null;
}

export function placementConflictEdges(cells, warnings, cycles) {
  const edges = new Map();
  for (const warning of warnings) {
    if (!warning.code.startsWith('NEIGHBOR_') || !warning.relatedId) continue;
    const neighbor = cycles.find(cycle => cycle.id === warning.relatedId);
    for (const cell of cells) for (const other of neighbor?.cells || []) {
      if (cells.includes(other)) continue;
      const edge = sharedEdge(cell, other);
      if (!edge) continue;
      const key = `${cell}:${edge}`, item = edges.get(key) || {cell, edge, messages: []};
      if (!item.messages.includes(warning.message)) item.messages.push(warning.message);
      edges.set(key, item);
    }
  }
  return [...edges.values()];
}
