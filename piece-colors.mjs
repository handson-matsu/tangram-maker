import { definitions, types } from './geometry.mjs';

export const colors = [
  { name: '赤', fill: '#f7cdd2' },
  { name: '青', fill: '#cad7f4' },
  { name: '緑', fill: '#cde6cc' },
  { name: '黄', fill: '#fff0b3' },
  { name: 'オレンジ', fill: '#ffdab8' },
  { name: '紫', fill: '#e6d1f3' },
  { name: '水色', fill: '#c5e8f2' }
];

export function pieceFill(piece, { mode = 'white', single = 0 } = {}) {
  switch (mode) {
    case 'single': return colors[single].fill;
    case 'type': return colors[definitions[piece.id].type].fill;
    case 'set': return colors[(piece.set ?? 0) % colors.length].fill;
    default: return '#fff';
  }
}

export function nextPieceSet(pieces, type) {
  const used = new Map();
  for (const piece of pieces) {
    if (type !== undefined && definitions[piece.id].type !== type) continue;
    used.set(piece.set, (used.get(piece.set) ?? 0) + 1);
  }
  const capacity = type === undefined ? 1 : types[type].capacity;
  let set = 0;
  while ((used.get(set) ?? 0) >= capacity) set++;
  return set;
}
