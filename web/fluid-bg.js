const CORNER_MASCOT_URL = new URL('./assets/corner_girl_chinrest.webp', import.meta.url).href;

export function mountFluidBackground(ctx) {
  const doc = ctx?.body?.ownerDocument || globalThis.document;
  const body = ctx?.body || doc?.body;
  if (!doc || !body) {
    return { destroy() {} };
  }

  // Clean up any stale nodes if re-mounted unexpectedly
  body.querySelector?.('#jikimao-fluid-bg')?.remove?.();
  body.querySelector?.('#jikimao-corner-mascot')?.remove?.();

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

  const mascot = doc.createElement('div');
  mascot.id = 'jikimao-corner-mascot';
  mascot.className = 'jikimao-corner-mascot';
  mascot.setAttribute('aria-hidden', 'true');

  const img = doc.createElement('img');
  img.src = CORNER_MASCOT_URL;
  img.alt = '';
  img.decoding = 'async';
  img.draggable = false;
  mascot.append(img);
  body.append(mascot);

  let destroyed = false;
  function destroy() {
    if (destroyed) return;
    destroyed = true;
    bg.remove?.();
    mascot.remove?.();
  }

  ctx?.signal?.addEventListener?.('abort', destroy, { once: true });
  return { bg, mascot, destroy };
}
