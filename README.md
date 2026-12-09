# Sparks Café Digital Menu

A single-café digital menu and order-management application built for Cloudflare Pages, Pages Functions, and a D1 database.

- Customers use `/client/` to browse the menu, place dine-in or take-out orders, and track an order.
- Staff and administrators use `/admin/login`; the live order board is `/admin/orders`.
- Payment is handled at the counter; the cart notes cash or GCash, and the application does not take online payments.

## What is implemented

### Customer menu and cart

- Categorized menu with prices, descriptions, images (or category placeholder artwork), availability, and allergen/dietary tags.
- Search, category filters, a **Best Sellers** filter, a **Today's Special** card, and a **Best Picks** rail.
  - Today's Special is the first featured available product (or the first available product when none is featured).
  - Best Picks shows up to 10 other featured products.
- Hot and iced versions of the same product are grouped on one card.
- Item sheet with variant selection, quantity, oat-milk add-on (when available), sweetness (`0%`, `25%`, `50%`, `75%`, `100%`), and size (`Small` `-₱15`, `Medium` `+₱0`, `Large` `+₱20`). Sweetness and size apply to Coffee and Non-Coffee items.
- Cart is stored in `localStorage` and survives refreshes. The item sheet caps quantity at 30 per add; the server clamps each submitted line to 1–30 and rejects carts with more than 50 lines.
- Availability polling every 20 seconds moves sold-out items to a **Currently unavailable** section and warns if an item in the cart sells out.
- A share-menu modal generates a QR code for the public menu link and can copy the link.
- A **Your usual** banner can re-add the last successful order (stored for 180 days). Prices and availability are re-checked before adding.

### Ordering and tracking

- **Dine-in** orders require a current table QR link and the current six-digit on-site code.
- **Take-out** orders can be placed from the general menu address or from the take-out QR; they require neither a table nor the on-site code.
- The cart offers **Dine-in** and **Take-out** choices. Choosing Dine-in without a table QR opens a help modal that explains how to scan the table code or switch to Take-out.
- The server recalculates every price from the database, checks availability, and ignores client-supplied prices.
- Order numbers use the format `DC` + `YYMMDD` + 8 random hexadecimal characters.
- The customer name is optional and is stored as `Customer` when left blank.
- After a successful submission the browser stores up to 10 recent order numbers and shows today's active orders in a live strip (polled every 15 seconds); status changes raise a toast and a beep, with vibration when an order becomes Ready.
- The public tracking page is `/client/order_status?number=...`. It polls its JSON form every 8 seconds, shows a status timeline and a rough ETA, and beeps/vibrates when an order becomes Ready.
- The ETA estimate is 4 minutes per earlier active order, with a 2-minute minimum; it shows “Ask staff for timing” above 30 minutes.
- Allergen information is displayed as supplied by the café; the cart warns that cross-contact is possible when an item has allergen tags.

### Staff and administrator tools

The admin area is responsive: phones get a compact sticky header and a bottom tab bar, and the order board swipes horizontally without losing its scroll position.

- **Orders board** (`/admin/orders`):
  - Pending, Preparing, and Ready columns; oldest first; one-tap status actions.
  - Pending dine-in orders require the **Guest is at this table** confirmation before they can move to Preparing.
  - Status path: Pending → Preparing → Ready → Completed, with cancellation from Pending or Preparing.
  - Age chips turn amber after 10 minutes.
  - Live refresh every 10 seconds while the tab is visible, with new-card flash, beep, title count, and preserved horizontal scroll.
  - Slim stats: sales today (order value excluding cancelled orders), active orders, and sold-out items. “Sales today” is not verified income.
  - Search by order number or customer name.
  - The board renders up to 200 orders; today's last 15 completed/cancelled orders are available in a collapsed history.
  - The on-site dine-in code panel reloads the page when the code changes.
  - CSV export for a date range; the export route also accepts optional `status` and `q` filters, and the page carries the board search text into `q`.
