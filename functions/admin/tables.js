import { queryAll, queryOne, run, getSetting, e, qrIssuedLabel, tableQrUrl } from '../_shared/db.js';
import { verifySession, getSessionFromCookie } from '../_shared/auth.js';
import { adminLayout } from '../_shared/layout.js';
import { generateCsrf, setCsrfCookie, verifyCsrf } from '../_shared/csrf.js';

function randomHex(byteLength) {
  return Array.from(crypto.getRandomValues(new Uint8Array(byteLength))).map(b => b.toString(16).padStart(2, '0')).join('');
}

function privatePrintResponse(html) {
  return new Response(html, { headers: {
    'Content-Type': 'text/html;charset=utf-8',
    'Cache-Control': 'no-store, private',
    'Referrer-Policy': 'no-referrer',
    'X-Content-Type-Options': 'nosniff',
  } });
}

export async function onRequest(ctx) {
  const { request, env } = ctx;
  const db = env.sparks_cafe_db;
  const secret = env.SESSION_SECRET;
  const url = new URL(request.url);

  const token = getSessionFromCookie(request);
  const session = token ? await verifySession(token, secret) : null;
  if (!session) return Response.redirect(new URL('/admin/login', request.url).href, 302);
  if (session.role !== 'admin') return Response.redirect(new URL('/admin/orders', request.url).href, 302);

  const shop = await getSetting(db, 'shop_name', 'SPARKS CAFE');
  const menuBaseUrl = await getSetting(db, 'menu_base_url', 'https://sparks-aurora.pages.dev');
  const menuBase = (menuBaseUrl || 'https://sparks-aurora.pages.dev').replace(/\/$/, '');

  if (url.searchParams.has('takeout_qr')) {
    const qrId = 'QR-TAKEOUT';
    const issuedAt = new Date().toISOString();
    const takeoutUrl = menuBase + '/client/?mode=takeout&qid=' + encodeURIComponent(qrId) + '&ts=' + encodeURIComponent(issuedAt);
    return privatePrintResponse(takeoutQrHtml(shop, takeoutUrl, qrId, issuedAt));
  }

  if (url.searchParams.has('print')) {
    const tables = await queryAll(db,
      'SELECT t.id, t.label, t.token, t.created_at, q.qr_id, q.issued_at FROM restaurant_tables t LEFT JOIN restaurant_table_qr_metadata q ON q.table_id = t.id WHERE t.is_active = 1'
    );
    tables.sort((a, b) => a.label.localeCompare(b.label, undefined, { numeric: true, sensitivity: 'base' }));
    const base = menuBase + '/client/';
    return privatePrintResponse(printQrHtml(shop, tables, base));
  }

  let error = '';
  const qrUpdated = url.searchParams.get('qr_updated') === '1';
  if (request.method === 'POST') {
    const formData = await request.formData();
    const csrfFormToken = formData.get('csrf') || '';
    if (!verifyCsrf(request, csrfFormToken)) {
      return Response.redirect(new URL('/admin/tables', request.url).href, 302);
    }

    if (formData.has('add_label')) {
      const label = (formData.get('add_label') || '').trim();
      if (label && label.length <= 40) {
        try {
          const qrId = 'QR-' + randomHex(16);
          const issuedAt = new Date().toISOString();
          await db.batch([
            db.prepare('INSERT INTO restaurant_tables(label, token) VALUES(?,?)').bind(label, randomHex(32)),
            db.prepare('INSERT INTO restaurant_table_qr_metadata(table_id, qr_id, issued_at) VALUES(last_insert_rowid(), ?, ?)').bind(qrId, issuedAt),
          ]);
          return Response.redirect(new URL('/admin/tables', request.url).href, 302);
        } catch (err) {
          const msg = String(err.message || '').toLowerCase();
          if (msg.includes('unique') || msg.includes('constraint')) {
            error = 'A table with that name already exists.';
          } else {
            error = 'Could not save the table. Please try again.';
          }
        }
      }
    } else if (formData.has('rename_id')) {
      const label = (formData.get('label') || '').trim();
      const renameId = parseInt(formData.get('rename_id') || 0);
      if (label && label.length <= 40 && renameId > 0) {
        try {
          await run(db, 'UPDATE restaurant_tables SET label = ? WHERE id = ?', [label, renameId]);
          return Response.redirect(new URL('/admin/tables', request.url).href, 302);
        } catch (err) {
          const msg = String(err.message || '').toLowerCase();
          if (msg.includes('unique') || msg.includes('constraint')) {
            error = 'A table with that name already exists.';
          } else {
            error = 'Could not rename the table. Please try again.';
          }
        }
      }
    } else if (formData.has('rotate_id')) {
      const rotateId = parseInt(formData.get('rotate_id') || 0);
      if (rotateId > 0) {
        const target = await queryOne(db, 'SELECT id FROM restaurant_tables WHERE id = ?', [rotateId]);
        if (target) {
          const qrId = 'QR-' + randomHex(16);
          const issuedAt = new Date().toISOString();
          await db.batch([
            db.prepare('UPDATE restaurant_tables SET token = ? WHERE id = ?').bind(randomHex(32), rotateId),
            db.prepare('INSERT INTO restaurant_table_qr_metadata(table_id, qr_id, issued_at) VALUES(?,?,?) ON CONFLICT(table_id) DO UPDATE SET qr_id = excluded.qr_id, issued_at = excluded.issued_at').bind(rotateId, qrId, issuedAt),
          ]);
        }
      }
      return Response.redirect(new URL('/admin/tables?qr_updated=1', request.url).href, 302);
    } else if (formData.has('toggle_id')) {
      const toggleId = parseInt(formData.get('toggle_id') || 0);
      if (toggleId > 0) await run(db, 'UPDATE restaurant_tables SET is_active = 1 - is_active WHERE id = ?', [toggleId]);
      return Response.redirect(new URL('/admin/tables', request.url).href, 302);
    } else if (formData.has('delete_id')) {
      const deleteId = parseInt(formData.get('delete_id') || 0);
      if (deleteId > 0) await run(db, 'DELETE FROM restaurant_tables WHERE id = ?', [deleteId]);
      return Response.redirect(new URL('/admin/tables', request.url).href, 302);
    }
  }

  const tables = await queryAll(db,
    "SELECT t.*, q.qr_id, q.issued_at, (SELECT COUNT(*) FROM orders o WHERE o.table_id = t.id AND o.status IN ('Pending','Preparing','Ready') AND DATE(datetime(o.created_at,'+8 hours')) = date('now','+8 hours')) AS active_orders FROM restaurant_tables t LEFT JOIN restaurant_table_qr_metadata q ON q.table_id = t.id"
  );
  tables.sort((a, b) => a.label.localeCompare(b.label, undefined, { numeric: true, sensitivity: 'base' }));

  const csrfToken = generateCsrf();

  const tableHtml = !tables.length
    ? `<tr class="empty-row"><td colspan="5" data-label=""><div class="empty-state"><img src="/assets/coffee-placeholder.svg" alt=""><p>No tables yet. Add one above, then print the QR codes and stick them on the tables.</p></div></td></tr>`
    : tables.map(t => `<tr><td data-label="Table"><form method="post" class="inline-form"><input type="hidden" name="csrf" value="${e(csrfToken)}"><input type="hidden" name="rename_id" value="${t.id}"><input name="label" value="${e(t.label)}" maxlength="40" class="rename-input"><button class="small-btn" type="submit">Rename</button></form></td>
<td data-label="QR code"><strong>${e(t.qr_id || ('QR-TBL-' + String(t.id).padStart(6, '0')))}</strong><small>Issued ${e(qrIssuedLabel(t.issued_at || t.created_at))}</small><small>${String(t.token || '').length === 64 ? '256-bit token' : 'Legacy token · reissue for stronger protection'}</small></td>
<td data-label="Active orders">${t.active_orders}</td>
<td data-label="Status"><span class="status ${t.is_active ? 'st-ready' : 'st-cancelled'}">${t.is_active ? 'Active' : 'Off'}</span></td>
<td data-label="Actions"><form method="post" class="inline-form" onsubmit="return confirm('Reissue this QR? The old printed code will stop working.')"><input type="hidden" name="csrf" value="${e(csrfToken)}"><input type="hidden" name="rotate_id" value="${t.id}"><button class="small-btn" type="submit">Reissue QR</button></form>
 <form method="post" class="inline-form"><input type="hidden" name="csrf" value="${e(csrfToken)}"><input type="hidden" name="toggle_id" value="${t.id}"><button class="small-btn" type="submit">${t.is_active ? 'Turn off' : 'Turn on'}</button></form>
 <form method="post" class="inline-form confirm-delete"><input type="hidden" name="csrf" value="${e(csrfToken)}"><input type="hidden" name="delete_id" value="${t.id}"><button class="text-link danger-text link-button" type="submit">Delete</button></form></td></tr>`).join('');

  const bodyHtml = `
<div class="page-heading"><div><p class="eyebrow">FLOOR PLAN</p><h1>Tables</h1><p class="muted">Each table gets its own QR code, so orders and updates know where they belong.</p></div><a class="btn" href="/admin/tables?takeout_qr=1" target="_blank">🏷 Takeout QR</a><a class="btn" href="/admin/tables?print=1" target="_blank">🖨 Table QRs</a><a class="btn" href="/admin/standee_print" target="_blank">🗂 Standee sheet</a></div>
<form class="panel inline-form category-form" method="post"><input type="hidden" name="csrf" value="${e(csrfToken)}"><input name="add_label" placeholder="e.g. Table 5, Sofa 2, Bar 1" required maxlength="40"><button class="btn" type="submit">+ Add table</button></form>
${error ? `<p class="error">${e(error)}</p>` : ''}
${qrUpdated ? '<p class="success">QR replaced. Print a fresh standee; the previous code no longer works.</p>' : ''}
<div class="panel table-wrap responsive-table"><table><thead><tr><th>Table</th><th>QR code</th><th>Active orders today</th><th>Status</th><th>Actions</th></tr></thead>
${tableHtml}
</table></div>
<p class="muted small-note">Reissuing a QR invalidates all previous prints for that table. Legacy codes keep working until reissued. Turning a table off blocks its QR from new orders.</p>`;

  const html = adminLayout(session, 'Tables', shop, '/admin/tables', bodyHtml, csrfToken);
  const headers = new Headers({ 'Content-Type': 'text/html;charset=utf-8' });
  setCsrfCookie(headers, csrfToken);
  return new Response(html, { headers });
}

