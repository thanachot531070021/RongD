// ใช้ร่วมกันทุกหน้า
const $ = (s, el = document) => el.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

function userId() {
  let id = localStorage.getItem('k_uid');
  if (!id) { id = 'u' + Math.random().toString(36).slice(2) + Date.now().toString(36); localStorage.setItem('k_uid', id); }
  return id;
}
const myName = () => localStorage.getItem('k_name') || '';
const setMyName = (n) => localStorage.setItem('k_name', n);

// ห้องที่เราเป็นหัวหน้าห้อง เก็บในเครื่อง
function hostRooms() { try { return JSON.parse(localStorage.getItem('k_host') || '{}'); } catch { return {}; } }
function saveHostRoom(r) { const all = hostRooms(); all[r.id] = { ...all[r.id], ...r }; localStorage.setItem('k_host', JSON.stringify(all)); }
function forgetHostRoom(id) { const all = hostRooms(); delete all[id]; localStorage.setItem('k_host', JSON.stringify(all)); }

function toast(msg) {
  let t = $('.toast');
  if (!t) { t = document.createElement('div'); t.className = 'toast'; document.body.appendChild(t); }
  t.textContent = msg; t.classList.add('show');
  clearTimeout(t._h); t._h = setTimeout(() => t.classList.remove('show'), 2600);
}

// ถ้าเปิดจากเครื่องตัวเอง (localhost) ให้ QR ชี้ไปที่ IP ในวง Wi-Fi แทน มือถือจะได้เข้าได้
let baseUrl = location.origin;
const baseReady = (['localhost', '127.0.0.1'].includes(location.hostname)
  ? fetch('/api/info').then(r => r.json()).then(j => { if (j.lan && j.lan[0]) baseUrl = j.lan[0]; }).catch(() => {})
  : Promise.resolve());
const joinUrl = (pin) => `${baseUrl}/room.html?pin=${encodeURIComponent(pin)}`;

// เชื่อมต่อห้องผ่าน WebSocket ต่อใหม่ให้อัตโนมัติถ้าหลุด
// ใช้แบบเดียวกับ socket.io: conn.on('state', fn), conn.emit('add', data, callback)
function connectRoom(query) {
  const handlers = {};
  const pending = new Map();
  let ws, rid = 0, retry = 0, closed = false;
  const fire = (t, d) => (handlers[t] || []).forEach(fn => fn(d));
  function open() {
    const proto = location.protocol === 'https:' ? 'wss:' : 'ws:';
    ws = new WebSocket(`${proto}//${location.host}/ws?${new URLSearchParams(query)}`);
    ws.onopen = () => { retry = 0; fire('connect'); };
    ws.onmessage = (e) => {
      let m; try { m = JSON.parse(e.data); } catch { return; }
      if (m.t === 'ack') { const cb = pending.get(m.rid); pending.delete(m.rid); cb && cb(m); return; }
      fire(m.t, m.d);
    };
    ws.onclose = (e) => {
      fire('disconnect');
      if (closed) return;
      if (e.code === 1000 && e.reason === 'room deleted') return;
      setTimeout(open, Math.min(10000, 500 * 2 ** retry++));
    };
  }
  open();
  return {
    on(t, fn) { (handlers[t] = handlers[t] || []).push(fn); },
    emit(t, d, cb) {
      if (typeof d === 'function') { cb = d; d = undefined; }
      const m = { t, d };
      if (cb) { m.rid = ++rid; pending.set(m.rid, cb); }
      if (ws.readyState === 1) ws.send(JSON.stringify(m));
      else if (cb) { pending.delete(m.rid); cb({ ok: false, error: 'ยังเชื่อมต่อไม่ได้ ลองอีกครั้ง' }); }
    },
    get connected() { return ws && ws.readyState === 1; },
    close() { closed = true; ws.close(); },
  };
}
const thumb = (id) => `https://i.ytimg.com/vi/${encodeURIComponent(id)}/mqdefault.jpg`;

function songHtml(s, i, opts = {}) {
  const me = s.byId === userId();
  return `<div class="song" data-id="${esc(s.id)}">
    ${i != null ? `<div class="num ${opts.live ? 'live' : ''}">${i}</div>` : ''}
    <img src="${thumb(s.videoId)}" alt="" loading="lazy">
    <div class="meta">
      <div class="title">${esc(s.title)}</div>
      <div class="sub">${s.byName ? `<span class="badge ${me ? 'me' : ''}">${esc(me ? 'ฉัน' : s.byName)}</span> ` : ''}${esc(s.channel || '')}${s.duration ? ' · ' + esc(s.duration) : ''}</div>
    </div>
    ${opts.actions ? `<div class="actions">${opts.actions}</div>` : ''}
  </div>`;
}