- **Products** (`/admin/products`):
  - Add, edit, delete, and toggle availability.
  - Mark products as featured (Best Sellers).
  - Assign allergen/dietary tags from a fixed list: dairy, nuts, gluten, soy, eggs, vegan, vegetarian, caffeine, decaf.
  - Add and delete categories inline; deleting a category leaves its products uncategorized.
  - Product names are unique after migration `0003`.
  - Product image upload is currently disabled. Existing database image references and placeholder artwork are still displayed.
- **Tables** (`/admin/tables`):
  - Add, rename, turn on/off, and delete tables.
  - Per-table QR ID, issue time, token strength (256-bit or legacy), and today's active-order count.
  - Reissue a table QR, which rotates its token and QR metadata.
  - Print all table QRs, print standee sheets, and print a take-out counter QR; printed cards include the QR ID and issue time.
- **Settings** (`/admin/settings`, admin only):
  - Shop name (1–60 characters), used in the menu and printed materials.
  - Public menu base URL for QR codes; leave it blank to use the default, or enter a public `https://` address that is not localhost or a private IP.
  - Team accounts: create staff or admin accounts (password minimum 8 characters) and delete accounts; the signed-in account and the last remaining admin cannot be deleted.
  - Change the signed-in administrator's password.
- **Authentication**:
  - First-run setup at `/admin/setup` creates the first administrator; the page returns 404 once any account exists.
  - Signed, HttpOnly, SameSite=Lax session cookie, valid for 8 hours.
  - Passwords are stored with PBKDF2-SHA-256 (100,000 iterations).
  - Failed logins are throttled: 5 failures for the same username from the same IP, or 30 failures from the same IP across usernames, trigger a 15-minute lock.
  - Order placement, board status, product, category, table, settings, and account forms verify a CSRF cookie/form token. A POST to `/admin/logout` always clears the session cookie; a GET only redirects.
  - Staff accounts can open only the Orders board; admin-only pages redirect staff to `/admin/orders`.

## Routes

Cloudflare Pages maps files under `functions/` to these routes.

| Method | Route | Access | Purpose |
| --- | --- | --- | --- |
| GET | `/` | Public | Static page that redirects to `/client/` with JavaScript and preserves the query string |
| GET | `/client/` | Public | Menu; accepts `t`, `qid`, `ts` for a table QR, `mode=takeout`, `order`, and `error` |
| POST | `/client/place_order` | Public + CSRF | Validate and save an order |
| GET | `/client/order_status` | Public | Tracking page; `?number=...` looks up an order, `&json=1` returns JSON |
| GET | `/client/order_feed` | Public | Today's orders for up to 20 comma-separated order numbers in `n` |
| POST | `/client/last_order_check` | Public | JSON `{ "ids": [...] }`; returns current price/availability for up to 50 product IDs |
| GET | `/client/menu_status` | Public | Current availability for every product |
| GET/POST | `/admin/login` | Public | Sign in |
| GET/POST | `/admin/logout` | Any (clears the current cookie) | POST clears the session cookie; GET redirects to the dashboard |
| GET/POST | `/admin/setup` | Public only while no accounts exist | Create the first administrator |
| GET | `/admin/dashboard` | Signed in | Redirect to `/admin/orders` (kept for old bookmarks) |
| GET/POST | `/admin/orders` | Staff or admin | Order board and status updates |
| GET/POST | `/admin/orders_fragment` | Staff or admin | Board fragment used by the 10-second poller; POST applies the same transition rules |
| GET | `/admin/export_orders` | Admin | CSV export; supports `from`, `to`, `status`, and `q` |
| GET/POST | `/admin/products` | Admin | Product list, availability toggle, category add/delete |
| GET/POST | `/admin/product_form` | Admin | Add/edit product; `?id=...` edits an existing row |
| POST | `/admin/delete_product` | Admin | Delete a product |
| GET/POST | `/admin/categories` | Admin | POST adds/deletes a category; GET redirects to Products |
| GET/POST | `/admin/tables` | Admin | Table management; `?print=1` prints table QRs, `?takeout_qr=1` prints the take-out QR |
| GET | `/admin/standee_print` | Admin | Printable table standee sheet |
| GET/POST | `/admin/settings` | Admin | Café identity, menu URL, team accounts, password |

