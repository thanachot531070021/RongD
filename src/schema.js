// สร้างตารางใน D1 ให้อัตโนมัติครั้งแรกที่ใช้ (ตรงกับไฟล์ใน migrations/)
// จะได้ไม่ต้องรันคำสั่ง migrate เองหลัง deploy
const STATEMENTS = [
  "CREATE TABLE IF NOT EXISTS search_cache ( q TEXT PRIMARY KEY, items TEXT NOT NULL, created_at INTEGER NOT NULL, hits INTEGER NOT NULL DEFAULT 0 )",
  "CREATE INDEX IF NOT EXISTS idx_search_cache_created ON search_cache(created_at)",
  "CREATE TABLE IF NOT EXISTS orders ( id TEXT PRIMARY KEY, room_id TEXT NOT NULL, room_name TEXT, plan TEXT NOT NULL, amount_satang INTEGER NOT NULL, status TEXT NOT NULL, provider TEXT NOT NULL DEFAULT 'promptpay_qr', provider_ref TEXT, created_at INTEGER NOT NULL, expires_at INTEGER NOT NULL, paid_at INTEGER, note TEXT )",
  "CREATE INDEX IF NOT EXISTS idx_orders_status ON orders(status, created_at)",
  "CREATE INDEX IF NOT EXISTS idx_orders_room ON orders(room_id)",
  "CREATE UNIQUE INDEX IF NOT EXISTS idx_orders_pending_amount ON orders(amount_satang) WHERE status = 'pending'",
  "CREATE TABLE IF NOT EXISTS daily_stats ( day TEXT NOT NULL, metric TEXT NOT NULL, value INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (day, metric) )",
  "CREATE TABLE IF NOT EXISTS sponsors ( id TEXT PRIMARY KEY, title TEXT NOT NULL, body TEXT, url TEXT NOT NULL, image_url TEXT, label TEXT NOT NULL DEFAULT 'ผู้สนับสนุน', placement TEXT NOT NULL DEFAULT 'all', weight INTEGER NOT NULL DEFAULT 1, active INTEGER NOT NULL DEFAULT 1, starts_at INTEGER, ends_at INTEGER, views INTEGER NOT NULL DEFAULT 0, clicks INTEGER NOT NULL DEFAULT 0, created_at INTEGER NOT NULL )",
  "CREATE INDEX IF NOT EXISTS idx_sponsors_active ON sponsors(active, placement)"
];

let ready = null;
export function ensureSchema(db) {
  if (!db) return Promise.resolve();
  if (!ready) ready = db.batch(STATEMENTS.map(s => db.prepare(s))).catch((e) => { ready = null; throw e; });
  return ready;
}
