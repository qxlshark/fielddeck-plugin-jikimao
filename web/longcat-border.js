const SVG_NS = 'http://www.w3.org/2000/svg';
const CAT_HEAD_URL = new URL('./assets/cat_head_peeking.webp', import.meta.url).href;

export const EDGES = Object.freeze(['top', 'right', 'bottom', 'left']);

const EDGE_ANGLES = Object.freeze({
  top: 0,
  right: 90,
  bottom: 180,
  left: -90,
});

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
 * Pick a randomized longcat placement for a pane.
 * - `edge`: one of 'top' | 'right' | 'bottom' | 'left'
 * - `t`: normalized position along the straight portion of the chosen edge.
 *        When edge === 'top', restricted to [0.24, 0.64] to avoid top-left title
 *        icons and top-right .pane-actions buttons.
 *        Otherwise in [0.22, 0.72].
 * - `dir`: +1 (clockwise) or -1 (counter-clockwise)
 * - `wrapFraction`: fraction of the rounded-rectangle perimeter wrapped [0.86, 0.93]
 */
export function pickCatPlacement(paneId, rng = Math.random) {
  const edgeIdx = Math.floor(nextRand(rng) * EDGES.length);
  const edge = EDGES[edgeIdx];
  const tMin = edge === 'top' ? 0.24 : 0.22;
  const tMax = edge === 'top' ? 0.64 : 0.72;
  const t = tMin + nextRand(rng) * (tMax - tMin);
  const dir = nextRand(rng) < 0.5 ? 1 : -1;
  const wrapFraction = 0.86 + nextRand(rng) * 0.07;
  return {
    paneId: String(paneId ?? ''),
    edge,
    t: Number(t.toFixed(4)),
    dir,
    wrapFraction: Number(wrapFraction.toFixed(4)),
  };
}

/**
 * Build exact rounded-rectangle perimeter SVG path & anchor coordinates
 * for the Gemini longcat body, peeking cat head, fluffy tail, and star charms.
 */
