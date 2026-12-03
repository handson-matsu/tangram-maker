import { recordAccessOnce } from './access-counter.mjs';
import { analyze, bounds, counts, definitions, path, requiredSets, shape, snap, square, types } from './geometry.mjs';
import { artworkPaths, svgPath, fitParts, fitProblem, maxSingleScale, pack, pageSize, problemTile } from './print.mjs';
import { colors, nextPieceSet, pieceFill } from './piece-colors.mjs';
import { makePdf } from './pdf-output.mjs';

const $ = id => document.getElementById(id);
const value = id => $(id).value;
const checked = id => $(id).checked;
const visible = (id, state) => { $(id).hidden = !state; };
const on = (id, event, handler) => $(id).addEventListener(event, handler);
const board = $('board');
const positiveInteger = value => Number.isSafeInteger(value) && value > 0;

let project = { title: '', maxSets: 1, pieces: [] };
let selected = null;
let drag = null;
const past = [], future = [];

let coloring = { mode: 'white', single: 0 };
const colorModes = [
  ['white', '白'], ['single', '単色'], ['type', 'ピースの種類ごと'], ['set', 'セットごと']
];

for (const id of ['editor-colors', 'print-colors']) {
  $(id).innerHTML = `<label class="field">パーツの色<select data-mode>
    ${colorModes.map(([mode, name]) => `<option value="${mode}">${name}</option>`).join('')}
    </select></label>
    <label class="field" data-single-row hidden>単色の色<select data-single>
    ${colors.map(({ name }, index) => `<option value="${index}">${name}</option>`).join('')}
    </select></label>`;
  on(id, 'input', () => {
    const control = $(id);
    coloring = { mode: control.querySelector('[data-mode]').value, single: Number(control.querySelector('[data-single]').value) };
    for (const group of document.querySelectorAll('.piece-colors')) {
      group.querySelector('[data-mode]').value = coloring.mode;
      group.querySelector('[data-single]').value = coloring.single;
      group.querySelector('[data-single-row]').hidden = coloring.mode !== 'single';
    }
    if ($('print-view').hidden) renderBoard(project.pieces);
    else updatePrint();
  });
}

const paletteButtons = types.map(({ name }, type) => {
  const id = definitions.findIndex(d => d.type === type);
  const form = shape({ id, x: 0, y: 0, angle: 0, flipped: false });
  const { x, y, w, h } = bounds(form.polygon);
  const button = document.createElement('button');
  button.className = 'palette-item';
  button.innerHTML = `<svg viewBox="${x-.2} ${y-.2} ${w+.4} ${h+.4}" aria-hidden="true">
    <path d="${path(form.polygon)}" fill="#fff" stroke="#20312b" stroke-width="1.4" vector-effect="non-scaling-stroke"/>
    </svg><span>${name}</span><span></span>`;
  button.addEventListener('click', () => addPieces([{ id, x: 0, y: 0, angle: 0, flipped: false }]));
  $('palette').append(button);
  return button;
});

function geometryBox(pieces) {
  return bounds(pieces.flatMap(piece => shape(piece).polygon));
}

function fitBoard() {
  const box = project.pieces.length ? geometryBox(project.pieces) : { x: -4, y: -3, w: 8, h: 6 };
  const ratio = board.clientWidth / board.clientHeight || 1;
  const w = Math.max(box.w + 3, 10, (box.h + 3) * ratio);
  const h = Math.max(box.h + 3, w / ratio);
  board.setAttribute('viewBox', [box.x + (box.w - w) / 2, box.y + (box.h - h) / 2, w, h].join(' '));
}

