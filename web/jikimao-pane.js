export const SOUND_PACKS = Object.freeze([
  Object.freeze({ id: 'boing', label: 'Q弹', press: 'boing_press.wav', release: 'boing_release.wav' }),
  Object.freeze({ id: 'nya', label: '喵喵', press: 'nya_press.wav', release: 'nya_release.wav' }),
  Object.freeze({ id: 'duck', label: '鸭鸭', press: 'duck_press.wav', release: 'duck_release.wav' }),
  Object.freeze({ id: 'mute', label: '静音', press: null, release: null }),
]);

export const VALID_SOUNDS = new Set(SOUND_PACKS.map((p) => p.id));

const SPRITES = Object.freeze({
  idle: new URL('./assets/sprites/idle.webp', import.meta.url).href,
  xd: new URL('./assets/sprites/xd.webp', import.meta.url).href,
  grin: new URL('./assets/sprites/grin.webp', import.meta.url).href,
  eat: new URL('./assets/sprites/eat.webp', import.meta.url).href,
  wait: new URL('./assets/sprites/wait.webp', import.meta.url).href,
});

const SOUND_URLS = Object.freeze({
  boing_press: new URL('./assets/sounds/boing_press.wav', import.meta.url).href,
  boing_release: new URL('./assets/sounds/boing_release.wav', import.meta.url).href,
  nya_press: new URL('./assets/sounds/nya_press.wav', import.meta.url).href,
  nya_release: new URL('./assets/sounds/nya_release.wav', import.meta.url).href,
  duck_press: new URL('./assets/sounds/duck_press.wav', import.meta.url).href,
  duck_release: new URL('./assets/sounds/duck_release.wav', import.meta.url).href,
  combo_chime: new URL('./assets/sounds/combo_chime.wav', import.meta.url).href,
});

const COMBO_WINDOW_MS = 900;
const COMBO_THRESHOLD = 3;

/**
 * Pure state machine for the interactive Jikimao toy pane.
 * Zero telemetry/network logic — strictly local squash/rebound/combo/sound state.
 */
export function createJikimaoState({ initialSound = 'boing', initialCount = 0 } = {}) {
  let sound = VALID_SOUNDS.has(initialSound) ? initialSound : 'boing';
  let count = Number.isInteger(initialCount) && initialCount >= 0 ? initialCount : 0;
  let pressed = false;
  let sprite = 'idle';
  let comboActive = false;
  let recentClicks = [];

  function setSound(next) {
    if (!VALID_SOUNDS.has(next)) return sound;
    sound = next;
    return sound;
  }

  function press() {
    if (pressed) {
      return { changed: false, soundToPlay: null, sprite };
    }
    pressed = true;
    comboActive = false;
    sprite = 'xd';
    const soundToPlay = sound === 'mute' ? null : `${sound}_press`;
    return { changed: true, soundToPlay, sprite };
  }

  function release(now = Date.now()) {
    if (!pressed) {
      return { changed: false, soundsToPlay: [], sprite, count, combo: false };
    }
    pressed = false;
    count += 1;
    recentClicks = recentClicks.filter((ts) => now - ts <= COMBO_WINDOW_MS);
    recentClicks.push(now);

    const soundsToPlay = [];
    if (sound !== 'mute') soundsToPlay.push(`${sound}_release`);

    let combo = false;
    if (recentClicks.length >= COMBO_THRESHOLD) {
      combo = true;
      comboActive = true;
      sprite = 'grin';
      recentClicks = [];
      if (sound !== 'mute') soundsToPlay.push('combo_chime');
    } else {
      comboActive = false;
      sprite = 'idle';
    }

    return { changed: true, soundsToPlay, sprite, count, combo };
  }

  function settle() {
    if (pressed) return { changed: false, sprite };
    if (sprite !== 'idle' || comboActive) {
      sprite = 'idle';
      comboActive = false;
      return { changed: true, sprite };
    }
    return { changed: false, sprite };
  }

  function snapshot() {
    return { sound, count, pressed, sprite, comboActive };
  }

  return { setSound, press, release, settle, snapshot };
}

