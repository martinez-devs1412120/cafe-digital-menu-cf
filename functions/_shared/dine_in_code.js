const WINDOW_MS = 5 * 60 * 1000;

async function codeForWindow(secret, window) {
  if (typeof secret !== 'string' || !secret) throw new Error('Dine-in code secret is not configured.');
  const key = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const digest = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode('sparks-dine-in:' + window));
  const value = new DataView(digest).getUint32(0, false) % 1000000;
  return String(value).padStart(6, '0');
}

export async function getCurrentDineInCode(secret, nowMs = Date.now()) {
  const window = Math.floor(nowMs / WINDOW_MS);
  return {
    code: await codeForWindow(secret, window),
    expiresAt: (window + 1) * WINDOW_MS,
  };
}

function sameCode(a, b) {
  if (a.length !== b.length) return false;
  let difference = 0;
  for (let i = 0; i < a.length; i++) difference |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return difference === 0;
}

export async function verifyDineInCode(rawCode, secret, nowMs = Date.now()) {
  const code = String(rawCode || '');
  if (!/^\d{6}$/.test(code)) return false;
  const window = Math.floor(nowMs / WINDOW_MS);
  const expected = [await codeForWindow(secret, window)];
  if (nowMs % WINDOW_MS < 20000 && window > 0) expected.push(await codeForWindow(secret, window - 1));
  return expected.some(candidate => sameCode(code, candidate));
}