function renderBoard(pieces) {
  const analysis = analyze(pieces);
  const forms = pieces.map(shape);
  const order = forms.map((_, i) => i);
  if (selected !== null && forms[selected]) {
    order.splice(selected, 1);
    order.push(selected);
  }
  board.innerHTML = order.map(i => {
    const { polygon, guides } = forms[i];
    const outline = path(polygon);
    const fill = pieceFill(pieces[i], coloring);
    const classes = ['piece-outline', analysis.overlapping.has(i) ? 'overlap' : '', i === selected ? 'selected' : ''];
    return `<g data-index="${i}">
      ${i === selected && !analysis.overlapping.has(i) ? `<path class="selection" d="${outline}" vector-effect="non-scaling-stroke"/>` : ''}
      <path class="${classes.join(' ')}" d="${outline}" fill="${fill}" vector-effect="non-scaling-stroke"/>
      ${checked('editor-guides') && guides.length ? `<path d="${guides.map(line => path(line, false)).join('')}" fill="none" stroke="${fill === '#fff' ? '#7d837f' : '#595959'}" stroke-width="1" stroke-dasharray="3 3" vector-effect="non-scaling-stroke" pointer-events="none"/>` : ''}
    </g>`;
  }).join('');
  visible('empty', !pieces.length);
  const warnings = [];
  if (analysis.overlapping.size) warnings.push(`重なり ${analysis.overlapping.size}枚`);
  if (analysis.components > 1) warnings.push(`つながっていない形 ${analysis.components}個`);
  const message = warnings.join(' ／ ') || (pieces.length ? 'すべてのピースがつながっています' : '');
  if ($('diagnostics').textContent !== message) $('diagnostics').textContent = message;
  $('diagnostics').toggleAttribute('data-warning', warnings.length > 0);
}

function renderEditor({ fit = false, syncFields = false } = {}) {
  if (syncFields) {
    $('title').value = project.title;
    $('max-sets').value = project.maxSets;
  }
  if (fit) fitBoard();
  renderBoard(project.pieces);
  const totals = counts(project.pieces);
  paletteButtons.forEach((button, i) => {
    const remaining = project.maxSets * types[i].capacity - totals[i];
    button.lastElementChild.textContent = `残り ${remaining}枚`;
    button.disabled = remaining <= 0;
  });
  $('add-square').disabled = totals.some((n, i) => n + types[i].capacity > project.maxSets * types[i].capacity);
  $('summary').textContent = `使用ピース ${project.pieces.length}枚 ／ 必要なセット ${requiredSets(project.pieces)}組`;
  for (const id of ['ccw', 'cw', 'flip', 'delete']) $(id).disabled = selected === null;
  $('undo').disabled = !past.length;
  $('redo').disabled = !future.length;
}

function commit(next, options) {
  past.push(project);
  if (past.length > 100) past.shift();
  future.length = 0;
  project = next;
  renderEditor(options);
}

function history(from, to) {
  if (!from.length) return;
  to.push(project);
  project = from.pop();
  selected = null;
  renderEditor({ fit: true, syncFields: true });
}

function addPieces(additions) {
  const box = geometryBox(additions);
  const occupied = project.pieces.map(p => bounds(shape(p).polygon));
  // Scan a compact grid so repeated additions stay near the existing workspace.
  let slot;
  for (let i = 0; !slot; i++) {
    const x = i % 5 * 5, y = Math.floor(i / 5) * 5;
    if (occupied.every(b => x + box.w + .35 <= b.x || b.x + b.w + .35 <= x ||
      y + box.h + .35 <= b.y || b.y + b.h + .35 <= y)) slot = { x, y };
  }
  const set = nextPieceSet(project.pieces, additions.length === 1 ? definitions[additions[0].id].type : undefined);
  const pieces = [...project.pieces, ...additions.map(p => ({
    ...p, set, x: slot.x + p.x - box.x, y: slot.y + p.y - box.y
  }))];
  selected = pieces.length - 1;
  commit({ ...project, pieces }, { fit: true });
}

function updateSelected(change, autoSnap = true) {
  if (selected === null) return;
  const pieces = [...project.pieces];
  let piece = { ...pieces[selected], ...change(pieces[selected]) };
  if (autoSnap && checked('snap')) piece = snap(piece, pieces.filter((_, i) => i !== selected), snapRadius());
  pieces[selected] = piece;
  commit({ ...project, pieces }, { fit: !inView(piece) });
}

function removeSelected() {
  if (selected === null) return;
  const pieces = project.pieces.filter((_, i) => i !== selected);
  selected = null;
  commit({ ...project, pieces });
}

function boardPoint(event) {
  return new DOMPoint(event.clientX, event.clientY).matrixTransform(board.getScreenCTM().inverse());
}

const snapRadius = () => Math.min(.65, 13 / Math.abs(board.getScreenCTM()?.a || 1));

function inView(piece) {
  const { x, y, width, height } = board.viewBox.baseVal;
  return shape(piece).polygon.every(p => p.x >= x && p.x <= x + width && p.y >= y && p.y <= y + height);
}

