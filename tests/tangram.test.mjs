import assert from 'node:assert/strict';
import test from 'node:test';
import { analyze, bounds, counts, relation, requiredSets, shape, sharedEdges, snap, square } from '../geometry.mjs';
import { artworkPaths, svgPath, fitParts, fitProblem, pack, pageSize, problemTile } from '../print.mjs';
import { unionLoops } from '../union.mjs';

const area = p => Math.abs(p.reduce((sum, a, i) => {
  const b = p[(i + 1) % p.length];
  return sum + a.x * b.y - a.y * b.x;
}, 0)) / 2;
const close = (a, b) => assert.ok(Math.abs(a - b) < 1e-6, `${a} != ${b}`);
const lengths = p => p.map((a, i) => {
  const b = p[(i + 1) % p.length];
  return Math.hypot(a.x - b.x, a.y - b.y);
}).sort((a, b) => a - b);

test('7ピースの面積・合同な小三角形による分割', () => {
  const pieces = square();
  const forms = pieces.map(shape);
  const partitions = [
    [[[0,0],[2,0],[1,1]], [[2,0],[4,0],[3,1]], [[1,1],[3,1],[2,2]], [[2,0],[3,1],[1,1]]],
    [[[0,0],[1,1],[0,2]], [[1,1],[2,2],[1,3]], [[0,2],[1,3],[0,4]], [[0,2],[1,1],[1,3]]],
    [[[4,2],[4,4],[3,3]], [[3,3],[4,4],[2,4]]],
    [[[2,2],[3,1],[4,2]], [[2,2],[4,2],[3,3]]],
    [[[0,4],[1,3],[2,4]], [[1,3],[3,3],[2,4]]],
    [[[2,2],[1,3],[3,3]]], [[[4,0],[4,2],[3,1]]]
  ];
  assert.deepEqual(forms.map(f => area(f.polygon)), [4,4,2,2,2,1,1]);
  assert.deepEqual(analyze(pieces), { overlapping: new Set(), components: 1 });
  assert.deepEqual(bounds(forms.flatMap(f => f.polygon)), { x: 0, y: 0, w: 4, h: 4 });
  const key = (a, b) => [a, b].map(p => `${p.x.toFixed(6)},${p.y.toFixed(6)}`).sort().join(':');
  partitions.forEach((partition, i) => {
    const segments = new Map();
    partition.forEach(vertices => {
      const points = vertices.map(([x, y]) => ({ x, y }));
      const sides = lengths(points);
      [Math.SQRT2, Math.SQRT2, 2].forEach((n, j) => close(sides[j], n));
      close(area(points), 1);
      points.forEach((p, j) => {
        const edge = key(p, points[(j + 1) % 3]);
        segments.set(edge, (segments.get(edge) ?? 0) + 1);
      });
    });
    const guides = forms[i].guides.flatMap(line => line.slice(1).map((q, j) => key(line[j], q)));
    assert.deepEqual(guides.sort(), [...segments].filter(([, n]) => n === 2).map(([edge]) => edge).sort());
  });
});

test('45度回転・反転後も形、面積と分割線を維持', () => {
  for (const piece of square()) {
    const normal = shape(piece);
    for (let angle = 0; angle < 360; angle += 45) {
      const moved = shape({ ...piece, x: 20, angle, flipped: true });
      close(area(moved.polygon), area(normal.polygon));
      lengths(moved.polygon).forEach((n, i) => close(n, lengths(normal.polygon)[i]));
      moved.guides.forEach((line, i) => lengths(line).forEach((n, j) => close(n, lengths(normal.guides[i])[j])));
    }
  }
  const para = square()[4];
  const mirrored = shape({ ...para, flipped: true });
  assert.notDeepEqual(shape(para).polygon, mirrored.polygon);
});

