const SVG_NS = 'http://www.w3.org/2000/svg';

export const LONGCAT_HEAD_URL = new URL('./assets/longcat_head.webp', import.meta.url).href;
export const LONGCAT_MID_URL = new URL('./assets/longcat_mid.webp', import.meta.url).href;
export const LONGCAT_TAIL_URL = new URL('./assets/longcat_tail.webp', import.meta.url).href;

export const EDGES = Object.freeze(['top', 'right', 'bottom', 'left']);

/**
 * Pixel-calibrated Figure-1 tube profile (from metrics.json).
 */
export const LONGCAT_METRICS = Object.freeze({
  tubePx: 96,
  outlineColor: '#1c0f3a',
  furColor: '#755ea8',
  edgeColor: '#cfc4db',
  bellyColor: '#fef7f1',
  outlineFrac: 1.0,
  furFrac: 0.9474,
  edgeFrac: 0.695,
  bellyFrac: 0.6623,
  head: Object.freeze({ width: 252, height: 345, tubePx: 96, anchorX: 0.5 }),
  tail: Object.freeze({ width: 214, height: 215, tubePx: 96, anchorX: 0.5 }),
});

const STRAIGHT_INDICES = Object.freeze([0, 2, 4, 6]);
const EDGE_TO_SEG = Object.freeze({ top: 0, right: 2, bottom: 4, left: 6 });

function clamp(v, lo, hi) {
  return Math.max(lo, Math.min(hi, v));
}

function fmt(n) {
  return Number.isFinite(n) ? Number(n.toFixed(2)) : 0;
}

function nextRand(rng) {
  const v = typeof rng === 'function' ? rng() : Math.random();
  if (!Number.isFinite(v)) return 0.5;
  return clamp(v, 0, 0.9999999);
}

/**
 * Convert a travel tangent (tx, ty) to CSS rotation degrees for vertical sprites
 * whose natural tube travel direction is DOWN (0, +1).
 *   DOWN  ( 0,  1) ->   0 deg
 *   RIGHT ( 1,  0) -> -90 deg
 *   UP    ( 0, -1) -> -180 deg
 *   LEFT  (-1,  0) -> +90 deg
 */
export function tangentToSpriteDeg(tx, ty) {
  let deg = (Math.atan2(ty, tx) * 180) / Math.PI - 90;
  deg = ((((deg + 180) % 360) + 360) % 360) - 180;
  if (Math.abs(deg + 180) < 1e-6) deg = 180;
  return fmt(deg);
}

/**
 * Pick a randomized 3-segment longcat placement for a pane.
 * - `edge`: 'top' | 'right' | 'bottom' | 'left'
 * - `t`: normalized position along the chosen edge's safe straight span
 * - `dir`: +1 (clockwise) or -1 (counter-clockwise)
 * - `wrapFraction`: preferred fraction of perimeter wrapped by Mid [0.64, 0.80]
 */
export function pickCatPlacement(paneId, rng = Math.random) {
  const edge = EDGES[Math.floor(nextRand(rng) * EDGES.length)];
  const dir = nextRand(rng) < 0.5 ? 1 : -1;
  let tMin = 0.24;
  let tMax = 0.74;
  if (edge === 'top') {
    // Keep head & hair well away from top-left title icon and top-right .pane-actions
    tMin = dir === 1 ? 0.34 : 0.28;
    tMax = dir === 1 ? 0.64 : 0.56;
  }
  const t = tMin + nextRand(rng) * (tMax - tMin);
  const wrapFraction = 0.64 + nextRand(rng) * 0.16;
  return {
    paneId: String(paneId ?? ''),
    edge,
    t: Number(t.toFixed(4)),
    dir,
    wrapFraction: Number(wrapFraction.toFixed(4)),
  };
}

/**
 * Build exact 3-segment (Head -> Bendable Mid SVG -> Tail) rounded-rectangle
 * geometry with zero-seam sprite scaling, exact tangent rotation, straight-segment
 * start/end snapping, and guaranteed head/tail non-collision.
 */
