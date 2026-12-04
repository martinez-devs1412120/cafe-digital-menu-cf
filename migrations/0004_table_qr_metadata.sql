-- Per-table QR identity and issuance time. Safe to re-run during deployment.
CREATE TABLE IF NOT EXISTS restaurant_table_qr_metadata (
  table_id INTEGER PRIMARY KEY REFERENCES restaurant_tables(id) ON DELETE CASCADE,
  qr_id TEXT NOT NULL UNIQUE,
  issued_at TEXT NOT NULL
);

INSERT OR IGNORE INTO restaurant_table_qr_metadata (table_id, qr_id, issued_at)
SELECT id, 'QR-TBL-' || printf('%06d', id), COALESCE(created_at, datetime('now'))
FROM restaurant_tables;