board.addEventListener('pointerdown', event => {
  if (drag || event.button !== 0) return;
  const group = event.target.closest('[data-index]');
  selected = group ? Number(group.dataset.index) : null;
  if (selected !== null) {
    const piece = project.pieces[selected];
    drag = { pointer: event.pointerId, start: boardPoint(event), piece, preview: piece,
      clientX: event.clientX, clientY: event.clientY,
      others: project.pieces.filter((_, i) => i !== selected) };
    board.setPointerCapture(event.pointerId);
  }
  renderEditor();
});

function moveDrag(event) {
  if (drag?.pointer !== event.pointerId) return;
  if (Math.hypot(event.clientX - drag.clientX, event.clientY - drag.clientY) < 3 && drag.preview === drag.piece) return;
  const position = boardPoint(event);
  const moved = { ...drag.piece, x: drag.piece.x + position.x - drag.start.x,
    y: drag.piece.y + position.y - drag.start.y };
  drag.preview = checked('snap') ? snap(moved, drag.others, snapRadius()) : moved;
  return project.pieces.map((p, i) => i === selected ? drag.preview : p);
}

board.addEventListener('pointermove', event => {
  const pieces = moveDrag(event);
  if (pieces) renderBoard(pieces);
});

board.addEventListener('pointerup', event => {
  if (drag?.pointer !== event.pointerId) return;
  const pieces = moveDrag(event);
  const changed = drag.preview.x !== drag.piece.x || drag.preview.y !== drag.piece.y;
  const fit = !inView(drag.preview);
  drag = null;
  if (changed && pieces) commit({ ...project, pieces }, { fit });
  else renderEditor();
});

function cancelDrag(event) {
  if (drag?.pointer !== event.pointerId) return;
  drag = null;
  renderEditor();
}

board.addEventListener('pointercancel', cancelDrag);
board.addEventListener('lostpointercapture', cancelDrag);

on('add-square', 'click', () => addPieces(square()));
on('undo', 'click', () => history(past, future));
on('redo', 'click', () => history(future, past));
on('fit', 'click', fitBoard);
on('ccw', 'click', () => updateSelected(p => ({ angle: (p.angle + 315) % 360 })));
on('cw', 'click', () => updateSelected(p => ({ angle: (p.angle + 45) % 360 })));
on('flip', 'click', () => updateSelected(p => ({ flipped: !p.flipped })));
on('delete', 'click', removeSelected);
on('editor-guides', 'change', () => renderEditor());
on('title', 'change', () => {
  const title = value('title').trim();
  $('title').value = title;
  if (title !== project.title) commit({ ...project, title });
});
on('max-sets', 'change', () => {
  const maxSets = Number(value('max-sets'));
  if (!positiveInteger(maxSets) || maxSets < requiredSets(project.pieces)) {
    $('set-notice').textContent = 'セット数は、使用中のピースに必要な数以上の整数にしてください。';
    $('max-sets').value = project.maxSets;
    return;
  }
  $('set-notice').textContent = '';
  if (maxSets !== project.maxSets) commit({ ...project, maxSets });
});

window.addEventListener('keydown', event => {
  if ($('editor-view').hidden || event.target.closest?.('input, textarea, select') || drag) return;
  if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'z') {
    event.preventDefault();
    event.shiftKey ? history(future, past) : history(past, future);
    return;
  }
  const offsets = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
  if (selected !== null && offsets[event.key]) {
    event.preventDefault();
    const [dx, dy] = offsets[event.key];
    const step = event.shiftKey ? .5 : .1;
    updateSelected(p => ({ x: p.x + dx * step, y: p.y + dy * step }), false);
  }
  if (event.key === 'Delete') removeSelected();
});

const escapeText = text => text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');

let printPages = [];
let pdfUrl;

function makeSheet(page, label, tiles, scale, options, ruler, headings = []) {
  const labels = headings.map(heading => ({ ...heading, x: page.x }));
  const rulerX = page.x, rulerY = page.height - 13;
  const marks = ruler ? {
    lines: [
      [{ x: rulerX, y: rulerY }, { x: rulerX + 50, y: rulerY }],
      ...[rulerX, rulerX + 50].map(x => [{ x, y: rulerY - 1.5 }, { x, y: rulerY + 1.5 }])
    ], stroke: '#222', width: .28
  } : null;
  if (ruler) labels.push({ text: '50 mm', x: rulerX + 25, y: rulerY - 2, size: 3, centered: true });
  return {
    width: page.width, height: page.height, label, scale, labels, ruler: marks,
    tiles: tiles.map(({ x, y, pieces, set }) => ({ x, y, paths: artworkPaths(pieces, { ...options, set }) }))
  };
}

