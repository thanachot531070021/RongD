// ร้องดี (RongD) — Cloudflare Worker
// - ไฟล์หน้าเว็บอยู่ใน public/ (Workers Static Assets)
// - แต่ละห้องคือ Durable Object หนึ่งตัว (Room) คุยกับมือถือ/จอทีวีผ่าน WebSocket
// - Registry (Durable Object ตัวเดียว) จำว่า PIN ไหนเป็นของห้องไหน กัน PIN ซ้ำ
// - D1 (DB) เก็บแคชผลค้นหา คำสั่งซื้อ Party Pass และสถิติรายวัน
import QRCode from 'qrcode';
import { searchSongs, purgeCache, SearchError } from './youtube.js';
import { promptPayPayload } from './promptpay.js';
import { ensureSchema } from './schema.js';
export { Room } from './room.js';
export { Registry } from './registry.js';

const PIN_RE = /^\d{6}$/;
const ORDER_TTL_MS = 30 * 60 * 1000; // ออเดอร์ที่ยังไม่จ่ายหมดอายุใน 30 นาที
const PASS_HOURS = 24;

const json = (data, status = 200) => new Response(JSON.stringify(data), {
  status, headers: { 'content-type': 'application/json; charset=utf-8' },
});
const registry = (env) => env.REGISTRY.get(env.REGISTRY.idFromName('global'));
const roomStub = (env, roomId) => env.ROOMS.get(env.ROOMS.idFromName(roomId));
const clientIp = (req) => req.headers.get('cf-connecting-ip') || 'local';
const randomHex = (bytes) => [...crypto.getRandomValues(new Uint8Array(bytes))].map(b => b.toString(16).padStart(2, '0')).join('');
const thaiDay = () => new Date(Date.now() + 7 * 3600 * 1000).toISOString().slice(0, 10);
const passPrice = (env) => Math.max(1, Number(env.PASS_PRICE_BAHT || 39));

// นับสถิติรายวันแบบไม่เก็บข้อมูลส่วนตัว
function bumpStat(env, ctx, metric, n = 1) {
  if (!env.DB) return;
  ctx.waitUntil(env.DB.prepare(
    'INSERT INTO daily_stats (day, metric, value) VALUES (?, ?, ?) ON CONFLICT(day, metric) DO UPDATE SET value = value + excluded.value'
  ).bind(thaiDay(), metric, n).run().catch(() => {}));
}

function isAdmin(req, env) {
  const token = (req.headers.get('authorization') || '').replace(/^Bearer\s+/i, '');
  if (!env.ADMIN_TOKEN || !token) return false;
  const a = new TextEncoder().encode(token), b = new TextEncoder().encode(env.ADMIN_TOKEN);
  return a.length === b.length && crypto.subtle.timingSafeEqual(a, b);
}

