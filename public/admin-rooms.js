// หน้าแอดมิน: ภาพรวมห้องทั้งหมด (ใช้ทั้งเว็บหลักและหลังบ้าน)
// ต้องมี api(path, opt) ที่แนบ ADMIN_TOKEN และ $ / esc / toast / confirmBox จาก common.js
const roomTime = (t) => t ? new Date(t).toLocaleString('th-TH', { dateStyle: 'short', timeStyle: 'short' }) : '-';
function ago(t, now) {
  const s = Math.max(0, Math.round((now - t) / 1000));
  if (s < 60) return 'เมื่อกี้';
  if (s < 3600) return Math.round(s / 60) + ' นาทีที่แล้ว';
  if (s < 86400) return Math.round(s / 3600) + ' ชม.ที่แล้ว';
  return Math.round(s / 86400) + ' วันที่แล้ว';
}
function roomStatus(r) {
  if (r.nowPlaying && (r.people || r.tvOnline)) return ['live', 'กำลังร้อง'];
  if (r.people || r.tvOnline) return ['ok', 'เปิดอยู่ ยังไม่มีเพลง'];
  return ['idle', 'ไม่มีคนอยู่'];
}

async function loadRooms(box, api, onAuthFail) {
  const r = await api('/api/admin/rooms');
  if (r.status === 401) return onAuthFail && onAuthFail();
  const j = await r.json().catch(() => ({}));
  if (!r.ok) { box.innerHTML = `<div class="empty">${esc(j.error || 'โหลดไม่สำเร็จ')}</div>`; return; }
  const t = j.totals;
  const stat = (n, label) => `<div class="astat"><b>${n}</b><span>${label}</span></div>`;
  box.innerHTML = `<div class="astats">${stat(t.rooms, 'ห้องทั้งหมด')}${stat(t.live, 'ห้องที่มีคนอยู่')}${stat(t.people, 'คนออนไลน์ตอนนี้')}${stat(t.sung, 'เพลงที่ร้องไปแล้ว')}</div>
    <div class="muted" style="font-size:.8rem;margin:4px 0 10px">อัปเดตอัตโนมัติทุก 10 วินาที · ล่าสุด ${new Date(j.now).toLocaleTimeString('th-TH')}</div>` +
    (j.rooms.length ? `<div class="arooms">` + j.rooms.map(rm => {
      const [cls, label] = roomStatus(rm);
      return `<div class="aroom">
        <div class="row" style="justify-content:space-between;align-items:flex-start">
          <div style="min-width:0"><div class="aname">${esc(rm.name)}</div>
            <div class="muted" style="font-size:.8rem">PIN <span style="font-family:var(--mono);color:var(--text)">${esc(rm.pin)}</span>${rm.plan ? ` · ${rm.plan.tier === 'pass' ? 'Party Pass' : 'ฟรี'}` : ''}</div></div>
          <span class="astatus ${cls}">${label}</span>
        </div>
        <div class="agrid">
          <div><span>คนในห้อง</span><b>${rm.people}${rm.tvOnline ? ' + จอ' : ''}</b></div>
          <div><span>คิว</span><b>${rm.queue}</b></div>
          <div><span>ร้องไปแล้ว</span><b>${rm.sung}</b></div>
          <div><span>จอใหญ่</span><b>${rm.tvOnline ? (rm.screenBig ? 'เต็มจอ' : 'ปกติ') : 'ปิด'}</b></div>
        </div>
        ${rm.nowPlaying ? `<div class="anp"><span class="live-dot"></span>${esc(rm.nowPlaying.byName)} · ${esc(rm.nowPlaying.title)}</div>` : ''}
        ${rm.members.length ? `<div class="muted" style="font-size:.8rem;margin-top:6px">${rm.members.map(esc).join(', ')}</div>` : ''}
        <div class="row" style="justify-content:space-between;margin-top:10px">
          <div class="muted" style="font-size:.75rem">เปิดเมื่อ ${roomTime(rm.createdAt)} · ใช้ล่าสุด ${ago(rm.lastActive, j.now)}</div>
          <button class="btn small ghost danger" data-close="${esc(rm.id)}" data-name="${esc(rm.name)}">ปิดห้อง</button>
        </div>
      </div>`;
    }).join('') + '</div>' : '<div class="empty">ยังไม่มีห้อง</div>');
}

// ปุ่มปิดห้อง (ต้องผูกครั้งเดียว)
function bindRoomClose(box, api, reload) {
  box.addEventListener('click', async (e) => {
    const b = e.target.closest('[data-close]'); if (!b) return;
    if (!await confirmBox(`ปิดห้อง "${b.dataset.name}"?`, 'ทุกคนในห้องจะถูกพาออก คิวเพลงหายหมด และ PIN จะว่างให้ห้องอื่นใช้', 'ปิดห้อง', true)) return;
    const r = await api(`/api/admin/rooms/${b.dataset.close}/close`, { method: 'POST', body: '{}' });
    r.ok ? toast('ปิดห้องแล้ว', 'ok') : toast('ปิดห้องไม่สำเร็จ', 'error');
    reload();
  });
}