function sheetPreview(page) {
  const labels = page.labels.map(({ text, x, y, size, bold, centered }) =>
    `<text x="${x}" y="${y}" font-size="${size}" ${bold ? 'font-weight="700"' : ''}
      ${centered ? 'text-anchor="middle"' : ''}>${escapeText(text)}</text>`).join('');
  return `<div class="sheet-page" style="--paper-width:${page.width}mm;--paper-height:${page.height}mm">
    <svg class="sheet" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${page.width} ${page.height}"
    width="${page.width}mm" height="${page.height}mm" preserveAspectRatio="xMinYMin slice"
    role="img" aria-label="${page.label}">
    ${page.tiles.map(({ x, y, paths }) => `<g transform="translate(${x} ${y}) scale(${page.scale})">${paths.map(svgPath).join('')}</g>`).join('')}
    ${page.ruler ? svgPath(page.ruler) : ''}${labels}
    </svg></div>`;
}

function clearPdfLink() {
  if (pdfUrl) URL.revokeObjectURL(pdfUrl);
  pdfUrl = null;
  $('pdf-open').removeAttribute('href');
  visible('pdf-open', false);
  $('pdf-error').textContent = '';
}

function savePdf() {
  try {
    const blob = makePdf(printPages, {
      jsPDF: globalThis.jspdf.jsPDF,
      canvas: document.createElement('canvas'),
      fontFamily: getComputedStyle($('sheets')).fontFamily,
      title: project.title
    });
    clearPdfLink();
    pdfUrl = URL.createObjectURL(blob);
    $('pdf-open').href = pdfUrl;
    visible('pdf-open', true);
    const download = document.createElement('a');
    download.href = pdfUrl;
    download.download = `${project.title.replace(/[\\/:*?"<>|]/g, '_') || 'tangram'}.pdf`;
    document.body.append(download);
    download.click();
    download.remove();
  } catch (error) {
    console.error(error);
    $('pdf-error').textContent = 'PDFを作成できませんでした。画面を再読み込みしてお試しください。';
  }
}

