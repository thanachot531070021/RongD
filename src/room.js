import { DurableObject } from 'cloudflare:workers';

const ROOM_TTL_MS = 3 * 24 * 60 * 60 * 1000; // ห้องที่ไม่มีใครใช้ 3 วันจะถูกลบ
// แพ็กเกจ: ฟรี vs Party Pass (ขายฟีเจอร์ของเจ้าของห้อง ไม่ได้ขายการดูวิดีโอ ตามนโยบาย YouTube III.F.3)
export const PLANS = {
  free: { maxGuests: 15, branding: true },
  pass: { maxGuests: 50, branding: false },
};
const PIN_RE = /^\d{6}$/;
const genId = () => [...crypto.getRandomValues(new Uint8Array(8))].map(b => b.toString(16).padStart(2, '0')).join('');

// ห้องคาราโอเกะหนึ่งห้อง: เก็บคิวเพลง และส่งสถานะให้ทุกเครื่องในห้องแบบเรียลไทม์
export class Room extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.room = null;
    ctx.blockConcurrencyWhile(async () => { this.room = (await ctx.storage.get('room')) || null; });
    // ตอบ ping ของมือถือโดยไม่ต้องปลุก Durable Object (ไม่เสียค่า request/duration)
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair('ping', 'pong'));
  }

  // ---------- เรียกจาก Worker ----------
  async init({ id, name, pin, hostToken }) {
    this.room = {
      id, name, pin, hostToken,
      createdAt: Date.now(), lastActive: Date.now(),
      settings: { fairQueue: true, maxPerPerson: 0, guestsCanSkip: false }, // 0 = จองได้ไม่จำกัด
      nowPlaying: null, queue: [], history: [], lastSang: {},
    };
    await this.persist();
  }

  async info() {
    return this.room ? { name: this.room.name, people: this.members().length } : null;
  }

  // ---------- สำหรับหน้าแอดมิน ----------
  async adminInfo() {
    const r = this.room;
    if (!r) return null;
    let tvOnline = false;
    for (const w of this.ctx.getWebSockets()) { const a = w.deserializeAttachment() || {}; if (a.joined && a.isTv) tvOnline = true; }
    const members = this.members();
    return {
      id: r.id, name: r.name, pin: r.pin, createdAt: r.createdAt, lastActive: r.lastActive,
      tvOnline, people: members.length, members: members.map(m => m.name + (m.isHost ? ' (หัวหน้า)' : '')),
      nowPlaying: r.nowPlaying ? { title: r.nowPlaying.title, byName: r.nowPlaying.byName } : null,
      queue: r.queue.length, sung: r.sungCount || r.history.length, screenBig: !!r.screenBig,
      expiresAt: r.lastActive + ROOM_TTL_MS,
      plan: this.planInfo(),
    };
  }

  async adminClose() {
    if (!this.room) return false;
    await this.deleteRoom();
    return true;
  }

  // ตรวจว่าเป็นหัวหน้าห้องจริงไหม (ใช้ตอนสร้างคำสั่งซื้อ)
  async verifyHost(hostToken) {
    return !!this.room && !!hostToken && hostToken === this.room.hostToken
      ? { name: this.room.name, plan: this.planInfo() } : null;
  }

  // เปิด Party Pass หลังจ่ายเงินแล้ว (ต่อเวลาจากของเดิมถ้ายังไม่หมด)
  async activatePass(hours, orderId) {
    if (!this.room) return false;
    const base = Math.max(Date.now(), this.room.passUntil || 0);
    this.room.passUntil = base + hours * 3600 * 1000;
    this.room.passOrders = [...(this.room.passOrders || []), orderId].slice(-20);
    await this.broadcast();
    this.sendAll({ t: 'passActivated', d: { until: this.room.passUntil } });
    return this.room.passUntil;
  }

  planInfo() {
    const active = (this.room.passUntil || 0) > Date.now();
    const tier = active ? 'pass' : 'free';
    return { tier, until: active ? this.room.passUntil : null, ...PLANS[tier] };
  }

  async fetch(req) {
    if (!this.room) return new Response('ไม่พบห้อง', { status: 404 });
    const pair = new WebSocketPair();
    this.ctx.acceptWebSocket(pair[1]);
    pair[1].serializeAttachment({});
    return new Response(null, { status: 101, webSocket: pair[0] });
  }

  async alarm() {
    if (!this.room) return;
    if (Date.now() - this.room.lastActive >= ROOM_TTL_MS) {
      await this.deleteRoom();
    } else {
      await this.ctx.storage.setAlarm(this.room.lastActive + ROOM_TTL_MS);
    }
  }

  // ---------- WebSocket ----------
  async webSocketMessage(ws, raw) {
    let msg;
    try { msg = JSON.parse(raw); } catch { return; }
    if (!msg || typeof msg.t !== 'string') return;
    const reply = (data) => { if (msg.rid != null) this.send(ws, { t: 'ack', rid: msg.rid, ...data }); };
    const me = ws.deserializeAttachment() || {};
    const room = this.room;
    if (!room) { reply({ ok: false, error: 'ห้องนี้ถูกปิดแล้ว' }); return; }

    if (msg.t === 'join') {
      const p = msg.d || {};
      const isHost = !!p.hostToken && p.hostToken === room.hostToken;
      // คนที่เข้าด้วย PIN ต้องใช้ PIN ปัจจุบันของห้อง (เปลี่ยน PIN แล้ว PIN เก่าใช้ไม่ได้)
      if (!isHost && String(p.pin || '') !== room.pin) { reply({ ok: false, error: 'PIN ไม่ถูกต้อง หรือหัวหน้าห้องเปลี่ยน PIN แล้ว' }); return; }
      const att = {
        joined: true,
        userId: String(p.userId || genId()).slice(0, 40),
        name: String(p.name || '').trim().slice(0, 30) || 'ผู้ร่วมร้อง',
        isHost, isTv: isHost && !!p.tv,
      };
      // จำกัดจำนวนแขกตามแพ็กเกจ (หัวหน้าห้องและคนที่เคยอยู่ในห้องแล้วเข้าได้เสมอ)
      if (!isHost) {
        const members = this.members();
        const known = members.some(m => m.id === att.userId);
        const guests = members.filter(m => !m.isHost).length;
        const plan = this.planInfo();
        if (!known && guests >= plan.maxGuests) {
          reply({ ok: false, error: `ห้องนี้เต็มแล้ว (${plan.maxGuests} คน) ให้หัวหน้าห้องอัปเกรด Party Pass เพื่อรับได้ถึง ${PLANS.pass.maxGuests} คน`, code: 'full' });
          return;
        }
      }
      ws.serializeAttachment(att);
      reply({ ok: true, isHost, pin: isHost ? room.pin : undefined, state: this.publicState() });
      await this.broadcast();
      return;
    }

    if (!me.joined) { reply({ ok: false, error: 'ยังไม่ได้เข้าห้อง' }); return; }
    const canControl = me.isHost || me.isTv;
    const d = msg.d;

    switch (msg.t) {
      case 'add': {
        const v = d || {};
        if (!/^[\w-]{11}$/.test(v.videoId || '')) return reply({ ok: false, error: 'เพิ่มเพลงไม่ได้' });
        const mine = room.queue.filter(s => s.byId === me.userId).length;
        if (!me.isHost && room.settings.maxPerPerson > 0 && mine >= room.settings.maxPerPerson) {
          return reply({ ok: false, error: `จองได้คนละไม่เกิน ${room.settings.maxPerPerson} เพลง รอให้ถึงคิวก่อนนะ` });
        }
        if (room.queue.some(s => s.videoId === v.videoId) || (room.nowPlaying && room.nowPlaying.videoId === v.videoId)) {
          return reply({ ok: false, error: 'เพลงนี้อยู่ในคิวแล้ว' });
        }
        const song = {
          id: genId(), videoId: v.videoId,
          title: String(v.title || '').slice(0, 200), channel: String(v.channel || '').slice(0, 100),
          duration: String(v.duration || '').slice(0, 12),
          byId: me.userId, byName: me.name, addedAt: Date.now(), pinned: false,
        };
        room.queue.push(song);
        this.reorderQueue();
        if (!room.nowPlaying) this.playNext();
        await this.broadcast();
        return reply({ ok: true, id: song.id, position: room.queue.findIndex(s => s.id === song.id) + 1 });
      }
      case 'remove': {
        const s = room.queue.find(x => x.id === d);
        if (!s || (s.byId !== me.userId && !canControl)) return;
        room.queue = room.queue.filter(x => x.id !== d);
        return this.broadcast();
      }
      case 'pin': { // ดันเพลงขึ้นเป็นเพลงถัดไป
        if (!canControl || !this.moveSong(d, 0)) return;
        room.lastMove = { id: d, by: me.name, at: Date.now() };
        return this.broadcast();
      }
      case 'playNow': { // เล่นเพลงในคิวทันที (ข้ามเพลงที่กำลังเล่น) สิทธิ์เดียวกับปุ่มข้าม
        if (!canControl && !room.settings.guestsCanSkip) return;
        if (!this.moveSong(d, 0)) return;
        this.playNext();
        return this.broadcast();
      }
      case 'move': { // ลากเลื่อนคิว: { id, to } ทุกคนในห้องลากได้
        if (!d || !this.moveSong(d.id, d.to)) return;
        room.lastMove = { id: d.id, by: me.name, at: Date.now() }; // ให้ทุกจอกะพริบแถวที่ถูกย้าย
        return this.broadcast();
      }
      case 'screenState': { // จอเล่นเพลงแจ้งว่าอยู่โหมดจอใหญ่หรือไม่ ให้มือถือแสดงสถานะปุ่ม
        if (!me.isTv) return;
        room.screenAt = Date.now(); // ให้มือถือรู้ว่าจอตอบแล้ว
        if (d && typeof d === 'object') {
          room.screenBig = !!d.big;
          if (Number.isFinite(d.vol)) room.volume = Math.max(0, Math.min(100, Math.round(d.vol)));
          room.muted = !!d.muted;
          room.fixedVol = !!d.fixedVol; // จอเป็น iPhone/iPad ปรับเสียงจากเว็บไม่ได้
          if (Number.isFinite(d.pos) && room.nowPlaying) { room.pos = { id: room.nowPlaying.id, t: Math.max(0, d.pos), at: Date.now(), paused: !!d.paused }; }
        } else room.screenBig = !!d;
        return this.broadcast();
      }
      case 'skip': {
        if (!room.nowPlaying) return;
        const own = room.nowPlaying.byId === me.userId;
        if (!canControl && !own && !room.settings.guestsCanSkip) return;
        this.playNext();
        return this.broadcast();
      }
      case 'ended': { // จอทีวีแจ้งว่าเพลงจบ
        if (!me.isTv || !room.nowPlaying || room.nowPlaying.id !== d) return;
        this.playNext();
        return this.broadcast();
      }
      case 'control': { // หยุด/เล่น/เริ่มใหม่ ส่งต่อไปที่จอทีวี
        const own = room.nowPlaying && room.nowPlaying.byId === me.userId;
        // สลับจอใหญ่: ทุกคนในห้องกดได้ / หยุด เล่น เริ่มใหม่: เฉพาะหัวหน้าห้องหรือคนที่กำลังร้อง
        // ปรับเสียงก็กดได้ทุกคน (ลำโพงแต่ละที่ดังไม่เท่ากัน)
        if (['bigscreen', 'volUp', 'volDown', 'mute'].includes(d)) { this.sendAll({ t: 'control', d, by: me.name }); return; }
        if (!canControl && !own) return;
        if (['pause', 'play', 'restart'].includes(d)) this.sendAll({ t: 'control', d, by: me.name });
        return;
      }
      case 'settings': {
        if (!canControl || !d) return;
        if (typeof d.fairQueue === 'boolean') room.settings.fairQueue = d.fairQueue;
        if (typeof d.guestsCanSkip === 'boolean') room.settings.guestsCanSkip = d.guestsCanSkip;
        if (typeof d.bigQr === 'boolean') room.settings.bigQr = d.bigQr;
        if (Number.isInteger(d.maxPerPerson)) room.settings.maxPerPerson = Math.max(0, Math.min(20, d.maxPerPerson)); // 0 = ไม่จำกัด
        if (typeof d.name === 'string' && d.name.trim()) room.name = d.name.trim().slice(0, 40);
        this.reorderQueue();
        return this.broadcast();
      }
      case 'changePin': { // หัวหน้าห้องตั้ง PIN ใหม่ PIN เก่าใช้เข้าห้องไม่ได้อีก (คนที่อยู่ในห้องแล้วยังอยู่ต่อ)
        if (!me.isHost) return reply({ ok: false, error: 'เฉพาะหัวหน้าห้อง' });
        const pin = String(d || '');
        if (!PIN_RE.test(pin)) return reply({ ok: false, error: 'PIN ต้องเป็นตัวเลข 6 หลัก' });
        if (pin === room.pin) return reply({ ok: true, pin });
        const reg = this.env.REGISTRY.get(this.env.REGISTRY.idFromName('global'));
        if (!(await reg.claim(pin, room.id))) return reply({ ok: false, error: 'PIN นี้มีห้องอื่นใช้อยู่แล้ว' });
        await reg.release(room.pin, room.id);
        room.pin = pin;
        await this.persist();
        for (const w of this.ctx.getWebSockets()) {
          const a = w.deserializeAttachment() || {};
          if (a.isHost) this.send(w, { t: 'pin', d: pin });
        }
        return reply({ ok: true, pin });
      }
      case 'clearQueue': {
        if (!canControl) return;
        room.queue = [];
        return this.broadcast();
      }
      case 'deleteRoom': {
        if (!me.isHost) return;
        return this.deleteRoom();
      }
    }
  }

  async webSocketClose(ws) {
    try { ws.close(); } catch {}
    this.sendAll({ t: 'members', d: this.members(ws) });
  }
  async webSocketError(ws) { await this.webSocketClose(ws); }

  // ---------- คิวแบบผลัดกันร้อง ----------
  // ทุกคนได้ร้องคนละเพลงวนเป็นรอบ เพลงแรกของทุกคนมาก่อนเพลงที่สองของใครก็ตาม
  // คนที่เพิ่งได้ร้อง จะไปอยู่ท้ายรอบ ไม่ต้องแย่งกันกด
  // เลื่อนเพลงไปตำแหน่ง to แล้วล็อกลำดับตั้งแต่บนสุดถึงเพลงที่ถูกจัดเอง
  // เพลงที่อยู่ใต้ส่วนที่ล็อก (และเพลงที่จองเข้ามาใหม่) ยังจัดแบบผลัดกันร้องตามปกติ
  moveSong(id, to) {
    const room = this.room;
    const from = room.queue.findIndex(x => x.id === id);
    if (from < 0) return false;
    to = Math.max(0, Math.min(room.queue.length - 1, Number(to) | 0));
    const [s] = room.queue.splice(from, 1);
    room.queue.splice(to, 0, s);
    let last = to;
    room.queue.forEach((x, i) => { if (x.pinned) last = Math.max(last, i); });
    room.queue.forEach((x, i) => { x.pinned = i <= last ? i + 1 : false; });
    this.reorderQueue();
    return true;
  }

  reorderQueue() {
    const room = this.room;
    const pinned = room.queue.filter(s => s.pinned).sort((a, b) => Number(a.pinned) - Number(b.pinned));
    const rest = room.queue.filter(s => !s.pinned).sort((a, b) => a.addedAt - b.addedAt);
    if (!room.settings.fairQueue) { room.queue = [...pinned, ...rest]; return; }
    const lastSang = room.lastSang || {};
    const byUser = new Map();
    for (const s of rest) {
      if (!byUser.has(s.byId)) byUser.set(s.byId, []);
      byUser.get(s.byId).push(s);
    }
    const users = [...byUser.keys()].sort((a, b) => {
      const la = lastSang[a] || 0, lb = lastSang[b] || 0;
      if (la !== lb) return la - lb;
      return byUser.get(a)[0].addedAt - byUser.get(b)[0].addedAt;
    });
    const ordered = [];
    for (let round = 0; ; round++) {
      let any = false;
      for (const u of users) {
        const s = byUser.get(u)[round];
        if (s) { ordered.push(s); any = true; }
      }
      if (!any) break;
    }
    room.queue = [...pinned, ...ordered];
  }

  playNext() {
    const room = this.room;
    if (room.nowPlaying) {
      room.sungCount = (room.sungCount || room.history.length) + 1; // นับเพลงที่ร้องไปทั้งหมด (history เก็บแค่ 50)
      room.history.push({ ...room.nowPlaying, endedAt: Date.now() });
      if (room.history.length > 50) room.history.shift();
    }
    this.reorderQueue();
    room.nowPlaying = room.queue.shift() || null;
    if (room.nowPlaying) {
      room.lastSang = room.lastSang || {};
      room.lastSang[room.nowPlaying.byId] = Date.now();
      room.nowPlaying.startedAt = Date.now();
    }
    this.reorderQueue();
  }

  // ---------- ส่งข้อมูล ----------
  members(exclude) {
    const seen = new Map();
    for (const w of this.ctx.getWebSockets()) {
      if (w === exclude) continue;
      const a = w.deserializeAttachment() || {};
      if (a.joined && !a.isTv) seen.set(a.userId, { id: a.userId, name: a.name, isHost: a.isHost });
    }
    return [...seen.values()];
  }

  publicState() {
    const r = this.room;
    return {
      id: r.id, name: r.name, settings: r.settings, nowPlaying: r.nowPlaying, plan: this.planInfo(),
      queue: r.queue, history: r.history.slice(-20), members: this.members(),
      lastMove: r.lastMove || null, screenBig: !!r.screenBig,
      volume: r.volume ?? null, muted: !!r.muted, screenAt: r.screenAt || 0, fixedVol: !!r.fixedVol,
      ...this.posInfo(),
    };
  }

  // ตำแหน่งเพลง ณ ตอนส่ง ให้มือถือไล่สีชื่อเพลงตามเวลาจริง
  posInfo() {
    const r = this.room, p = r.pos;
    if (!p || !r.nowPlaying || p.id !== r.nowPlaying.id) return {};
    return { posId: p.id, paused: p.paused, pos: p.t + (p.paused ? 0 : (Date.now() - p.at) / 1000) };
  }

  send(ws, obj) { try { ws.send(JSON.stringify(obj)); } catch {} }
  sendAll(obj) {
    const s = JSON.stringify(obj);
    for (const w of this.ctx.getWebSockets()) {
      const a = w.deserializeAttachment() || {};
      if (a.joined) { try { w.send(s); } catch {} }
    }
  }

  async broadcast() {
    this.room.lastActive = Date.now();
    this.sendAll({ t: 'state', d: this.publicState() });
    await this.persist();
  }

  async persist() {
    await this.ctx.storage.put('room', this.room);
    const alarm = await this.ctx.storage.getAlarm();
    if (!alarm) await this.ctx.storage.setAlarm(Date.now() + ROOM_TTL_MS);
  }

  async deleteRoom() {
    const room = this.room;
    this.sendAll({ t: 'roomDeleted' });
    const reg = this.env.REGISTRY.get(this.env.REGISTRY.idFromName('global'));
    await reg.release(room.pin, room.id);
    this.room = null;
    await this.ctx.storage.deleteAlarm();
    await this.ctx.storage.deleteAll();
    for (const w of this.ctx.getWebSockets()) { try { w.close(1000, 'room deleted'); } catch {} }
  }
}
