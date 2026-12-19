CREATE TABLE orders (
 id TEXT PRIMARY KEY,
 owner TEXT NOT NULL,
 customer TEXT NOT NULL CHECK(customer IN ('Alex','Sam')),
 package TEXT NOT NULL,
 bins INTEGER NOT NULL,
 start TEXT NOT NULL,
 end TEXT NOT NULL,
 status TEXT NOT NULL DEFAULT 'Booked'
);
CREATE INDEX owner_dates ON orders(owner,start,end);
