const SVG_NS = 'http://www.w3.org/2000/svg';

export const LONGCAT_HEAD_URL = new URL('./assets/longcat_head.webp', import.meta.url).href;
export const LONGCAT_MID_URL = new URL('./assets/longcat_mid.webp', import.meta.url).href;
export const LONGCAT_TAIL_URL = new URL('./assets/longcat_tail.webp', import.meta.url).href;

export const EDGES = Object.freeze(['top', 'right', 'bottom', 'left']);

/**
 * Exact sampled v3 prone side-view cross-section profile (from metrics_v3.json).
 * Vertical fraction 0.0 = outer purple back top outline, 1.0 = inner white belly bottom outline.
 */
export const LONGCAT_METRICS = Object.freeze({
  tubeH: 104,
  outlineColor: '#321f50',
  backColor: '#7a63a6',
  bellyColor: '#fdf4f1',
  bellyShadeColor: '#dec8d9',
  head: Object.freeze({
    width: 460,
    height: 277,
    tubeY0: 144,
    tubeY1: 247,
    tubeCenterY: 195.5,
    tubeH: 104,
  }),
  tail: Object.freeze({
    width: 312,
    height: 255,
    tubeY0: 130,
    tubeY1: 233,
    tubeCenterY: 181.5,
    tubeH: 104,
  }),
});

/**
 * Concentric inward-offset bands relative to tube centerline (d = 0).
 * Negative d moves outward (back side); positive d moves inward (belly side).
 */
export const LONGCAT_BANDS = Object.freeze([
  Object.freeze({ name: 'outline', color: LONGCAT_METRICS.outlineColor, offsetFrac: 0, widthFrac: 1.0 }),
  Object.freeze({ name: 'back', color: LONGCAT_METRICS.backColor, offsetFrac: -0.0766, widthFrac: 0.7892 }),
  Object.freeze({ name: 'belly', color: LONGCAT_METRICS.bellyColor, offsetFrac: 0.3705, widthFrac: 0.109 }),
  Object.freeze({ name: 'shade', color: LONGCAT_METRICS.bellyShadeColor, offsetFrac: 0.4471, widthFrac: 0.0482 }),
]);

const STRAIGHT_INDICES = Object.freeze([0, 2, 4, 6]);
const EDGE_TO_SEG = Object.freeze({ top: 0, right: 2, bottom: 4, left: 6 });

function clamp(v, lo, hi) {
  return Math.max(lo, Math.min(hi, v));
}

function fmt(n) {
  return Number.isFinite(n) ? Number(n.toFixed(3)) : 0;
}

function nextRand(rng) {
  const v = typeof rng === 'function' ? rng() : Math.random();
  if (!Number.isFinite(v)) return 0.5;
  return clamp(v, 0, 0.9999999);
}

/**
 * Build the 8-segment CW perimeter description for a rounded-rectangle box
 * shifted inward by `inwardD`. All 4 straight lengths remain invariant across `inwardD`.
 */