const HTTPS_RE = /^https:\/\/[^\s"'<>]+$/;
const sponsorView = (r) => r && ({
  id: r.id, title: r.title, body: r.body, label: r.label, image: r.image_url, placement: r.placement,
  weight: r.weight, active: !!r.active, startsAt: r.starts_at, endsAt: r.ends_at, views: r.views, clicks: r.clicks, url: r.url,
});

const orderView = (o) => o && ({
  id: o.id, roomId: o.room_id, roomName: o.room_name, plan: o.plan, status: o.status,
  amount: (o.amount_satang / 100).toFixed(2), createdAt: o.created_at, expiresAt: o.expires_at,
  paidAt: o.paid_at, ref: o.provider_ref, note: o.note,
});

export default {
  async fetch(req, env, ctx) {
    const url = new URL(req.url);
    const p = url.pathname;
    if (env.DB && p.startsWith('/api/') && p !== '/api/qr') await ensureSchema(env.DB).catch((e) => console.error('schema', e));

    // ---------- ห้อง ----------
    if (p === '/api/rooms' && req.method === 'POST') {
      const body = await req.json().catch(() => ({}));
      const pin = String(body.pin || '').trim();
      const name = String(body.name || '').trim().slice(0, 40) || 'ห้องคาราโอเกะ';
      if (!PIN_RE.test(pin)) return json({ error: 'PIN ต้องเป็นตัวเลข 6 หลัก' }, 400);
      if (!(await registry(env).allowCreate(clientIp(req)))) return json({ error: 'สร้างห้องบ่อยเกินไป รอสักครู่แล้วลองใหม่' }, 429);
      const roomId = randomHex(8);
      const ok = await registry(env).claim(pin, roomId);
      if (!ok) return json({ error: 'PIN นี้มีห้องอื่นใช้อยู่แล้ว ลองตั้ง PIN อื่น' }, 409);
      const hostToken = randomHex(24);
      await roomStub(env, roomId).init({ id: roomId, name, pin, hostToken });
      bumpStat(env, ctx, 'rooms_created');
      return json({ id: roomId, pin, hostToken, name });
    }

    let m = p.match(/^\/api\/rooms\/check\/(\d{6})$/);
    if (m) {
      const roomId = await registry(env).lookup(m[1], clientIp(req));
      if (roomId === 'LIMIT') return json({ ok: false, error: 'ลองผิดหลายครั้งเกินไป รอ 1 นาที' }, 429);
      if (!roomId) return json({ ok: false }, 404);
      const info = await roomStub(env, roomId).info();
      return info ? json({ ok: true, name: info.name, people: info.people }) : json({ ok: false }, 404);
    }

    // ---------- ค้นหาเพลง (ต้องมี PIN ห้องที่ถูกต้อง) ----------
    if (p === '/api/search') {
      const pin = url.searchParams.get('pin') || '';
      const q = (url.searchParams.get('q') || '').trim().slice(0, 150);
      const roomId = PIN_RE.test(pin) && await registry(env).lookup(pin, clientIp(req));
      if (!roomId || roomId === 'LIMIT') return json({ error: 'PIN ห้องไม่ถูกต้อง' }, 403);
      if (!q) return json({ items: [] });
      try {
        const items = await searchSongs(q, {
          karaokeOnly: url.searchParams.get('karaoke') !== '0',
          apiKey: env.YT_API_KEY, db: env.DB,
          onApiCall: () => bumpStat(env, ctx, 'searches_api'),
        });
        return json({ items });
      } catch (e) {
        if (e instanceof SearchError) return json({ error: e.message, code: e.code }, e.code === 'embed' ? 400 : 503);
        console.error('search error', e);
        return json({ error: 'ค้นหาไม่สำเร็จ ลองใหม่อีกครั้ง' }, 502);
      }
    }

    // ---------- Party Pass: สร้างคำสั่งซื้อ + QR PromptPay ----------
    if (p === '/api/orders' && req.method === 'POST') {
      if (!env.DB || !env.PROMPTPAY_ID) return json({ error: 'ยังไม่เปิดรับชำระเงิน' }, 503);
      const body = await req.json().catch(() => ({}));
      const roomId = String(body.roomId || '');
      if (!/^[0-9a-f]{16}$/.test(roomId)) return json({ error: 'ไม่พบห้อง' }, 404);
      const host = await roomStub(env, roomId).verifyHost(String(body.hostToken || ''));
      if (!host) return json({ error: 'เฉพาะหัวหน้าห้องเท่านั้นที่ซื้อ Party Pass ได้' }, 403);

      await env.DB.prepare("UPDATE orders SET status = 'expired' WHERE status = 'pending' AND expires_at < ?").bind(Date.now()).run();
      // ใช้ออเดอร์เดิมถ้ายังรอจ่ายอยู่ ไม่สร้างซ้ำ
      const existing = await env.DB.prepare("SELECT * FROM orders WHERE room_id = ? AND status = 'pending' AND expires_at > ? ORDER BY created_at DESC LIMIT 1")
        .bind(roomId, Date.now()).first();
      let order = existing;
      if (!order) {
        // ยอดเงิน = ราคา + เศษสตางค์สุ่ม เพื่อให้แยกได้ว่าเงินที่โอนเข้ามาเป็นของออเดอร์ไหน
        for (let i = 0; i < 8 && !order; i++) {
          const satang = passPrice(env) * 100 + 1 + Math.floor(Math.random() * 99);
          const row = {
            id: 'rq_' + randomHex(6), room_id: roomId, room_name: host.name, plan: 'pass24h',
            amount_satang: satang, status: 'pending', created_at: Date.now(), expires_at: Date.now() + ORDER_TTL_MS,
          };
          const r = await env.DB.prepare('INSERT INTO orders (id, room_id, room_name, plan, amount_satang, status, created_at, expires_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
            .bind(row.id, row.room_id, row.room_name, row.plan, row.amount_satang, row.status, row.created_at, row.expires_at)
            .run().catch(() => null); // ยอดซ้ำกับออเดอร์ที่รออยู่ -> สุ่มใหม่
          if (r) order = row;
        }
        if (!order) return json({ error: 'ระบบชำระเงินไม่ว่าง ลองใหม่อีกครั้ง' }, 503);
      }
      const amount = order.amount_satang / 100;
      const payload = promptPayPayload(env.PROMPTPAY_ID, amount);
      return json({
        ...orderView(order), passHours: PASS_HOURS,
        qr: '/api/qr?text=' + encodeURIComponent(payload),
        payee: env.PROMPTPAY_NAME || '',
      });
    }

    m = p.match(/^\/api\/orders\/(rq_[0-9a-f]{12})$/);
    if (m && req.method === 'GET') {
      if (!env.DB) return json({ error: 'ยังไม่เปิดรับชำระเงิน' }, 503);
      const o = await env.DB.prepare('SELECT * FROM orders WHERE id = ? AND room_id = ?').bind(m[1], url.searchParams.get('roomId') || '').first();
      if (!o) return json({ error: 'ไม่พบคำสั่งซื้อ' }, 404);
      return json(orderView(o));
    }

    // ---------- เลี้ยงกาแฟ: QR พร้อมเพย์ เลือกยอดเอง (ไม่ผูกกับคำสั่งซื้อ) ----------
    if (p === '/api/tip') {
      if (!env.PROMPTPAY_ID) return json({ error: 'ยังไม่เปิดรับ' }, 503);
      const amount = Math.min(5000, Math.max(0, Math.round(Number(url.searchParams.get('amount') || 0))));
      return json({ amount, payee: env.PROMPTPAY_NAME || '', qr: '/api/qr?text=' + encodeURIComponent(promptPayPayload(env.PROMPTPAY_ID, amount || null)) });
    }

    // ---------- ผู้สนับสนุน: สุ่ม 1 รายการที่เปิดอยู่ตามน้ำหนัก ----------
    if (p === '/api/sponsor') {
      if (!env.DB) return json({ sponsor: null });
      const placement = ['remote', 'home'].includes(url.searchParams.get('placement')) ? url.searchParams.get('placement') : 'remote';
      const now = Date.now();
      const { results } = await env.DB.prepare(
        "SELECT * FROM sponsors WHERE active = 1 AND placement IN ('all', ?) AND (starts_at IS NULL OR starts_at <= ?) AND (ends_at IS NULL OR ends_at >= ?)"
      ).bind(placement, now, now).all();
      if (!results.length) return json({ sponsor: null });
      let pick = Math.random() * results.reduce((a, r) => a + Math.max(1, r.weight), 0);
      const r = results.find(x => (pick -= Math.max(1, x.weight)) < 0) || results[0];
      ctx.waitUntil(env.DB.prepare('UPDATE sponsors SET views = views + 1 WHERE id = ?').bind(r.id).run().catch(() => {}));
      return json({ sponsor: { id: r.id, title: r.title, body: r.body, label: r.label, image: r.image_url, href: '/go/' + r.id } });
    }

    // ลิงก์ผู้สนับสนุน: นับคลิกแล้วพาไปปลายทาง
    m = p.match(/^\/go\/(sp_[0-9a-f]{8})$/);
    if (m) {
      const r = env.DB && await env.DB.prepare('SELECT url FROM sponsors WHERE id = ?').bind(m[1]).first();
      if (!r || !HTTPS_RE.test(r.url)) return Response.redirect(url.origin + '/', 302);
      ctx.waitUntil(env.DB.prepare('UPDATE sponsors SET clicks = clicks + 1 WHERE id = ?').bind(m[1]).run().catch(() => {}));
      return Response.redirect(r.url, 302);
    }

    // ---------- แอดมิน: ดูห้องทั้งหมด (ใช้ ADMIN_TOKEN) ----------
    if (p === '/api/admin/rooms' && req.method === 'GET') {
      if (!isAdmin(req, env)) return json({ error: 'ไม่มีสิทธิ์', code: env.ADMIN_TOKEN ? 'bad' : 'noadmin' }, 401);
      const list = (await registry(env).listRooms()).slice(0, 300);
      const rooms = (await Promise.all(list.map(async ({ pin, roomId }) => {
        try { const i = await roomStub(env, roomId).adminInfo(); return i ? { ...i, pin } : null; } catch { return null; }
      }))).filter(Boolean);
      rooms.sort((a, b) => (b.people + (b.tvOnline ? 1 : 0)) - (a.people + (a.tvOnline ? 1 : 0)) || b.lastActive - a.lastActive);
      return json({
        now: Date.now(), rooms,
        totals: { rooms: rooms.length, live: rooms.filter(r => r.people || r.tvOnline).length, people: rooms.reduce((n, r) => n + r.people, 0), sung: rooms.reduce((n, r) => n + r.sung, 0) },
      });
    }
    m = p.match(/^\/api\/admin\/rooms\/([0-9a-f]{16})\/close$/);
    if (m && req.method === 'POST') {
      if (!isAdmin(req, env)) return json({ error: 'ไม่มีสิทธิ์', code: env.ADMIN_TOKEN ? 'bad' : 'noadmin' }, 401);
      const ok = await roomStub(env, m[1]).adminClose();
      return ok ? json({ ok: true }) : json({ error: 'ไม่พบห้อง' }, 404);
    }

    // ---------- หลังบ้าน: ยืนยันเงินเข้า (ใช้ ADMIN_TOKEN) ----------
    if (p.startsWith('/api/admin/')) {
      if (!isAdmin(req, env)) return json({ error: 'ไม่มีสิทธิ์', code: env.ADMIN_TOKEN ? 'bad' : 'noadmin' }, 401);
      if (!env.DB) return json({ error: 'ยังไม่ได้ผูก D1' }, 503);
      if (p === '/api/admin/orders' && req.method === 'GET') {
        const status = url.searchParams.get('status') || 'pending';
        const { results } = await env.DB.prepare('SELECT * FROM orders WHERE status = ? ORDER BY created_at DESC LIMIT 100').bind(status).all();
        return json({ orders: results.map(orderView) });
      }
      if (p === '/api/admin/stats' && req.method === 'GET') {
        const { results } = await env.DB.prepare('SELECT day, metric, value FROM daily_stats ORDER BY day DESC LIMIT 120').all();
        return json({ stats: results });
      }
      if (p === '/api/admin/sponsors' && req.method === 'GET') {
        const { results } = await env.DB.prepare('SELECT * FROM sponsors ORDER BY created_at DESC').all();
        return json({ sponsors: results.map(sponsorView) });
      }
      if (p === '/api/admin/sponsors' && req.method === 'POST') {
        const b = await req.json().catch(() => ({}));
        const title = String(b.title || '').trim().slice(0, 60);
        const link = String(b.url || '').trim();
        const image = String(b.image || '').trim();
        if (!title || !HTTPS_RE.test(link)) return json({ error: 'ต้องมีชื่อ และลิงก์ต้องขึ้นต้นด้วย https://' }, 400);
        if (image && !HTTPS_RE.test(image)) return json({ error: 'ลิงก์รูปต้องขึ้นต้นด้วย https://' }, 400);
        const id = b.id && /^sp_[0-9a-f]{8}$/.test(b.id) ? b.id : 'sp_' + randomHex(4);
        const placement = ['all', 'remote', 'home'].includes(b.placement) ? b.placement : 'all';
        const ts = (v) => (v ? Number(new Date(v)) || null : null);
        await env.DB.prepare(`INSERT INTO sponsors (id, title, body, url, image_url, label, placement, weight, active, starts_at, ends_at, created_at)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?)
          ON CONFLICT(id) DO UPDATE SET title = excluded.title, body = excluded.body, url = excluded.url, image_url = excluded.image_url,
            label = excluded.label, placement = excluded.placement, weight = excluded.weight, starts_at = excluded.starts_at, ends_at = excluded.ends_at`)
          .bind(id, title, String(b.body || '').trim().slice(0, 120) || null, link, image || null,
            String(b.label || '').trim().slice(0, 30) || 'ผู้สนับสนุน', placement, Math.max(1, Math.min(10, Number(b.weight) || 1)),
            ts(b.startsAt), ts(b.endsAt), Date.now()).run();
        return json({ ok: true, id });
      }
      m = p.match(/^\/api\/admin\/sponsors\/(sp_[0-9a-f]{8})\/(toggle|delete)$/);
      if (m && req.method === 'POST') {
        if (m[2] === 'toggle') await env.DB.prepare('UPDATE sponsors SET active = 1 - active WHERE id = ?').bind(m[1]).run();
        else await env.DB.prepare('DELETE FROM sponsors WHERE id = ?').bind(m[1]).run();
        return json({ ok: true });
      }
      m = p.match(/^\/api\/admin\/orders\/(rq_[0-9a-f]{12})\/(approve|cancel|refund)$/);
      if (m && req.method === 'POST') {
        const body = await req.json().catch(() => ({}));
        const ref = String(body.ref || '').slice(0, 80) || null;
        const note = String(body.note || '').slice(0, 200) || null;
        const o = await env.DB.prepare('SELECT * FROM orders WHERE id = ?').bind(m[1]).first();
        if (!o) return json({ error: 'ไม่พบคำสั่งซื้อ' }, 404);
        if (m[2] === 'approve') {
          // ยืนยันได้แม้ออเดอร์หมดเวลาแล้ว (กรณีคนโอนช้า)
          const r = await env.DB.prepare("UPDATE orders SET status = 'paid', paid_at = ?, provider_ref = ?, note = ? WHERE id = ? AND status IN ('pending', 'expired')")
            .bind(Date.now(), ref, note, o.id).run();
          if (!r.meta.changes) return json({ error: 'ออเดอร์นี้ยืนยันไปแล้ว หรือถูกยกเลิก' }, 409);
          const until = await roomStub(env, o.room_id).activatePass(PASS_HOURS, o.id);
          bumpStat(env, ctx, 'passes_sold');
          bumpStat(env, ctx, 'revenue_satang', o.amount_satang);
          return json({ ok: true, passUntil: until || null, roomGone: !until });
        }
        const status = m[2] === 'cancel' ? 'cancelled' : 'refunded';
        await env.DB.prepare('UPDATE orders SET status = ?, note = ? WHERE id = ?').bind(status, note, o.id).run();
        return json({ ok: true });
      }
      return json({ error: 'ไม่พบ' }, 404);
    }

    // ---------- อื่น ๆ ----------
    if (p === '/api/qr') {
      const text = (url.searchParams.get('text') || '').slice(0, 500);
      const svg = await QRCode.toString(text, { type: 'svg', margin: 1, width: 300 });
      return new Response(svg, { headers: { 'content-type': 'image/svg+xml', 'cache-control': 'public, max-age=86400' } });
    }

    if (p === '/api/info') return json({ lan: env.LAN_URL ? [env.LAN_URL] : [], passPrice: passPrice(env), passHours: PASS_HOURS, payments: !!(env.DB && env.PROMPTPAY_ID), tips: !!env.PROMPTPAY_ID, db: !!env.DB, adminSet: !!env.ADMIN_TOKEN });

    // WebSocket เข้าห้อง: /ws?pin=123456 หรือ /ws?room=<id> (หัวหน้าห้อง)
    if (p === '/ws') {
      if (req.headers.get('upgrade') !== 'websocket') return new Response('ต้องเชื่อมต่อแบบ WebSocket', { status: 426 });
      let roomId = url.searchParams.get('room');
      if (!roomId) {
        const pin = url.searchParams.get('pin') || '';
        roomId = PIN_RE.test(pin) ? await registry(env).lookup(pin, clientIp(req)) : null;
        if (roomId === 'LIMIT') roomId = null;
      }
      if (!roomId || !/^[0-9a-f]{16}$/.test(roomId)) return new Response('ไม่พบห้อง', { status: 404 });
      return roomStub(env, roomId).fetch(req);
    }

    return env.ASSETS.fetch(req);
  },

  // ทุกชั่วโมง: ปิดออเดอร์ที่หมดเวลา และลบแคชผลค้นหาที่เก่าเกินกำหนด
  async scheduled(event, env) {
    if (!env.DB) return;
    await ensureSchema(env.DB);
    await env.DB.prepare("UPDATE orders SET status = 'expired' WHERE status = 'pending' AND expires_at < ?").bind(Date.now()).run();
    await purgeCache(env.DB);
  },
};