test('頂点と辺へのスナップ、点接触と重なりの区別', () => {
  const p = { id: 2, x: 0, y: 0, angle: 0, flipped: false };
  const q = { ...p, x: 2.08 };
  const snapped = snap(q, [p], .2);
  close(snapped.x, 2);
  assert.equal(relation(shape(p).polygon, shape(snapped).polygon), 'touch');
  assert.equal(analyze([p, snapped]).components, 1);
  assert.equal(sharedEdges([shape(p).polygon, shape(snapped).polygon]).length, 0);
  assert.equal(analyze([p, q]).components, 2);
  assert.equal(analyze([p, p]).overlapping.size, 2);

  const edgePiece = { ...p, x: 4/3 + .08, y: .5, angle: 180 };
  const aligned = snap(edgePiece, [p], .2);
  assert.equal(relation(shape(p).polygon, shape(aligned).polygon), 'touch');
  assert.ok(sharedEdges([shape(p).polygon, shape(aligned).polygon]).length);
});

test('種類ごとに必要最小セット数を数える', () => {
  const [large] = square();
  assert.equal(requiredSets([]), 0);
  assert.equal(requiredSets([large, large, large]), 2);
  assert.deepEqual(counts(square()), [2, 1, 2, 1, 1]);
  assert.equal(requiredSets(Array(10).fill(square()).flat()), 10);
});

function verifyPacking(pages, format, scale, sets, gap) {
  let pieces = 0;
  for (const tiles of pages) {
    const boxes = [];
    for (const tile of tiles) {
      pieces += tile.pieces.length;
      const points = tile.pieces.flatMap(p => shape(p).polygon);
      const boxesInMM = bounds(points.map(p => ({ x: tile.x + scale * p.x, y: tile.y + scale * p.y })));
      const { x, y, w, h } = boxesInMM;
      assert.ok(x >= format.x && y >= format.y && x + w <= format.x + format.w && y + h <= format.y + format.h);
      for (const b of boxes) assert.ok(x + w + gap <= b.x + 1e-6 || b.x + b.w + gap <= x + 1e-6 ||
                                      y + h + gap <= b.y + 1e-6 || b.y + b.h + gap <= y + 1e-6);
      boxes.push(boxesInMM);
    }
  }
  assert.equal(pieces, 7 * sets);
}

test('1・2・10セットの問題をA4一枚に収め、パーツを同縮尺で配置', () => {
  for (const orientation of ['portrait', 'landscape']) {
    for (const sets of [1, 2, 10]) {
      const pieces = Array.from({ length: sets }, (_, i) =>
        square().map(p => ({ ...p, x: p.x + i % 4 * 4, y: p.y + Math.floor(i / 4) * 4 }))).flat();
      const box = bounds(pieces.flatMap(p => shape(p).polygon));
      const page = pageSize(orientation, true);
      const problem = pageSize(orientation, true, 18);
      const scale = fitProblem(problem, box);
      const tile = problemTile(pieces, problem, box, scale);
      assert.ok(tile.x + scale * box.x >= page.x && tile.y + scale * box.y >= problem.y);
      assert.ok(tile.x + scale * (box.x + box.w) <= page.x + page.w);
      assert.ok(tile.y + scale * (box.y + box.h) <= problem.y + problem.h);
      for (const layout of ['square', 'individual']) verifyPacking(pack(page, scale, sets, layout), page, scale, sets, 3);
    }
  }
});

test('パーツのみで10セットを1枚に詰め、固定寸法では複数頁に配置', () => {
  const page = pageSize('portrait', true);
  for (const layout of ['square', 'individual']) {
    const scale = fitParts(page, 10, layout, 1);
    const packed = pack(page, scale, 10, layout, 1);
    assert.equal(packed.length, 1);
    verifyPacking(packed, page, scale, 10, 3);
    const fixed = pack(page, 40 / Math.SQRT2, 10, layout);
    assert.ok(fixed.length > 1);
    verifyPacking(fixed, page, 40 / Math.SQRT2, 10, 3);
  }
});

