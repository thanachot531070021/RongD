// รันเว็บบนเครื่องตัวเอง และบอกที่อยู่ให้มือถือใน Wi-Fi เดียวกันเข้าได้
import { networkInterfaces } from 'node:os';
import { spawn } from 'node:child_process';

const port = process.env.PORT || '3000';
const ips = Object.values(networkInterfaces()).flat()
  .filter(a => a && a.family === 'IPv4' && !a.internal).map(a => a.address);
const lan = ips.length ? `http://${ips[0]}:${port}` : '';

console.log(`\n🎤 ร้องคิว (RongQ) กำลังเริ่ม...`);
console.log(`   บนคอมเครื่องนี้: http://localhost:${port}`);
for (const ip of ips) console.log(`   มือถือใน Wi-Fi เดียวกัน: http://${ip}:${port}`);
console.log('');

const args = ['wrangler', 'dev', '--ip', '0.0.0.0', '--port', port];
if (lan) args.push('--var', `LAN_URL:${lan}`);
const child = spawn('npx', args, { stdio: 'inherit', shell: process.platform === 'win32' });
child.on('exit', (code) => process.exit(code ?? 0));
