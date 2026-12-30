export const CORNER_MASCOT_FRONT_URL = new URL('./assets/corner_girl_front.webp', import.meta.url).href;
export const CORNER_MASCOT_BACK_URL = new URL('./assets/corner_girl_back.webp', import.meta.url).href;

export function mountFluidBackground(ctx) {
  const doc = ctx?.body?.ownerDocument || ctx?.frame?.ownerDocument || globalThis.document;
  const body = ctx?.body || doc?.body;
  const frame = ctx?.frame || doc?.querySelector?.('.frame') || body;
  if (!doc || !body) {
    return { destroy() {} };
  }

  // Clean up any stale nodes if re-mounted unexpectedly
  body.querySelector?.('#jikimao-fluid-bg')?.remove?.();
  frame?.querySelector?.('#jikimao-corner-mascot-back')?.remove?.();
  frame?.querySelector?.('#jikimao-corner-mascot-front')?.remove?.();
  body.querySelector?.('#jikimao-corner-mascot-back')?.remove?.();
  body.querySelector?.('#jikimao-corner-mascot-front')?.remove?.();

  const bg = doc.createElement('div');
  bg.id = 'jikimao-fluid-bg';
  bg.className = 'jikimao-fluid-bg';
  bg.setAttribute('aria-hidden', 'true');

  const blobsWrap = doc.createElement('div');
  blobsWrap.className = 'jikimao-fluid-blobs';
  for (let i = 1; i <= 5; i++) {
    const blob = doc.createElement('div');
    blob.className = `jikimao-blob jikimao-blob-${i}`;
    blobsWrap.append(blob);
  }

  const silk = doc.createElement('div');
  silk.className = 'jikimao-fluid-silk';

  const veil = doc.createElement('div');
  veil.className = 'jikimao-fluid-veil';

  bg.append(blobsWrap, silk, veil);
  if (typeof body.prepend === 'function') {
    body.prepend(bg);
  } else {
    body.append(bg);
  }

  // Mount BOTH mascot layers inside `.frame` so they share the exact stacking context
  // with `<footer>`: back hair (z: 880) behind frosted footer (z: 950), forearms/body (z: 1200) in front!
  const mascotBack = doc.createElement('img');
  mascotBack.id = 'jikimao-corner-mascot-back';
  mascotBack.className = 'jikimao-corner-mascot jikimao-corner-mascot-back';
  mascotBack.src = CORNER_MASCOT_BACK_URL;
  mascotBack.alt = '';
  mascotBack.decoding = 'async';
  mascotBack.draggable = false;
  mascotBack.setAttribute('aria-hidden', 'true');

  const mascotFront = doc.createElement('img');
  mascotFront.id = 'jikimao-corner-mascot-front';
  mascotFront.className = 'jikimao-corner-mascot jikimao-corner-mascot-front';
  mascotFront.src = CORNER_MASCOT_FRONT_URL;
  mascotFront.alt = '';
  mascotFront.decoding = 'async';
  mascotFront.draggable = false;
  mascotFront.setAttribute('aria-hidden', 'true');

  frame.append(mascotBack, mascotFront);

  let destroyed = false;
  function destroy() {
    if (destroyed) return;
    destroyed = true;
    bg.remove?.();
    mascotBack.remove?.();
    mascotFront.remove?.();
  }

  ctx?.signal?.addEventListener?.('abort', destroy, { once: true });
  return { bg, mascotBack, mascotFront, destroy };
}