function takeoutQrHtml(shop, takeoutUrl, qrId, issuedAt) {
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Takeout Counter QR · ${e(shop)}</title>
<script src="/assets/vendor/qrcode.min.js"></script>
<style>
  @page{margin:10mm}
  body{margin:0;font:14px Arial,sans-serif;color:#25251f;background:#f7f5ef}
  .bar{padding:14px 20px;background:#fffefa;border-bottom:1px solid #e8e5dc;display:flex;gap:12px;align-items:center;flex-wrap:wrap}
  .bar button{padding:10px 18px;background:#4a3726;color:#fff;border:0;border-radius:5px;font-weight:700;cursor:pointer}
  .bar button:disabled{opacity:.5;cursor:not-allowed}
  .bar a{color:#4a3726;font-weight:600}
  .sheet{display:flex;justify-content:center;padding:40px 20px}
  .card{background:#fff;border:1px solid #d8d4c8;border-radius:10px;padding:28px 32px;text-align:center;max-width:280px}
  .card h2{margin:0 0 12px;font-size:22px;letter-spacing:1px}
  .qr{display:flex;justify-content:center}
  .card p{font-size:10px;color:#77776f;word-break:break-word;margin:10px 0 0}
  .card .hint{font-size:12px;color:#4a3726;font-weight:700;margin-top:8px}
  .qrmeta{font-size:10px;color:#555;margin-top:7px}
  .error{color:#a22;font-weight:700}
  @media print{.bar{display:none}body{background:#fff}.card{border-color:#bbb}}
</style></head><body>
<div class="bar"><button id="print-qr" type="button">🖨 Print this card</button><a href="/admin/tables">← Back to Tables</a><span>Post this at the counter. Customers scan to order takeout — no table required.</span><span id="qr-error" class="error" role="alert" hidden></span></div>
<div class="sheet">
  <div class="card">
    <h2>TAKEOUT COUNTER</h2>
    <div class="qr" id="takeout-qr" data-url="${e(takeoutUrl)}"></div>
    <p class="hint">Scan to order takeout — no table required.</p>
    <p class="qrmeta">QR ID: ${e(qrId)}</p>
    <p class="qrmeta">Issued: ${e(qrIssuedLabel(issuedAt))}</p>
    <p>${e(takeoutUrl)}</p>
  </div>
</div>
<script>
(function () {
  var el = document.getElementById('takeout-qr');
  var button = document.getElementById('print-qr');
  var error = document.getElementById('qr-error');
  var ok = false;
  try {
    if (!window.QRCode) throw new Error('QR library unavailable. Reload before printing.');
    new QRCode(el, { text: el.dataset.url, width: 220, height: 220, correctLevel: QRCode.CorrectLevel.H });
    ok = true;
  } catch (err) { error.textContent = err.message || 'QR generation failed. Reload before printing.'; error.hidden = false; button.disabled = true; }
  button.addEventListener('click', function () { if (ok) window.print(); });
  window.addEventListener('load', function () { if (ok) setTimeout(function () { window.print(); }, 500); });
})();
</script></body></html>`;
}

function printQrHtml(shop, tables, base) {
  const cards = tables.map(t => {
    const qrId = t.qr_id || ('QR-TBL-' + String(t.id).padStart(6, '0'));
    const issuedAt = t.issued_at || t.created_at || '';
    const url = tableQrUrl(base, { ...t, qr_id: qrId, issued_at: issuedAt });
    return `<div class="card"><h2>${e(t.label)}</h2><div class="qr" data-url="${e(url)}"></div><p class="hint">Scan to view the menu &amp; order</p><p class="qrmeta">QR ID: ${e(qrId)}</p><p class="qrmeta">Issued: ${e(qrIssuedLabel(issuedAt))}</p><p class="menu-url">${e(base)}</p></div>`;
  }).join('');

  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Table QR codes · ${e(shop)}</title>
<script src="/assets/vendor/qrcode.min.js"></script>
<style>
  @page{margin:10mm}
  body{margin:0;font:14px Arial,sans-serif;color:#25251f;background:#f7f5ef}
  .bar{padding:14px 20px;background:#fffefa;border-bottom:1px solid #e8e5dc;display:flex;gap:12px;align-items:center;flex-wrap:wrap}
  .bar button{padding:10px 18px;background:#4a3726;color:#fff;border:0;border-radius:5px;font-weight:700;cursor:pointer}
  .bar button:disabled{opacity:.5;cursor:not-allowed}
  .bar a{color:#4a3726;font-weight:600}
  .sheet{display:grid;grid-template-columns:repeat(auto-fill,minmax(230px,1fr));gap:18px;padding:20px}
  .card{background:#fff;border:1px solid #d8d4c8;border-radius:10px;padding:18px;text-align:center;page-break-inside:avoid;break-inside:avoid}
  .card h2{margin:0 0 12px;font-size:21px;letter-spacing:1px}
  .qr{display:flex;justify-content:center}
  .card p{font-size:10px;color:#77776f;word-break:break-word;margin:10px 0 0}
  .card .hint{font-size:11px;color:#4a3726;font-weight:700;margin-top:6px}
  .card .qrmeta{font-size:10px;color:#555;margin-top:7px}
  .error{color:#a22;font-weight:700}
  @media print{.bar{display:none}body{background:#fff}.sheet{padding:0;gap:8mm}.card{border-color:#bbb}}
</style></head><body>
<div class="bar"><button id="print-qr" type="button">🖨 Print this sheet</button><a href="/admin/tables">← Back to Tables</a><span>Stick each code on its table. Reissuing a code invalidates older prints.</span><span id="qr-error" class="error" role="alert" hidden></span></div>
<div class="sheet">${!tables.length ? '<p>No active tables yet. Create them in Admin → Tables.</p>' : cards}</div>
<script>
(function () {
  var failed = false;
  var error = document.getElementById('qr-error');
  var button = document.getElementById('print-qr');
  document.querySelectorAll('.qr').forEach(function (el) {
    try {
      if (!window.QRCode) throw new Error('QR library unavailable. Reload before printing.');
      new QRCode(el, { text: el.dataset.url, width: 190, height: 190, correctLevel: QRCode.CorrectLevel.H });
    } catch (err) {
      failed = true;
      el.textContent = 'QR generation failed';
      error.textContent = err.message || 'QR generation failed. Reload before printing.';
      error.hidden = false;
    }
  });
  button.disabled = failed;
  button.addEventListener('click', function () { if (!failed) window.print(); });
  window.addEventListener('load', function () { if (!failed && document.querySelector('.qr')) setTimeout(function () { window.print(); }, 500); });
})();
</script></body></html>`;
}