function makeBoxSegments(box, baseRadius, inwardD = 0) {
  const x0 = box.x0 + inwardD;
  const y0 = box.y0 + inwardD;
  const x1 = box.x1 - inwardD;
  const y1 = box.y1 - inwardD;
  const r = Math.max(2, baseRadius - inwardD);
  const lH = Math.max(1, box.x1 - box.x0 - 2 * baseRadius);
  const lV = Math.max(1, box.y1 - box.y0 - 2 * baseRadius);
  const lArc = (Math.PI / 2) * r;

  const raw = [
    { kind: 'line', edge: 'top', xA: x0 + r, yA: y0, xB: x1 - r, yB: y0, tx: 1, ty: 0, inx: 0, iny: 1, len: lH },
    { kind: 'arc', cx: x1 - r, cy: y0 + r, a0: -Math.PI / 2, r, len: lArc },
    { kind: 'line', edge: 'right', xA: x1, yA: y0 + r, xB: x1, yB: y1 - r, tx: 0, ty: 1, inx: -1, iny: 0, len: lV },
    { kind: 'arc', cx: x1 - r, cy: y1 - r, a0: 0, r, len: lArc },
    { kind: 'line', edge: 'bottom', xA: x1 - r, yA: y1, xB: x0 + r, yB: y1, tx: -1, ty: 0, inx: 0, iny: -1, len: lH },
    { kind: 'arc', cx: x0 + r, cy: y1 - r, a0: Math.PI / 2, r, len: lArc },
    { kind: 'line', edge: 'left', xA: x0, yA: y1 - r, xB: x0, yB: y0 + r, tx: 0, ty: -1, inx: 1, iny: 0, len: lV },
    { kind: 'arc', cx: x0 + r, cy: y0 + r, a0: Math.PI, r, len: lArc },
  ];

  let acc = 0;
  const segs = raw.map((seg, index) => {
    const startS = acc;
    acc += seg.len;
    return { ...seg, index, startS, endS: acc };
  });
  return { segs, perimeter: acc, radius: r };
}

function pointOnLineSeg(seg, localOffset) {
  const u = seg.len > 0 ? clamp(localOffset, 0, seg.len) / seg.len : 0;
  return {
    x: seg.xA + (seg.xB - seg.xA) * u,
    y: seg.yA + (seg.yB - seg.yA) * u,
    tx: seg.tx,
    ty: seg.ty,
    inx: seg.inx,
    iny: seg.iny,
  };
}

/**
 * Build a concentric rounded-rectangle SVG sub-path shifted inward by `inwardD`,
 * starting at `startOffset` on straight edge `startEdge` and ending at `endOffset`
 * on straight edge `endEdge` (traversing in `dir` = +1 CW or -1 CCW).
 * Because all straight lengths are identical for every `inwardD`, every concentric
 * band shares the EXACT same start and end cross-section lines.
 */
export function buildOffsetSubPath(
  box,
  baseRadius,
  startEdge,
  startOffset,
  endEdge,
  endOffset,
  dir,
  inwardD = 0,
  sameEdgeFullWrap = false,
) {
  const { segs, radius } = makeBoxSegments(box, baseRadius, inwardD);
  const startIdx = EDGE_TO_SEG[startEdge];
  const endIdx = EDGE_TO_SEG[endEdge];
  const startSeg = segs[startIdx];
  const endSeg = segs[endIdx];

  const sOff = clamp(startOffset, 0, startSeg.len);
  const eOff = clamp(endOffset, 0, endSeg.len);
  const startPt = pointOnLineSeg(startSeg, sOff);
  const endPt = pointOnLineSeg(endSeg, eOff);

  const cmds = [`M ${fmt(startPt.x)} ${fmt(startPt.y)}`];

  // Single-edge segment without wrapping around corners
  if (startIdx === endIdx && !sameEdgeFullWrap) {
    cmds.push(`L ${fmt(endPt.x)} ${fmt(endPt.y)}`);
    return cmds.join(' ');
  }

  let idx = startIdx;
  if (dir === 1) {
    // Finish remaining portion of start straight edge
    if (startSeg.len - sOff > 1e-4) {
      cmds.push(`L ${fmt(startSeg.xB)} ${fmt(startSeg.yB)}`);
    }
    idx = (idx + 1) % 8;
    let guard = 0;
    while (idx !== endIdx && guard++ < 16) {
      const seg = segs[idx];
      if (seg.kind === 'line') {
        cmds.push(`L ${fmt(seg.xB)} ${fmt(seg.yB)}`);
      } else {
        const nextLine = segs[(idx + 1) % 8];
        cmds.push(`A ${fmt(radius)} ${fmt(radius)} 0 0 1 ${fmt(nextLine.xA)} ${fmt(nextLine.yA)}`);
      }
      idx = (idx + 1) % 8;
    }
    if (eOff > 1e-4) {
      cmds.push(`L ${fmt(endPt.x)} ${fmt(endPt.y)}`);
    }
  } else {
    // Finish backward portion of start straight edge toward xA, yA
    if (sOff > 1e-4) {
      cmds.push(`L ${fmt(startSeg.xA)} ${fmt(startSeg.yA)}`);
    }
    idx = (idx + 7) % 8;
    let guard = 0;
    while (idx !== endIdx && guard++ < 16) {
      const seg = segs[idx];
      if (seg.kind === 'line') {
        cmds.push(`L ${fmt(seg.xA)} ${fmt(seg.yA)}`);
      } else {
        const prevLine = segs[(idx + 7) % 8];
        cmds.push(`A ${fmt(radius)} ${fmt(radius)} 0 0 0 ${fmt(prevLine.xB)} ${fmt(prevLine.yB)}`);
      }
      idx = (idx + 7) % 8;
    }
    if (endSeg.len - eOff > 1e-4) {
      cmds.push(`L ${fmt(endPt.x)} ${fmt(endPt.y)}`);
    }
  }

  return cmds.join(' ');
}

