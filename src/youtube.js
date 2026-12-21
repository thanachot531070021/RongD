// ค้นหาวิดีโอจาก YouTube
// - ถ้าตั้งค่า YT_API_KEY ไว้ จะใช้ YouTube Data API v3 (เสถียรที่สุด)
// - ถ้าไม่มี จะอ่านผลค้นหาจากหน้าเว็บ youtube.com โดยตรง (ไม่ต้องมีคีย์)

let API_KEY = "";
function setApiKey(k) { API_KEY = k || ""; }
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36';

function parseVideoId(text) {
  if (!text) return null;
  const s = String(text).trim();
  if (/^[\w-]{11}$/.test(s)) return null; // ไม่เดาจากข้อความล้วน ๆ
  const m = s.match(/(?:youtube\.com\/(?:watch\?(?:.*&)?v=|embed\/|shorts\/|live\/)|youtu\.be\/)([\w-]{11})/);
  return m ? m[1] : null;
}

async function videoFromLink(id) {
  let title = 'YouTube ' + id, channel = '';
  try {
    const r = await fetch('https://www.youtube.com/oembed?format=json&url=' +
      encodeURIComponent('https://www.youtube.com/watch?v=' + id), { headers: { 'user-agent': UA } });
    if (r.ok) { const j = await r.json(); title = j.title || title; channel = j.author_name || ''; }
  } catch (_) {}
  return { videoId: id, title, channel, duration: '', thumb: `https://i.ytimg.com/vi/${id}/mqdefault.jpg` };
}

async function searchApi(q) {
  const url = 'https://www.googleapis.com/youtube/v3/search?part=snippet&type=video&videoEmbeddable=true&maxResults=20' +
    '&q=' + encodeURIComponent(q) + '&key=' + API_KEY;
  const r = await fetch(url);
  if (!r.ok) throw new Error('YouTube API ' + r.status);
  const j = await r.json();
  return (j.items || []).map(it => ({
    videoId: it.id.videoId,
    title: decodeEntities(it.snippet.title),
    channel: decodeEntities(it.snippet.channelTitle),
    duration: '',
    thumb: `https://i.ytimg.com/vi/${it.id.videoId}/mqdefault.jpg`,
  }));
}

async function searchScrape(q) {
  const url = 'https://www.youtube.com/results?sp=EgIQAQ%253D%253D&search_query=' + encodeURIComponent(q);
  const r = await fetch(url, { headers: { 'user-agent': UA, 'accept-language': 'th-TH,th;q=0.9,en;q=0.8' } });
  if (!r.ok) throw new Error('YouTube ' + r.status);
  const html = await r.text();
  const m = html.match(/var ytInitialData\s*=\s*(\{.+?\});\s*<\/script>/s) ||
            html.match(/ytInitialData"\]\s*=\s*(\{.+?\});\s*<\/script>/s);
  if (!m) throw new Error('อ่านผลค้นหาจาก YouTube ไม่ได้');
  const data = JSON.parse(m[1]);
  const out = [];
  (function walk(o) {
    if (!o || typeof o !== 'object' || out.length >= 20) return;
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
  })(data);
  return out;
}

function decodeEntities(s) {
  return String(s || '').replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#39;/g, "'")
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>');
}

const KARAOKE_RE = /karaoke|คาราโอเกะ|คาราโอเก|คาราโอเกต|instrumental|off\s*vocal|minus\s*one|backing\s*track|sing\s*along/i;
const isKaraoke = (v) => KARAOKE_RE.test(v.title);

// ค้นหาเฉพาะเพลงคาราโอเกะ: เติมคำว่า karaoke ให้อัตโนมัติ แล้วกรองเอาเฉพาะคลิปที่ชื่อบอกว่าเป็นคาราโอเกะ
async function searchKaraoke(q, karaokeOnly = true) {
  const id = parseVideoId(q);
  if (id) return [await videoFromLink(id)];
  if (!karaokeOnly) return search(q); // ค้นหาทั่วไป เช่น MV ที่มีเสียงร้อง
  const query = KARAOKE_RE.test(q) ? q : q + ' คาราโอเกะ karaoke';
  const items = await search(query);
  return items.filter(isKaraoke);
}

const cache = new Map(); // q -> { at, items }
async function search(q) {
  const key = q.toLowerCase();
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < 30 * 60 * 1000) return hit.items;
  let items;
  if (API_KEY) {
    try { items = await searchApi(q); } catch (e) { items = await searchScrape(q); }
  } else {
    items = await searchScrape(q);
  }
  cache.set(key, { at: Date.now(), items });
  if (cache.size > 500) cache.delete(cache.keys().next().value);
  return items;
}

export { searchKaraoke, isKaraoke, parseVideoId, searchScrape, setApiKey };