function createSoundPlayer() {
  let audioCtx = null;
  const buffers = new Map();
  const pending = new Map();
  const fallbackPool = new Map();
  let closed = false;

  function ensureContext() {
    if (closed) return null;
    const Ctor = globalThis.AudioContext || globalThis.webkitAudioContext;
    if (!Ctor) return null;
    if (!audioCtx) {
      try {
        audioCtx = new Ctor();
      } catch {
        return null;
      }
    }
    if (audioCtx.state === 'suspended') {
      audioCtx.resume?.().catch?.(() => {});
    }
    return audioCtx;
  }

  async function loadBuffer(ctx, key) {
    if (buffers.has(key)) return buffers.get(key);
    if (pending.has(key)) return pending.get(key);
    const url = SOUND_URLS[key];
    if (!url || typeof globalThis.fetch !== 'function') return null;
    const job = globalThis.fetch(url)
      .then((res) => (res.ok ? res.arrayBuffer() : null))
      .then((buf) => (buf && !closed ? ctx.decodeAudioData(buf) : null))
      .then((decoded) => {
        if (decoded) buffers.set(key, decoded);
        pending.delete(key);
        return decoded;
      })
      .catch(() => {
        pending.delete(key);
        return null;
      });
    pending.set(key, job);
    return job;
  }

  function playFallback(key) {
    const AudioCtor = globalThis.Audio;
    const url = SOUND_URLS[key];
    if (!AudioCtor || !url) return;
    let list = fallbackPool.get(key);
    if (!list) {
      list = [];
      fallbackPool.set(key, list);
    }
    let inst = list.find((a) => a.paused || a.ended);
    if (!inst) {
      inst = new AudioCtor(url);
      if (list.length < 6) list.push(inst);
    }
    try {
      inst.currentTime = 0;
      inst.volume = key === 'combo_chime' ? 0.72 : 0.85;
      inst.play?.().catch?.(() => {});
    } catch {}
  }

  function play(key) {
    if (closed || !key || !SOUND_URLS[key]) return;
    const ctx = ensureContext();
    if (!ctx) {
      playFallback(key);
      return;
    }
    const cached = buffers.get(key);
    if (cached) {
      try {
        const src = ctx.createBufferSource();
        const gain = ctx.createGain();
        src.buffer = cached;
        gain.gain.value = key === 'combo_chime' ? 0.72 : 0.88;
        src.connect(gain);
        gain.connect(ctx.destination);
        src.start(0);
        return;
      } catch {}
    }
    loadBuffer(ctx, key).then((decoded) => {
      if (closed || !decoded) return;
      try {
        const src = ctx.createBufferSource();
        const gain = ctx.createGain();
        src.buffer = decoded;
        gain.gain.value = key === 'combo_chime' ? 0.72 : 0.88;
        src.connect(gain);
        gain.connect(ctx.destination);
        src.start(0);
      } catch {}
    });
  }

  function destroy() {
    closed = true;
    buffers.clear();
    pending.clear();
    fallbackPool.clear();
    try {
      audioCtx?.close?.().catch?.(() => {});
    } catch {}
    audioCtx = null;
  }

  return { play, destroy };
}