Selected legacy `.php` paths are rewritten to the corresponding clean routes through `public/_redirects` (orders fragment, order status, order feed, menu status, last-order check, place order, login, and logout).

## Dine-in verification and QR identity

### Table QR links

A current table QR link has this shape:

```
/client/?t=<64-char token>&qid=<QR id>&ts=<issue timestamp>
```

- New tables and reissued tables get a random 256-bit token (64 hex characters) and a new QR ID/issue time.
- For a current 64-character token, the table must be active, and the token, QR ID, and issue time must all match the current record.
- Migration `0004` backfills QR metadata for existing tables using `QR-TBL-` followed by the zero-padded table ID and the table creation time.
- Legacy 16-character tokens are still accepted. When a legacy link is opened, the server fills in the current QR ID and issue time, so the order submission still carries all three values.
- Reissuing a QR rotates the token and metadata, so earlier prints stop working. Turning a table off also blocks new orders from its QR; deleting a table removes it from the Tables page and blocks its QR, but past orders keep the table label snapshot.
- The take-out QR uses the same `/client/` route with `mode=takeout`; it is not tied to a table.

### On-site code

- The six-digit code is derived from `SESSION_SECRET` and the current five-minute window.
- The code panel on the Orders page shows the current code and reloads the page when the window changes.
- The previous code is accepted for the first 20 seconds after rotation, to tolerate clock skew.
- A valid table QR plus a valid on-site code is still not proof that the guest is seated; staff must confirm table presence before starting a dine-in order.

### Abuse controls

- Order submissions from one Cloudflare client IP are limited to 60 attempts per 10 minutes. The key is an HMAC of the IP using `SESSION_SECRET`; the raw IP is not stored.
- Requests without a `CF-Connecting-IP` header (for example, some local development requests) skip the limit.
- A request over the limit receives `429` with `Retry-After`; a missing secret or storage failure returns `503`.
- The limit is applied before order validation, so invalid submissions also count.
- Staff are instructed not to share the on-site code with remote customers; remote orders must use Take-out. See `docs/DINE_IN_ORDER_VERIFICATION.md`.

## Data model and migrations

D1 tables:

- `admins` — username, PBKDF2 password hash, role (`admin` or `staff`), creation time.
- `categories` — unique category names.
- `products` — category, name, description, price, image reference, availability, featured flag, allergen tags.
- `restaurant_tables` — unique label, unique table token, active flag.
- `restaurant_table_qr_metadata` — one row per table with QR ID and issue time.
- `orders` — unique order number, customer name, table label snapshot (`table_number`), table ID, order type, status, total, creation time.
- `order_items` — product snapshot, unit price, quantity, sweetness, size, size price delta.
- `login_throttle` — per-IP/username login attempt counters and lock time.
- `settings` — shop name and public menu base URL.
- `order_submission_limits` — hashed connection key, window start, attempt count, last seen.

Migrations:

| File | Purpose |
| --- | --- |
| `0001_schema.sql` | Tables, indexes, and default settings |
| `0002_seed.sql` | Categories and the 25-item menu seed; safe to re-run |
| `0003_dedupe_products.sql` | Dedupe products by name and add a unique-name index |
| `0004_table_qr_metadata.sql` | QR metadata table and backfill; safe to re-run |
| `0005_order_abuse_controls.sql` | Order-submission rate-limit table and index; safe to re-run |

Timestamps are stored in UTC. “Today” calculations for orders, exports, and active-table counts use UTC+8 (Philippine time). Money is in Philippine pesos.

## Local development

Prerequisites: Node.js 20+, npm, and a Cloudflare account for remote D1/Pages commands.

```bash
npm install
copy .dev.vars.example .dev.vars    # macOS/Linux: cp .dev.vars.example .dev.vars
# edit .dev.vars and set SESSION_SECRET to a long random value
npm run migrate:local
npm run dev
```

