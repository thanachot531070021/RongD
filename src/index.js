// ร้องดี (RongD) — Cloudflare Worker
// - ไฟล์หน้าเว็บอยู่ใน public/ (Workers Static Assets)
// - แต่ละห้องคือ Durable Object หนึ่งตัว (Room) คุยกับมือถือ/จอทีวีผ่าน WebSocket
// - Registry (Durable Object ตัวเดียว) จำว่า PIN ไหนเป็นของห้องไหน กัน PIN ซ้ำ
import QRCode from 'qrcode';
import { searchKaraoke, setApiKey } from './youtube.js';
export { Room } from './room.js';
export { Registry } from './registry.js';

const PIN_RE = /^\d{6}$/;
const json = (data, status = 200) => new Response(JSON.stringify(data), {
  status, headers: { 'content-type': 'application/json; charset=utf-8' },
});
const registry = (env) => env.REGISTRY.get(env.REGISTRY.idFromName('global'));
const roomStub = (env, roomId) => env.ROOMS.get(env.ROOMS.idFromName(roomId));
const clientIp = (req) => req.headers.get('cf-connecting-ip') || 'local';

// ตรวจ ADMIN_TOKEN (ตั้งเป็น Secret ใน Cloudflare) แบบเทียบเวลาคงที่
function isAdmin(req, env) {
  const token = (req.headers.get('authorization') || '').replace(/^Bearer\s+/i, '');
  if (!env.ADMIN_TOKEN || !token) return false;
  const a = new TextEncoder().encode(token), b = new TextEncoder().encode(env.ADMIN_TOKEN);
  return a.length === b.length && crypto.subtle.timingSafeEqual(a, b);
}

function randomHex(bytes) {
  const a = crypto.getRandomValues(new Uint8Array(bytes));
  return [...a].map(b => b.toString(16).padStart(2, '0')).join('');
}

export default {
  async fetch(req, env) {
    const url = new URL(req.url);
    const p = url.pathname;
    setApiKey(env.YT_API_KEY);

    // สร้างห้องใหม่ด้วย PIN ที่ตั้งเอง
    if (p === '/api/rooms' && req.method === 'POST') {
      const body = await req.json().catch(() => ({}));
      const pin = String(body.pin || '').trim();
      const name = String(body.name || '').trim().slice(0, 40) || 'ห้องคาราโอเกะ';
      if (!PIN_RE.test(pin)) return json({ error: 'PIN ต้องเป็นตัวเลข 6 หลัก' }, 400);
      const roomId = randomHex(8);
      const ok = await registry(env).claim(pin, roomId);
      if (!ok) return json({ error: 'PIN นี้มีห้องอื่นใช้อยู่แล้ว ลองตั้ง PIN อื่น' }, 409);
      const hostToken = randomHex(24);
      await roomStub(env, roomId).init({ id: roomId, name, pin, hostToken });
      return json({ id: roomId, pin, hostToken, name });
    }

    // เช็กว่า PIN มีห้องอยู่จริงไหม
    let m = p.match(/^\/api\/rooms\/check\/(\d{6})$/);
    if (m) {
      const roomId = await registry(env).lookup(m[1], clientIp(req));
      if (roomId === 'LIMIT') return json({ ok: false, error: 'ลองผิดหลายครั้งเกินไป รอ 1 นาที' }, 429);
      if (!roomId) return json({ ok: false }, 404);
      const info = await roomStub(env, roomId).info();
      return info ? json({ ok: true, name: info.name, people: info.people }) : json({ ok: false }, 404);
    }

    // ค้นหาเพลง (ต้องมี PIN ห้องที่ถูกต้อง)
    if (p === '/api/search') {
      const pin = url.searchParams.get('pin') || '';
      const q = (url.searchParams.get('q') || '').trim().slice(0, 150);
      const roomId = PIN_RE.test(pin) && await registry(env).lookup(pin, clientIp(req));
      if (!roomId || roomId === 'LIMIT') return json({ error: 'PIN ห้องไม่ถูกต้อง' }, 403);
      if (!q) return json({ items: [] });
      try {
        const karaokeOnly = url.searchParams.get('karaoke') !== '0';
        return json({ items: await searchKaraoke(q, karaokeOnly) });
      } catch (e) {
        console.error('search error', e.message);
        return json({ error: 'ค้นหาจาก YouTube ไม่สำเร็จ ลองใหม่อีกครั้ง' }, 502);
      }
    }

    if (p === '/api/qr') {
      const text = (url.searchParams.get('text') || '').slice(0, 500);
      const svg = await QRCode.toString(text, { type: 'svg', margin: 1, width: 300 });
      return new Response(svg, { headers: { 'content-type': 'image/svg+xml', 'cache-control': 'public, max-age=86400' } });
    }

    // ที่อยู่สำหรับมือถือตอนทดสอบในวง Wi-Fi (ตั้งโดย npm run dev)
    // ---------- แอดมิน: ดูห้องทั้งหมด (ใช้ ADMIN_TOKEN) ----------
    if (p === '/api/admin/rooms' && req.method === 'GET') {
      if (!isAdmin(req, env)) return json({ error: 'ไม่มีสิทธิ์' }, 401);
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
      if (!isAdmin(req, env)) return json({ error: 'ไม่มีสิทธิ์' }, 401);
      const ok = await roomStub(env, m[1]).adminClose();
      return ok ? json({ ok: true }) : json({ error: 'ไม่พบห้อง' }, 404);
    }

    if (p === '/api/info') return json({ lan: env.LAN_URL ? [env.LAN_URL] : [] });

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
};
