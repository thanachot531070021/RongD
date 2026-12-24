// สร้างโฟลเดอร์ dist จาก public: ย่อและปิดบังโค้ด JS/CSS ก่อนขึ้นเว็บ (ลบคอมเมนต์ ชื่อตัวแปรภายในสั้นลง)
// wrangler รันสคริปต์นี้เองก่อน dev/deploy (ดู build.command ใน wrangler.jsonc)
import { transform } from 'esbuild';
import { readdir, readFile, writeFile, mkdir, rm, copyFile } from 'node:fs/promises';
import { join, extname } from 'node:path';

const SRC = 'public', OUT = 'dist';
const js = async (code, iife = false) => (await transform(code, {
  loader: 'js', minify: true, target: 'es2020', legalComments: 'none', charset: 'utf8',
  // สคริปต์ของแต่ละหน้าห่อเป็นฟังก์ชัน ชื่อตัวแปรและฟังก์ชันข้างในจะถูกย่อเหลือตัวอักษรสั้น ๆ
  ...(iife ? { format: 'iife' } : {}),
})).code.trim();
const css = async (code) => (await transform(code, { loader: 'css', minify: true, legalComments: 'none', charset: 'utf8' })).code.trim();

async function html(src) {
  let out = '';
  let last = 0;
  // แทนที่ <script> ที่เขียนในหน้า (ไม่มี src) และ <style> ด้วยโค้ดที่ย่อแล้ว
  const re = /<(script|style)(\s[^>]*)?>([\s\S]*?)<\/\1>/g;
  for (const m of src.matchAll(re)) {
    const [all, tag, attrs = '', body] = m;
    out += src.slice(last, m.index);
    last = m.index + all.length;
    if (tag === 'script' && /\bsrc=/.test(attrs)) { out += all; continue; }
    const min = tag === 'script' ? await js(body, body.length > 2000) : await css(body);
    out += `<${tag}${attrs}>${min}</${tag}>`;
  }
  out += src.slice(last);
  // ตัดคอมเมนต์ HTML และช่องว่างหน้าบรรทัด
  return out.replace(/<!--(?!\[)[\s\S]*?-->/g, '').replace(/\n\s+/g, '\n');
}

async function walk(dir) {
  await mkdir(join(OUT, dir), { recursive: true });
  for (const e of await readdir(join(SRC, dir), { withFileTypes: true })) {
    const rel = join(dir, e.name);
    if (e.isDirectory()) { await walk(rel); continue; }
    const from = join(SRC, rel), to = join(OUT, rel), ext = extname(e.name);
    if (ext === '.js') await writeFile(to, await js(await readFile(from, 'utf8')));
    else if (ext === '.css') await writeFile(to, await css(await readFile(from, 'utf8')));
    else if (ext === '.html') await writeFile(to, await html(await readFile(from, 'utf8')));
    else await copyFile(from, to);
  }
}

await rm(OUT, { recursive: true, force: true });
await walk('');
console.log('build: ย่อโค้ดหน้าเว็บไว้ที่ dist/ แล้ว');
