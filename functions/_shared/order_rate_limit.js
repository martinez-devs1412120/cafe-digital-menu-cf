import { queryOne, run } from './db.js';

const WINDOW_SECONDS = 600;
const MAX_SUBMISSIONS = 60;

async function clientKey(ip, secret) {
  const key = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const digest = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(ip));
  return Array.from(new Uint8Array(digest)).map(b => b.toString(16).padStart(2, '0')).join('');
}

export async function consumeOrderSubmission(db, request, secret, nowMs = Date.now()) {
  const ip = request.headers.get('CF-Connecting-IP') || '';
  if (!ip) return { allowed: true, skipped: true };
  if (typeof secret !== 'string' || !secret) return { allowed: false, unavailable: true, retryAfter: 60 };

  const now = Math.floor(nowMs / 1000);
  const windowStart = Math.floor(now / WINDOW_SECONDS) * WINDOW_SECONDS;
  const key = await clientKey(ip, secret);
  const row = await queryOne(db,
    `INSERT INTO order_submission_limits(client_key, window_start, attempt_count, last_seen)
     VALUES(?, ?, 1, ?)
     ON CONFLICT(client_key) DO UPDATE SET
       attempt_count = CASE
         WHEN order_submission_limits.window_start = excluded.window_start
           THEN order_submission_limits.attempt_count + 1
         ELSE 1
       END,
       window_start = excluded.window_start,
       last_seen = excluded.last_seen
     RETURNING attempt_count`,
    [key, windowStart, now]
  );
  if (!row) throw new Error('Order submission rate limit could not be recorded.');

  const attempts = Number(row.attempt_count);
  if (!Number.isFinite(attempts)) throw new Error('Order submission rate limit returned an invalid count.');
  if (attempts === 1 && windowStart % 3600 === 0) {
    try { await run(db, 'DELETE FROM order_submission_limits WHERE last_seen < ?', [now - 7 * 86400]); } catch {}
  }

  return {
    allowed: attempts <= MAX_SUBMISSIONS,
    retryAfter: Math.max(1, windowStart + WINDOW_SECONDS - now),
  };
}
