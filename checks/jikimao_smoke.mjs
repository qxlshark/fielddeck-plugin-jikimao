#!/usr/bin/env node
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { activate, THEME_ID, PANE_TYPE } from '../web/index.js';
import {
  EDGES,
  LONGCAT_METRICS,
  LONGCAT_BANDS,
  pickCatPlacement,
  buildLongcatGeometry,
  buildOffsetSubPath,
} from '../web/longcat-border.js';
import { createJikimaoState, SOUND_PACKS } from '../web/jikimao-pane.js';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');

function makeSeededRng(seed = 42) {
  let s = seed >>> 0;
  return () => {
    s = (1664525 * s + 1013904223) >>> 0;
    return s / 0x100000000;
  };
}

class FakeClassList {
  constructor(el) {
    this.el = el;
    this.set = new Set();
  }
  _syncFromAttr(str) {
    this.set = new Set(String(str || '').split(/\s+/).filter(Boolean));
  }
  add(...names) {
    for (const n of names) if (n) this.set.add(n);
  }
  remove(...names) {
    for (const n of names) this.set.delete(n);
  }
  toggle(name, force) {
    const on = force === undefined ? !this.set.has(name) : Boolean(force);
    if (on) this.set.add(name);
    else this.set.delete(name);
    return on;
  }
  contains(name) {
    return this.set.has(name);
  }
  toString() {
    return [...this.set].join(' ');
  }
}

class FakeElement {
  constructor(tag, doc) {
    this.tagName = tag.toUpperCase();
    this.ownerDocument = doc;
    this.parentNode = null;
    this.children = [];
    this.attributes = new Map();
    this.dataset = {};
    this.style = {
      _vars: {},
      setProperty(k, v) { this._vars[k] = String(v); },
    };
    this.classList = new FakeClassList(this);
    this.listeners = new Map();
    this.textContent = '';
    this.hidden = false;
    this.id = '';
    this._rect = { width: 420, height: 280, left: 0, top: 0 };
  }
  get className() {
    return this.classList.toString();
  }
  set className(val) {
    this.classList._syncFromAttr(val);
  }
  get offsetWidth() {
    return this._rect.width;
  }
  get offsetHeight() {
    return this._rect.height;
  }
  getBoundingClientRect() {
    return { ...this._rect };
  }
  setAttribute(k, v) {
    const s = String(v);
    this.attributes.set(k, s);
    if (k === 'id') this.id = s;
    if (k === 'class') this.classList._syncFromAttr(s);
    if (k.startsWith('data-')) {
      const camel = k.slice(5).replace(/-([a-z])/g, (_, c) => c.toUpperCase());
      this.dataset[camel] = s;
    }
  }
  getAttribute(k) {
    return this.attributes.get(k) ?? null;
  }
  append(...nodes) {
    for (const node of nodes) {
      if (!node || typeof node !== 'object') continue;
      if (node.parentNode) node.remove();
      node.parentNode = this;
      this.children.push(node);
    }
  }
  prepend(...nodes) {
    for (const node of nodes.reverse()) {
      if (!node || typeof node !== 'object') continue;
      if (node.parentNode) node.remove();
      node.parentNode = this;
      this.children.unshift(node);
    }
  }
  replaceChildren(...nodes) {
    for (const ch of this.children) ch.parentNode = null;
    this.children = [];
    this.append(...nodes);
  }
  remove() {
    if (!this.parentNode) return;
    const idx = this.parentNode.children.indexOf(this);
    if (idx >= 0) this.parentNode.children.splice(idx, 1);
    this.parentNode = null;
  }
  addEventListener(type, fn) {
    if (!this.listeners.has(type)) this.listeners.set(type, new Set());
    this.listeners.get(type).add(fn);
  }
  removeEventListener(type, fn) {
    this.listeners.get(type)?.delete(fn);
  }
  dispatchEvent(evt) {
    for (const fn of this.listeners.get(evt.type) || []) fn(evt);
  }
  _matches(sel) {
    if (sel.startsWith('#')) return this.id === sel.slice(1);
    if (sel === '.pane[data-pane]') {
      return this.classList.contains('pane') && Boolean(this.dataset.pane || this.getAttribute('data-pane'));
    }
    if (sel.startsWith('.')) return this.classList.contains(sel.slice(1));
    return this.tagName === sel.toUpperCase();
  }
  querySelectorAll(sel) {
    const out = [];
    const walk = (node) => {
      for (const ch of node.children) {
        if (ch._matches(sel)) out.push(ch);
        walk(ch);
      }
    };
    walk(this);
    return out;
  }
  querySelector(sel) {
    return this.querySelectorAll(sel)[0] || null;
  }
}

