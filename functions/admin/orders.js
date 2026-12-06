import { getSetting, queryAll, queryOne, ORDER_STATUSES, orderStatusCounts, fetchOrdersPage, run, money, e } from '../_shared/db.js';
import { verifySession, getSessionFromCookie } from '../_shared/auth.js';
import { adminLayout } from '../_shared/layout.js';
import { generateCsrf, setCsrfCookie, verifyCsrf } from '../_shared/csrf.js';
import { renderOrderBoard, renderOrderHistory } from './_order_rows.js';
import { getCurrentDineInCode } from '../_shared/dine_in_code.js';

const ALLOWED_TRANSITIONS = {
  Pending: ['Preparing', 'Cancelled'],
  Preparing: ['Ready', 'Cancelled'],
  Ready: ['Completed'],
  Completed: [],
  Cancelled: [],
};

export async function onRequest(ctx) {
  const { request, env } = ctx;
  const db = env.sparks_cafe_db;
  const secret = env.SESSION_SECRET;
  const url = new URL(request.url);

  const token = getSessionFromCookie(request);
  const session = token ? await verifySession(token, secret) : null;
  if (!session) return Response.redirect(new URL('/admin/login', request.url).href, 302);

  const q = (url.searchParams.get('q') || '').trim();
  const presenceError = url.searchParams.get('error') === 'verify_presence';

  if (request.method === 'POST') {
    const formData = await request.formData();
    const csrfFormToken = formData.get('csrf') || '';
    if (verifyCsrf(request, csrfFormToken)) {
      const newStatus = formData.get('status') || '';
      const orderId = parseInt(formData.get('id') || 0);
      if (orderId > 0 && ORDER_STATUSES.includes(newStatus)) {
        const currentOrder = await queryOne(db, 'SELECT order_type, status FROM orders WHERE id = ?', [orderId]);
        const allowed = currentOrder && (ALLOWED_TRANSITIONS[currentOrder.status] || []).includes(newStatus);
        if (allowed) {
          const needsPresenceCheck = currentOrder.order_type === 'Dine-in' && currentOrder.status === 'Pending' && newStatus === 'Preparing';
          if (needsPresenceCheck && formData.get('confirm_table_presence') !== '1') {
            const target = '/admin/orders?error=verify_presence' + (q ? '&q=' + encodeURIComponent(q) : '');
            return Response.redirect(new URL(target, request.url).href, 303);
          }
          await run(db, 'UPDATE orders SET status = ? WHERE id = ?', [newStatus, orderId]);
        }
      }
    }
    return Response.redirect(new URL('/admin/orders' + (q ? '?q=' + encodeURIComponent(q) : ''), request.url).href, 302);
  }

  const shopName = await getSetting(db, 'shop_name', 'SPARKS CAFE');
  const csrfToken = generateCsrf();
  const codeServerTime = Date.now();
  const dineInCode = await getCurrentDineInCode(secret, codeServerTime);

  // The board shows every active order (no pagination — a cafe's live queue
  // is small); search still filters server-side across all columns.
  const [orders, itemsByOrder, total] = await fetchOrdersPage(db, 'all', q, 200, 1);
  const counts = await orderStatusCounts(db, q);
  const activeCount = (counts.Pending || 0) + (counts.Preparing || 0) + (counts.Ready || 0);

  // Slim stats row (absorbed from the old dashboard page).
  const soldRow = await queryOne(db, 'SELECT COUNT(*) AS n FROM products WHERE is_available=0');
  const soldOut = soldRow ? (soldRow.n || 0) : 0;
  const todayRow = await queryOne(db, "SELECT COALESCE(SUM(total),0) AS s FROM orders WHERE status != 'Cancelled' AND DATE(datetime(created_at,'+8 hours')) = date('now','+8 hours')");
  const salesToday = todayRow ? parseFloat(todayRow.s || 0) : 0;
  const statsHtml = `
<section class="statrow">
  <div class="statchip"><span>Sales today</span><strong title="Sum of every order placed today except cancelled ones. This is order value, not verified income.">${money(salesToday)}</strong></div>
  <div class="statchip"><span>Active orders</span><strong>${activeCount}</strong></div>
  <div class="statchip"><span>Sold-out items</span><strong>${soldOut}</strong></div>
</section>`;

  const boardHtml = renderOrderBoard(orders, itemsByOrder, csrfToken, counts);

  // Today's finished orders, collapsed by default — out of the way, one
  // click away when a customer asks about an order from earlier.
  const history = await queryAll(db,
    "SELECT order_number, customer_name, status, total FROM orders WHERE status IN ('Completed','Cancelled') AND DATE(datetime(created_at,'+8 hours')) = date('now','+8 hours') ORDER BY created_at DESC LIMIT 15");
  const historyHtml = `
<details class="panel bhistory">
  <summary>Today's finished orders</summary>
  ${renderOrderHistory(history)}
</details>`;

  const bodyHtml = `
<div class="page-heading"><div><p class="eyebrow">SALES &amp; FULFILLMENT</p><h1>Orders</h1><p class="muted">Live board — tap a card to move it along. This page updates itself.</p></div></div>
${presenceError ? '<p class="error">Confirm that the guest is at the listed table before starting a dine-in order.</p>' : ''}
${statsHtml}
<section class="dinein-code-panel"><div><span class="eyebrow">ON-SITE DINE-IN CODE</span><p><strong>${e(dineInCode.code)}</strong></p><small>Give this current code only to guests in the cafe. It changes every five minutes.</small></div></section>
<div class="order-safety-note">Dine-in orders stay pending until staff confirm the guest is at the listed table. Takeaway orders do not require the on-site code.</div>
<div class="orders-toolbar panel">
 <form class="order-search" method="get"><input name="q" value="${e(q)}" placeholder="Search order # or customer" maxlength="60"><button class="small-btn" type="submit">Search</button></form>
 <span class="board-stamp" id="orders-updated">Updated just now</span>
 <form class="order-export" method="get" action="/admin/export_orders"><input type="hidden" name="q" value="${e(q)}"><label>From</label><input type="date" name="from" value="${e(url.searchParams.get('from') || new Date().toISOString().slice(0, 10))}"><label>To</label><input type="date" name="to" value="${e(url.searchParams.get('to') || new Date().toISOString().slice(0, 10))}"><button class="small-btn" type="submit">Export CSV</button></form>
</div>
<div class="oboard" id="oboard">
${boardHtml}
</div>
${historyHtml}`;

  const html = adminLayout(session, 'Orders', shopName, '/admin/orders', bodyHtml, csrfToken);
  const headers = new Headers({ 'Content-Type': 'text/html;charset=utf-8', 'Cache-Control': 'no-store, private', 'Referrer-Policy': 'no-referrer' });
  setCsrfCookie(headers, csrfToken);
  const htmlWithCodeRefresh = html.replace('</body>', `<script>setTimeout(function(){window.location.reload()}, ${Math.max(1000, dineInCode.expiresAt - codeServerTime + 500)});</script></body>`);
  return new Response(htmlWithCodeRefresh, { headers });
}
