import { queryAll, getSetting, e, qrIssuedLabel, tableQrUrl } from '../_shared/db.js';
import { verifySession, getSessionFromCookie } from '../_shared/auth.js';

function tableDisplay(label) {
  label = (label || '').trim();
  if (!label) return 'TABLE';
  if (/^(table|tbl)\b/i.test(label)) return label.toUpperCase();
  return 'TABLE ' + label.toUpperCase();
}

export async function onRequest(ctx) {
  const { request, env } = ctx;
  const db = env.sparks_cafe_db;
  const secret = env.SESSION_SECRET;

  const token = getSessionFromCookie(request);
  const session = token ? await verifySession(token, secret) : null;
  if (!session) return Response.redirect(new URL('/admin/login', request.url).href, 302);
  if (session.role !== 'admin') return Response.redirect(new URL('/admin/orders', request.url).href, 302);

  const tables = await queryAll(db,
    'SELECT t.id, t.label, t.token, t.created_at, q.qr_id, q.issued_at FROM restaurant_tables t LEFT JOIN restaurant_table_qr_metadata q ON q.table_id = t.id WHERE t.is_active = 1'
  );
  tables.sort((a, b) => a.label.localeCompare(b.label, undefined, { numeric: true, sensitivity: 'base' }));
  const shop = await getSetting(db, 'shop_name', 'SPARKS CAFE');
  const menuBaseUrl = await getSetting(db, 'menu_base_url', 'https://sparks-aurora.pages.dev');
  const menuBase = (menuBaseUrl || 'https://sparks-aurora.pages.dev').replace(/\/$/, '');
  const menuUrl = menuBase + '/client/';

  const standeesHtml = tables.map(t => {
    const qrId = t.qr_id || ('QR-TBL-' + String(t.id).padStart(6, '0'));
    const issuedAt = t.issued_at || t.created_at || '';
    const tableMenuUrl = tableQrUrl(menuUrl, { ...t, qr_id: qrId, issued_at: issuedAt });
    return `<div class="standee">
  <div class="shop">${e(shop)}</div>
  <div class="sub">FRESH COFFEE · ORDER FROM YOUR TABLE</div>
  <div class="tlabel">${e(tableDisplay(t.label))}</div>
  <div class="qr" data-qr="${e(tableMenuUrl)}"></div>
  <div class="scan">Scan to order</div>
  <div class="qrmeta">QR ID: <b>${e(qrId)}</b></div>
  <div class="qrmeta">Issued: ${e(qrIssuedLabel(issuedAt))}</div>
  <div class="qsub">${e(menuUrl)}</div>
  <div class="foot">Works on any phone with internet · pay at the counter</div>
</div>`;
  }).join('\n');

  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Table standees · ${e(shop)}</title>
<link rel="stylesheet" href="/assets/style.css">
<script src="/assets/vendor/qrcode.min.js"></script>
<style>
  @page{margin:10mm}
  body{background:#e7e7e7;font-family:'Segoe UI',system-ui,sans-serif;color:#1c1a16;margin:0;padding:24px}
  .toolbar{max-width:1100px;margin:0 auto 20px;display:flex;gap:12px;align-items:center;flex-wrap:wrap}
  .toolbar button{padding:10px 22px;border:none;border-radius:8px;background:#4a3726;color:#f0e2cf;font-size:15px;font-weight:700;cursor:pointer}
  .toolbar button:disabled{opacity:.5;cursor:not-allowed}
  .toolbar .note{font-size:13px;color:#555}
  .standee{background:#fff;border-radius:14px;padding:30px 26px;width:440px;margin:0 auto 26px;page-break-after:always;
           border:2px solid #1c1a16;text-align:center}
  .shop{font-size:23px;font-weight:800;letter-spacing:1px;margin-bottom:4px}
  .sub{font-size:12px;color:#777;margin-bottom:18px;letter-spacing:1px}
  .tlabel{font-size:22px;font-weight:800;margin:6px 0 16px}
  .qr{display:flex;justify-content:center;margin-bottom:12px}
  .qr img,.qr canvas{width:260px!important;height:260px!important}
  .scan{font-size:18px;font-weight:800;letter-spacing:.5px;color:#4a3726;margin-top:4px}
  .qrmeta{font-size:11px;color:#555;margin-top:6px}
  .qsub{font-size:11px;color:#666;word-break:break-all;margin-top:8px}
  .foot{font-size:11px;color:#888;margin-top:16px}
  .qr-error{color:#a22;font-size:13px;font-weight:700}
  @media print{ body{background:#fff;padding:0} .toolbar{display:none} .standee{border-width:1px;margin:0 auto 10mm;break-after:page;page-break-after:always} .standee:last-of-type{break-after:auto;page-break-after:auto} }
</style>
</head><body>
<div class="toolbar">
  <button id="print-standees" type="button">Print standees</button>
  <span class="note">Print, cut along the cards, place one per table. Reissuing a QR invalidates older prints.</span>
  <span class="qr-error" id="qr-error" role="alert" hidden></span>
  <a class="note" href="/admin/tables">← Back to tables</a>
</div>

${!tables.length ? '<p>No active tables yet. Create them in Admin → Tables first.</p>' : ''}

${standeesHtml}

<script>
var failed = false;
var error = document.getElementById('qr-error');
var printButton = document.getElementById('print-standees');
document.querySelectorAll('[data-qr]').forEach(function (el) {
  try {
    if (!window.QRCode) throw new Error('QR library unavailable. Reload before printing.');
    new QRCode(el, { text: el.dataset.qr, width: 300, height: 300, correctLevel: QRCode.CorrectLevel.H });
  } catch (err) {
    failed = true;
    el.textContent = 'QR generation failed';
    error.textContent = err.message || 'QR generation failed. Reload before printing.';
    error.hidden = false;
  }
});
printButton.disabled = failed;
printButton.addEventListener('click', function () { if (!failed) window.print(); });
window.addEventListener('load', function () { if (!failed && document.querySelector('[data-qr]')) setTimeout(function () { window.print(); }, 500); });
</script>
</body></html>`;

  return new Response(html, { headers: {
    'Content-Type': 'text/html;charset=utf-8',
    'Cache-Control': 'no-store, private',
    'Referrer-Policy': 'no-referrer',
    'X-Content-Type-Options': 'nosniff',
  } });
}
