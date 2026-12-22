import { DurableObject } from 'cloudflare:workers';

// จำว่า PIN ไหนเป็นของห้องไหน (มีตัวเดียวทั้งระบบ) และจำกัดการเดา PIN
export class Registry extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.fails = new Map();   // ip -> [timestamps] เดา PIN ผิด
    this.creates = new Map(); // ip -> [timestamps] สร้างห้อง
  }

  // จำกัดการสร้างห้อง: ไม่เกิน 5 ห้องต่อ IP ต่อชั่วโมง
  async allowCreate(ip) {
    const now = Date.now();
    const list = (this.creates.get(ip) || []).filter(t => now - t < 3600000);
    if (list.length >= 5) return false;
    list.push(now); this.creates.set(ip, list);
    if (this.creates.size > 5000) this.creates.delete(this.creates.keys().next().value);
    return true;
  }

  async claim(pin, roomId) {
    const cur = await this.ctx.storage.get('pin:' + pin);
    if (cur && cur !== roomId) return false;
    await this.ctx.storage.put('pin:' + pin, roomId);
    return true;
  }

  async release(pin, roomId) {
    const cur = await this.ctx.storage.get('pin:' + pin);
    if (cur === roomId) await this.ctx.storage.delete('pin:' + pin);
  }

  // สำหรับหน้าแอดมิน: รายการห้องทั้งหมดที่ยังถือ PIN อยู่
  async listRooms() {
    const all = await this.ctx.storage.list({ prefix: 'pin:' });
    return [...all].map(([k, roomId]) => ({ pin: k.slice(4), roomId }));
  }

  async lookup(pin, ip) {
    const now = Date.now();
    const list = (this.fails.get(ip) || []).filter(t => now - t < 60000);
    if (list.length >= 20) return 'LIMIT';
    const roomId = await this.ctx.storage.get('pin:' + pin);
    if (!roomId) { list.push(now); this.fails.set(ip, list); }
    return roomId || null;
  }
}