export function mountJikimaoPane(body, ctx = {}) {
  const doc = body?.ownerDocument || globalThis.document;
  const initialSound = VALID_SOUNDS.has(ctx?.params?.sound) ? ctx.params.sound : 'boing';
  const state = createJikimaoState({ initialSound });
  const player = createSoundPlayer();
  const timers = new Set();
  let reboundTimer = null;
  let settleTimer = null;
  let destroyed = false;

  // Preload sprites cleanly for zero-flicker transitions
  if (typeof globalThis.Image === 'function') {
    for (const url of Object.values(SPRITES)) {
      const pre = new globalThis.Image();
      pre.src = url;
    }
  }

  const root = doc.createElement('div');
  root.className = 'jikimao-pane';

  const stage = doc.createElement('div');
  stage.className = 'jikimao-stage';

  const aura = doc.createElement('div');
  aura.className = 'jikimao-stage-aura';
  aura.setAttribute('aria-hidden', 'true');

  const sparklesLayer = doc.createElement('div');
  sparklesLayer.className = 'jikimao-sparkles';
  sparklesLayer.setAttribute('aria-hidden', 'true');

  const comboTag = doc.createElement('div');
  comboTag.className = 'jikimao-combo-badge';
  comboTag.textContent = 'COMBO ✦';
  comboTag.hidden = true;

  const button = doc.createElement('button');
  button.type = 'button';
  button.className = 'jikimao-cat-btn';
  button.setAttribute('aria-label', '戳一戳极其猫');

  const img = doc.createElement('img');
  img.className = 'jikimao-sprite';
  img.src = SPRITES.idle;
  img.alt = '极其猫';
  img.draggable = false;

  const shadow = doc.createElement('div');
  shadow.className = 'jikimao-shadow';
  shadow.setAttribute('aria-hidden', 'true');

  button.append(shadow, img);
  stage.append(aura, sparklesLayer, comboTag, button);

  const controls = doc.createElement('div');
  controls.className = 'jikimao-controls';

  const packGroup = doc.createElement('div');
  packGroup.className = 'jikimao-sound-group';
  packGroup.setAttribute('role', 'group');
  packGroup.setAttribute('aria-label', '音效包');

  const packButtons = new Map();
  for (const pack of SOUND_PACKS) {
    const b = doc.createElement('button');
    b.type = 'button';
    b.className = 'jikimao-pill-btn';
    b.textContent = pack.label;
    if (b.dataset) b.dataset.sound = pack.id;
    b.onclick = () => {
      const next = state.setSound(pack.id);
      syncSoundButtons();
      ctx?.setParams?.({ ...(ctx?.params || {}), sound: next });
      if (next !== 'mute') {
        player.play(`${next}_press`);
      }
    };
    packButtons.set(pack.id, b);
    packGroup.append(b);
  }

  const counter = doc.createElement('span');
  counter.className = 'jikimao-counter';
  counter.textContent = '已戳 0 次';

  controls.append(packGroup, counter);
  root.append(stage, controls);
  body.replaceChildren(root);

  function syncSoundButtons() {
    const cur = state.snapshot().sound;
    for (const [id, b] of packButtons) {
      const active = id === cur;
      b.classList.toggle('active', active);
      b.setAttribute('aria-pressed', String(active));
    }
  }
  syncSoundButtons();

  function addTimer(fn, ms) {
    const id = setTimeout(() => {
      timers.delete(id);
      if (!destroyed) fn();
    }, ms);
    timers.add(id);
    return id;
  }

  function clearTimer(id) {
    if (id != null) {
      clearTimeout(id);
      timers.delete(id);
    }
  }

  function spawnSparkles(isCombo = false, clientX = null, clientY = null) {
    const glyphs = isCombo ? ['✦', '♥', '★', '✧', '✦'] : ['✦', '♥', '✧'];
    const colors = ['#ff9cd8', '#90d0ff', '#c8a6ff', '#ffe28f'];
    const rect = stage.getBoundingClientRect?.();
    const hasCoords = rect && rect.width > 0 && Number.isFinite(clientX) && Number.isFinite(clientY);
    const baseX = hasCoords ? clientX - rect.left : (rect?.width || 220) * 0.5;
    const baseY = hasCoords ? clientY - rect.top : (rect?.height || 180) * 0.42;

    const total = isCombo ? 6 : 3;
    for (let i = 0; i < total; i++) {
      const sp = doc.createElement('span');
      sp.className = 'jikimao-sparkle';
      sp.textContent = glyphs[i % glyphs.length];
      const spreadX = (Math.random() - 0.5) * (isCombo ? 110 : 68);
      const spreadY = (Math.random() - 0.5) * 34 - 12;
      const driftX = (Math.random() - 0.5) * 44;
      const driftY = -(34 + Math.random() * 44);
      sp.style.left = `${Math.round(baseX + spreadX)}px`;
      sp.style.top = `${Math.round(baseY + spreadY)}px`;
      sp.style.color = colors[(i + Math.floor(Math.random() * colors.length)) % colors.length];
      sp.style.setProperty('--dx', `${Math.round(driftX)}px`);
      sp.style.setProperty('--dy', `${Math.round(driftY)}px`);
      sparklesLayer.append(sp);
      addTimer(() => sp.remove?.(), 780);
    }
  }

  function applySprite(name) {
    const url = SPRITES[name] || SPRITES.idle;
    if (img.src !== url) img.src = url;
    if (root.dataset) root.dataset.sprite = name;
  }

  function handlePress(clientX = null, clientY = null) {
    if (destroyed) return;
    clearTimer(settleTimer);
    settleTimer = null;
    clearTimer(reboundTimer);
    reboundTimer = null;

    const res = state.press();
    if (!res.changed) return;

    button.classList.remove('is-rebounding');
    button.classList.add('is-squished');
    applySprite(res.sprite);
    if (res.soundToPlay) player.play(res.soundToPlay);
    spawnSparkles(false, clientX, clientY);
  }

  function handleRelease() {
    if (destroyed) return;
    const res = state.release(Date.now());
    if (!res.changed) return;

    button.classList.remove('is-squished');
    button.classList.remove('is-rebounding');
    // Force reflow so rapid clicks cleanly replay the spring rebound animation
    void button.offsetWidth;
    button.classList.add('is-rebounding');

    counter.textContent = `已戳 ${res.count} 次`;
    for (const s of res.soundsToPlay) player.play(s);

    if (res.combo) {
      applySprite('grin');
      comboTag.hidden = false;
      comboTag.classList.remove('pop');
      void comboTag.offsetWidth;
      comboTag.classList.add('pop');
      spawnSparkles(true);
      settleTimer = addTimer(() => {
        const settled = state.settle();
        applySprite(settled.sprite);
        comboTag.hidden = true;
      }, 760);
    } else {
      applySprite('xd');
      settleTimer = addTimer(() => {
        const settled = state.settle();
        applySprite(settled.sprite);
      }, 170);
    }

    reboundTimer = addTimer(() => {
      button.classList.remove('is-rebounding');
    }, 420);
  }

  let activePointerId = null;
  const onPointerDown = (e) => {
    if (e.button !== undefined && e.button !== 0) return;
    activePointerId = e.pointerId ?? 'mouse';
    try {
      if (e.pointerId !== undefined) button.setPointerCapture?.(e.pointerId);
    } catch {}
    handlePress(e.clientX, e.clientY);
  };

  const onPointerUp = (e) => {
    if (activePointerId === null) return;
    if (e.pointerId !== undefined && activePointerId !== e.pointerId) return;
    activePointerId = null;
    handleRelease();
  };

  const onKeyDown = (e) => {
    if (e.key !== ' ' && e.key !== 'Enter') return;
    if (e.repeat) return;
    e.preventDefault();
    handlePress();
  };

  const onKeyUp = (e) => {
    if (e.key !== ' ' && e.key !== 'Enter') return;
    e.preventDefault();
    handleRelease();
  };

  button.addEventListener('pointerdown', onPointerDown);
  button.addEventListener('pointerup', onPointerUp);
  button.addEventListener('pointercancel', onPointerUp);
  button.addEventListener('keydown', onKeyDown);
  button.addEventListener('keyup', onKeyUp);

  function destroy() {
    if (destroyed) return;
    destroyed = true;
    for (const id of timers) clearTimeout(id);
    timers.clear();
    button.removeEventListener('pointerdown', onPointerDown);
    button.removeEventListener('pointerup', onPointerUp);
    button.removeEventListener('pointercancel', onPointerUp);
    button.removeEventListener('keydown', onKeyDown);
    button.removeEventListener('keyup', onKeyUp);
    player.destroy();
  }

  ctx?.signal?.addEventListener?.('abort', destroy, { once: true });

  return {
    resize(w, h) {
      root.classList.toggle('is-compact', w < 280 || h < 220);
    },
    detail(mode) {
      root.dataset.detail = mode;
    },
    destroy,
  };
}