export function buildLongcatGeometry(width, height, radius = 18, placement = null) {
  const w = Math.max(24, Number(width) || 0);
  const h = Math.max(24, Number(height) || 0);
  const inset = 0.5;
  const x0 = inset;
  const y0 = inset;
  const x1 = w - inset;
  const y1 = h - inset;
  const bw = Math.max(8, x1 - x0);
  const bh = Math.max(8, y1 - y0);
  const r = Math.max(4, Math.min(Number(radius) || 18, bw / 2 - 2, bh / 2 - 2));

  const edge = EDGES.includes(placement?.edge) ? placement.edge : 'top';
  const rawT = Number.isFinite(placement?.t) ? placement.t : 0.45;
  const t = edge === 'top' ? clamp(rawT, 0.24, 0.64) : clamp(rawT, 0.22, 0.72);
  const dir = placement?.dir === -1 ? -1 : 1;
  const wrapFraction = clamp(
    Number.isFinite(placement?.wrapFraction) ? placement.wrapFraction : 0.9,
    0.25,
    0.95,
  );

  const lTop = Math.max(0.01, bw - 2 * r);
  const lRight = Math.max(0.01, bh - 2 * r);
  const lBot = lTop;
  const lLeft = lRight;
  const lArc = (Math.PI / 2) * r;

  const rawSegs = [
    { kind: 'line', xA: x0 + r, yA: y0, xB: x1 - r, yB: y0, len: lTop },
    { kind: 'arc', cx: x1 - r, cy: y0 + r, a0: -Math.PI / 2, len: lArc },
    { kind: 'line', xA: x1, yA: y0 + r, xB: x1, yB: y1 - r, len: lRight },
    { kind: 'arc', cx: x1 - r, cy: y1 - r, a0: 0, len: lArc },
    { kind: 'line', xA: x1 - r, yA: y1, xB: x0 + r, yB: y1, len: lBot },
    { kind: 'arc', cx: x0 + r, cy: y1 - r, a0: Math.PI / 2, len: lArc },
    { kind: 'line', xA: x0, yA: y1 - r, xB: x0, yB: y0 + r, len: lLeft },
    { kind: 'arc', cx: x0 + r, cy: y0 + r, a0: Math.PI, len: lArc },
  ];

  let acc = 0;
  const segs = rawSegs.map((seg, index) => {
    const startS = acc;
    acc += seg.len;
    return { ...seg, index, startS, endS: acc };
  });
  const perimeter = acc;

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

  function normS(s) {
    return ((s % perimeter) + perimeter) % perimeter;
  }

  function findSegIndex(sNorm) {
    for (let i = 0; i < segs.length; i++) {
      if (sNorm < segs[i].endS || i === segs.length - 1) return i;
    }
    return 0;
  }

  function pointAt(s) {
    const sn = normS(s);
    const idx = findSegIndex(sn);
    return evalSeg(segs[idx], sn);
  }

  let startS = 0;
  if (edge === 'top') {
    startS = segs[0].startS + t * segs[0].len;
  } else if (edge === 'right') {
    startS = segs[2].startS + t * segs[2].len;
  } else if (edge === 'bottom') {
    startS = segs[4].startS + (1 - t) * segs[4].len;
  } else {
    startS = segs[6].startS + (1 - t) * segs[6].len;
  }

  const bodyLen = wrapFraction * perimeter;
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
  const exitTx = dir * endPt.tx;
  const exitTy = dir * endPt.ty;

  // Decorative 4-point Gemini sparkles near head & tail
  const headStarPt = pointAt(startS + dir * Math.min(44, bodyLen * 0.12));
  const tailStarPt = pointAt(endS - dir * Math.min(26, bodyLen * 0.08));
  const stars = [
    {
      x: fmt(headStarPt.x + headStarPt.nx * 7.5),
      y: fmt(headStarPt.y + headStarPt.ny * 7.5),
      size: 5.5,
      color: '#ffd6ee',
    },
    {
      x: fmt(tailStarPt.x + tailStarPt.nx * 6.5),
      y: fmt(tailStarPt.y + tailStarPt.ny * 6.5),
      size: 4.5,
      color: '#ffe8a8',
    },
  ];

  // Scale head cleanly on smaller panes
  const minDim = Math.min(w, h);
  const headScale = clamp(minDim / 220, 0.72, 1);
  const headWidth = fmt(56 * headScale);

  return {
    width: fmt(w),
    height: fmt(h),
    radius: fmt(r),
    perimeter: fmt(perimeter),
    bodyLength: fmt(bodyLen),
    edge,
    t,
    dir,
    wrapFraction,
    pathD: cmds.join(' '),
    start: {
      x: fmt(startPt.x),
      y: fmt(startPt.y),
      nx: fmt(startPt.nx),
      ny: fmt(startPt.ny),
      angleDeg: EDGE_ANGLES[edge],
      headWidth,
    },
    end: {
      x: fmt(endPt.x),
      y: fmt(endPt.y),
      tx: fmt(exitTx),
      ty: fmt(exitTy),
      nx: fmt(endPt.nx),
      ny: fmt(endPt.ny),
      tailTransform: `matrix(${fmt(exitTx)} ${fmt(exitTy)} ${fmt(endPt.nx)} ${fmt(endPt.ny)} ${fmt(endPt.x)} ${fmt(endPt.y)})`,
    },
    stars,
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

function starPath(cx, cy, r) {
  const inner = r * 0.34;
  return [
    `M ${fmt(cx)} ${fmt(cy - r)}`,
    `L ${fmt(cx + inner)} ${fmt(cy - inner)}`,
    `L ${fmt(cx + r)} ${fmt(cy)}`,
    `L ${fmt(cx + inner)} ${fmt(cy + inner)}`,
    `L ${fmt(cx)} ${fmt(cy + r)}`,
    `L ${fmt(cx - inner)} ${fmt(cy + inner)}`,
    `L ${fmt(cx - r)} ${fmt(cy)}`,
    `L ${fmt(cx - inner)} ${fmt(cy - inner)}`,
    'Z',
  ].join(' ');
}

function readRadiusPx(pane, doc) {
  try {
    const view = doc?.defaultView || globalThis;
    const cs = view?.getComputedStyle?.(pane);
    const parsed = parseFloat(cs?.borderTopLeftRadius || '');
    if (Number.isFinite(parsed) && parsed > 0) return parsed;
  } catch {}
  return 18;
}

function measurePane(pane) {
  const rect = pane.getBoundingClientRect?.();
  const w = (rect && rect.width > 0 ? rect.width : pane.offsetWidth) || 0;
  const h = (rect && rect.height > 0 ? rect.height : pane.offsetHeight) || 0;
  return { width: w, height: h };
}

/**
 * Mount live Gemini longcat border overlays on every `.pane[data-pane]`
 * inside the canvas and floating layer.
 */
export function mountLongcatBorders(ctx, options = {}) {
  const doc = ctx?.body?.ownerDocument || ctx?.root?.ownerDocument || globalThis.document;
  const rng = typeof options.rng === 'function' ? options.rng : Math.random;
  const placements = new Map();
  const overlays = new Map(); // paneEl -> { frame, svg, outline, fur, belly, tailGroup, starsGroup, headImg, gradId, observer }
  let gradSeq = 0;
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
    const gradId = `jikimao-tail-grad-${++gradSeq}`;
    const frame = doc.createElement('div');
    frame.className = 'jikimao-cat-frame';
    frame.setAttribute('aria-hidden', 'true');
    if (frame.dataset) frame.dataset.pane = paneId;

    const svg = createSvgEl(doc, 'svg', {
      class: 'jikimao-cat-svg',
      overflow: 'visible',
    });

    const defs = createSvgEl(doc, 'defs');
    const grad = createSvgEl(doc, 'linearGradient', {
      id: gradId,
      x1: '0%',
      y1: '20%',
      x2: '100%',
      y2: '80%',
    });
    grad.append(
      createSvgEl(doc, 'stop', { offset: '0%', 'stop-color': '#9a8ce0' }),
      createSvgEl(doc, 'stop', { offset: '48%', 'stop-color': '#e7b4e4' }),
      createSvgEl(doc, 'stop', { offset: '100%', 'stop-color': '#fffaff' }),
    );
    defs.append(grad);

    const outline = createSvgEl(doc, 'path', {
      class: 'jikimao-cat-outline',
      fill: 'none',
      stroke: '#2e234e',
      'stroke-width': '13',
      'stroke-linecap': 'round',
      'stroke-linejoin': 'round',
    });
    const fur = createSvgEl(doc, 'path', {
      class: 'jikimao-cat-fur',
      fill: 'none',
      stroke: '#9483d8',
      'stroke-width': '9.6',
      'stroke-linecap': 'round',
      'stroke-linejoin': 'round',
    });
    const belly = createSvgEl(doc, 'path', {
      class: 'jikimao-cat-belly',
      fill: 'none',
      stroke: '#fcf9ff',
      'stroke-width': '5.4',
      'stroke-linecap': 'round',
      'stroke-linejoin': 'round',
    });

    const tailGroup = createSvgEl(doc, 'g', { class: 'jikimao-cat-tail' });
    const tailOuter = createSvgEl(doc, 'path', {
      d: 'M -2 -4.6 C 7 -5.2 16 -2.6 23.2 3.8 C 27 7.2 29.6 11.4 28.4 14.4 C 24.4 14.8 19.2 12.8 14.2 9.4 C 8.8 5.8 4.2 4.8 -2 4.6 Z',
      fill: `url(#${gradId})`,
      stroke: '#2e234e',
      'stroke-width': '1.9',
      'stroke-linejoin': 'round',
      'stroke-linecap': 'round',
    });
    const tailHighlight = createSvgEl(doc, 'path', {
      d: 'M 0 0 C 8 0.2 15.8 2.6 24.2 10.6',
      fill: 'none',
      stroke: '#ffffff',
      'stroke-width': '2.4',
      'stroke-linecap': 'round',
      opacity: '0.78',
    });
    tailGroup.append(tailOuter, tailHighlight);

    const starsGroup = createSvgEl(doc, 'g', { class: 'jikimao-cat-stars' });

    svg.append(defs, outline, fur, belly, tailGroup, starsGroup);

    const headImg = doc.createElement('img');
    headImg.className = 'jikimao-cat-head';
    headImg.src = CAT_HEAD_URL;
    headImg.alt = '';
    headImg.decoding = 'async';
    headImg.draggable = false;

    frame.append(svg, headImg);
    paneEl.append(frame);

    const record = {
      paneEl,
      paneId,
      frame,
      svg,
      outline,
      fur,
      belly,
      tailGroup,
      starsGroup,
      headImg,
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
    const { paneEl, paneId, frame, svg, outline, fur, belly, tailGroup, starsGroup, headImg } = record;
    const { width, height } = measurePane(paneEl);
    if (width < 56 || height < 24) {
      frame.style.display = 'none';
      return;
    }
    frame.style.display = '';

    const folded = !!paneEl.classList?.contains?.('folded');
    const basePlacement = getPlacement(paneId);
    const radius = readRadiusPx(paneEl, doc);

    // On folded panes, keep a tidy compact head on the top edge without body overflow
    if (folded) {
      const compactPlacement = {
        ...basePlacement,
        edge: 'top',
        t: clamp(basePlacement.t, 0.3, 0.6),
        wrapFraction: 0.78,
      };
      const geom = buildLongcatGeometry(width, height, Math.min(radius, height / 2 - 2), compactPlacement);
      svg.setAttribute?.('viewBox', `0 0 ${geom.width} ${geom.height}`);
      outline.setAttribute?.('d', geom.pathD);
      fur.setAttribute?.('d', geom.pathD);
      belly.setAttribute?.('d', geom.pathD);
      outline.setAttribute?.('stroke-width', '8.5');
      fur.setAttribute?.('stroke-width', '6.2');
      belly.setAttribute?.('stroke-width', '3.4');
      tailGroup.setAttribute?.('transform', `${geom.end.tailTransform} scale(0.68)`);
      starsGroup.replaceChildren?.();

      const hw = 40;
      headImg.style.width = `${hw}px`;
      headImg.style.left = `${geom.start.x}px`;
      headImg.style.top = `${geom.start.y}px`;
      headImg.style.transform = `translate(-50%, -56%) rotate(0deg)`;
      return;
    }

    const geom = buildLongcatGeometry(width, height, radius, basePlacement);
    const strokeScale = clamp(Math.min(width, height) / 180, 0.78, 1);

    svg.setAttribute?.('viewBox', `0 0 ${geom.width} ${geom.height}`);
    outline.setAttribute?.('d', geom.pathD);
    fur.setAttribute?.('d', geom.pathD);
    belly.setAttribute?.('d', geom.pathD);
    outline.setAttribute?.('stroke-width', String(fmt(13 * strokeScale)));
    fur.setAttribute?.('stroke-width', String(fmt(9.6 * strokeScale)));
    belly.setAttribute?.('stroke-width', String(fmt(5.4 * strokeScale)));

    tailGroup.setAttribute?.('transform', `${geom.end.tailTransform} scale(${fmt(strokeScale)})`);

    if (typeof starsGroup.replaceChildren === 'function') {
      const starEls = geom.stars.map((s) =>
        createSvgEl(doc, 'path', {
          d: starPath(s.x, s.y, s.size * strokeScale),
          fill: s.color,
          stroke: '#35265c',
          'stroke-width': '1',
          'stroke-linejoin': 'round',
        }),
      );
      starsGroup.replaceChildren(...starEls);
    }

    headImg.style.width = `${geom.start.headWidth}px`;
    headImg.style.left = `${geom.start.x}px`;
    headImg.style.top = `${geom.start.y}px`;
    headImg.style.transform = `translate(-50%, -56%) rotate(${geom.start.angleDeg}deg)`;

    if (frame.dataset) {
      frame.dataset.edge = geom.edge;
      frame.dataset.dir = geom.dir === 1 ? 'cw' : 'ccw';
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

    // Remove overlays from panes that were removed from DOM
    for (const paneEl of [...overlays.keys()]) {
      if (!activePanes.has(paneEl)) {
        removeOverlay(paneEl);
      }
    }

    // Attach / update overlays on all active panes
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

  // Initial sync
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
