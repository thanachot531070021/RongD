-- ร้องคิว (RongQ) ฐานข้อมูล D1

-- แคชผลค้นหา YouTube (เก็บไม่เกิน 30 วันตามนโยบาย YouTube; โค้ดใช้ 7 วัน)
CREATE TABLE IF NOT EXISTS search_cache (
  q          TEXT PRIMARY KEY,      -- 'k:' = เฉพาะคาราโอเกะ, 'a:' = ทั้งหมด + คำค้น
  items      TEXT NOT NULL,         -- JSON ผลค้นหา
  created_at INTEGER NOT NULL,      -- ms
  hits       INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS idx_search_cache_created ON search_cache(created_at);

-- คำสั่งซื้อ Party Pass
CREATE TABLE IF NOT EXISTS orders (
  id            TEXT PRIMARY KEY,
  room_id       TEXT NOT NULL,
  room_name     TEXT,
  plan          TEXT NOT NULL,          -- 'pass24h'
  amount_satang INTEGER NOT NULL,       -- 3917 = ฿39.17 (เศษสตางค์ใช้แยกว่าเงินโอนไหนเป็นของออเดอร์ไหน)
  status        TEXT NOT NULL,          -- pending | paid | expired | cancelled | refunded
  provider      TEXT NOT NULL DEFAULT 'promptpay_qr',
  provider_ref  TEXT,                   -- เลขอ้างอิงจากธนาคาร/ผู้ให้บริการ
  created_at    INTEGER NOT NULL,
  expires_at    INTEGER NOT NULL,       -- ออเดอร์ที่ยังไม่จ่ายหมดอายุ
  paid_at       INTEGER,
  note          TEXT
);
CREATE INDEX IF NOT EXISTS idx_orders_status ON orders(status, created_at);
CREATE INDEX IF NOT EXISTS idx_orders_room ON orders(room_id);
-- ห้ามมีออเดอร์ที่รอจ่ายยอดเดียวกันซ้ำ (ใช้ยอดเงินจับคู่กับเงินที่โอนเข้า)
CREATE UNIQUE INDEX IF NOT EXISTS idx_orders_pending_amount ON orders(amount_satang) WHERE status = 'pending';

-- สถิติรายวันแบบไม่เก็บข้อมูลส่วนตัว (ไว้คำนวณต้นทุนและวางแผน)
CREATE TABLE IF NOT EXISTS daily_stats (
  day    TEXT NOT NULL,                 -- YYYY-MM-DD (เวลาไทย)
  metric TEXT NOT NULL,                 -- rooms_created, searches_api, searches_cached, passes_sold
  value  INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (day, metric)
);