export function buildLongcatGeometry(width, height, radius = 24, placement = null, options = {}) {
  const w = Math.max(48, Number(width) || 0);
  const h = Math.max(32, Number(height) || 0);
  const minDim = Math.min(w, h);

  // Chubby Figure-1 tube thickness: 22px on regular panes, 16-18px on compact/nested panes
  let tubeWidth;
  if (Number.isFinite(options.tubeWidth) && options.tubeWidth > 0) {
    tubeWidth = options.tubeWidth;
  } else if (minDim < 120) {
    tubeWidth = clamp(minDim * 0.22, 11, 14);
  } else if (minDim < 340) {
    tubeWidth = clamp(15 + ((minDim - 120) / 220) * 3, 16, 18);
  } else {
    tubeWidth = 22;
  }

  const scale = tubeWidth / LONGCAT_METRICS.tubePx;
  const headW = LONGCAT_METRICS.head.width * scale;
  const headH = LONGCAT_METRICS.head.height * scale;
  const tailW = LONGCAT_METRICS.tail.width * scale;
  const tailH = LONGCAT_METRICS.tail.height * scale;
  const overlapPx = clamp(options.overlapPx ?? 1.5, 0.5, 3);

  // Position tube centerline slightly outward (-5px on normal panes, -3px on compact)
  // so pane content & header controls stay crisp while hair stays inside canvas margins.
  const inset = Number.isFinite(options.inset) ? options.inset : (tubeWidth >= 20 ? -5 : -3);
  const x0 = inset;
  const y0 = inset;
  const x1 = w - inset;
  const y1 = h - inset;
  const bw = Math.max(16, x1 - x0);
  const bh = Math.max(16, y1 - y0);
  const r = Math.max(6, Math.min(Number(radius) || 24, bw / 2 - 4, bh / 2 - 4));

  const lTop = Math.max(1, bw - 2 * r);
  const lRight = Math.max(1, bh - 2 * r);
  const lBot = lTop;
  const lLeft = lRight;
  const lArc = (Math.PI / 2) * r;

  const rawSegs = [
    { kind: 'line', edge: 'top', xA: x0 + r, yA: y0, xB: x1 - r, yB: y0, len: lTop },
    { kind: 'arc', cx: x1 - r, cy: y0 + r, a0: -Math.PI / 2, len: lArc },
    { kind: 'line', edge: 'right', xA: x1, yA: y0 + r, xB: x1, yB: y1 - r, len: lRight },
    { kind: 'arc', cx: x1 - r, cy: y1 - r, a0: 0, len: lArc },
    { kind: 'line', edge: 'bottom', xA: x1 - r, yA: y1, xB: x0 + r, yB: y1, len: lBot },
    { kind: 'arc', cx: x0 + r, cy: y1 - r, a0: Math.PI / 2, len: lArc },
    { kind: 'line', edge: 'left', xA: x0, yA: y1 - r, xB: x0, yB: y0 + r, len: lLeft },
    { kind: 'arc', cx: x0 + r, cy: y0 + r, a0: Math.PI, len: lArc },
  ];

  let acc = 0;
  const segs = rawSegs.map((seg, index) => {
    const startS = acc;
    acc += seg.len;
    return { ...seg, index, startS, endS: acc };
  });
  const perimeter = acc;

  function normS(s) {
    return ((s % perimeter) + perimeter) % perimeter;
  }

  function findSegIndex(sNorm) {
    for (let i = 0; i < segs.length; i++) {
      if (sNorm < segs[i].endS || i === segs.length - 1) return i;
    }
    return 0;
  }

  function evalSeg(seg, sClamped) {
    const local = clamp(sClamped - seg.startS, 0, seg.len);
    if (seg.kind === 'line') {
      const u = seg.len > 0 ? local / seg.len : 0;
      const dx = seg.xB - seg.xA;
      const dy = seg.yB - seg.yA;
      const mag = Math.hypot(dx, dy) || 1;
      const tx = dx / mag;
      const ty = dy / mag;
      return {
        x: seg.xA + dx * u,
        y: seg.yA + dy * u,
        tx,
        ty,
        nx: ty,
        ny: -tx,
      };
    }
    const ang = seg.a0 + (local / seg.len) * (Math.PI / 2);
    const tx = -Math.sin(ang);
    const ty = Math.cos(ang);
    return {
      x: seg.cx + r * Math.cos(ang),
      y: seg.cy + r * Math.sin(ang),
      tx,
      ty,
      nx: Math.cos(ang),
      ny: Math.sin(ang),
    };
  }

  function pointAt(s) {
    const sn = normS(s);
    const idx = findSegIndex(sn);
    return { ...evalSeg(segs[idx], sn), segIndex: idx, kind: segs[idx].kind };
  }

  let edge = EDGES.includes(placement?.edge) ? placement.edge : 'top';
  const dir = placement?.dir === -1 ? -1 : 1;
  const rawT = Number.isFinite(placement?.t) ? placement.t : 0.48;
  const desiredWrap = clamp(
    Number.isFinite(placement?.wrapFraction) ? placement.wrapFraction : 0.72,
    0.45,
    0.85,
  );

  // If chosen edge is much shorter than headH and perpendicular axis is longer, keep valid clamp
  const startSegIdx = EDGE_TO_SEG[edge];
  const startSeg = segs[startSegIdx];

  // Ensure head (which extends headH BEHIND startS opposite dir) stays cleanly on the straight edge
  const headBackMargin = Math.min(headH * 0.74, Math.max(4, startSeg.len * 0.62));
  const startAheadMargin = Math.min(12, startSeg.len * 0.2);

  // Map normalized t along edge (left->right for top/bottom, top->bottom for right/left) to raw local offset
  let localFromStart;
  if (edge === 'top' || edge === 'right') {
    localFromStart = clamp(rawT, 0.15, 0.85) * startSeg.len;
  } else {
    localFromStart = (1 - clamp(rawT, 0.15, 0.85)) * startSeg.len;
  }

  if (dir === 1) {
    const lo = Math.min(headBackMargin, startSeg.len - startAheadMargin);
    const hi = Math.max(lo, startSeg.len - startAheadMargin);
    localFromStart = clamp(localFromStart, lo, hi);
  } else {
    const hi = Math.max(startAheadMargin, startSeg.len - headBackMargin);
    const lo = Math.min(startAheadMargin, hi);
    localFromStart = clamp(localFromStart, lo, hi);
  }
  const startS = startSeg.startS + localFromStart;

  // Smart end-point placement:
  // 1) Must land strictly on a straight segment (NOT inside a corner arc)
  // 2) Must leave room ahead for tailH on that straight segment
  // 3) Must leave clearance (perimeter - bodyLen) >= headH + tailH + 14 so head & tail never collide
  const minHeadTailGap = headH + tailH + 14;
  const maxBodyLen = Math.max(24, perimeter - minHeadTailGap);
  const minBodyLen = Math.min(maxBodyLen, Math.max(24, perimeter * 0.36));
  const targetLen = clamp(desiredWrap * perimeter, minBodyLen, maxBodyLen);

  function forwardDist(fromS, toS) {
    return dir === 1 ? normS(toS - fromS) : normS(fromS - toS);
  }

  let bestLen = null;
  let bestScore = Infinity;

  for (const sIdx of STRAIGHT_INDICES) {
    const seg = segs[sIdx];
    const tailAheadNeed = Math.min(tailH * 0.72, Math.max(4, seg.len * 0.52));
    const tailEntryNeed = Math.min(10, seg.len * 0.18);
    let candLo;
    let candHi;
    if (dir === 1) {
      candLo = seg.startS + tailEntryNeed;
      candHi = seg.endS - tailAheadNeed;
    } else {
      candLo = seg.startS + tailAheadNeed;
      candHi = seg.endS - tailEntryNeed;
    }
    if (candHi < candLo) {
      const mid = (seg.startS + seg.endS) * 0.5;
      candLo = mid;
      candHi = mid;
    }

    // Sample candidate points along [candLo, candHi] and find closest valid length to targetLen
    const steps = 16;
    for (let k = 0; k <= steps; k++) {
      const candS = candLo + ((candHi - candLo) * k) / steps;
      const d = forwardDist(startS, candS);
      if (d < minBodyLen || d > maxBodyLen) continue;
      // Slight preference for landing on a different edge than start when pane is spacious
      const sameEdgePenalty = sIdx === startSegIdx ? 18 : 0;
      const score = Math.abs(d - targetLen) + sameEdgePenalty;
      if (score < bestScore) {
        bestScore = score;
        bestLen = d;
      }
    }
  }

  // Fallback for ultra-compact panes: land cleanly at midpoint of best straight segment
  if (bestLen === null) {
    for (const sIdx of STRAIGHT_INDICES) {
      const seg = segs[sIdx];
      const mid = (seg.startS + seg.endS) * 0.5;
      const d = forwardDist(startS, mid);
      if (d >= 16 && d <= Math.max(24, perimeter - 24)) {
        const score = Math.abs(d - targetLen);
        if (score < bestScore) {
          bestScore = score;
          bestLen = d;
        }
      }
    }
  }
  const bodyLen = bestLen ?? clamp(targetLen, 16, Math.max(20, perimeter - 24));

  // Trace exact SVG Mid path from startS along dir for bodyLen
  const startPt = pointAt(startS);
  const cmds = [`M ${fmt(startPt.x)} ${fmt(startPt.y)}`];
  let rem = bodyLen;
  let curS = startS;
  let segIdx = findSegIndex(curS);
  let guard = 0;

  while (rem > 1e-4 && guard++ < 32) {
    const seg = segs[segIdx];
    if (dir === 1) {
      const avail = seg.endS - curS;
      if (avail <= 1e-6) {
        segIdx = (segIdx + 1) % segs.length;
        curS = segs[segIdx].startS;
        continue;
      }
      const step = Math.min(rem, avail);
      const nextS = curS + step;
      const pt = evalSeg(seg, nextS);
      if (seg.kind === 'line') {
        cmds.push(`L ${fmt(pt.x)} ${fmt(pt.y)}`);
      } else {
        cmds.push(`A ${fmt(r)} ${fmt(r)} 0 0 1 ${fmt(pt.x)} ${fmt(pt.y)}`);
      }
      rem -= step;
      curS = nextS;
      if (seg.endS - curS <= 1e-6) {
        segIdx = (segIdx + 1) % segs.length;
        curS = segs[segIdx].startS;
      }
    } else {
      const avail = curS - seg.startS;
      if (avail <= 1e-6) {
        segIdx = (segIdx + segs.length - 1) % segs.length;
        curS = segs[segIdx].endS;
        continue;
      }
      const step = Math.min(rem, avail);
      const nextS = curS - step;
      const pt = evalSeg(seg, nextS);
      if (seg.kind === 'line') {
        cmds.push(`L ${fmt(pt.x)} ${fmt(pt.y)}`);
      } else {
        cmds.push(`A ${fmt(r)} ${fmt(r)} 0 0 0 ${fmt(pt.x)} ${fmt(pt.y)}`);
      }
      rem -= step;
      curS = nextS;
      if (curS - seg.startS <= 1e-6) {
        segIdx = (segIdx + segs.length - 1) % segs.length;
        curS = segs[segIdx].endS;
      }
    }
  }

  const endS = normS(startS + dir * bodyLen);
  const endPt = pointAt(endS);

  const stx = dir * startPt.tx;
  const sty = dir * startPt.ty;
  const etx = dir * endPt.tx;
  const ety = dir * endPt.ty;

  const headAngleDeg = tangentToSpriteDeg(stx, sty);
  const tailAngleDeg = tangentToSpriteDeg(etx, ety);

  // Overlap sprites by overlapPx along the tube so subpixel AA never produces a gap
  const headAnchorX = startPt.x + stx * overlapPx;
  const headAnchorY = startPt.y + sty * overlapPx;
  const tailAnchorX = endPt.x - etx * overlapPx;
  const tailAnchorY = endPt.y - ety * overlapPx;

  return {
    width: fmt(w),
    height: fmt(h),
    radius: fmt(r),
    inset: fmt(inset),
    tubeWidth: fmt(tubeWidth),
    scale: Number(scale.toFixed(5)),
    perimeter: fmt(perimeter),
    bodyLength: fmt(bodyLen),
    clearance: fmt(perimeter - bodyLen),
    edge,
    endEdge: segs[endPt.segIndex]?.edge ?? null,
    startOnStraight: startPt.kind === 'line',
    endOnStraight: endPt.kind === 'line',
    dir,
    wrapFraction: Number((bodyLen / perimeter).toFixed(4)),
    pathD: cmds.join(' '),
    strokes: {
      outline: fmt(tubeWidth * LONGCAT_METRICS.outlineFrac),
      fur: fmt(tubeWidth * LONGCAT_METRICS.furFrac),
      edge: fmt(tubeWidth * LONGCAT_METRICS.edgeFrac),
      belly: fmt(tubeWidth * LONGCAT_METRICS.bellyFrac),
    },
    start: {
      x: fmt(startPt.x),
      y: fmt(startPt.y),
      tx: fmt(stx),
      ty: fmt(sty),
      nx: fmt(startPt.nx),
      ny: fmt(startPt.ny),
      anchorX: fmt(headAnchorX),
      anchorY: fmt(headAnchorY),
      angleDeg: headAngleDeg,
      headWidth: fmt(headW),
      headHeight: fmt(headH),
    },
    end: {
      x: fmt(endPt.x),
      y: fmt(endPt.y),
      tx: fmt(etx),
      ty: fmt(ety),
      nx: fmt(endPt.nx),
      ny: fmt(endPt.ny),
      anchorX: fmt(tailAnchorX),
      anchorY: fmt(tailAnchorY),
      angleDeg: tailAngleDeg,
      tailWidth: fmt(tailW),
      tailHeight: fmt(tailH),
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
 * Mount live 3-segment (Head -> Bendable Mid -> Tail) Gemini longcat borders
 * onto every `.pane[data-pane]` inside the canvas and floating layer.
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

    const mkPath = (cls, stroke) =>
      createSvgEl(doc, 'path', {
        class: cls,
        fill: 'none',
        stroke,
        'stroke-linecap': 'butt',
        'stroke-linejoin': 'round',
      });

    const outline = mkPath('jikimao-cat-outline', LONGCAT_METRICS.outlineColor);
    const fur = mkPath('jikimao-cat-fur', LONGCAT_METRICS.furColor);
    const edgeBand = mkPath('jikimao-cat-edge', LONGCAT_METRICS.edgeColor);
    const belly = mkPath('jikimao-cat-belly', LONGCAT_METRICS.bellyColor);

    svg.append(outline, fur, edgeBand, belly);

    const headImg = doc.createElement('img');
    headImg.className = 'jikimao-cat-head';
    headImg.src = LONGCAT_HEAD_URL;
    headImg.alt = '';
    headImg.decoding = 'async';
    headImg.draggable = false;

    const tailImg = doc.createElement('img');
    tailImg.className = 'jikimao-cat-tail';
    tailImg.src = LONGCAT_TAIL_URL;
    tailImg.alt = '';
    tailImg.decoding = 'async';
    tailImg.draggable = false;

    frame.append(svg, headImg, tailImg);
    paneEl.append(frame);

    const record = {
      paneEl,
      paneId,
      frame,
      svg,
      outline,
      fur,
      edgeBand,
      belly,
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
    const { paneEl, paneId, frame, svg, outline, fur, edgeBand, belly, headImg, tailImg } = record;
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
          { ...basePlacement, edge: 'top', dir: 1, t: 0.36, wrapFraction: 0.36 },
          { tubeWidth: 13, inset: -1 },
        )
      : buildLongcatGeometry(width, height, radius, basePlacement);

    svg.setAttribute?.('viewBox', `0 0 ${geom.width} ${geom.height}`);
    outline.setAttribute?.('d', geom.pathD);
    fur.setAttribute?.('d', geom.pathD);
    edgeBand.setAttribute?.('d', geom.pathD);
    belly.setAttribute?.('d', geom.pathD);

    outline.setAttribute?.('stroke-width', String(geom.strokes.outline));
    fur.setAttribute?.('stroke-width', String(geom.strokes.fur));
    edgeBand.setAttribute?.('stroke-width', String(geom.strokes.edge));
    belly.setAttribute?.('stroke-width', String(geom.strokes.belly));

    headImg.style.width = `${geom.start.headWidth}px`;
    headImg.style.height = `${geom.start.headHeight}px`;
    headImg.style.left = `${geom.start.anchorX}px`;
    headImg.style.top = `${geom.start.anchorY}px`;
    headImg.style.transform = `translate(-50%, -100%) rotate(${geom.start.angleDeg}deg)`;

    tailImg.style.width = `${geom.end.tailWidth}px`;
    tailImg.style.height = `${geom.end.tailHeight}px`;
    tailImg.style.left = `${geom.end.anchorX}px`;
    tailImg.style.top = `${geom.end.anchorY}px`;
    tailImg.style.transform = `translate(-50%, 0%) rotate(${geom.end.angleDeg}deg)`;

    if (frame.dataset) {
      frame.dataset.edge = geom.edge;
      frame.dataset.endEdge = geom.endEdge || '';
      frame.dataset.dir = geom.dir === 1 ? 'cw' : 'ccw';
      frame.dataset.tube = String(geom.tubeWidth);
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
