# Changelog

All notable changes to the Sparks Café digital menu — newest first.
**Rule:** every update or added feature gets an entry here in the same PR (see CONTRIBUTING.md).

## [Unreleased]

### Added
- **Dine-in order verification** — dine-in checkout now requires a current table QR link validated against its token, QR ID, and issue time, plus the six-digit on-site code that rotates every five minutes; a pending dine-in order cannot start preparing until staff confirm “Guest is at this table”
- **Order abuse controls** — a per-connection limit on repeated order submissions (60 attempts per 10 minutes), with clear 429/503 responses and a staff guide in `docs/DINE_IN_ORDER_VERIFICATION.md`
- **Takeout counter QR** — a printable takeout QR from Tables that opens the menu in take-out mode without a table
- **Table QR identity** — per-table QR IDs and issue times, 256-bit tokens for new and reissued tables, a reissue action, and QR metadata on print sheets; older 16-character links keep working until that table is reissued, turned off, or deleted
- **SEO basics** — robots.txt, sitemap.xml, favicon, meta descriptions, canonical URLs, and customer-menu Open Graph tags and Restaurant structured data so search engines can discover sparks-aurora.pages.dev (PR #3)
- `CONTRIBUTING.md` — PR-first workflow (never push straight to `main`)
- This changelog — must be updated with every PR
- **System reference** — `README.md` documents the implemented features, routes, data model, local setup, secrets, migrations, and deployment

### Changed
- **Dine-in flow replaces public table selection** — customers no longer choose a table by ID; dine-in orders require the table QR and current on-site code, while the general menu address supports take-out. The live order strip polls only the order numbers saved in that browser
- **Admin mobile layout** — compact sticky header, bottom tab bar with safe-area padding, card-style tables on phones, full-width add-table controls, and a swipeable order board that keeps its scroll position during auto-refresh
- **Rendering polish** — cross-page view transitions, smooth scrolling, a visible order-board refresh stamp, submit busy states on admin and customer order forms, and lazy-loaded admin images; the board only fades when its content changes
- **Whole-app re-theme** — charcoal minimal palette (near-white `#fafaf8`, white cards, charcoal `#1f1f1f` surfaces, single burnt-orange `#c2571b` accent) applied to customer menu, tracking page, admin, and login; printable QR sheets keep their print-friendly styling
- Fonts upgraded to **Fraunces** (display) + **Inter** (UI) via Google Fonts on customer, tracking, admin, login, and setup pages; printed QR/standee sheets keep system fonts; placeholder artwork redrawn to match

### Fixed
- **Order board fragment transitions** — `/admin/orders_fragment` POST now follows the same Pending → Preparing → Ready → Completed path, cancellation windows, and dine-in presence confirmation as `/admin/orders`

### Removed
- **Live-availability label** in the customer menu header — dropped the “Live · availability updates by itself” line to free up header space; background availability sync still works

## [2026-11-27]

### Added
- **Order board** — card-based fulfillment replacing the orders table: Pending / Preparing / Ready columns, one-tap status buttons (Start preparing → Mark ready → Complete), cancel on live orders, oldest-first FIFO, age chips that turn amber after 10 minutes, live 10-second board refresh with new-card flash + beep, collapsed "Today's finished orders" history
- **Admin simplification** — nav shrunk to Orders · Products · Tables · Settings; Orders is home with a slim stats row (sales today / active / sold-out); Categories folded into Products as an inline chip bar; standee print link moved to Tables; Settings consolidated to Café identity / Team / Password; `/admin/dashboard` forwards for old bookmarks
- `npm run d1:dedupe` + `migrations/0003_dedupe_products.sql` — production data cleanup migration (dedupes products, adds a unique-name guard)

### Fixed
- **Duplicate HOT/ICED buttons** on the customer menu — root cause was duplicate product rows in the production database (re-ran import); the menu now dedupes variants per product name, and migration 0003 prevents it at the data level
- Legacy `.php` fetch paths broke the order → tracking redirect in local dev — client/admin JS now calls clean function paths
- Orders-board "new orders" nudge link pointed to a 404 (`orders.php`)
- Missing `₱` sign in the cart total; BEST SELLER badge wrapping mid-word
- `npm run dev` vs `npm run migrate:local` writing to two different local D1 files (dev script now uses the `wrangler.jsonc` binding)

### Changed
- **Customer menu redesigned to the reference layout** (dark coffee era): serif hero, Today's Special card, Best Picks rail, uppercase category tabs, bottom nav with live cart badge, image-led item sheet with HOT/ICED option cards, sweetness/size option rows, sticky add bar, re-themed tracking page and QR/table modals
