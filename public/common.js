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

// ---------- แจ้งเตือนมุมจอ ----------
// toast('ข้อความ') / toast('จองแล้ว', 'ok') / toast('ผิดพลาด', 'error')
const TOAST_ICON = { ok: '✓', error: '!', info: 'i' };
function toast(msg, type = 'info') {
  let box = $('.toasts');
  if (!box) { box = document.createElement('div'); box.className = 'toasts'; box.setAttribute('aria-live', 'polite'); document.body.appendChild(box); }
  const t = document.createElement('div');
  t.className = 'toast ' + type;
  t.innerHTML = `<span class="ic">${TOAST_ICON[type] || 'i'}</span><span class="msg"></span>`;
  t.querySelector('.msg').textContent = msg;
  box.appendChild(t);
  while (box.children.length > 3) box.firstChild.remove();
  requestAnimationFrame(() => t.classList.add('show'));
  const close = () => { t.classList.remove('show'); setTimeout(() => t.remove(), 250); };
  t.onclick = close;
  setTimeout(close, type === 'error' ? 4500 : 2800);
}

// ---------- กล่องโต้ตอบ (แทน alert / confirm / prompt ของเบราว์เซอร์) ----------
// const ok = await dialog({ title, message, confirmText, danger: true })
// const pin = await dialog({ title, input: { placeholder, pattern: /^\d{6}$/, error: '...' } })
function dialog(o = {}) {
  return new Promise((resolve) => {
    const back = document.createElement('div');
    back.className = 'dlg-back';
    back.innerHTML = `<div class="dlg" role="dialog" aria-modal="true">
      <h3 class="dlg-title"></h3><p class="dlg-msg muted"></p>
      ${o.input ? `<input type="text" class="dlg-input ${o.input.mono ? 'key' : ''}" autocomplete="off"><div class="dlg-err"></div>` : ''}
      ${o.copy ? `<div class="dlg-copy"><input type="text" readonly class="dlg-copytext"></div>` : ''}
      <div class="dlg-btns">${o.alert ? '' : '<button class="btn ghost" data-v="0"></button>'}<button class="btn ${o.danger ? 'red' : ''}" data-v="1"></button></div>
    </div>`;
    back.querySelector('.dlg-title').textContent = o.title || '';
    const msg = back.querySelector('.dlg-msg');
    if (o.message) msg.textContent = o.message; else msg.remove();
    const okBtn = back.querySelector('[data-v="1"]');
    okBtn.textContent = o.confirmText || 'ตกลง';
    const cancelBtn = back.querySelector('[data-v="0"]');
    if (cancelBtn) cancelBtn.textContent = o.cancelText || 'ยกเลิก';
    const inp = back.querySelector('.dlg-input');
    if (inp) {
      inp.placeholder = o.input.placeholder || '';
      inp.value = o.input.value || '';
      if (o.input.maxLength) inp.maxLength = o.input.maxLength;
      if (o.input.numeric) { inp.inputMode = 'numeric'; inp.oninput = () => { inp.value = inp.value.replace(/\D/g, ''); }; }
    }
    const cp = back.querySelector('.dlg-copytext');
    if (cp) cp.value = o.copy;
    document.body.appendChild(back);
    requestAnimationFrame(() => back.classList.add('show'));
    const prevFocus = document.activeElement;
    (inp || cp || okBtn).focus(); if (cp) cp.select();

    function done(v) {
      back.classList.remove('show');
      document.removeEventListener('keydown', onKey, true);
      setTimeout(() => { back.remove(); prevFocus && prevFocus.focus && prevFocus.focus(); }, 200);
      resolve(v);
    }
    function submit() {
      if (!inp) return done(true);
      const v = inp.value.trim();
      if (o.input.pattern && !o.input.pattern.test(v)) {
        back.querySelector('.dlg-err').textContent = o.input.error || 'รูปแบบไม่ถูกต้อง';
        inp.classList.add('bad'); inp.focus(); return;
      }
      done(v);
    }
    function onKey(e) {
      if (e.key === 'Escape') { e.preventDefault(); done(o.alert ? true : null); }
      if (e.key === 'Enter') { e.preventDefault(); submit(); }
    }
    document.addEventListener('keydown', onKey, true);
    okBtn.onclick = submit;
    if (cancelBtn) cancelBtn.onclick = () => done(null);
    back.onclick = (e) => { if (e.target === back && !o.alert) done(null); };
  });
}
const confirmBox = (title, message, confirmText, danger) => dialog({ title, message, confirmText, danger });
const alertBox = (title, message, confirmText) => dialog({ title, message, confirmText, alert: true });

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
  return `<div class="song" data-id="${esc(s.id)}"${opts.drag ? ' data-qi="1"' : ''}>
    ${opts.drag ? '<div class="drag" title="ลากเพื่อเลื่อนคิว" aria-label="ลากเพื่อเลื่อนคิว"><span></span><span></span><span></span></div>' : ''}
    ${i != null ? `<div class="num ${opts.live ? 'live' : ''}">${i}</div>` : ''}
    <img src="${thumb(s.videoId)}" alt="" loading="lazy">
    <div class="meta">
      <div class="title">${esc(s.title)}</div>
      <div class="sub">${s.byName ? `<span class="badge ${me ? 'me' : ''}">${esc(me ? 'ฉัน' : s.byName)}</span> ` : ''}${esc(s.channel || '')}${s.duration ? ' · ' + esc(s.duration) : ''}</div>
    </div>
    ${opts.actions ? `<div class="actions">${opts.actions}</div>` : ''}
  </div>`;
}

