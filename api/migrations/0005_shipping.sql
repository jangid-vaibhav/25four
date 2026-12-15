-- Shipping with Shadowfax. An order moves paid -> ready_to_ship (booked,
-- waiting for pickup) -> shipped -> out_for_delivery -> delivered, or to
-- returning / returned if delivery fails. shipment_status keeps Shadowfax's own
-- status code (e.g. recd_at_fwd_hub); every update is also in order_events.
ALTER TABLE orders ADD COLUMN awb TEXT;
ALTER TABLE orders ADD COLUMN shipment_status TEXT;
ALTER TABLE orders ADD COLUMN shipment_updated_at INTEGER;
ALTER TABLE orders ADD COLUMN shipped_at INTEGER;
ALTER TABLE orders ADD COLUMN delivered_at INTEGER;
-- Each booking needs a fresh Shadowfax order ID (25F10004, then 25F10004-2
-- after a cancelled booking), so the attempts are counted.
ALTER TABLE orders ADD COLUMN ship_attempts INTEGER NOT NULL DEFAULT 0;
CREATE UNIQUE INDEX orders_awb ON orders(awb) WHERE awb IS NOT NULL;