/**
 * Pick a randomized prone side-view longcat placement for a pane.
 */
export function pickCatPlacement(paneId, rng = Math.random) {
  const edge = EDGES[Math.floor(nextRand(rng) * EDGES.length)];
  const dir = nextRand(rng) < 0.5 ? 1 : -1;
  let tMin = 0.24;
  let tMax = 0.74;
  if (edge === 'top') {
    // Keep prone head & stretched front paws away from top-left title icon & top-right .pane-actions
    tMin = dir === 1 ? 0.36 : 0.24;
    tMax = dir === 1 ? 0.66 : 0.52;
  }
  const t = tMin + nextRand(rng) * (tMax - tMin);
  const wrapFraction = 0.62 + nextRand(rng) * 0.16;
  return {
    paneId: String(paneId ?? ''),
    edge,
    t: Number(t.toFixed(4)),
    dir,
    wrapFraction: Number(wrapFraction.toFixed(4)),
  };
}

/**
 * Build exact single-SVG 3-segment prone longcat geometry:
 * - 4 concentric asymmetric mid bands (`outline`, `back`, `belly`, `shade`)
 * - Exact single-SVG `<image>` transforms `matrix(tx ty inx iny ax ay)` for Head & Tail
 * - Guaranteed straight-edge start & end with non-colliding head/tail clearance
 */