// ---------- ลากเลื่อนคิว (เมาส์และนิ้ว) ----------
// จับที่ปุ่ม .drag ของแถว [data-qi] แล้วลาก เมื่อปล่อยจะเรียก onMove(id, ตำแหน่งใหม่นับจาก 0)
function enableQueueDrag(box, onMove) {
  let drag = null;
  const rows = () => [...box.querySelectorAll('.song[data-qi]')];
  box.addEventListener('pointerdown', (e) => {
    const h = e.target.closest('.drag'); if (!h || drag) return;
    const row = h.closest('.song[data-qi]'); if (!row) return;
    e.preventDefault();
    const list = rows();
    drag = { row, id: row.dataset.id, from: list.indexOf(row), to: list.indexOf(row), y0: e.clientY, pid: e.pointerId,
             mids: list.map(r => { const b = r.getBoundingClientRect(); return b.top + b.height / 2; }), h: list.length > 1 ? Math.abs(list[1].getBoundingClientRect().top - list[0].getBoundingClientRect().top) : row.getBoundingClientRect().height };
    drag.sc = box.closest('.body') || document.scrollingElement; drag.s0 = drag.sc.scrollTop;
    h.setPointerCapture(e.pointerId);
    row.classList.add('dragging'); box.classList.add('sorting');
  });
  box.addEventListener('pointermove', (e) => {
    if (!drag || e.pointerId !== drag.pid) return;
    const dy = e.clientY - drag.y0 + (drag.sc.scrollTop - drag.s0); // รวมระยะที่หน้าเลื่อนระหว่างลาก
    drag.row.style.transform = `translateY(${dy}px)`;
    const y = drag.mids[drag.from] + dy;
    let to = drag.mids.filter(m => m < y).length;
    if (to > drag.from) to -= 1; // ไม่นับแถวตัวเอง
    to = Math.max(0, Math.min(drag.mids.length - 1, to));
    if (to !== drag.to) {
      drag.to = to;
      rows().forEach((r, i) => {
        if (r === drag.row) return;
        let shift = 0;
        if (drag.from < to && i > drag.from && i <= to) shift = -drag.h;
        if (drag.from > to && i >= to && i < drag.from) shift = drag.h;
        r.style.transform = shift ? `translateY(${shift}px)` : '';
      });
    }
    // เลื่อนหน้าจออัตโนมัติเมื่อลากไปใกล้ขอบ
    const edge = 60, vh = window.innerHeight;
    if (e.clientY < edge) drag.sc.scrollBy(0, -12); else if (e.clientY > vh - edge) drag.sc.scrollBy(0, 12);
  });
  const end = (e) => {
    if (!drag || e.pointerId !== drag.pid) return;
    const { id, from, to } = drag; drag = null;
    rows().forEach(r => { r.style.transform = ''; r.classList.remove('dragging'); });
    box.classList.remove('sorting');
    if (to !== from) onMove(id, to);
    box.dispatchEvent(new Event('dragdone')); // ให้หน้าวาดคิวล่าสุดที่อาจมาระหว่างลาก
  };
  box.addEventListener('pointerup', end);
  box.addEventListener('pointercancel', end);
}