function createFakeDocument() {
  const doc = {
    defaultView: {
      addEventListener() {},
      removeEventListener() {},
      getComputedStyle: () => ({ borderTopLeftRadius: '18px' }),
    },
    createElement(tag) {
      return new FakeElement(tag, doc);
    },
    createElementNS(_ns, tag) {
      return new FakeElement(tag, doc);
    },
  };
  doc.documentElement = new FakeElement('html', doc);
  doc.body = new FakeElement('body', doc);
  doc.documentElement.append(doc.body);
  doc.querySelector = (sel) => doc.documentElement.querySelector(sel);
  doc.querySelectorAll = (sel) => doc.documentElement.querySelectorAll(sel);
  return doc;
}

// 1. Validate plugin.json & required asset files
console.log('[1/5] Checking plugin.json and assets...');
const manifest = JSON.parse(readFileSync(join(ROOT, 'plugin.json'), 'utf8'));
assert.equal(manifest.id, 'jikimao');
assert.equal(manifest.apiVersion, 2);
assert.equal(manifest.scope, 'client');
assert.equal(manifest.clientDir, 'web');
assert.equal(manifest.clientEntry, 'index.js');
assert.deepEqual(manifest.requires, []);
assert.deepEqual(manifest.externalRequirements, []);

const requiredFiles = [
  'web/index.js',
  'web/theme.css',
  'web/style.css',
  'web/fluid-bg.js',
  'web/longcat-border.js',
  'web/jikimao-pane.js',
  'web/assets/longcat_head.webp',
  'web/assets/longcat_mid.webp',
  'web/assets/longcat_tail.webp',
  'web/assets/corner_girl_front.webp',
  'web/assets/corner_girl_back.webp',
  'web/assets/sprites/idle.webp',
  'web/assets/sprites/xd.webp',
  'web/assets/sprites/grin.webp',
  'web/assets/sprites/eat.webp',
  'web/assets/sprites/wait.webp',
  'web/assets/sounds/boing_press.wav',
  'web/assets/sounds/boing_release.wav',
  'web/assets/sounds/nya_press.wav',
  'web/assets/sounds/nya_release.wav',
  'web/assets/sounds/duck_press.wav',
  'web/assets/sounds/duck_release.wav',
  'web/assets/sounds/combo_chime.wav',
];
for (const rel of requiredFiles) {
  assert.ok(existsSync(join(ROOT, rel)), `Missing required file: ${rel}`);
}

// 2. Test pickCatPlacement determinism & randomness
console.log('[2/5] Checking pickCatPlacement determinism and bounds...');
const pA = pickCatPlacement('pane-1', makeSeededRng(12345));
const pB = pickCatPlacement('pane-1', makeSeededRng(12345));
assert.deepEqual(pA, pB, 'Seeded RNG should produce deterministic placement');

const seenEdges = new Set();
const seenDirs = new Set();
for (let i = 0; i < 160; i++) {
  const p = pickCatPlacement(`pane-${i}`);
  assert.ok(EDGES.includes(p.edge));
  assert.ok(p.dir === 1 || p.dir === -1);
  assert.ok(p.wrapFraction >= 0.62 && p.wrapFraction <= 0.78);
  if (p.edge === 'top') {
    const lo = p.dir === 1 ? 0.36 : 0.24;
    const hi = p.dir === 1 ? 0.66 : 0.52;
    assert.ok(p.t >= lo && p.t <= hi, `Top edge t out of safe range: ${p.t}`);
  } else {
    assert.ok(p.t >= 0.24 && p.t <= 0.74, `Edge ${p.edge} t out of range: ${p.t}`);
  }
  seenEdges.add(p.edge);
  seenDirs.add(p.dir);
}
assert.equal(seenEdges.size, 4, 'Default Math.random should explore all 4 edges');
assert.equal(seenDirs.size, 2, 'Default Math.random should explore both CW and CCW');

