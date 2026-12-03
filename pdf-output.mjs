const mmPerCssPixel = 25.4 / 96;

function drawPath(pdf, artwork, x = 0, y = 0, scale = 1) {
  const { lines, closed, fill, evenOdd, stroke, width, dash, fixedStroke, round } = artwork;
  if (!lines.length) return;
  for (const [first, ...rest] of lines) {
    pdf.moveTo(x + first.x * scale, y + first.y * scale);
    for (const point of rest) pdf.lineTo(x + point.x * scale, y + point.y * scale);
    if (closed) pdf.close();
  }
  if (fill) {
    pdf.setFillColor(fill);
    if (evenOdd) pdf.fillEvenOdd();
    else pdf.fill();
  } else if (stroke) {
    const unit = fixedStroke ? mmPerCssPixel : scale;
    pdf.setDrawColor(stroke);
    pdf.setLineWidth(width * unit);
    pdf.setLineDashPattern((dash ?? []).map(length => length * unit), 0);
    pdf.setLineJoin(round ? 'round' : 'miter');
    pdf.setLineCap(round ? 'round' : 'butt');
    pdf.stroke();
  }
}

function drawText(pdf, { text, x, y, size, bold, centered }, canvas, family) {
  // Keep Japanese and other user-entered glyphs portable without a network font.
  // Only the labels use bitmaps. All geometry is written as native PDF paths.
  const pixelsPerMm = 600 / 25.4;
  const font = `${bold ? 700 : 400} ${size * pixelsPerMm}px ${family}`;
  const ctx = canvas.getContext('2d');
  ctx.font = font;
  const metrics = ctx.measureText(text);
  const left = Math.ceil(Math.max(0, metrics.actualBoundingBoxLeft) + 2);
  const right = Math.ceil(Math.max(metrics.width, metrics.actualBoundingBoxRight) + 2);
  const top = Math.ceil(Math.max(0, metrics.actualBoundingBoxAscent) + 2);
  const bottom = Math.ceil(Math.max(0, metrics.actualBoundingBoxDescent) + 2);
  canvas.width = left + right;
  canvas.height = top + bottom;
  ctx.font = font;
  ctx.fillStyle = '#20312b';
  ctx.fillText(text, left, top);
  pdf.addImage(canvas.toDataURL('image/png'), 'PNG',
    x - (left + (centered ? metrics.width / 2 : 0)) / pixelsPerMm, y - top / pixelsPerMm,
    canvas.width / pixelsPerMm, canvas.height / pixelsPerMm);
}

export function makePdf(pages, { jsPDF, canvas, fontFamily, title }) {
  const first = pages[0];
  const orientation = page => page.width > page.height ? 'landscape' : 'portrait';
  const format = page => [page.width, page.height];
  const pdf = new jsPDF({ orientation: orientation(first), unit: 'mm', format: format(first), compress: true, precision: 8 });
  pdf.viewerPreferences({ PrintScaling: 'None' });
  pdf.setProperties({ title: title || 'タングラム問題メーカー' });
  pages.forEach((page, index) => {
    if (index) pdf.addPage(format(page), orientation(page));
    for (const tile of page.tiles) {
      for (const artwork of tile.paths) drawPath(pdf, artwork, tile.x, tile.y, page.scale);
    }
    if (page.ruler) drawPath(pdf, page.ruler);
    for (const label of page.labels) drawText(pdf, label, canvas, fontFamily);
  });
  return pdf.output('blob');
}
