# 🎤 ร้องคิว (RongQ)

เว็บคาราโอเกะหลายห้อง เปิด "จอเล่นเพลง" บนทีวีหรือคอม แล้วให้เพื่อน ๆ ใช้มือถือใส่ PIN ห้อง (หรือสแกน QR) เพื่อค้นหาเพลงคาราโอเกะจาก YouTube และจองเข้าคิว ระบบจัดคิวให้ผลัดกันร้องเอง ไม่ต้องแย่งกัน

รันบน **Cloudflare Workers + Durable Objects** (แต่ละห้องคือ Durable Object หนึ่งตัว คุยกันแบบเรียลไทม์ผ่าน WebSocket)

## ฟีเจอร์
- สร้างได้หลายห้อง คนสร้างห้องตั้ง **PIN 6 หลัก** เอง (ห้ามซ้ำกับห้องอื่น) และเปลี่ยน PIN ทีหลังได้
- มือถือเข้าห้องด้วย PIN หรือสแกน QR บนจอ แล้วค้นหาเพลง (หาเฉพาะคลิปคาราโอเกะ) หรือวางลิงก์ YouTube
- คิวแบบผลัดกันร้อง คนละเพลงวนเป็นรอบ จองค้างได้คนละ 3 เพลง (ปรับได้)
- จอเล่นเพลงเล่นต่อกันอัตโนมัติ ข้ามคลิปที่เปิดนอก YouTube ไม่ได้ให้เอง
- หัวหน้าห้องดันเพลงขึ้นก่อน ลบ ข้าม หยุด ล้างคิว ลบห้องได้
- ห้องที่ไม่มีใครใช้ 3 วันจะถูกลบอัตโนมัติ และ PIN จะว่างให้ใช้ใหม่

## รันบนเครื่องตัวเอง
ต้องมี Node.js 18 ขึ้นไป

```
npm install
npm run dev
```

เปิด http://localhost:3000 หน้าต่างคำสั่งจะบอกที่อยู่สำหรับมือถือที่ต่อ Wi-Fi เดียวกันด้วย (เช่น `http://192.168.5.111:3000`) QR บนจอจะชี้ไปที่อยู่นั้นให้เอง

## ขึ้น Cloudflare Workers
**ทางที่ 1: เชื่อม GitHub (deploy อัตโนมัติทุกครั้งที่ push)**
1. Cloudflare Dashboard → Workers & Pages → Create → Import a repository → เลือก repo นี้
2. Build command เว้นว่าง, Deploy command `npx wrangler deploy`
3. กด Deploy จะได้ลิงก์ `https://rongd.<ชื่อบัญชี>.workers.dev`

**ทางที่ 2: deploy จากเครื่อง**
```
npx wrangler login
npm run deploy
```

Durable Objects แบบ SQLite ใช้ได้ในแพ็กเกจ Workers ฟรี

## ตั้งค่าเพิ่มเติม (ไม่จำเป็น)
- `YT_API_KEY` คีย์ YouTube Data API v3 ถ้าใส่ไว้การค้นหาจะเสถียรขึ้น
  - บนเครื่อง: สร้างไฟล์ `.dev.vars` แล้วใส่ `YT_API_KEY=xxxx`
  - บน Cloudflare: `npx wrangler secret put YT_API_KEY` หรือตั้งใน Dashboard → Settings → Variables and Secrets

## เรื่องโฆษณา
เว็บเล่นคลิปผ่านตัวเล่นมาตรฐานของ YouTube (โหมด youtube-nocookie) เพลงที่เจ้าของช่องเปิดโฆษณาไว้อาจยังมีโฆษณาขึ้น เพราะการตัดโฆษณาผิดข้อตกลงของ YouTube ถ้าจอเล่นเพลงล็อกอิน YouTube Premium ไว้จะไม่มีโฆษณา

## โครงสร้าง
```
src/index.js     Worker: API, QR, ส่งต่อ WebSocket ไปที่ห้อง
src/room.js      Durable Object ห้อง: คิวเพลง, ผู้ร่วมร้อง, ส่งสถานะเรียลไทม์
src/registry.js  Durable Object ตัวเดียว: จับคู่ PIN กับห้อง กัน PIN ซ้ำ จำกัดการเดา PIN
src/youtube.js   ค้นหาคลิปคาราโอเกะจาก YouTube
public/          หน้าเว็บ (หน้าแรก, จอเล่นเพลง tv.html, รีโมทมือถือ room.html)
scripts/dev.mjs  รันบนเครื่องพร้อมบอกที่อยู่สำหรับมือถือ
```
