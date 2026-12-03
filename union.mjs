// Workspace units. Weld numerical noise without widening any polygon.
const tolerance = 1e-7;
const cross = (a, b) => a.x * b.y - a.y * b.x;
const dot = (a, b) => a.x * b.x + a.y * b.y;
const delta = (a, b) => ({ x: a.x - b.x, y: a.y - b.y });

function makeEdge(a, b) {
  const d = delta(b, a);
  const length = Math.hypot(d.x, d.y);
  return { a, b, length, axis: { x: d.x / length, y: d.y / length }, cuts: [0, length] };
}

function splitAtIntersection(one, two) {
  const offset = delta(two.a, one.a);
  const determinant = cross(one.axis, two.axis);
  if (Math.abs(determinant) <= tolerance) {
    if (Math.abs(cross(one.axis, offset)) > tolerance) return;
    for (const p of [two.a, two.b]) addCut(one, dot(delta(p, one.a), one.axis));
    for (const p of [one.a, one.b]) addCut(two, dot(delta(p, two.a), two.axis));
    return;
  }
  const t = cross(offset, two.axis) / determinant;
  const u = cross(offset, one.axis) / determinant;
  if (t < -tolerance || t > one.length + tolerance || u < -tolerance || u > two.length + tolerance) return;
  addCut(one, t);
  addCut(two, u);
}

function addCut(edge, position) {
  if (position > tolerance && position < edge.length - tolerance) edge.cuts.push(position);
}

const along = ({ a, axis }, t) => ({ x: a.x + axis.x * t, y: a.y + axis.y * t });

function coversRightSide(point, direction, polygon) {
  let onBoundary = false;
  let facesRight = false;
  for (const { a, axis } of polygon) {
    const side = cross(axis, delta(point, a));
    if (side < -tolerance) return false;
    if (Math.abs(side) <= tolerance) {
      onBoundary = true;
      if (dot(axis, direction) < 0) facesRight = true;
    }
  }
  return !onBoundary || facesRight;
}

function vertexIndex() {
  const buckets = new Map();
  let id = 0;
  return p => {
    const x = Math.floor(p.x / tolerance), y = Math.floor(p.y / tolerance);
    for (let i = x - 1; i <= x + 1; i++) {
      for (let j = y - 1; j <= y + 1; j++) {
        const match = buckets.get(`${i},${j}`)?.find(q => Math.hypot(p.x - q.x, p.y - q.y) <= tolerance);
        if (match) return match;
      }
    }
    const key = `${x},${y}`;
    const vertex = { ...p, id: id++, outgoing: [] };
    if (!buckets.has(key)) buckets.set(key, []);
    buckets.get(key).push(vertex);
    return vertex;
  };
}

function traceLoops(edges) {
  const angle = (a, b) => Math.atan2(b.y - a.y, b.x - a.x);
  const clockwise = radians => (radians + 2 * Math.PI) % (2 * Math.PI);
  const loops = [];
  for (const start of edges) {
    if (start.used) continue;
    const loop = [];
    let edge = start;
    while (edge && !edge.used) {
      edge.used = true;
      loop.push(edge.from);
      const reverse = angle(edge.to, edge.from);
      // At a point-only contact, follow the boundary of the same face.
      edge = edge.to.outgoing.reduce((best, candidate) => {
        const turn = clockwise(reverse - angle(candidate.from, candidate.to));
        return !best || turn < best.turn ? { candidate, turn } : best;
      }, null)?.candidate;
    }
    if (edge === start && loop.length >= 3) loops.push(loop);
  }
  return loops;
}

// Each input polygon is convex and winds with its interior on the left.
export function unionLoops(polygons) {
  const outlines = polygons.map(polygon =>
    polygon.map((a, i) => makeEdge(a, polygon[(i + 1) % polygon.length])));
  for (let i = 0; i < outlines.length; i++) {
    for (let j = 0; j < i; j++) {
      for (const a of outlines[i]) {
        for (const b of outlines[j]) splitAtIntersection(a, b);
      }
    }
  }
  const vertex = vertexIndex();
  for (const polygon of polygons) for (const p of polygon) vertex(p);
  const boundary = new Map();
  outlines.forEach((outline, owner) => {
    for (const edge of outline) {
      const cuts = edge.cuts.sort((a, b) => a - b).filter((t, i, all) => i === 0 || t - all[i - 1] > tolerance);
      for (let i = 1; i < cuts.length; i++) {
        const midpoint = along(edge, (cuts[i - 1] + cuts[i]) / 2);
        if (outlines.some((other, j) => j !== owner && coversRightSide(midpoint, edge.axis, other))) continue;
        const from = vertex(along(edge, cuts[i - 1])), to = vertex(along(edge, cuts[i]));
        const key = `${from.id}:${to.id}`;
        if (from === to || boundary.has(key)) continue;
        const segment = { from, to, used: false };
        boundary.set(key, segment);
        from.outgoing.push(segment);
      }
    }
  });
  return traceLoops(boundary.values());
}
