// A unit square has the area of one small triangle. Its legs are √2 units long.
const shapes = [
  [[0, 0], [4, 0], [2, 2]],
  [[0, 0], [2, 2], [0, 4]],
  [[4, 2], [4, 4], [2, 4]],
  [[2, 2], [3, 1], [4, 2], [3, 3]],
  [[0, 4], [1, 3], [3, 3], [2, 4]],
  [[2, 2], [3, 3], [1, 3]],
  [[4, 0], [4, 2], [3, 1]]
];

const divisions = [
  [[[2, 0], [1, 1], [3, 1], [2, 0]]],
  [[[1, 1], [1, 3], [0, 2], [1, 1]]],
  [[[4, 4], [3, 3]]],
  [[[2, 2], [4, 2]]],
  [[[1, 3], [2, 4]]],
  [], []
];

export const types = [
  { name: '大三角形', capacity: 2 },
  { name: '中三角形', capacity: 1 },
  { name: '小三角形', capacity: 2 },
  { name: '正方形', capacity: 1 },
  { name: '平行四辺形', capacity: 1 }
];

const point = ([x, y]) => ({ x, y });
const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
const tolerance = 1e-7;

export const definitions = shapes.map((vertices, id) => {
  const center = {
    x: vertices.reduce((sum, [x]) => sum + x, 0) / vertices.length,
    y: vertices.reduce((sum, [, y]) => sum + y, 0) / vertices.length
  };
  const local = ([x, y]) => ({ x: x - center.x, y: y - center.y });
  return { type: [0, 0, 1, 3, 4, 2, 2][id], center, outline: vertices.map(local),
    guides: divisions[id].map(line => line.map(local)) };
});

export const square = () => definitions.map(({ center }, id) => ({
  id, ...center, angle: 0, flipped: false
}));

export function shape(piece) {
  const { outline, guides } = definitions[piece.id];
  const radians = piece.angle * Math.PI / 180;
  const c = Math.cos(radians), s = Math.sin(radians);
  const transform = ({ x, y }) => {
    const u = piece.flipped ? -x : x;
    return { x: piece.x + u * c - y * s, y: piece.y + u * s + y * c };
  };
  const polygon = outline.map(transform);
  // All subpaths have the same winding for SVG's nonzero fill rule.
  return { polygon: piece.flipped ? polygon.reverse() : polygon, guides: guides.map(line => line.map(transform)) };
}

export function bounds(points) {
  let x = Infinity, y = Infinity, right = -Infinity, bottom = -Infinity;
  for (const p of points) {
    x = Math.min(x, p.x);
    y = Math.min(y, p.y);
    right = Math.max(right, p.x);
    bottom = Math.max(bottom, p.y);
  }
  return { x, y, w: right - x, h: bottom - y };
}

export function counts(pieces) {
  const totals = types.map(() => 0);
  for (const piece of pieces) totals[definitions[piece.id].type]++;
  return totals;
}

export const requiredSets = pieces => Math.max(...counts(pieces).map((n, i) => Math.ceil(n / types[i].capacity)));

const edges = polygon => polygon.map((p, i) => [p, polygon[(i + 1) % polygon.length]]);
const dot = (a, b) => a.x * b.x + a.y * b.y;

export function relation(a, b) {
  let touch = false;
  for (const [p, q] of [...edges(a), ...edges(b)]) {
    const length = dist(p, q);
    const axis = { x: (q.y - p.y) / length, y: (p.x - q.x) / length };
    const one = a.map(v => dot(v, axis)), two = b.map(v => dot(v, axis));
    const shared = Math.min(Math.max(...one), Math.max(...two)) - Math.max(Math.min(...one), Math.min(...two));
    if (shared < -tolerance) return 'separate';
    if (shared <= tolerance) touch = true;
  }
  return touch ? 'touch' : 'overlap';
}

export function analyze(pieces) {
  const polygons = pieces.map(p => shape(p).polygon);
  const groups = polygons.map((_, i) => i);
  const overlapping = new Set();
  const root = i => {
    while (groups[i] !== i) i = groups[i];
    return i;
  };
  const boxes = polygons.map(bounds);
  polygons.forEach((a, i) => {
    for (let j = 0; j < i; j++) {
      const u = boxes[i], v = boxes[j];
      if (u.x + u.w < v.x - tolerance || v.x + v.w < u.x - tolerance ||
          u.y + u.h < v.y - tolerance || v.y + v.h < u.y - tolerance) continue;
      const result = relation(a, polygons[j]);
      if (result === 'overlap') {
        overlapping.add(i);
        overlapping.add(j);
      }
      if (result !== 'separate') groups[root(i)] = root(j);
    }
  });
  return { overlapping, components: new Set(groups.map((_, i) => root(i))).size };
}

function onEdge(p, a, b) {
  const delta = { x: b.x - a.x, y: b.y - a.y };
  const t = Math.max(0, Math.min(1, dot({ x: p.x - a.x, y: p.y - a.y }, delta) / dot(delta, delta)));
  return { x: a.x + t * delta.x, y: a.y + t * delta.y };
}

export function sharedEdges(polygons) {
  const segments = [];
  const allEdges = polygons.map(edges);
  for (let i = 0; i < allEdges.length; i++) {
    for (let j = 0; j < i; j++) {
      for (const [a, b] of allEdges[i]) {
        const length = dist(a, b);
        const axis = { x: (b.x - a.x) / length, y: (b.y - a.y) / length };
        const relative = p => ({ x: p.x - a.x, y: p.y - a.y });
        for (const [p, q] of allEdges[j]) {
          const u = relative(p), v = relative(q);
          if (Math.abs(u.x * axis.y - u.y * axis.x) > tolerance ||
              Math.abs(v.x * axis.y - v.y * axis.x) > tolerance) continue;
          const start = dot(u, axis), end = dot(v, axis);
          // Opposite edge directions identify contact between the two interiors.
          if (start <= end) continue;
          const lo = Math.max(end, 0), hi = Math.min(start, length);
          if (hi - lo <= tolerance) continue;
          segments.push([lo, hi].map(t => ({ x: a.x + axis.x * t, y: a.y + axis.y * t })));
        }
      }
    }
  }
  return segments;
}

export function snap(piece, others, radius) {
  const own = shape(piece).polygon;
  const neighbors = others.filter(p => dist(p, piece) <= 6 + radius).map(p => shape(p).polygon);
  const candidates = [];
  function add(from, to, priority) {
    const d = dist(from, to);
    if (d <= radius) candidates.push({ dx: to.x - from.x, dy: to.y - from.y, score: d + priority });
  }
  for (const polygon of neighbors) {
    for (const p of own) {
      for (const q of polygon) add(p, q, 0);
      for (const [a, b] of edges(polygon)) add(p, onEdge(p, a, b), radius * .25);
    }
    for (const p of polygon) {
      for (const [a, b] of edges(own)) add(onEdge(p, a, b), p, radius * .25);
    }
  }
  candidates.sort((a, b) => a.score - b.score);
  for (const { dx, dy } of candidates) {
    const moved = { ...piece, x: piece.x + dx, y: piece.y + dy };
    const polygon = shape(moved).polygon;
    if (neighbors.every(other => relation(polygon, other) !== 'overlap')) return moved;
  }
  return piece;
}

export const path = (points, close = true) =>
  points.map(({ x, y }, index) => `${index ? 'L' : 'M'}${x.toFixed(7)} ${y.toFixed(7)}`).join('') + (close ? 'Z' : '');
