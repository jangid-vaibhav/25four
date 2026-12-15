-- Stock holds: while a customer is paying, the units in their bag are held so
-- the last lamp cannot be sold twice. Available = the sheet's Available figure
-- minus active holds. A paid order's hold stays until its sale is written to
-- the sheet; settled_at records when, so a figure read after that time does
-- not count the sale twice.
CREATE TABLE stock_holds (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  number      TEXT NOT NULL REFERENCES orders(number) ON DELETE CASCADE,
  sku         TEXT NOT NULL,
  qty         INTEGER NOT NULL,
  expires_at  INTEGER NOT NULL,
  paid        INTEGER NOT NULL DEFAULT 0,
  settled_at  INTEGER
);
CREATE INDEX stock_holds_sku ON stock_holds(sku, expires_at);
CREATE INDEX stock_holds_number ON stock_holds(number);

-- Rows waiting to be added to the sheet's Movements tab. Written in the same
-- step that marks an order paid, then sent to Google; anything Google refused
-- is retried by the daily job.
CREATE TABLE sheet_outbox (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  number      TEXT NOT NULL,
  sku         TEXT NOT NULL,
  change      INTEGER NOT NULL,
  reason      TEXT NOT NULL,
  at          INTEGER NOT NULL,
  claimed_at  INTEGER
);
