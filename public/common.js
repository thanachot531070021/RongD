// ใช้ร่วมกันทุกหน้า
const $ = (s, el = document) => el.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// ---------- ไอคอนและโลโก้ (SVG ในบรรทัด ไม่ต้องโหลดไฟล์) ----------
const ICON_PATHS = {
  search: 'M10.5 4a6.5 6.5 0 1 0 0 13 6.5 6.5 0 0 0 0-13zM15.5 15.5L21 21',
  sun: 'M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8zM12 2v2.5M12 19.5V22M2 12h2.5M19.5 12H22M5 5l1.7 1.7M17.3 17.3L19 19M5 19l1.7-1.7M17.3 6.7L19 5',
  moon: 'M20 14.5A8.5 8.5 0 0 1 9.5 4a8.5 8.5 0 1 0 10.5 10.5z',
  check: 'M4 12.5l5.5 5.5L20 6.5', minus: 'M5 12h14', plus: 'M12 5v14M5 12h14', x: 'M5 5l14 14M19 5L5 19',
  restart: 'M5 4v6h6M5.5 10a8 8 0 1 1-1 5', vol: 'M4 9.5v5h4l5 4v-13l-5 4zM16.5 9a4.5 4.5 0 0 1 0 6M19 6.5a8 8 0 0 1 0 11',
  list: 'M8 6h13M8 12h13M8 18h13M3.5 6h.5M3.5 12h.5M3.5 18h.5', up: 'M12 20V5M5 11.5L12 4.5l7 7',
  mic: 'M12 3a3.5 3.5 0 0 0-3.5 3.5v5a3.5 3.5 0 0 0 7 0v-5A3.5 3.5 0 0 0 12 3zM5 11.5a7 7 0 0 0 14 0M12 18.5V22',
  warn: 'M12 3.5L22 20.5H2zM12 10v5M12 17.2v.8', trash: 'M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13',
  tv: 'M3 5h18v12H3zM8 21h8', full: 'M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5', info: 'M12 3.5L22 20.5H2zM12 10v5M12 17.2v.8',
  logout: 'M14 4h5v16h-5M4 12h10M10 8l4 4-4 4',
};
const ICON_FILLED = { play: 'M6 3l13 9-13 9z', pause: 'M6 4h4v16H6zM14 4h4v16h-4z', skip: 'M5 4l11 8-11 8zM17 4h3v16h-3z', grip: 'M3 8h18v3H3zM3 14h18v3H3z', caret: 'M3 6h18l-9 13z' };
ICON_PATHS.info = 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM12 11v6M12 7.5v.5';
function icon(n, cls = 'ico') {
  if (ICON_FILLED[n]) return `<svg class="${cls}" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="${ICON_FILLED[n]}"/></svg>`;
  return `<svg class="${cls}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.25" stroke-linecap="square" aria-hidden="true"><path d="${ICON_PATHS[n] || ''}"/></svg>`;
}
const LOGO_SVG = '<svg viewBox="0 0 100 100" aria-hidden="true"><rect width="100" height="100" rx="14" fill="#f5c518"/><g fill="#1d1a16" transform="translate(-1 0) scale(1.02)"><g transform="rotate(38 50 50)"><path d="M29 24a21 21 0 0 1 42 0v4H29zM29 33h42a21 21 0 0 1-10 13H39a21 21 0 0 1-10-13zM40 51h20v13H40zM41 69h18v13H41zM42 87h16v13H42z"/></g></g></svg>';
// ใส่โลโก้ใน .logo ทุกอัน และตั้ง favicon
document.addEventListener('DOMContentLoaded', () => {
  document.querySelectorAll('.logo:not([data-done])').forEach(l => { l.dataset.done = 1; l.insertAdjacentHTML('afterbegin', LOGO_SVG); });
  document.querySelectorAll('[data-icon]').forEach(el => el.insertAdjacentHTML('afterbegin', icon(el.dataset.icon)));
  if (!document.querySelector('link[rel=icon]')) {
    const l = document.createElement('link'); l.rel = 'icon'; l.type = 'image/svg+xml';
    l.href = 'data:image/svg+xml,' + encodeURIComponent(LOGO_SVG.replace('<svg ', '<svg xmlns="http://www.w3.org/2000/svg" '));
    document.head.appendChild(l);
  }
});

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
// toast('ข้อความ', 'ok', { sub: 'บรรทัดรอง', action: 'ยกเลิก', onAction: fn })
function toast(msg, type = 'info', o = {}) {
  let box = $('.toasts');
  if (!box) { box = document.createElement('div'); box.className = 'toasts'; box.setAttribute('aria-live', 'polite'); document.body.appendChild(box); }
  const t = document.createElement('div');
  t.className = 'toast ' + type;
  t.innerHTML = `<span class="ic">${icon(type === 'ok' ? 'check' : type === 'error' ? 'warn' : 'info')}</span><span class="msg"><span></span>${o.sub ? '<small></small>' : ''}</span>${o.action ? '<button class="btn soft small"></button>' : ''}`;
  t.querySelector('.msg span').textContent = msg;
  if (o.sub) t.querySelector('.msg small').textContent = o.sub;
  box.appendChild(t);
  while (box.children.length > 3) box.firstChild.remove();
  requestAnimationFrame(() => t.classList.add('show'));
  const close = () => { t.classList.remove('show'); setTimeout(() => t.remove(), 250); };
  t.onclick = close;
  if (o.action) { const b = t.querySelector('.btn'); b.textContent = o.action; b.onclick = (e) => { e.stopPropagation(); close(); o.onAction && o.onAction(); }; }
  setTimeout(close, o.ms || (o.action ? 5000 : type === 'error' ? 4500 : 2800));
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
    if (o.content) back.querySelector('.dlg-btns').before(o.content);
    if (inp) {
      const valid = (v) => (o.input.pattern ? o.input.pattern.test(v) : v.length > 0);
      const upd = () => {
        const ok = valid(inp.value.trim());
        if (ok && okBtn.classList.contains('wait')) { okBtn.classList.add('pop'); setTimeout(() => okBtn.classList.remove('pop'), 300); }
        okBtn.classList.toggle('wait', !ok);
        inp.classList.toggle('ok', ok && !!o.input.pattern);
        if (ok) { inp.classList.remove('bad'); const er = back.querySelector('.dlg-err'); if (er) er.textContent = ''; }
      };
      inp.addEventListener('input', upd); upd();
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
  const fire = (t, d, m) => (handlers[t] || []).forEach(fn => fn(d, m));
  function open() {
    const proto = location.protocol === 'https:' ? 'wss:' : 'ws:';
    ws = new WebSocket(`${proto}//${location.host}/ws?${new URLSearchParams(query)}`);
    ws.onopen = () => { retry = 0; fire('connect'); };
    // ส่ง ping ทุก 25 วิ กันการเชื่อมต่อหลุด (เซิร์ฟเวอร์ตอบเองโดยไม่ปลุกห้อง จึงไม่เสียค่าใช้จ่าย)
    clearInterval(ws._ping);
    ws._ping = setInterval(() => { if (ws.readyState === 1) ws.send('ping'); }, 25000);
    ws.onmessage = (e) => {
      let m; try { m = JSON.parse(e.data); } catch { return; }
      if (m.t === 'ack') { const cb = pending.get(m.rid); pending.delete(m.rid); cb && cb(m); return; }
      if (m.t === 'state' && m.d) m.d._rx = Date.now();
      fire(m.t, m.d, m);
    };
    ws.onclose = (e) => {
      clearInterval(ws._ping);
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

// แถวผลค้นหา: รูปปก ชื่อเพลง ความยาว · ช่อง และปุ่มด้านขวา
function songHtml(s, i, opts = {}) {
  return `<div class="song" data-id="${esc(s.id || s.videoId)}">
    <img src="${thumb(s.videoId)}" alt="" loading="lazy">
    <div class="meta">
      <div class="title">${esc(s.title)}</div>
      <div class="sub">${s.duration ? `<span class="mono">${esc(s.duration)}</span> · ` : ''}${esc(s.channel || '')}</div>
    </div>
    ${opts.actions ? `<div class="actions">${opts.actions}</div>` : ''}
  </div>`;
}
// แถวคิว: ลำดับ ชื่อคนร้อง ชื่อเพลง ปุ่ม และที่จับลาก
function qrowHtml(q, n, o = {}) {
  const me = q.byId === userId();
  return `<div class="qrow${me ? ' mine' : ''}" data-id="${esc(q.id)}"${o.drag ? ' data-qi="1"' : ''}>
    <div class="qn">${n}</div>
    ${o.thumb ? `<img class="qt" src="https://i.ytimg.com/vi/${encodeURIComponent(q.videoId)}/mqdefault.jpg" alt="" loading="lazy">` : ''}
    <div class="qm"><b>${esc(q.title)}</b><small>${esc(q.byName)}${me ? ' (คุณ)' : ''}</small>${o.note ? `<em>${esc(o.note)}</em>` : ''}</div>
    ${o.actions || ''}
    ${o.drag ? `<button class="iconbtn drag" aria-label="ลากเพื่อเลื่อนคิวของ ${esc(q.byName)}">${icon('grip')}</button>` : ''}
  </div>`;
}
// "4:20" → 260 วินาที
function durSec(d) { const p = String(d || '').split(':').map(Number); return p.some(isNaN) ? 0 : p.reduce((a, x) => a * 60 + x, 0); }
const fmtSec = (t) => { t = Math.max(0, Math.round(t)); return Math.floor(t / 60) + ':' + String(t % 60).padStart(2, '0'); };
// ตำแหน่งเพลงที่กำลังเล่น (วินาที) จากที่จอเล่นเพลงรายงานล่าสุด
function songPos(s) {
  const np = s && s.nowPlaying; if (!np) return 0;
  if (s.pos != null && s.posId === np.id) return s.pos + (s.paused ? 0 : (Date.now() - (s._rx || Date.now())) / 1000);
  return (Date.now() - (np.startedAt || Date.now())) / 1000;
}

// ---------- ผู้สนับสนุน (แสดงบนมือถือ/หน้าแรกเท่านั้น ไม่อยู่บนหรือรอบวิดีโอ) ----------
async function renderSponsor(el, placement) {
  if (!el) return;
  const j = await fetch('/api/sponsor?placement=' + placement).then(r => r.json()).catch(() => null);
  const sp = j && j.sponsor;
  if (!sp) { el.innerHTML = ''; return; }
  el.innerHTML = `<a class="sponsor" href="${esc(sp.href)}" target="_blank" rel="sponsored noopener">
    ${sp.image && /^https:\/\//.test(sp.image) ? `<img src="${esc(sp.image)}" alt="" loading="lazy">` : ''}
    <span class="sp-meta"><span class="sp-label">${esc(sp.label)}</span><b>${esc(sp.title)}</b>${sp.body ? `<small>${esc(sp.body)}</small>` : ''}</span>
    <span class="sp-go">ดู</span></a>`;
}

// ---------- เลี้ยงกาแฟ: QR พร้อมเพย์ เลือกยอดเอง ----------
async function tipDialog() {
  const el = document.createElement('div');
  el.innerHTML = `<div class="tip-amts">${[20, 39, 59, 99].map(a => `<button class="btn small ghost" data-a="${a}">฿${a}</button>`).join('')}<button class="btn small ghost" data-a="0">ใส่เอง</button></div>
    <div class="payqr"><img alt="QR พร้อมเพย์" id="tipQr"></div>
    <p class="muted" id="tipNote" style="text-align:center;font-size:.85rem;margin:0 0 8px"></p>`;
  const load = async (a) => {
    el.querySelectorAll('[data-a]').forEach(b => b.classList.toggle('on', +b.dataset.a === a));
    const j = await fetch('/api/tip?amount=' + a).then(r => r.json()).catch(() => null);
    if (!j || !j.qr) { el.querySelector('#tipNote').textContent = 'ยังไม่เปิดรับ'; return; }
    el.querySelector('#tipQr').src = j.qr;
    el.querySelector('#tipNote').textContent = (a ? `฿${a} · ` : 'ใส่ยอดเองในแอปธนาคาร · ') + (j.payee ? 'ชื่อบัญชี ' + j.payee : 'พร้อมเพย์');
  };
  el.onclick = (e) => { const b = e.target.closest('[data-a]'); if (b) load(+b.dataset.a); };
  load(39);
  await dialog({ title: 'เลี้ยงกาแฟทีมร้องดี', message: 'ร้องดีใช้ฟรี ถ้าชอบ ช่วยค่าเซิร์ฟเวอร์ได้ตามใจ ขอบคุณมากครับ', content: el, alert: true, confirmText: 'ปิด' });
}

// ---------- ลากเลื่อนคิว (เมาส์และนิ้ว) ----------
// จับที่ปุ่ม .drag ของแถว [data-qi] แล้วลาก เมื่อปล่อยจะเรียก onMove(id, ตำแหน่งใหม่นับจาก 0)
function enableQueueDrag(box, onMove) {
  let drag = null;
  const rows = () => [...box.querySelectorAll('[data-qi]')];
  box.addEventListener('pointerdown', (e) => {
    const h = e.target.closest('.drag'); if (!h || drag) return;
    const row = h.closest('[data-qi]'); if (!row) return;
    e.preventDefault();
    const list = rows();
    drag = { row, id: row.dataset.id, from: list.indexOf(row), to: list.indexOf(row), y0: e.clientY, pid: e.pointerId,
             mids: list.map(r => { const b = r.getBoundingClientRect(); return b.top + b.height / 2; }), h: list.length > 1 ? Math.abs(list[1].getBoundingClientRect().top - list[0].getBoundingClientRect().top) : row.getBoundingClientRect().height };
    drag.sc = box.closest('.scroll') || document.scrollingElement; drag.s0 = drag.sc.scrollTop;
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

// ---------- โหมดมืด/สว่าง (จอเล่นเพลงมืดเสมอ) ----------
function setupThemeButton(btn) {
  if (!btn) return;
  const paint = () => {
    const t = document.documentElement.dataset.theme === 'light' ? 'light' : 'dark';
    btn.innerHTML = icon(t === 'light' ? 'moon' : 'sun');
    btn.title = btn.ariaLabel = t === 'light' ? 'เปลี่ยนเป็นโหมดมืด' : 'เปลี่ยนเป็นโหมดสว่าง';
  };
  btn.onclick = () => {
    const t = document.documentElement.dataset.theme === 'light' ? 'dark' : 'light';
    document.documentElement.dataset.theme = t;
    try { localStorage.setItem('k_theme', t); } catch {}
    paint();
  };
  paint();
}

// ---------- สถานะพร้อม ----------
// ปุ่มส่งของฟอร์มเป็นสีหม่นจนกว่า test() จะผ่าน แล้วเด้งเป็นสีเหลือง
function readyForm(form, test, btn) {
  if (!form) return () => {};
  btn = btn || form.querySelector('button:not([type=button])');
  btn.classList.remove('ghost');
  const upd = () => {
    const ok = !!test();
    if (ok && btn.classList.contains('wait')) { btn.classList.add('pop'); setTimeout(() => btn.classList.remove('pop'), 300); }
    btn.classList.toggle('wait', !ok);
  };
  form.addEventListener('input', upd); form.addEventListener('change', upd);
  upd();
  return upd;
}
// ขอบช่องเป็นสีเขียวเมื่อค่าถูกต้อง
function markInput(inp, test) {
  if (!inp) return;
  const upd = () => inp.classList.toggle('ok', !!test(inp.value.trim()));
  inp.addEventListener('input', upd); upd();
}
// ปุ่มเปลี่ยนเป็นสีเขียวพร้อมข้อความชั่วคราว เช่น "คัดลอกแล้ว"
function flashDone(btn, text, ms = 1800) {
  if (!btn || btn._t) return;
  const old = btn.innerHTML; btn.textContent = text; btn.classList.add('done');
  btn._t = setTimeout(() => { btn.innerHTML = old; btn.classList.remove('done'); btn._t = null; }, ms);
}
const isPin = (v) => /^\d{6}$/.test(v);

// ---------- ผลลัพธ์ของการกระทำ ----------
// จุดสถานะการเชื่อมต่อ: เขียว = ต่ออยู่ / แดงกะพริบ = กำลังต่อใหม่
function bindConn(socket, el) {
  if (!el) return;
  const set = (ok) => { el.className = 'conn ' + (ok ? 'ok' : 'bad'); el.textContent = ok ? (el.dataset.ok || 'เชื่อมต่อแล้ว') : (el.dataset.bad || 'กำลังต่อใหม่'); };
  set(false);
  socket.on('connect', () => set(true));
  socket.on('disconnect', () => set(false));
}
// กะพริบแถวที่เพิ่งถูกเลื่อน (ครั้งเดียวต่อการเลื่อน)
let _seenMove = null;
function flashMoved(box, s) {
  const m = s && s.lastMove;
  if (_seenMove === null) { _seenMove = m ? m.at : 0; return; } // เพิ่งเปิดหน้า ไม่ต้องกะพริบของเก่า
  if (!m) return;
  if (m.at <= _seenMove) return;
  _seenMove = m.at;
  const row = box.querySelector(`[data-id="${CSS.escape(m.id)}"]`);
  if (row) { row.classList.remove('flash'); void row.offsetWidth; row.classList.add('flash'); }
}
