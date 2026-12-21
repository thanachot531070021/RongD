import { DurableObject } from 'cloudflare:workers';

// จำว่า PIN ไหนเป็นของห้องไหน (มีตัวเดียวทั้งระบบ) และจำกัดการเดา PIN
export class Registry extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.fails = new Map(); // ip -> [timestamps]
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

  async lookup(pin, ip) {
    const now = Date.now();
    const list = (this.fails.get(ip) || []).filter(t => now - t < 60000);
    if (list.length >= 20) return 'LIMIT';
    const roomId = await this.ctx.storage.get('pin:' + pin);
    if (!roomId) { list.push(now); this.fails.set(ip, list); }
    return roomId || null;
  }
}
