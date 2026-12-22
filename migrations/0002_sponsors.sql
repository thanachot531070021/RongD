-- ช่องผู้สนับสนุน / ลิงก์แนะนำสินค้า (แสดงบนหน้ามือถือและหน้าแรกเท่านั้น ไม่แสดงบนหรือรอบวิดีโอ YouTube)
CREATE TABLE IF NOT EXISTS sponsors (
  id         TEXT PRIMARY KEY,
  title      TEXT NOT NULL,             -- ชื่อร้าน/สินค้า
  body       TEXT,                      -- ข้อความสั้น ๆ
  url        TEXT NOT NULL,             -- ลิงก์ปลายทาง (https เท่านั้น)
  image_url  TEXT,                      -- รูป (https) ไม่ใส่ก็ได้
  label      TEXT NOT NULL DEFAULT 'ผู้สนับสนุน', -- ป้ายกำกับ เช่น ผู้สนับสนุน / ลิงก์แนะนำ (affiliate)
  placement  TEXT NOT NULL DEFAULT 'all', -- all | remote | home
  weight     INTEGER NOT NULL DEFAULT 1,
  active     INTEGER NOT NULL DEFAULT 1,
  starts_at  INTEGER,
  ends_at    INTEGER,
  views      INTEGER NOT NULL DEFAULT 0,
  clicks     INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_sponsors_active ON sponsors(active, placement);