- `npm run dev` starts Wrangler Pages locally at `http://localhost:8788` with the D1 binding from `wrangler.jsonc`.
- `npm run migrate:local` applies all five migrations to the local D1 database. It is safe to run again; the seed uses `INSERT OR IGNORE`, `0003` dedupes, and `0004`/`0005` are idempotent.
- `SESSION_SECRET` is required for admin login, the rotating dine-in code, and order rate limiting. Without it, login returns a configuration error, the Orders board cannot calculate the code, and order submissions that carry a client IP return `503`.
- The local database is managed by Wrangler under `.wrangler/` (git-ignored).

## Configuration and secrets

- D1 binding: `sparks_cafe_db` in `wrangler.jsonc`.
  - Database name: `sparks-cafe-db`.
  - If you create your own database, replace `database_id` in `wrangler.jsonc`.
- Pages secret: `SESSION_SECRET` (required). Set it in the Cloudflare dashboard (Pages → project → Settings → Environment variables/secrets) or with Wrangler:
  ```bash
  npx wrangler pages secret put SESSION_SECRET --project-name=sparks-aurora
  ```
- GitHub Actions secret: `CLOUDFLARE_API_TOKEN`. The workflow also uses the account ID `62d50495ed093a57d98a7ccc809f2f1a`.
- Application settings stored in the database:
  - `shop_name` (default `SPARKS CAFE`).
  - `menu_base_url` (default `https://sparks-aurora.pages.dev` when empty).
- There is no other runtime configuration. Product image uploads, email, SMS, and push-notification services are not configured.

## Scripts

| Script | What it does |
| --- | --- |
| `npm run dev` | Serve `public/` and `functions/` locally through Wrangler Pages |
| `npm run deploy` | Deploy Pages manually; does not run migrations |
| `npm run migrate:local` | Apply all five migrations to local D1 |
| `npm run migrate:remote` | Apply all five migrations to remote D1 |
| `npm run d1:dedupe` | Apply only the product-dedupe migration (`0003`) to remote D1 |
| `npm run migrate:qr:local` / `migrate:qr:remote` | Apply only the QR metadata migration (`0004`) |
| `npm run migrate:abuse:local` / `migrate:abuse:remote` | Apply only the order-abuse migration (`0005`) |

## Deployment

- The GitHub Actions workflow `.github/workflows/deploy.yml` runs on pushes to `main` or `master`.
- It applies migrations `0004` and `0005` to the remote D1 database, then runs `wrangler pages deploy --project-name=sparks-aurora`.
- The workflow does not run on pull requests. Review and test the branch locally, then merge; watch the Actions run after the merge to confirm the production deployment.
- On a brand-new production database, run `npm run migrate:remote` once before the first deployment. The workflow's repeated `0004`/`0005` steps are idempotent.
- `npm run deploy` publishes only the application; it does not apply database migrations.

## Public files

- `/robots.txt` allows the site and disallows `/admin/`; it points to `https://sparks-aurora.pages.dev/sitemap.xml`.
- `/sitemap.xml` lists `/`, `/client/`, and `/client/order_status`.
- `/favicon.svg` is the site icon.
- The customer menu includes a meta description, canonical URL, Open Graph tags, and Restaurant structured data; the tracking page includes a meta description and canonical URL.
- The admin app, login, and setup pages are marked `noindex`; printable QR/standee views are auth-protected, and `robots.txt` disallows all of `/admin/`.

## Documentation map

- `README.md` — this system reference (features, routes, data, setup, deployment).
- `CHANGELOG.md` — newest-first change history.
- `CONTRIBUTING.md` — branch/PR workflow and local setup.
- `docs/DINE_IN_ORDER_VERIFICATION.md` — staff procedure for verifying dine-in orders.
- `docs/Chapter_1_*.docx` — coursework Chapter 1 documents describing the project scope; they are not operational setup guides.

## Out of scope

- Online payments, delivery dispatch, reservations, table booking, and customer accounts.
- Inventory counts or stock depletion; availability is a manual menu setting.
- External point-of-sale or accounting integrations.
- Multi-branch or multi-tenant operation.
- Product image uploads in the current Cloudflare version.
- Email, SMS, or push notifications. Ready-order feedback is limited to open customer pages (menu live strip and tracking page) and the staff board.
