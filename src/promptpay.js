// สร้างข้อมูล QR PromptPay (มาตรฐาน EMVCo / Thai QR Payment) แบบระบุยอดเงิน
// รับเงินเข้าบัญชีพร้อมเพย์ของเราโดยตรง ไม่มีค่าธรรมเนียม

const tlv = (id, value) => id + String(value.length).padStart(2, '0') + value;

function crc16(str) {
  let crc = 0xffff;
  for (let i = 0; i < str.length; i++) {
    crc ^= str.charCodeAt(i) << 8;
    for (let j = 0; j < 8; j++) crc = crc & 0x8000 ? ((crc << 1) ^ 0x1021) & 0xffff : (crc << 1) & 0xffff;
  }
  return crc.toString(16).toUpperCase().padStart(4, '0');
}

// target: เบอร์มือถือ (0812345678), เลขบัตรประชาชน/เลขผู้เสียภาษี 13 หลัก หรือ e-Wallet 15 หลัก
export function promptPayPayload(target, amountBaht) {
  const id = String(target || '').replace(/\D/g, '');
  let acc;
  if (id.length >= 15) acc = tlv('03', id);                                  // e-Wallet ID
  else if (id.length >= 13) acc = tlv('02', id);                             // เลขบัตร/เลขผู้เสียภาษี
  else acc = tlv('01', ('0000000000000' + id.replace(/^0/, '66')).slice(-13)); // เบอร์มือถือ -> 0066xxxxxxxxx
  const merchant = tlv('29', tlv('00', 'A000000677010111') + acc);
  let s = tlv('00', '01') + tlv('01', amountBaht ? '12' : '11') + merchant + tlv('58', 'TH') + tlv('53', '764');
  if (amountBaht) s += tlv('54', Number(amountBaht).toFixed(2));
  s += '6304';
  return s + crc16(s);
}
