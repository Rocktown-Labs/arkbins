-- bin_photos: pictures of what is inside a tote, so a family can find "the box with the router"
-- without opening ten bins. The image bytes live in the R2 bucket bound as PHOTOS under
-- object_key; this row is the index and the access check. Photos go with their bin: removing the
-- bin from the order deletes the rows (the API then deletes the objects), and the bucket's
-- lifecycle rule deletes any object after 60 days; the hourly cron prunes rows a day before.
CREATE TABLE bin_photos (
  id TEXT PRIMARY KEY,
  order_id TEXT NOT NULL,
  code TEXT NOT NULL CHECK(code GLOB 'BIN-[0-9][0-9][0-9]' OR code GLOB 'DON-[0-9][0-9]'),
  object_key TEXT NOT NULL UNIQUE CHECK(length(object_key) <= 200),
  content_type TEXT NOT NULL CHECK(content_type IN ('image/jpeg','image/png','image/webp')),
  bytes INTEGER NOT NULL CHECK(bytes > 0 AND bytes <= 5242880),
  added_by TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  FOREIGN KEY (order_id, code) REFERENCES order_bins(order_id, code) ON DELETE CASCADE
);
CREATE INDEX bin_photos_bin ON bin_photos(order_id, code, created_at);
