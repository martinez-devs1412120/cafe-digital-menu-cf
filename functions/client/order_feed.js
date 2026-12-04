import { queryAll } from '../_shared/db.js';

export async function onRequest(ctx) {
  const { request, env } = ctx;
  const url = new URL(request.url);
  const db = env.sparks_cafe_db;

  const numbers = [];
  for (const n of (url.searchParams.get('n') || '').split(',')) {
    const trimmed = n.trim().toUpperCase();
    if (numbers.length >= 20) break;
    if (/^DC[0-9A-Z]{2,28}$/.test(trimmed) && !numbers.includes(trimmed)) numbers.push(trimmed);
  }
  const mineSet = Object.fromEntries(numbers.map(n => [n, true]));

  const out = { orders: [] };

  if (!numbers.length) {
    return new Response(JSON.stringify(out), {
      headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }
    });
  }

  const inPlaceholders = numbers.map(() => '?').join(',');
  const where = ["DATE(datetime(o.created_at,'+8 hours')) = date('now','+8 hours')", `o.order_number IN (${inPlaceholders})`];
  const params = numbers;

  const orders = await queryAll(db,
    `SELECT o.id, o.order_number, o.status, o.total, o.created_at, o.customer_name FROM orders o WHERE ${where.join(' AND ')} ORDER BY o.created_at DESC LIMIT 20`,
    params
  );

  if (orders.length) {
    const ids = orders.map(o => parseInt(o.id));
    const inPlaceholders = ids.map(() => '?').join(',');
    const items = await queryAll(db,
      `SELECT order_id, product_name, quantity FROM order_items WHERE order_id IN (${inPlaceholders}) ORDER BY id`,
      ids
    );
    const itemsBy = {};
    for (const r of items) {
      const oid = r.order_id;
      if (!itemsBy[oid]) itemsBy[oid] = [];
      itemsBy[oid].push(r.quantity + 'x ' + r.product_name);
    }
    for (const o of orders) {
      out.orders.push({
        number: o.order_number,
        status: o.status,
        total: parseFloat(o.total),
        placed: o.created_at,
        items: (itemsBy[o.id] || []).join('; '),
        mine: !!mineSet[o.order_number],
      });
    }
  }

  return new Response(JSON.stringify(out), {
    headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }
  });
}