export function buildLongcatGeometry(width, height, radius = 24, placement = null, options = {}) {
  const w = Math.max(48, Number(width) || 0);
  const h = Math.max(32, Number(height) || 0);
  const minDim = Math.min(w, h);

  let tubeH;
  if (Number.isFinite(options.tubeH) && options.tubeH > 0) {
    tubeH = options.tubeH;
  } else if (minDim < 120) {
    tubeH = clamp(minDim * 0.2, 11, 13);
  } else if (minDim < 360) {
    tubeH = clamp(15 + ((minDim - 120) / 240) * 3, 16, 18);
  } else {
    tubeH = 22;
  }

  const scale = tubeH / LONGCAT_METRICS.tubeH;
  const headW = LONGCAT_METRICS.head.width * scale;
  const headH = LONGCAT_METRICS.head.height * scale;
  const headCenterY = LONGCAT_METRICS.head.tubeCenterY * scale;
  const tailW = LONGCAT_METRICS.tail.width * scale;
  const tailH = LONGCAT_METRICS.tail.height * scale;
  const tailCenterY = LONGCAT_METRICS.tail.tubeCenterY * scale;
  const overlapPx = clamp(options.overlapPx ?? 0.6, 0, 2);

  // Position centerline slightly outward so white belly rests on pane border cleanly
  const inset = Number.isFinite(options.inset) ? options.inset : (tubeH >= 20 ? -4 : -2.5);
  const box = { x0: inset, y0: inset, x1: w - inset, y1: h - inset };
  const bw = Math.max(16, box.x1 - box.x0);
  const bh = Math.max(16, box.y1 - box.y0);
  const baseRadius = Math.max(8, Math.min(Number(radius) || 24, bw / 2 - 4, bh / 2 - 4));

  const { segs, perimeter } = makeBoxSegments(box, baseRadius, 0);

  const edge = EDGES.includes(placement?.edge) ? placement.edge : 'top';
  const dir = placement?.dir === -1 ? -1 : 1;
  const rawT = Number.isFinite(placement?.t) ? placement.t : 0.48;
  const desiredWrap = clamp(
    Number.isFinite(placement?.wrapFraction) ? placement.wrapFraction : 0.7,
    0.35,
    0.84,
  );

  const startIdx = EDGE_TO_SEG[edge];
  const startSeg = segs[startIdx];

  // Keep stretched front paws & head neatly along the start straight edge
  const headBackNeed = Math.min(headW * 0.8, Math.max(4, startSeg.len * 0.68));
  const startAheadNeed = Math.min(12, startSeg.len * 0.18);

  let startOffset;
  if (edge === 'top' || edge === 'right') {
    startOffset = clamp(rawT, 0.15, 0.85) * startSeg.len;
  } else {
    startOffset = (1 - clamp(rawT, 0.15, 0.85)) * startSeg.len;
  }

  if (dir === 1) {
    const lo = Math.min(headBackNeed, startSeg.len - startAheadNeed);
    const hi = Math.max(lo, startSeg.len - startAheadNeed);
    startOffset = clamp(startOffset, lo, hi);
  } else {
    const hi = Math.max(startAheadNeed, startSeg.len - headBackNeed);
    const lo = Math.min(startAheadNeed, hi);
    startOffset = clamp(startOffset, lo, hi);
  }
  const startS = startSeg.startS + startOffset;

  function normS(s) {
    return ((s % perimeter) + perimeter) % perimeter;
  }
  function forwardDist(fromS, toS) {
    return dir === 1 ? normS(toS - fromS) : normS(fromS - toS);
  }

  const minHeadTailGap = headW + tailW + 14;
  const maxBodyLen = Math.max(24, perimeter - minHeadTailGap);
  const minBodyLen = Math.min(maxBodyLen, Math.max(24, perimeter * 0.34));
  const targetLen = clamp(desiredWrap * perimeter, minBodyLen, maxBodyLen);

  let best = null;
  let bestScore = Infinity;

  for (const sIdx of STRAIGHT_INDICES) {
    const seg = segs[sIdx];
    const tailAheadNeed = Math.min(tailW * 0.8, Math.max(4, seg.len * 0.6));
    const tailEntryNeed = Math.min(10, seg.len * 0.16);
    let candLo;
    let candHi;
    if (dir === 1) {
      candLo = tailEntryNeed;
      candHi = seg.len - tailAheadNeed;
    } else {
      candLo = tailAheadNeed;
      candHi = seg.len - tailEntryNeed;
    }
    if (candHi < candLo) {
      candLo = seg.len * 0.5;
      candHi = seg.len * 0.5;
    }

    const steps = 16;
    for (let k = 0; k <= steps; k++) {
      const candOff = candLo + ((candHi - candLo) * k) / steps;
      const candS = seg.startS + candOff;
      const d = forwardDist(startS, candS);
      if (d < minBodyLen || d > maxBodyLen) continue;
      const sameEdgePenalty = sIdx === startIdx ? 20 : 0;
      const score = Math.abs(d - targetLen) + sameEdgePenalty;
      if (score < bestScore) {
        bestScore = score;
        best = { segIndex: sIdx, edge: seg.edge, offset: candOff, bodyLen: d };
      }
    }
  }

  if (!best) {
    for (const sIdx of STRAIGHT_INDICES) {
      const seg = segs[sIdx];
      const candOff = seg.len * 0.5;
      const d = forwardDist(startS, seg.startS + candOff);
      if (d >= 16 && d <= Math.max(24, perimeter - 24)) {
        const score = Math.abs(d - targetLen);
        if (score < bestScore) {
          bestScore = score;
          best = { segIndex: sIdx, edge: seg.edge, offset: candOff, bodyLen: d };
        }
      }
    }
  }

  if (!best) {
    // Ultra-compact fallback on the same edge
    const delta = Math.min(startSeg.len * 0.4, 32);
    const candOff = clamp(startOffset + dir * delta, 0, startSeg.len);
    best = { segIndex: startIdx, edge, offset: candOff, bodyLen: Math.abs(candOff - startOffset) };
  }

  const endSeg = segs[best.segIndex];
  const sameEdgeFullWrap = best.segIndex === startIdx && best.bodyLen > startSeg.len;

  const startPt = pointOnLineSeg(startSeg, startOffset);
  const endPt = pointOnLineSeg(endSeg, best.offset);

  const stx = dir * startPt.tx;
  const sty = dir * startPt.ty;
  const etx = dir * endPt.tx;
  const ety = dir * endPt.ty;

  // Build exact concentric SVG paths for all 4 asymmetric prone bands
  const bands = LONGCAT_BANDS.map((band) => {
    const inwardD = band.offsetFrac * tubeH;
    const strokeWidth = band.widthFrac * tubeH;
    const d = buildOffsetSubPath(
      box,
      baseRadius,
      edge,
      startOffset,
      best.edge,
      best.offset,
      dir,
      inwardD,
      sameEdgeFullWrap,
    );
    return {
      name: band.name,
      color: band.color,
      inwardD: fmt(inwardD),
      strokeWidth: fmt(strokeWidth),
      d,
    };
  });

  const headMatrix = `matrix(${fmt(stx)} ${fmt(sty)} ${fmt(startPt.inx)} ${fmt(startPt.iny)} ${fmt(startPt.x)} ${fmt(startPt.y)})`;
  const tailMatrix = `matrix(${fmt(etx)} ${fmt(ety)} ${fmt(endPt.inx)} ${fmt(endPt.iny)} ${fmt(endPt.x)} ${fmt(endPt.y)})`;

  return {
    width: fmt(w),
    height: fmt(h),
    radius: fmt(baseRadius),
    inset: fmt(inset),
    tubeH: fmt(tubeH),
    scale: Number(scale.toFixed(6)),
    perimeter: fmt(perimeter),
    bodyLength: fmt(best.bodyLen),
    clearance: fmt(perimeter - best.bodyLen),
    edge,
    endEdge: best.edge,
    startOnStraight: true,
    endOnStraight: true,
    dir,
    wrapFraction: Number((best.bodyLen / perimeter).toFixed(4)),
    pathD: bands[0].d,
    bands,
    start: {
      x: fmt(startPt.x),
      y: fmt(startPt.y),
      tx: fmt(stx),
      ty: fmt(sty),
      inx: fmt(startPt.inx),
      iny: fmt(startPt.iny),
      imageX: fmt(-headW + overlapPx),
      imageY: fmt(-headCenterY),
      imageW: fmt(headW),
      imageH: fmt(headH),
      transform: headMatrix,
    },
    end: {
      x: fmt(endPt.x),
      y: fmt(endPt.y),
      tx: fmt(etx),
      ty: fmt(ety),
      inx: fmt(endPt.inx),
      iny: fmt(endPt.iny),
      imageX: fmt(-overlapPx),
      imageY: fmt(-tailCenterY),
      imageW: fmt(tailW),
      imageH: fmt(tailH),
      transform: tailMatrix,
    },
  };
}