function updatePrint() {
  const output = value('output');
  const hasProblem = project.pieces.length > 0;
  const includesProblem = output === 'both' || output === 'problem';
  const includesAnswer = output === 'answer' || (includesProblem && checked('include-answer'));
  const includesParts = output === 'both' || output === 'parts';
  const linked = hasProblem && (output !== 'parts' || checked('linked'));
  const ruler = value('ruler') === 'on';
  const orientation = value('orientation');
  const layout = value('layout');
  const page = pageSize(orientation, ruler);
  const numberOfSets = requiredSets(project.pieces);
  const sets = value('part-sets') === '' && !$('part-sets').validity.badInput ? numberOfSets || 1 : Number(value('part-sets'));
  $('part-sets').placeholder = `自動（${numberOfSets || 1}）`;

  visible('problem-options', hasProblem && (includesProblem || includesAnswer || linked));
  visible('include-answer-row', includesProblem);
  visible('gray-row', includesProblem);
  visible('parts-options', includesParts || linked);
  visible('part-sets-row', includesParts);
  visible('print-colors', includesParts);
  visible('parts-scale-row', output === 'parts' && hasProblem);
  visible('linked-options', linked);
  visible('standalone-options', includesParts && !linked);
  visible('mm-row', value('sizing') === 'mm');
  visible('page-limit-row', value('sizing') === 'pages');
  $('percent-label').value = `${value('percent')}%`;

  function show(pages, message, warning = false) {
    clearPdfLink();
    printPages = pages;
    $('sheets').innerHTML = pages.map(sheetPreview).join('');
    $('pdf-save').disabled = !pages.length;
    $('print').disabled = !pages.length;
    $('print-status').textContent = message;
    $('print-status').toggleAttribute('data-warning', warning);
    $('page-rule').textContent = `@page { size: A4 ${orientation}; margin: 0; }`;
  }

  if ((includesProblem || includesAnswer) && !hasProblem) return show([], '編集画面でピースを配置するか、「パーツのみ」を選んでください。', true);
  if (includesParts && !positiveInteger(sets)) return show([], 'セット数は1以上の整数を入力してください。', true);

  const headings = [];
  let lineY = 10;
  if (checked('show-title') && project.title) {
    headings.push({ text: project.title, y: lineY + 6, size: 4.4, bold: true });
    lineY += 10;
  }
  const metadata = [];
  if (checked('show-sets')) metadata.push(`必要なセット数 ${numberOfSets}組`);
  if (checked('show-count')) metadata.push(`使用ピース ${project.pieces.length}枚`);
  if (metadata.length) {
    headings.push({ text: metadata.join('　　'), y: lineY + 4, size: 3.5 });
    lineY += 8;
  }
  const problemPage = pageSize(orientation, ruler, lineY - 10);
  const limit = Number(value('page-limit'));
  const maxScale = maxSingleScale(page, layout);
  let scale;
  let scaleNote = '';
  if (linked) {
    const box = geometryBox(project.pieces);
    const ideal = fitProblem(problemPage, box);
    scale = Math.min(ideal, maxScale) * Number(value('percent')) / 100;
    if (ideal > maxScale) scaleNote = '　パーツが用紙に収まる縮尺が上限です。';
  } else if (value('sizing') === 'pages') {
    if (!positiveInteger(limit)) return show([], '用紙枚数は1以上の整数を入力してください。', true);
    scale = fitParts(page, sets, layout, limit);
    if (!scale) return show([], '指定枚数に収まりません。用紙枚数を増やしてください。', true);
  } else {
    const mm = Number(value('mm'));
    if (!Number.isFinite(mm) || mm < .1) return show([], '直角辺は0.1 mm以上を入力してください。', true);
    scale = mm / Math.SQRT2;
    if (scale > maxScale + 1e-8) return show([], `この配置では直角辺を約 ${(maxScale * Math.SQRT2).toFixed(2)} mm 以下にしてください。`, true);
  }

  const pages = [];
  const guides = checked('print-guides');
  if (includesProblem || includesAnswer) {
    const tile = problemTile(project.pieces, problemPage, geometryBox(project.pieces), scale);
    if (includesProblem) pages.push(makeSheet(problemPage, '問題', [tile], scale,
      { silhouette: true, gray: Number(value('gray')), guides }, ruler, headings));
    if (includesAnswer) pages.push(makeSheet(problemPage, '解答', [tile], scale, { guides }, ruler, [
      ...headings, { text: '解答', y: page.height - 5, size: 3.2 }
    ]));
  }
  if (includesParts) {
    const packing = pack(page, scale, sets, layout, !linked && value('sizing') === 'pages' ? limit : Infinity);
    if (!packing) return show([], '用紙に収まりません。縮尺を小さくするか、配置を変更してください。', true);
    packing.forEach((tiles, i) => pages.push(makeSheet(page, `パーツ ${i + 1}ページ`, tiles, scale, { guides, coloring }, ruler)));
  }
  const fewer = includesParts && linked && sets < numberOfSets;
  show(pages, `A4 ${pages.length}枚 ／ 小三角形の直角辺 ${(scale * Math.SQRT2).toFixed(2)} mm。${scaleNote}${fewer ? '　印刷するセット数が問題に必要な数を下回っています。' : ''}`, fewer);
}

function openPrint() {
  visible('editor-view', false);
  visible('print-view', true);
  visible('open-print', false);
  if (!project.pieces.length) $('output').value = 'parts';
  updatePrint();
  $('back').focus();
}

on('open-print', 'click', openPrint);
on('back', 'click', () => {
  visible('print-view', false);
  visible('editor-view', true);
  renderBoard(project.pieces);
  visible('open-print', true);
  $('open-print').focus();
});
on('print-controls', 'input', event => {
  if (!event.target.closest('.piece-colors')) updatePrint();
});
on('pdf-save', 'click', savePdf);
on('print', 'click', () => window.print());
window.addEventListener('beforeprint', () => {
  if ($('print-view').hidden) openPrint();
});
new ResizeObserver(() => { if (!drag && board.clientWidth) fitBoard(); }).observe(board);
renderEditor({ fit: true, syncFields: true });
recordAccessOnce();
