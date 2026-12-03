import { bounds, path, shape, sharedEdges, square } from './geometry.mjs';
import { pieceFill } from './piece-colors.mjs';
import { unionLoops } from './union.mjs';

const margin = 10;
const gap = 3;
const inset = .45;
const epsilon = 1e-8;

export function pageSize(orientation, ruler, header = 0) {
  const [width, height] = orientation === 'landscape' ? [297, 210] : [210, 297];
  return { width, height, x: margin, y: margin + header,
    w: width - 2 * margin, h: height - 2 * margin - header - (ruler ? 10 : 0) };
}

const variants = square().map(piece => Array.from({ length: 4 }, (_, i) => {
  const rotated = { ...piece, x: 0, y: 0, angle: i * 45 };
  return { piece: rotated, box: bounds(shape(rotated).polygon) };
}));

function splitFree(rect, used) {
  const r = rect.x + rect.w, b = rect.y + rect.h;
  const ur = used.x + used.w, ub = used.y + used.h;
  if (used.x >= r || used.y >= b || ur <= rect.x || ub <= rect.y) return [rect];
  return [
    { ...rect, w: used.x - rect.x }, { ...rect, x: ur, w: r - ur },
    { ...rect, h: used.y - rect.y }, { ...rect, y: ub, h: b - ub }
  ].filter(candidate => candidate.w > epsilon && candidate.h > epsilon);
}

function prune(rectangles) {
  return rectangles.filter((a, i) => !rectangles.some((b, j) => j !== i &&
    a.x >= b.x && a.y >= b.y && a.x + a.w <= b.x + b.w + epsilon &&
    a.y + a.h <= b.y + b.h + epsilon &&
    (j < i || a.w < b.w - epsilon || a.h < b.h - epsilon)));
}

function squarePacking(page, scale, sets, limit) {
  const stride = 4 * scale + gap;
  const columns = Math.floor((page.w + gap - 2 * inset + epsilon) / stride);
  const rows = Math.floor((page.h + gap - 2 * inset + epsilon) / stride);
  if (!columns || !rows || Math.ceil(sets / (columns * rows)) > limit) return null;
  const pages = [];
  for (let remaining = sets; remaining > 0; remaining -= columns * rows) {
    const tiles = [];
    const amount = Math.min(remaining, columns * rows);
    for (let i = 0; i < amount; i++) {
      tiles.push({ x: page.x + inset + (i % columns) * stride,
        y: page.y + inset + Math.floor(i / columns) * stride, pieces: square(), set: sets - remaining + i });
    }
    pages.push(tiles);
  }
  return pages;
}

export function pack(page, scale, sets, layout, limit = Infinity) {
  if (!(scale > 0) || !Number.isFinite(scale)) return null;
  if (layout === 'square') return squarePacking(page, scale, sets, limit);
  const pages = [];
  // Place large pieces first. Use the best short-side fit among empty rectangles.
  for (const id of [0, 1, 2, 3, 4, 5, 6]) {
    for (let n = 0; n < sets; n++) {
      let best;
      for (let index = 0; index <= pages.length && index < limit; index++) {
        if (index === pages.length && best) break;
        const area = { x: page.x + inset, y: page.y + inset, w: page.w + gap - 2 * inset, h: page.h + gap - 2 * inset };
        const free = pages[index]?.free ?? [area];
        for (const rect of free) {
          for (const variant of variants[id]) {
            const w = variant.box.w * scale + gap, h = variant.box.h * scale + gap;
            const dx = rect.w - w, dy = rect.h - h;
            if (dx < -epsilon || dy < -epsilon) continue;
            const short = Math.min(dx, dy), long = Math.max(dx, dy);
            if (!best || short < best.short - epsilon || (Math.abs(short - best.short) < epsilon && long < best.long - epsilon)) {
              best = { index, free, variant, used: { x: rect.x, y: rect.y, w, h }, short, long };
            }
          }
        }
      }
      if (!best) return null;
      const { index, free, variant, used } = best;
      pages[index] ??= { tiles: [] };
      pages[index].free = prune(free.flatMap(rect => splitFree(rect, used)));
      pages[index].tiles.push({ x: used.x - scale * variant.box.x,
        y: used.y - scale * variant.box.y, pieces: [variant.piece], set: n });
    }
  }
  return pages.map(({ tiles }) => tiles);
}

export function maxSingleScale(page, layout) {
  if (layout === 'square') return (Math.min(page.w, page.h) - 2 * inset) / 4;
  return Math.min(...variants.map(choices => Math.max(...choices.map(({ box }) =>
    Math.min((page.w - 2 * inset) / box.w, (page.h - 2 * inset) / box.h)))));
}

export function fitParts(page, sets, layout, limit) {
  let low = 0, high = maxSingleScale(page, layout);
  for (let i = 0; i < 25; i++) {
    const mid = (low + high) / 2;
    if (pack(page, mid, sets, layout, limit)) low = mid;
    else high = mid;
  }
  return low;
}

export const fitProblem = (page, box) =>
  Math.min((page.w - 2 * inset) / box.w, (page.h - 2 * inset) / box.h);

export function artworkPaths(pieces, { silhouette = false, gray = 155, guides = false, coloring, set } = {}) {
  const forms = pieces.map(shape);
  const polygons = forms.map(form => form.polygon);
  const hints = guides ? forms.flatMap(form => form.guides) : [];
  const paths = [];
  if (silhouette) {
    paths.push({ lines: unionLoops(polygons), closed: true, fill: `rgb(${gray},${gray},${gray})`, evenOdd: true });
    if (guides) hints.push(...sharedEdges(polygons));
  } else {
    const byColor = new Map();
    polygons.forEach((polygon, i) => {
      const fill = pieceFill({ id: pieces[i].id, set }, coloring);
      if (!byColor.has(fill)) byColor.set(fill, []);
      byColor.get(fill).push(polygon);
    });
    for (const [fill, lines] of byColor) paths.push({ lines, closed: true, fill });
  }
  if (hints.length) paths.push({
    lines: hints, stroke: silhouette && gray <= 150 ? '#fff' : silhouette ? '#444' : coloring && coloring.mode !== 'white' ? '#595959' : '#666',
    width: .65, dash: silhouette ? null : [2, 2], fixedStroke: true, round: true
  });
  if (!silhouette) paths.push({ lines: polygons, closed: true, stroke: '#151515', width: 1, fixedStroke: true, round: true });
  return paths;
}

export function svgPath({ lines, closed = false, fill = 'none', evenOdd, stroke, width, dash, fixedStroke, round }) {
  return `<path d="${lines.map(line => path(line, closed)).join('')}" fill="${fill}"
    ${evenOdd ? 'fill-rule="evenodd"' : ''}
    ${stroke ? `stroke="${stroke}" stroke-width="${width}"` : ''}
    ${dash ? `stroke-dasharray="${dash.join(' ')}"` : ''}
    ${fixedStroke ? 'vector-effect="non-scaling-stroke"' : ''}
    ${round ? 'stroke-linecap="round" stroke-linejoin="round"' : ''}/>`;
}
export function problemTile(pieces, page, box, scale) {
  return { pieces, x: page.x + (page.w - box.w * scale) / 2 - box.x * scale,
    y: page.y + (page.h - box.h * scale) / 2 - box.y * scale };
}
