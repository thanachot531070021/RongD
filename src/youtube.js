// ค้นหาวิดีโอจาก YouTube
// - ถ้าตั้ง YT_API_KEY ไว้ ใช้ YouTube Data API v3 (search.list ~100 ครั้ง/วัน) โควตาหมดจะอ่านจากหน้าเว็บแทน
// - ถ้าไม่มีคีย์ อ่านผลค้นหาจากหน้าเว็บ youtube.com โดยตรง แบบเดียวกับเว็บฟรี (ไม่ต้องมีคีย์)
// - เก็บผลค้นหาไว้ใน D1 ไม่เกิน 30 วัน ลดการเรียกซ้ำ

const CACHE_TTL_MS = 7 * 24 * 60 * 60 * 1000; // 7 วัน (นโยบายให้ไม่เกิน 30 วัน)
const KARAOKE_RE = /karaoke|คาราโอเกะ|คาราโอเก|คาราโอเกต|instrumental|off\s*vocal|minus\s*one|backing\s*track|sing\s*along/i;
const isKaraoke = (v) => KARAOKE_RE.test(v.title);
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36';

export class SearchError extends Error {
  constructor(message, code) { super(message); this.code = code; }
}

function parseVideoId(text) {
  if (!text) return null;
  const m = String(text).trim().match(/(?:youtube\.com\/(?:watch\?(?:.*&)?v=|embed\/|shorts\/|live\/)|youtu\.be\/)([\w-]{11})/);
  return m ? m[1] : null;
}

function decodeEntities(s) {
  return String(s || '').replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#39;/g, "'")
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>');
}

// ISO 8601 (PT4M12S) -> 4:12
function fmtDuration(iso) {
  const m = /PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?/.exec(iso || '');
  if (!m) return '';
  const h = +m[1] || 0, mi = +m[2] || 0, s = +m[3] || 0;
  const pad = (n) => String(n).padStart(2, '0');
  return h ? `${h}:${pad(mi)}:${pad(s)}` : `${mi}:${pad(s)}`;
}

async function ytApi(path, params, apiKey) {
  if (!apiKey) throw new SearchError('ยังไม่ได้ตั้งค่า YouTube API key (YT_API_KEY) วางลิงก์ YouTube แทนได้', 'nokey');
  const url = `https://www.googleapis.com/youtube/v3/${path}?` + new URLSearchParams({ ...params, key: apiKey });
  const r = await fetch(url);
  if (r.ok) return r.json();
  const body = await r.json().catch(() => ({}));
  const reason = body?.error?.errors?.[0]?.reason || '';
  if (r.status === 403 && /quota|rateLimit/i.test(reason)) {
    throw new SearchError('โควตาค้นหาเพลงของวันนี้หมดแล้ว ระหว่างนี้วางลิงก์ YouTube ในช่องค้นหาแทนได้', 'quota');
  }
  throw new SearchError('ค้นหาจาก YouTube ไม่สำเร็จ ลองใหม่อีกครั้ง', 'api');
}

// ดึงรายละเอียดวิดีโอ (ชื่อ ช่อง ความยาว เล่นนอก YouTube ได้ไหม) 1 หน่วยต่อ 50 คลิป
async function videoDetails(ids, apiKey) {
  if (!ids.length) return [];
  const j = await ytApi('videos', { part: 'snippet,contentDetails,status', id: ids.join(','), maxResults: '50' }, apiKey);
  return (j.items || []).filter(v => v.status?.embeddable !== false).map(v => ({
    videoId: v.id,
    title: decodeEntities(v.snippet?.title),
    channel: decodeEntities(v.snippet?.channelTitle),
    duration: fmtDuration(v.contentDetails?.duration),
    thumb: `https://i.ytimg.com/vi/${v.id}/mqdefault.jpg`,
  }));
}

async function searchApi(q, apiKey) {
  const j = await ytApi('search', {
    part: 'snippet', type: 'video', videoEmbeddable: 'true', maxResults: '25',
    regionCode: 'TH', relevanceLanguage: 'th', q,
  }, apiKey);
  const ids = (j.items || []).map(it => it.id?.videoId).filter(Boolean);
  const details = await videoDetails(ids, apiKey).catch(() => null);
  if (details) return details;
  return (j.items || []).map(it => ({
    videoId: it.id.videoId, title: decodeEntities(it.snippet.title),
    channel: decodeEntities(it.snippet.channelTitle), duration: '',
    thumb: `https://i.ytimg.com/vi/${it.id.videoId}/mqdefault.jpg`,
  }));
}