const artwork = (pieces, options) => artworkPaths(pieces, options).map(svgPath).join('');

test('シルエットは単一の塗りパスで、分割線を選択できる', () => {
  const p = square();
  const fill = artwork(p, { silhouette: true, gray: 155 });
  assert.equal((fill.match(/<path/g) ?? []).length, 1);
  assert.match(fill, /rgb\(155,155,155\)/);
  assert.doesNotMatch(fill, /stroke/);
  assert.equal((fill.match(/M/g) ?? []).length, 1);
  const problem = artwork(p, { silhouette: true, guides: true });
  assert.equal((problem.match(/stroke-width="/g) ?? []).length, 1);
  assert.doesNotMatch(problem, /stroke-dasharray/);
  assert.match(artwork(p, { guides: true }), /stroke-width="0\.65"\s+stroke-dasharray="2 2"/);
  assert.doesNotMatch(artwork(p), /stroke-dasharray/);
});

const rect = (x, y, w, h) => [
  { x, y }, { x: x + w, y },
  { x: x + w, y: y + h }, { x, y: y + h }
];

test('和集合は微小な座標誤差と部分接触の境界を除き、輪郭寸法を保つ', () => {
  const wobble = 1e-8;
  const polygons = [rect(0, 0, 1, 2), rect(1 + wobble, .5, 1 - wobble, 1)];
  const loops = unionLoops(polygons);
  assert.equal(loops.length, 1);
  assert.deepEqual(bounds(loops.flat()), { x: 0, y: 0, w: 2, h: 2 });
  close(area(loops[0]), 3);
  assert.equal(loops[0].some((p, i) => {
    const q = loops[0][(i + 1) % loops[0].length];
    return Math.abs(p.x - 1) < 1e-6 && Math.abs(q.x - 1) < 1e-6 &&
      (p.y + q.y) / 2 > .5 && (p.y + q.y) / 2 < 1.5;
  }), false);
});

test('和集合は穴・点接触・離れた図形を保持', () => {
  const ring = [rect(0, 0, 4, 1), rect(0, 3, 4, 1), rect(0, 1, 1, 2), rect(3, 1, 1, 2)];
  const loops = unionLoops([...ring, rect(4, 4, 1, 1), rect(6, 0, 1, 1)]);
  assert.deepEqual(loops.map(area).sort((a, b) => a - b), [1, 1, 4, 16]);
  assert.deepEqual(bounds(loops.find(loop => area(loop) === 4)), { x: 1, y: 1, w: 2, h: 2 });
});

test('和集合は交差・重複・内包を処理し、重なりを穴にしない', () => {
  const base = rect(0, 0, 2, 2);
  const crossing = [{x: 1, y: 1}, {x: 3, y: 1}, {x: 1, y: 3}];
  const loops = unionLoops([base, crossing, base, rect(.25, .25, .25, .25)]);
  assert.equal(loops.length, 1);
  close(area(loops[0]), 5);
  assert.deepEqual(bounds(loops[0]), { x: 0, y: 0, w: 3, h: 3 });
});

test('回転・反転したタングラムの和集合も内部境界を持たない', () => {
  for (let angle = 0; angle < 360; angle += 45) {
    const c = Math.cos(angle * Math.PI / 180), s = Math.sin(angle * Math.PI / 180);
    for (const flip of [1, -1]) {
      const polygons = square().map(piece => shape({ ...piece, flipped: flip === -1, angle,
        x: 25 + flip * piece.x * c - piece.y * s, y: 10 + flip * piece.x * s + piece.y * c }).polygon);
      const loops = unionLoops(polygons);
      assert.equal(loops.length, 1);
      close(area(loops[0]), 16);
      const actual = bounds(loops[0]), expected = bounds(polygons.flat());
      for (const key of ['x', 'y', 'w', 'h']) close(actual[key], expected[key]);
    }
  }
});