// 3. Test concentric asymmetric prone bands & single-SVG matrix transforms across all 4 edges x CW/CCW
console.log('[3/5] Checking concentric prone bands and single-SVG matrix transforms...');
const SVG_PATH_RE = /^M -?\d+(?:\.\d+)? -?\d+(?:\.\d+)?(?: (?:L -?\d+(?:\.\d+)? -?\d+(?:\.\d+)?|A \d+(?:\.\d+)? \d+(?:\.\d+)? 0 0 [01] -?\d+(?:\.\d+)? -?\d+(?:\.\d+)?))+$/;
const MATRIX_RE = /^matrix\((-?\d+(?:\.\d+)?) (-?\d+(?:\.\d+)?) (-?\d+(?:\.\d+)?) (-?\d+(?:\.\d+)?) (-?\d+(?:\.\d+)?) (-?\d+(?:\.\d+)?)\)$/;
const EXPECTED_INWARD = {
  top: [0, 1],
  right: [-1, 0],
  bottom: [0, -1],
  left: [1, 0],
};

// Verify concentric buildOffsetSubPath shifts start/end points strictly along inward normal
const testBox = { x0: -4, y0: -4, x1: 524, y1: 384 };
const pCenter = buildOffsetSubPath(testBox, 24, 'top', 140, 'left', 120, 1, 0);
const pBelly = buildOffsetSubPath(testBox, 24, 'top', 140, 'left', 120, 1, 8);
assert.match(pCenter, SVG_PATH_RE);
assert.match(pBelly, SVG_PATH_RE);
assert.ok(pCenter.startsWith('M 160 -4 '), `Unexpected center start: ${pCenter}`);
assert.ok(pBelly.startsWith('M 160 4 '), `Inward offset +8 on top should shift y by +8 while keeping x=160: ${pBelly}`);

for (const edge of EDGES) {
  for (const dir of [1, -1]) {
    const geom = buildLongcatGeometry(540, 400, 24, {
      edge,
      t: edge === 'top' ? 0.44 : 0.5,
      dir,
      wrapFraction: 0.7,
    });
    assert.equal(geom.tubeH, 22, 'Regular pane should use chubby 22px tubeH');
    assert.equal(geom.startOnStraight, true);
    assert.equal(geom.endOnStraight, true);
    assert.equal(geom.bands.length, LONGCAT_BANDS.length);
    for (const b of geom.bands) {
      assert.match(b.d, SVG_PATH_RE, `Invalid SVG band path (${b.name}, ${edge}/${dir}): ${b.d}`);
      assert.ok(!b.d.includes('NaN') && !b.d.includes('Infinity'));
    }
    assert.ok(
      geom.clearance >= geom.start.imageW + geom.end.imageW + 10,
      `Head and tail must not collide (${edge}/${dir}): clearance=${geom.clearance}`,
    );

    // Verify scale & single-SVG <image> matrix transform CW & CCW invariance
    const expectedScale = geom.tubeH / LONGCAT_METRICS.tubeH;
    assert.ok(Math.abs(geom.start.imageW - LONGCAT_METRICS.head.width * expectedScale) < 0.05);
    assert.ok(Math.abs(geom.end.imageW - LONGCAT_METRICS.tail.width * expectedScale) < 0.05);

    const hm = geom.start.transform.match(MATRIX_RE);
    const tm = geom.end.transform.match(MATRIX_RE);
    assert.ok(hm && tm, 'Head & Tail must use valid SVG matrix transforms');
    const [, stx, sty, sinx, siny] = hm.map(Number);
    const [, etx, ety, einx, einy] = tm.map(Number);
    assert.deepEqual([sinx, siny], EXPECTED_INWARD[edge], `Start inward normal must point into pane (${edge}/${dir})`);
    assert.deepEqual([einx, einy], EXPECTED_INWARD[geom.endEdge], `End inward normal must point into pane (${geom.endEdge}/${dir})`);
    assert.ok(Math.abs(Math.hypot(stx, sty) - 1) < 0.01);
    assert.ok(Math.abs(Math.hypot(etx, ety) - 1) < 0.01);
    // Tangent & inward normal must be orthogonal
    assert.ok(Math.abs(stx * sinx + sty * siny) < 1e-6);
    assert.ok(Math.abs(etx * einx + ety * einy) < 1e-6);
  }
}

// Verify compact nested pane uses scaled-down 16-18px tubeH
const compactGeom = buildLongcatGeometry(300, 260, 22, { edge: 'top', t: 0.48, dir: 1, wrapFraction: 0.7 });
assert.ok(compactGeom.tubeH >= 16 && compactGeom.tubeH <= 18, `Compact tubeH=${compactGeom.tubeH}`);
assert.equal(compactGeom.endOnStraight, true);

