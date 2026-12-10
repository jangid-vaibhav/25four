-- Shop orders. Personal details (name, email, phone, address, GSTIN) are kept
-- together in customer_enc, encrypted with AES-GCM like the users table.
-- Amounts are whole rupees, GST included.
CREATE TABLE orders (
  number          TEXT PRIMARY KEY,           -- e.g. 25F10001, shown to the customer
  token_salt      TEXT NOT NULL,              -- the private order link is derived from this
  user_id         TEXT REFERENCES users(id) ON DELETE SET NULL,
  email_idx       TEXT NOT NULL,              -- keyed hash, to list a customer's orders
  customer_enc    TEXT NOT NULL,
  items_json      TEXT NOT NULL,              -- [{sku, product, edition, qty, price}]
  subtotal        INTEGER NOT NULL,
  shipping        INTEGER NOT NULL,
  total           INTEGER NOT NULL,
  status          TEXT NOT NULL,              -- awaiting_payment, paid, expired (later: packed, shipped, delivered, cancelled, refunded)
  rzp_order_id    TEXT UNIQUE,
  rzp_payment_id  TEXT,
  invoice_no      TEXT UNIQUE,
  created_at      INTEGER NOT NULL,
  expires_at      INTEGER NOT NULL,           -- payment window ends
  paid_at         INTEGER,
  updated_at      INTEGER NOT NULL
);
CREATE INDEX orders_user ON orders(user_id);
CREATE INDEX orders_email ON orders(email_idx);
CREATE INDEX orders_status ON orders(status, expires_at);

-- Everything that happened to an order, for support and audits.
CREATE TABLE order_events (
  id        INTEGER PRIMARY KEY AUTOINCREMENT,
  number    TEXT NOT NULL REFERENCES orders(number) ON DELETE CASCADE,
  at        INTEGER NOT NULL,
  type      TEXT NOT NULL,                    -- created, payment_verified, webhook_paid, payment_failed, expired, ...
  detail    TEXT
);
CREATE INDEX order_events_number ON order_events(number);

-- Sequential counters: order numbers and invoice numbers (one series per financial year).
CREATE TABLE counters (
  name  TEXT PRIMARY KEY,
  value INTEGER NOT NULL
);
INSERT INTO counters (name, value) VALUES ('order', 10000);
