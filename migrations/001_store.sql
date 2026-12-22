
CREATE TABLE IF NOT EXISTS products(rowid BIGSERIAL,id TEXT PRIMARY KEY,name TEXT NOT NULL,brand TEXT NOT NULL,price INTEGER CHECK(price>0),original INTEGER,category TEXT,color TEXT,description TEXT,image TEXT,fresh INTEGER,published INTEGER,model TEXT);
CREATE TABLE IF NOT EXISTS inventory(product TEXT REFERENCES products(id),size INTEGER,qty INTEGER CHECK(qty>=0),PRIMARY KEY(product,size));
CREATE TABLE IF NOT EXISTS users(id TEXT PRIMARY KEY,email TEXT UNIQUE,name TEXT,password TEXT,admin INTEGER DEFAULT 0);
CREATE TABLE IF NOT EXISTS sessions(token TEXT PRIMARY KEY,owner TEXT,expires BIGINT);
CREATE TABLE IF NOT EXISTS baskets(owner TEXT PRIMARY KEY,data TEXT);
CREATE TABLE IF NOT EXISTS orders(rowid BIGSERIAL,id TEXT PRIMARY KEY,owner TEXT,total INTEGER,items TEXT,address TEXT,email TEXT,status TEXT,payment TEXT,provider TEXT UNIQUE,created TIMESTAMPTZ DEFAULT now());
CREATE INDEX IF NOT EXISTS buyer ON orders(owner,created);
CREATE TABLE IF NOT EXISTS settings(key TEXT PRIMARY KEY,data TEXT);
CREATE TABLE IF NOT EXISTS subscribers(email TEXT PRIMARY KEY);
CREATE TABLE IF NOT EXISTS messages(id SERIAL PRIMARY KEY,email TEXT,body TEXT,status TEXT DEFAULT 'Open');
CREATE TABLE IF NOT EXISTS reviews(product TEXT REFERENCES products(id),owner TEXT,stars INTEGER,body TEXT,PRIMARY KEY(product,owner));
CREATE TABLE IF NOT EXISTS assets(rowid BIGSERIAL,id TEXT PRIMARY KEY,product TEXT REFERENCES products(id),status TEXT,detail TEXT,kind TEXT,created TIMESTAMPTZ DEFAULT now());
CREATE TABLE IF NOT EXISTS limits(bucket TEXT PRIMARY KEY,attempts INTEGER,expires BIGINT);


CREATE TABLE addresses(rowid BIGSERIAL,id TEXT PRIMARY KEY,owner TEXT NOT NULL REFERENCES users(id),name TEXT NOT NULL,phone TEXT NOT NULL,address TEXT NOT NULL,city TEXT NOT NULL,pin TEXT NOT NULL);
CREATE INDEX address_owner ON addresses(owner);
CREATE TABLE resets(digest TEXT PRIMARY KEY, owner TEXT UNIQUE REFERENCES users(id),expires BIGINT NOT NULL);
CREATE TABLE product_photos(product TEXT REFERENCES products(id),position INTEGER,src TEXT NOT NULL,PRIMARY KEY(product,position));
CREATE TABLE stock_log(id SERIAL PRIMARY KEY,product TEXT,size INTEGER,previous INTEGER,quantity INTEGER,created TIMESTAMPTZ DEFAULT now());
CREATE FUNCTION record_change() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
INSERT INTO stock_log(product,size,previous,quantity) VALUES(NEW.product,NEW.size,OLD.qty,NEW.qty);
RETURN NEW;
END $$;
CREATE TRIGGER inventory_change AFTER UPDATE OF qty ON inventory FOR EACH ROW WHEN (NEW.qty<>OLD.qty) EXECUTE FUNCTION record_change();


ALTER TABLE products ADD COLUMN sku TEXT;
ALTER TABLE products ADD COLUMN fit TEXT DEFAULT 'unisex';
ALTER TABLE products ADD COLUMN external_id TEXT;
ALTER TABLE products ADD COLUMN synced TEXT;
ALTER TABLE products ADD COLUMN released TEXT;
ALTER TABLE products ADD COLUMN region TEXT;
ALTER TABLE orders ADD COLUMN shipping INTEGER DEFAULT 0;
ALTER TABLE orders ADD COLUMN billing TEXT;
ALTER TABLE orders ADD COLUMN discount INTEGER DEFAULT 0;
ALTER TABLE orders ADD COLUMN coupon TEXT;
ALTER TABLE orders ADD COLUMN tracking TEXT;
ALTER TABLE orders ADD COLUMN payment_id TEXT;
CREATE UNIQUE INDEX sku_lookup ON products(lower(sku));
CREATE UNIQUE INDEX external_lookup ON products(external_id);
CREATE INDEX active_stock ON inventory(product,qty);
CREATE INDEX pending_lookup ON orders(status,created);
CREATE TABLE media(id TEXT PRIMARY KEY,bytes BYTEA NOT NULL);
CREATE TABLE events(id TEXT PRIMARY KEY, kind TEXT, reference TEXT, created TIMESTAMPTZ DEFAULT now());
CREATE TABLE offers(code TEXT PRIMARY KEY, percent INTEGER CHECK(percent BETWEEN 1 AND 90), minimum INTEGER,active INTEGER);
CREATE TABLE audit(id SERIAL PRIMARY KEY, actor TEXT, action TEXT, target TEXT, created TIMESTAMPTZ DEFAULT now());

CREATE EXTENSION IF NOT EXISTS pg_trgm;
CREATE INDEX product_search ON products USING gin (lower(name || ' ' || brand || ' ' || coalesce(sku,'')) gin_trgm_ops);
CREATE INDEX available_jobs ON assets(status,rowid);
