// หน้าแอดมิน: ภาพรวมห้องทั้งหมด (ใช้ทั้งเว็บหลักและหลังบ้าน)
// ต้องมี api(path, opt) ที่แนบ ADMIN_TOKEN และ $ / esc / toast / dialog / icon จาก common.js
const hm = (t) => t ? new Date(t).toLocaleTimeString('th-TH', { hour: '2-digit', minute: '2-digit' }) : '-';
function shortTime(t, now) {
  if (!t) return '-';
  const d = new Date(t), n = new Date(now);
  if (d.toDateString() === n.toDateString()) return hm(t);
  return d.toLocaleDateString('th-TH', { day: 'numeric', month: 'short' });
}
function ago(t, now) {
  const s = Math.max(0, Math.round((now - t) / 1000));
  if (s < 90) return 'เมื่อครู่';
  if (s < 3600) return Math.round(s / 60) + ' นาทีที่แล้ว';
  if (s < 86400) return Math.round(s / 3600) + ' ชม.ที่แล้ว';
  if (s < 172800) return 'เมื่อวาน';
  return new Date(t).toLocaleDateString('th-TH', { day: 'numeric', month: 'short' });
}
function roomStatus(r) {
  if (r.nowPlaying && (r.people || r.tvOnline)) return ['live', 'กำลังร้อง', 'mic'];
  if (r.people || r.tvOnline) return ['ok', 'เปิดอยู่ ยังไม่มีเพลง', 'tv'];
  return ['idle', 'ไม่มีคนอยู่', 'minus'];
}

let _rooms = null, _roomQ = '', _roomF = 'all';
async function loadRooms(box, api, onAuthFail) {
  const r = await api('/api/admin/rooms');
  if (r.status === 401) return onAuthFail && onAuthFail();
  const j = await r.json().catch(() => ({}));
  if (!r.ok) { box.innerHTML = `<div class="empty"><p>${esc(j.error || 'โหลดไม่สำเร็จ')}</p></div>`; return; }
  _rooms = j;
  // วาดใหม่เฉพาะส่วนตาราง ถ้ากำลังพิมพ์ค้นหาอยู่จะได้ไม่เสียโฟกัส
  if (!box.querySelector('#roomFilter')) {
    box.innerHTML = `<div class="astats" id="roomStats"></div>
      <div class="afilter" id="roomFilter">
        <div class="searchbox"><span>${icon('search')}</span><input type="search" id="roomQ" placeholder="ชื่อห้องหรือ PIN" aria-label="ค้นหาห้อง"></div>
        <span id="roomChips" class="row" style="flex-wrap:wrap"></span>
      </div>
      <div id="roomTable"></div>`;
    $('#roomQ', box).value = _roomQ;
    $('#roomQ', box).oninput = (e) => { _roomQ = e.target.value.trim(); drawRooms(box); };
    $('#roomChips', box).onclick = (e) => { const b = e.target.closest('[data-f]'); if (!b) return; _roomF = b.dataset.f; drawRooms(box); };
  }
  drawRooms(box);
}
function drawRooms(box) {
  const j = _rooms, t = j.totals;
  const stat = (n, label) => `<div class="astat"><b>${n}</b><span>${label}</span></div>`;
  $('#roomStats', box).innerHTML = stat(t.people, 'คนออนไลน์') + stat(t.live, 'ห้องที่มีคนอยู่') + stat(t.rooms, 'ห้องทั้งหมด') + stat(t.sung, 'เพลงที่ร้องแล้ว');
  const count = { all: j.rooms.length, live: 0, ok: 0, idle: 0 };
  j.rooms.forEach(r => count[roomStatus(r)[0]]++);
  $('#roomChips', box).innerHTML = [['all', 'ทั้งหมด'], ['live', 'กำลังร้อง'], ['ok', 'เปิดอยู่'], ['idle', 'ไม่มีคน']]
    .map(([k, l]) => `<button class="btn ghost small${_roomF === k ? ' sel' : ''}" data-f="${k}">${l} ${count[k]}</button>`).join('');
  const q = _roomQ.toLowerCase();
  const rows = j.rooms.filter(r => (_roomF === 'all' || roomStatus(r)[0] === _roomF) && (!q || r.name.toLowerCase().includes(q) || r.pin.includes(q)));
  if (!rows.length) { $('#roomTable', box).innerHTML = `<div class="empty"><p>${j.rooms.length ? 'ไม่มีห้องที่ตรงกับตัวกรอง' : 'ยังไม่มีห้อง'}</p></div>`; return; }
  $('#roomTable', box).innerHTML = `<table class="atable"><thead><tr><th>สถานะ</th><th>ห้อง</th><th>กำลังเล่น</th><th>คน / จอ</th><th>คิว</th><th>ร้องแล้ว</th><th>เปิดเมื่อ</th><th>ใช้ล่าสุด</th><th></th></tr></thead><tbody>` +
    rows.map(rm => {
      const [cls, label, ic] = roomStatus(rm);
      const who = rm.members.length > 6 ? rm.members.slice(0, 6).map(esc).join(', ') + ` และอีก ${rm.members.length - 6} คน` : rm.members.map(esc).join(', ');
      return `<tr class="${cls === 'idle' ? 'off' : ''}">
        <td><span class="astatus ${cls}">${icon(ic)}${label}</span></td>
        <td><div class="rname">${esc(rm.name)}</div><div><span class="rpin">${esc(rm.pin)}</span>${rm.plan ? (rm.plan.tier === 'pass' ? '<span class="pill pass">Party Pass</span>' : '<span class="pill">ฟรี</span>') : ''}</div>${who ? `<div class="who">${who}</div>` : ''}</td>
        <td>${rm.nowPlaying ? `<b>${esc(rm.nowPlaying.title)}</b><div class="muted">${esc(rm.nowPlaying.byName)} ร้อง${rm.screenBig ? ' · จอใหญ่' : ''}</div>` : '<span class="muted">—</span>'}</td>
        <td class="num">${rm.people} / ${rm.tvOnline ? 1 : 0}</td>
        <td class="num">${rm.queue}</td>
        <td class="num">${rm.sung}</td>
        <td>${shortTime(rm.createdAt, j.now)}</td>
        <td>${ago(rm.lastActive, j.now)}</td>
        <td style="text-align:right"><button class="btn small ${cls === 'idle' ? 'ghost' : 'danger'}" data-close="${esc(rm.id)}" data-name="${esc(rm.name)}" data-people="${rm.people}" data-queue="${rm.queue}">ปิดห้อง</button></td>
      </tr>`;
    }).join('') + '</tbody></table>';
}

// ปุ่มปิดห้อง (ต้องผูกครั้งเดียว)
function bindRoomClose(box, api, reload) {
  box.addEventListener('click', async (e) => {
    const b = e.target.closest('[data-close]'); if (!b) return;
    const ok = await dialog({ title: `ปิดห้อง “${b.dataset.name}”?`, message: `คน ${b.dataset.people} คนจะหลุดออก คิว ${b.dataset.queue} เพลงหายหมด และ PIN จะว่างให้ห้องอื่นใช้`, confirmText: 'ปิดห้อง', cancelText: 'ไม่ปิด', danger: true });
    if (!ok) return;
    const r = await api(`/api/admin/rooms/${b.dataset.close}/close`, { method: 'POST', body: '{}' });
    r.ok ? toast('ปิดห้องแล้ว', 'ok') : toast('ปิดห้องไม่สำเร็จ', 'error');
    reload();
  });
}