// Verify theme.css applies drop-shadow ONLY on .jikimao-cat-whole (zero inter-segment self-shadow)
const themeCss = readFileSync(join(ROOT, 'web', 'theme.css'), 'utf8');
assert.match(themeCss, /\.jikimao-cat-whole\s*\{[^}]*filter:\s*drop-shadow\(/);
assert.doesNotMatch(themeCss, /\.jikimao-cat-(svg|mid|head|tail)\s*\{[^}]*drop-shadow/);

// 4. Test activate(api) registration and theme mount/onLayout/destroy lifecycle
console.log('[4/5] Checking activate(api) and dynamic theme lifecycle...');
const styles = [];
const themes = [];
const panes = [];
activate({
  style: (f) => styles.push(f),
  theme: (def) => themes.push(def),
  pane: (def) => panes.push(def),
});
assert.deepEqual(styles, ['style.css']);
assert.equal(themes.length, 1);
assert.equal(themes[0].id, THEME_ID);
assert.equal(themes[0].css, 'theme.css');
assert.equal(typeof themes[0].mount, 'function');
assert.equal(panes.length, 1);
assert.equal(panes[0].type, PANE_TYPE);
assert.equal(panes[0].title, '极其猫');
assert.equal(typeof panes[0].mount, 'function');

const doc = createFakeDocument();
const frame = doc.createElement('div');
frame.className = 'frame';
const canvas = doc.createElement('div');
canvas.id = 'canvas';
const floatingLayer = doc.createElement('div');
floatingLayer.id = 'floating-layer';

const pane1 = doc.createElement('section');
pane1.className = 'pane';
pane1.dataset.pane = 'p1';
pane1._rect = { width: 460, height: 300, left: 0, top: 0 };

const pane2 = doc.createElement('section');
pane2.className = 'pane container-pane';
pane2.dataset.pane = 'p2';
pane2._rect = { width: 520, height: 380, left: 0, top: 0 };

const pane3 = doc.createElement('section');
pane3.className = 'pane folded';
pane3.dataset.pane = 'p3';
pane3._rect = { width: 320, height: 40, left: 0, top: 0 };

canvas.append(pane1, pane2);
floatingLayer.append(pane3);
frame.append(canvas, floatingLayer);
doc.body.append(frame);

let layoutCb = null;
const ac = new AbortController();
const handle = themes[0].mount({
  id: THEME_ID,
  scheme: 'dark',
  density: 'spacious',
  root: doc.documentElement,
  body: doc.body,
  frame,
  canvas,
  floatingLayer,
  onLayout(fn) {
    layoutCb = fn;
    return () => { layoutCb = null; };
  },
  signal: ac.signal,
});

assert.ok(doc.body.querySelector('#jikimao-fluid-bg'), 'Fluid background should be mounted');
assert.ok(frame.querySelector('#jikimao-corner-mascot-back'), 'Back mascot layer should mount inside frame');
assert.ok(frame.querySelector('#jikimao-corner-mascot-front'), 'Front mascot layer should mount inside frame');
assert.equal(doc.querySelectorAll('.jikimao-cat-frame').length, 3, 'All 3 panes should receive longcat overlays');

// Verify single-SVG unified <g class="jikimao-cat-whole"> structure with zero sibling HTML <img>
const firstFrame = pane1.querySelector('.jikimao-cat-frame');
assert.equal(firstFrame.children.length, 1, 'Overlay frame must contain only ONE unified <svg>');
assert.equal(firstFrame.children[0].tagName, 'SVG');
const whole = firstFrame.querySelector('.jikimao-cat-whole');
assert.ok(whole, 'Unified <g class="jikimao-cat-whole"> must exist');
assert.ok(whole.querySelector('.jikimao-cat-mid'), 'Mid group must live inside whole group');
assert.equal(whole.querySelectorAll('path').length, 4, 'Mid group must render 4 concentric bands');
assert.equal(whole.querySelector('.jikimao-cat-head')?.tagName, 'IMAGE', 'Head must be an SVG <image>');
assert.equal(whole.querySelector('.jikimao-cat-tail')?.tagName, 'IMAGE', 'Tail must be an SVG <image>');

// Add a 4th pane & trigger onLayout
const pane4 = doc.createElement('section');
pane4.className = 'pane';
pane4.dataset.pane = 'p4';
pane4._rect = { width: 360, height: 240, left: 0, top: 0 };
canvas.append(pane4);
layoutCb({ canvas, floatingLayer });
assert.equal(doc.querySelectorAll('.jikimao-cat-frame').length, 4, 'onLayout should decorate newly added pane');

// Remove pane1 & trigger onLayout
pane1.remove();
layoutCb({ canvas, floatingLayer });
assert.equal(doc.querySelectorAll('.jikimao-cat-frame').length, 3, 'onLayout should clean up removed pane');

// Destroy theme and verify 100% cleanup
handle.destroy();
assert.equal(doc.body.querySelector('#jikimao-fluid-bg'), null, 'Fluid bg should be removed on destroy');
assert.equal(doc.body.querySelector('#jikimao-corner-mascot-back'), null, 'Back mascot layer should be removed on destroy');
assert.equal(doc.body.querySelector('#jikimao-corner-mascot-front'), null, 'Front mascot layer should be removed on destroy');
assert.equal(doc.querySelectorAll('.jikimao-cat-frame').length, 0, 'All longcat overlays should be removed on destroy');

// 5. Test interactive jikimao state machine & pane DOM behavior
console.log('[5/5] Checking jikimao interactive state machine and pane mount...');
const st = createJikimaoState({ initialSound: 'nya' });
assert.equal(st.snapshot().sound, 'nya');
assert.equal(st.snapshot().sprite, 'idle');

let pr = st.press();
assert.equal(pr.changed, true);
assert.equal(pr.sprite, 'xd');
assert.equal(pr.soundToPlay, 'nya_press');

let rl = st.release(1000);
assert.equal(rl.changed, true);
assert.equal(rl.count, 1);
assert.equal(rl.combo, false);
assert.deepEqual(rl.soundsToPlay, ['nya_release']);

st.press();
rl = st.release(1300);
assert.equal(rl.count, 2);
assert.equal(rl.combo, false);

st.press();
rl = st.release(1600);
assert.equal(rl.count, 3);
assert.equal(rl.combo, true, '3 clicks within 900ms should trigger combo easter egg');
assert.equal(rl.sprite, 'grin');
assert.deepEqual(rl.soundsToPlay, ['nya_release', 'combo_chime']);

st.settle();
assert.equal(st.snapshot().sprite, 'idle');

st.setSound('mute');
assert.equal(st.press().soundToPlay, null);
assert.deepEqual(st.release(5000).soundsToPlay, []);

// Mount pane in fake DOM and test pointer interaction + sound persistence
const paneBody = doc.createElement('div');
const savedParams = [];
const paneAc = new AbortController();
const paneHandle = panes[0].mount(paneBody, {
  params: { sound: 'duck' },
  setParams: (p) => savedParams.push(p),
  signal: paneAc.signal,
});

const catBtn = paneBody.querySelector('.jikimao-cat-btn');
const counterEl = paneBody.querySelector('.jikimao-counter');
const pills = paneBody.querySelectorAll('.jikimao-pill-btn');
assert.ok(catBtn, 'Cat interactive button should exist');
assert.equal(pills.length, SOUND_PACKS.length);
assert.equal(counterEl.textContent, '已戳 0 次');

catBtn.dispatchEvent({ type: 'pointerdown', button: 0, pointerId: 1, clientX: 100, clientY: 100 });
assert.ok(catBtn.classList.contains('is-squished'), 'Cat should squish on pointerdown');
catBtn.dispatchEvent({ type: 'pointerup', pointerId: 1 });
assert.ok(!catBtn.classList.contains('is-squished'));
assert.ok(catBtn.classList.contains('is-rebounding'), 'Cat should rebound on pointerup');
assert.equal(counterEl.textContent, '已戳 1 次');

// Click a sound pill (boing)
const boingPill = pills.find((p) => p.dataset.sound === 'boing');
assert.ok(boingPill);
boingPill.onclick();
assert.equal(savedParams.length, 1);
assert.equal(savedParams[0].sound, 'boing');

paneHandle.resize(240, 180);
assert.ok(paneBody.querySelector('.jikimao-pane').classList.contains('is-compact'));
paneHandle.destroy();

console.log('ALL JIKIMAO JS SMOKE CHECKS PASSED!');