// ไม่มีคีย์: อ่านผลค้นหาจากหน้าเว็บ youtube.com
async function searchScrape(q) {
  const url = 'https://www.youtube.com/results?sp=EgIQAQ%253D%253D&search_query=' + encodeURIComponent(q);
  const r = await fetch(url, { headers: { 'user-agent': UA, 'accept-language': 'th-TH,th;q=0.9,en;q=0.8' } });
  if (!r.ok) throw new SearchError('ค้นหาจาก YouTube ไม่สำเร็จ ลองใหม่อีกครั้ง', 'scrape');
  const html = await r.text();
  const m = html.match(/var ytInitialData\s*=\s*(\{.+?\});\s*<\/script>/s) ||
            html.match(/ytInitialData"\]\s*=\s*(\{.+?\});\s*<\/script>/s);
  if (!m) throw new SearchError('อ่านผลค้นหาจาก YouTube ไม่ได้ ลองใหม่อีกครั้ง', 'scrape');
  const out = [];
  (function walk(o) {
    if (!o || typeof o !== 'object' || out.length >= 25) return;
    if (o.videoRenderer && o.videoRenderer.videoId) {
      const v = o.videoRenderer;
      out.push({
        videoId: v.videoId,
        title: (v.title && (v.title.runs || []).map(x => x.text).join('')) || '',
        channel: (v.ownerText && v.ownerText.runs && v.ownerText.runs[0].text) || '',
        duration: (v.lengthText && v.lengthText.simpleText) || '',
        thumb: `https://i.ytimg.com/vi/${v.videoId}/mqdefault.jpg`,
      });
      return;
    }
    for (const k in o) walk(o[k]);
  })(JSON.parse(m[1]));
  return out;
}

// ไม่มีคีย์: ชื่อคลิปจากลิงก์ผ่าน oEmbed
async function videoFromLink(id) {
  let title = 'YouTube ' + id, channel = '';
  try {
    const r = await fetch('https://www.youtube.com/oembed?format=json&url=' +
      encodeURIComponent('https://www.youtube.com/watch?v=' + id), { headers: { 'user-agent': UA } });
    if (r.ok) { const j = await r.json(); title = j.title || title; channel = j.author_name || ''; }
  } catch (_) {}
  return { videoId: id, title, channel, duration: '', thumb: `https://i.ytimg.com/vi/${id}/mqdefault.jpg` };
}

// แคชผลค้นหา: ในหน่วยความจำ (เร็ว) + D1 (ใช้ร่วมกันทุกเครื่อง ประหยัดโควตา)
const mem = new Map();
async function cacheGet(db, key) {
  const hit = mem.get(key);
  if (hit && Date.now() - hit.at < CACHE_TTL_MS) return hit.items;
  if (!db) return null;
  const row = await db.prepare('SELECT items, created_at FROM search_cache WHERE q = ?').bind(key).first().catch(() => null);
  if (!row || Date.now() - row.created_at > CACHE_TTL_MS) return null;
  const items = JSON.parse(row.items);
  mem.set(key, { at: row.created_at, items });
  await db.prepare('UPDATE search_cache SET hits = hits + 1 WHERE q = ?').bind(key).run().catch(() => {});
  return items;
}
async function cachePut(db, key, items) {
  mem.set(key, { at: Date.now(), items });
  if (mem.size > 500) mem.delete(mem.keys().next().value);
  if (!db) return;
  await db.prepare('INSERT OR REPLACE INTO search_cache (q, items, created_at, hits) VALUES (?, ?, ?, 0)')
    .bind(key, JSON.stringify(items), Date.now()).run().catch(() => {});
}

// ค้นหา: karaokeOnly = เติมคำว่าคาราโอเกะและกรองเฉพาะคลิปคาราโอเกะ
async function searchSongs(q, { karaokeOnly = true, apiKey, db, onApiCall } = {}) {
  const id = parseVideoId(q);
  if (id) {
    if (!apiKey) return [await videoFromLink(id)];
    const items = await videoDetails([id], apiKey).catch(async (e) => {
      if (e.code === 'quota' || e.code === 'api') return [await videoFromLink(id)];
      throw e;
    });
    if (!items.length) throw new SearchError('คลิปนี้เจ้าของไม่ให้เปิดนอก YouTube ลองคลิปอื่น', 'embed');
    return items;
  }
  const norm = q.trim().toLowerCase().replace(/\s+/g, ' ');
  const query = karaokeOnly && !KARAOKE_RE.test(norm) ? norm + ' คาราโอเกะ karaoke' : norm;
  const key = (karaokeOnly ? 'k:' : 'a:') + query;
  let items = await cacheGet(db, key);
  if (!items) {
    if (apiKey) {
      if (onApiCall) onApiCall();
      items = await searchApi(query, apiKey).catch((e) => {
        if (e.code === 'quota' || e.code === 'api') return searchScrape(query);
        throw e;
      });
    } else {
      items = await searchScrape(query);
    }
    if (karaokeOnly) items = items.filter(isKaraoke);
    await cachePut(db, key, items);
  }
  return items;
}

// ลบแคชที่เก่ากว่ากำหนด (เรียกจาก cron)
async function purgeCache(db) {
  if (db) await db.prepare('DELETE FROM search_cache WHERE created_at < ?').bind(Date.now() - CACHE_TTL_MS).run();
}

export { searchSongs, purgeCache, parseVideoId, isKaraoke, fmtDuration };
