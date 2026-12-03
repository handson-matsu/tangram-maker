import assert from 'node:assert/strict';
import test from 'node:test';
import { definitions, square } from '../geometry.mjs';
import { artworkPaths, pack, pageSize } from '../print.mjs';
import { colors, nextPieceSet, pieceFill } from '../piece-colors.mjs';

test('白・単色・種類・セットの色分けと問題シルエットの独立', () => {
  const pieces = square();
  const fills = options => artworkPaths(pieces, options).filter(p => p.fill).map(p => p.fill);
  assert.deepEqual(fills(), ['#fff']);
  assert.deepEqual(fills({ coloring: { mode: 'single', single: 6 } }), [colors[6].fill]);
  assert.equal(fills({ coloring: { mode: 'type' } }).length, 5);
  assert.deepEqual(fills({ coloring: { mode: 'set' }, set: 9 }), [colors[2].fill]);
  assert.deepEqual(fills({ silhouette: true, gray: 120, coloring: { mode: 'type' } }), ['rgb(120,120,120)']);
  const paths = artworkPaths(pieces, { guides: true, coloring: { mode: 'type' } });
  assert.deepEqual(paths.at(-2).dash, [2, 2]);
  assert.equal(paths.at(-2).stroke, '#595959');
  assert.equal(paths.at(-1).stroke, '#151515');
});

test('個別追加は種類ごとの定員を守り、セット追加は空の組を選ぶ', () => {
  const large = square()[0], type = definitions[large.id].type;
  const partial = { ...large, set: 0 };
  assert.equal(nextPieceSet([partial], type), 0);
  assert.equal(nextPieceSet([partial, partial], type), 1);
  assert.equal(nextPieceSet([partial]), 1);
});

test('2種類の用紙配置と改ページをまたいでも各セットは7枚・同色になる', () => {
  for (const layout of ['square', 'individual']) {
    const pages = pack(pageSize('portrait', false), 32, 10, layout);
    assert.ok(pages.length > 1);
    const sets = Array.from({ length: 10 }, () => []);
    for (const tile of pages.flat()) {
      sets[tile.set].push(...tile.pieces.map(piece => ({
        id: piece.id, color: pieceFill({ ...piece, set: tile.set }, { mode: 'set' })
      })));
    }
    sets.forEach((set, i) => {
      assert.deepEqual(set.map(piece => piece.id).sort(), [0, 1, 2, 3, 4, 5, 6]);
      assert.deepEqual([...new Set(set.map(piece => piece.color))], [colors[i % colors.length].fill]);
    });
  }
});
