#!/usr/bin/env node
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { activate, THEME_ID, PANE_TYPE } from '../web/index.js';
import { EDGES, pickCatPlacement, buildLongcatGeometry } from '../web/longcat-border.js';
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
  'web/assets/cat_head_peeking.webp',
  'web/assets/corner_girl_chinrest.webp',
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
  assert.ok(p.wrapFraction >= 0.86 && p.wrapFraction <= 0.93);
  if (p.edge === 'top') {
    assert.ok(p.t >= 0.24 && p.t <= 0.64, `Top edge t out of safe range: ${p.t}`);
  } else {
    assert.ok(p.t >= 0.22 && p.t <= 0.72, `Edge ${p.edge} t out of range: ${p.t}`);
  }
  seenEdges.add(p.edge);
  seenDirs.add(p.dir);
}
assert.equal(seenEdges.size, 4, 'Default Math.random should explore all 4 edges');
assert.equal(seenDirs.size, 2, 'Default Math.random should explore both CW and CCW');

// 3. Test buildLongcatGeometry on all 4 edges x both directions
console.log('[3/5] Checking buildLongcatGeometry across all edges and directions...');
const SVG_PATH_RE = /^M -?\d+(?:\.\d+)? -?\d+(?:\.\d+)?(?: (?:L -?\d+(?:\.\d+)? -?\d+(?:\.\d+)?|A \d+(?:\.\d+)? \d+(?:\.\d+)? 0 0 [01] -?\d+(?:\.\d+)? -?\d+(?:\.\d+)?))+$/;
const MATRIX_RE = /^matrix\((-?\d+(?:\.\d+)?) (-?\d+(?:\.\d+)?) (-?\d+(?:\.\d+)?) (-?\d+(?:\.\d+)?) (-?\d+(?:\.\d+)?) (-?\d+(?:\.\d+)?)\)$/;

for (const edge of EDGES) {
  for (const dir of [1, -1]) {
    const geom = buildLongcatGeometry(480, 320, 18, {
      edge,
      t: edge === 'top' ? 0.48 : 0.52,
      dir,
      wrapFraction: 0.9,
    });
    assert.match(geom.pathD, SVG_PATH_RE, `Invalid SVG path for ${edge}/${dir}: ${geom.pathD}`);
    assert.ok(!geom.pathD.includes('NaN') && !geom.pathD.includes('Infinity'));
    assert.ok(geom.start.x >= 0 && geom.start.x <= 480);
    assert.ok(geom.start.y >= 0 && geom.start.y <= 320);
    assert.ok(geom.end.x >= 0 && geom.end.x <= 480);
    assert.ok(geom.end.y >= 0 && geom.end.y <= 320);
    assert.ok(Math.abs(geom.bodyLength - geom.perimeter * 0.9) < 0.2);

    if (edge === 'top') {
      assert.ok(geom.start.y <= 1.5, 'Top edge start y should lie on top border');
      assert.ok(geom.start.x >= 100 && geom.start.x <= 340, 'Top edge start x should avoid title icon & action buttons');
      assert.equal(geom.start.angleDeg, 0);
    } else if (edge === 'right') {
      assert.ok(geom.start.x >= 478.5);
      assert.equal(geom.start.angleDeg, 90);
    } else if (edge === 'bottom') {
      assert.ok(geom.start.y >= 318.5);
      assert.equal(geom.start.angleDeg, 180);
    } else if (edge === 'left') {
      assert.ok(geom.start.x <= 1.5);
      assert.equal(geom.start.angleDeg, -90);
    }

    const m = geom.end.tailTransform.match(MATRIX_RE);
    assert.ok(m, `Invalid tail matrix: ${geom.end.tailTransform}`);
    const [, tx, ty, nx, ny] = m.map(Number);
    assert.ok(Math.abs(Math.hypot(tx, ty) - 1) < 0.03, 'Exit tangent should be unit vector');
    assert.ok(Math.abs(Math.hypot(nx, ny) - 1) < 0.03, 'Outward normal should be unit vector');
    assert.equal(geom.stars.length, 2);
  }
}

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
assert.ok(doc.body.querySelector('#jikimao-corner-mascot'), 'Corner mascot should be mounted');
assert.equal(doc.querySelectorAll('.jikimao-cat-frame').length, 3, 'All 3 panes should receive longcat overlays');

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
assert.equal(doc.body.querySelector('#jikimao-corner-mascot'), null, 'Corner mascot should be removed on destroy');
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
