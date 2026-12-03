import assert from 'node:assert/strict';
import test from 'node:test';
import { inflateSync } from 'node:zlib';
import jspdf from '../vendor/jspdf.umd.min.js';
import { makePdf } from '../pdf-output.mjs';
import { artworkPaths, pageSize } from '../print.mjs';
import { square } from '../geometry.mjs';

const mmPerPoint = 25.4 / 72;
const close = (actual, expected) => assert.ok(Math.abs(actual - expected) < 1e-6, `${actual} ≠ ${expected}`);

for (const orientation of ['portrait', 'landscape']) {
  test(`直接生成PDF（${orientation}）のページ数、ベクター図形、50 mmの基準線`, async () => {
    const { width, height } = pageSize(orientation, true);
    const scale = 20;
    const ruler = {
      lines: [[{ x: 10, y: height - 13 }, { x: 60, y: height - 13 }]],
      stroke: '#222', width: .28
    };
    const pages = [true, false, false].map(silhouette => ({
      width, height, scale, labels: [], ruler,
      tiles: [{ x: 10, y: 20, paths: artworkPaths(square(), { silhouette, guides: true }) }]
    }));
    const blob = makePdf(pages, { jsPDF: jspdf.jsPDF });
    assert.equal(blob.type, 'application/pdf');
    const bytes = Buffer.from(await blob.arrayBuffer());
    const source = bytes.toString('latin1');
    assert.match(source, /\/Count 3\b/);
    assert.match(source, /\/PrintScaling \/None/);
    assert.doesNotMatch(source, /\/Subtype \/Image/);
    const dimensions = [...source.matchAll(/\/MediaBox \[0 0 ([\d.]+) ([\d.]+)\]/g)];
    assert.equal(dimensions.length, 3);
    for (const [, w, h] of dimensions) {
      close(Number(w) * mmPerPoint, width);
      close(Number(h) * mmPerPoint, height);
    }
    const streams = [...source.matchAll(/\/Length (\d+)\n\/Filter \/FlateDecode\n>>\nstream\n/g)];
    assert.equal(streams.length, 3);
    for (const [index, match] of streams.entries()) {
      const start = match.index + match[0].length;
      const operators = inflateSync(bytes.subarray(start, start + Number(match[1]))).toString();
      assert.match(operators, index === 0 ? /\nf\*\n/ : /\nS\n/);
      const xPoints = [...operators.matchAll(/^([\d.]+) [\d.]+ [ml]$/gm)].map(m => Number(m[1]) * mmPerPoint);
      close(Math.max(...xPoints) - Math.min(...xPoints), 4 * scale);
      close(xPoints.at(-1) - xPoints.at(-2), 50);
    }
  });
}