function createSvgEl(doc, tag, attrs = {}) {
  const el = doc.createElementNS
    ? doc.createElementNS(SVG_NS, tag)
    : doc.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    el.setAttribute?.(k, String(v));
  }
  return el;
}

function readRadiusPx(pane, doc) {
  try {
    const view = doc?.defaultView || globalThis;
    const cs = view?.getComputedStyle?.(pane);
    const parsed = parseFloat(cs?.borderTopLeftRadius || '');
    if (Number.isFinite(parsed) && parsed > 0) return parsed;
  } catch {}
  return 24;
}

function measurePane(pane) {
  const rect = pane.getBoundingClientRect?.();
  const w = (rect && rect.width > 0 ? rect.width : pane.offsetWidth) || 0;
  const h = (rect && rect.height > 0 ? rect.height : pane.offsetHeight) || 0;
  return { width: w, height: h };
}

/**
 * Mount unified single-SVG prone side-view longcat borders on every `.pane[data-pane]`.
 * Head (<image>), Mid (concentric <path>s), and Tail (<image>) live inside ONE
 * `<g class="jikimao-cat-whole">` so they share the exact same SVG coordinate space
 * (0.000px seam error) and cast ONE unified drop-shadow (zero self-shadow!).
 */
export function mountLongcatBorders(ctx, options = {}) {
  const doc = ctx?.body?.ownerDocument || ctx?.root?.ownerDocument || globalThis.document;
  const rng = typeof options.rng === 'function' ? options.rng : Math.random;
  const placements = new Map();
  const overlays = new Map();
  let destroyed = false;

  function getPlacement(paneId) {
    let p = placements.get(paneId);
    if (!p) {
      p = pickCatPlacement(paneId, rng);
      placements.set(paneId, p);
    }
    return p;
  }

  function createOverlay(paneEl, paneId) {
    const frame = doc.createElement('div');
    frame.className = 'jikimao-cat-frame';
    frame.setAttribute('aria-hidden', 'true');
    if (frame.dataset) frame.dataset.pane = paneId;

    const svg = createSvgEl(doc, 'svg', {
      class: 'jikimao-cat-svg',
      overflow: 'visible',
    });

    const wholeGroup = createSvgEl(doc, 'g', { class: 'jikimao-cat-whole' });
    const midGroup = createSvgEl(doc, 'g', { class: 'jikimao-cat-mid' });

    const bandPaths = new Map();
    for (const band of LONGCAT_BANDS) {
      const pathEl = createSvgEl(doc, 'path', {
        class: `jikimao-cat-${band.name}`,
        fill: 'none',
        stroke: band.color,
        'stroke-linecap': 'butt',
        'stroke-linejoin': 'round',
      });
      bandPaths.set(band.name, pathEl);
      midGroup.append(pathEl);
    }

    const headImg = createSvgEl(doc, 'image', {
      class: 'jikimao-cat-head',
      href: LONGCAT_HEAD_URL,
      preserveAspectRatio: 'none',
    });

    const tailImg = createSvgEl(doc, 'image', {
      class: 'jikimao-cat-tail',
      href: LONGCAT_TAIL_URL,
      preserveAspectRatio: 'none',
    });

    wholeGroup.append(midGroup, headImg, tailImg);
    svg.append(wholeGroup);
    frame.append(svg);
    paneEl.append(frame);

    const record = {
      paneEl,
      paneId,
      frame,
      svg,
      wholeGroup,
      midGroup,
      bandPaths,
      headImg,
      tailImg,
      observer: null,
    };

    if (typeof globalThis.ResizeObserver === 'function') {
      const ro = new ResizeObserver(() => {
        if (!destroyed) updateOverlay(record);
      });
      ro.observe(paneEl);
      record.observer = ro;
    }

    overlays.set(paneEl, record);
    return record;
  }

  function updateOverlay(record) {
    const { paneEl, paneId, frame, svg, bandPaths, headImg, tailImg } = record;
    const { width, height } = measurePane(paneEl);
    if (width < 72 || height < 28) {
      frame.style.display = 'none';
      return;
    }
    frame.style.display = '';

    const folded = !!paneEl.classList?.contains?.('folded');
    const basePlacement = getPlacement(paneId);
    const radius = readRadiusPx(paneEl, doc);

    const geom = folded
      ? buildLongcatGeometry(
          width,
          height,
          Math.min(radius, height / 2 - 2),
          { ...basePlacement, edge: 'top', dir: 1, t: 0.36, wrapFraction: 0.35 },
          { tubeH: 12, inset: -1.5 },
        )
      : buildLongcatGeometry(width, height, radius, basePlacement);

    svg.setAttribute?.('viewBox', `0 0 ${geom.width} ${geom.height}`);

    for (const band of geom.bands) {
      const el = bandPaths.get(band.name);
      if (!el) continue;
      el.setAttribute?.('d', band.d);
      el.setAttribute?.('stroke-width', String(band.strokeWidth));
    }

    headImg.setAttribute?.('x', String(geom.start.imageX));
    headImg.setAttribute?.('y', String(geom.start.imageY));
    headImg.setAttribute?.('width', String(geom.start.imageW));
    headImg.setAttribute?.('height', String(geom.start.imageH));
    headImg.setAttribute?.('transform', geom.start.transform);

    tailImg.setAttribute?.('x', String(geom.end.imageX));
    tailImg.setAttribute?.('y', String(geom.end.imageY));
    tailImg.setAttribute?.('width', String(geom.end.imageW));
    tailImg.setAttribute?.('height', String(geom.end.imageH));
    tailImg.setAttribute?.('transform', geom.end.transform);

    if (frame.dataset) {
      frame.dataset.edge = geom.edge;
      frame.dataset.endEdge = geom.endEdge || '';
      frame.dataset.dir = geom.dir === 1 ? 'cw' : 'ccw';
      frame.dataset.tube = String(geom.tubeH);
    }
  }

  function removeOverlay(paneEl) {
    const rec = overlays.get(paneEl);
    if (!rec) return;
    overlays.delete(paneEl);
    try {
      rec.observer?.disconnect?.();
    } catch {}
    rec.frame.remove?.();
  }

  function sync(payload = null) {
    if (destroyed) return;
    const roots = [
      payload?.canvas ?? ctx?.canvas ?? doc?.querySelector?.('#canvas'),
      payload?.floatingLayer ?? ctx?.floatingLayer ?? doc?.querySelector?.('#floating-layer'),
    ].filter(Boolean);

    const activePanes = new Set();
    for (const rootEl of roots) {
      const list = rootEl.querySelectorAll?.('.pane[data-pane]') || [];
      for (const paneEl of list) {
        activePanes.add(paneEl);
      }
    }

    for (const paneEl of [...overlays.keys()]) {
      if (!activePanes.has(paneEl)) {
        removeOverlay(paneEl);
      }
    }

    for (const paneEl of activePanes) {
      const paneId = paneEl.dataset?.pane || paneEl.getAttribute?.('data-pane') || '';
      if (!paneId) continue;
      let rec = overlays.get(paneEl);
      if (!rec) {
        rec = createOverlay(paneEl, paneId);
      } else if (rec.frame.parentNode !== paneEl) {
        paneEl.append(rec.frame);
      }
      updateOverlay(rec);
    }
  }

  const offLayout = typeof ctx?.onLayout === 'function' ? ctx.onLayout((info) => sync(info)) : null;

  const view = doc?.defaultView || globalThis;
  const onWinResize = () => sync();
  view?.addEventListener?.('resize', onWinResize);

  sync();

  function destroy() {
    if (destroyed) return;
    destroyed = true;
    try {
      offLayout?.();
    } catch {}
    try {
      view?.removeEventListener?.('resize', onWinResize);
    } catch {}
    for (const paneEl of [...overlays.keys()]) {
      removeOverlay(paneEl);
    }
    placements.clear();
  }

  ctx?.signal?.addEventListener?.('abort', destroy, { once: true });

  return {
    sync,
    placements,
    overlays,
    destroy,
  };
}
