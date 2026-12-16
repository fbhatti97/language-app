// Generates the PWA icons (PNG) with no dependencies: shapes are rasterised
// with 4x supersampling and encoded with node's zlib. Run: npm run icons
import { writeFileSync, mkdirSync } from 'node:fs';
import { deflateSync } from 'node:zlib';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const OUT = join(dirname(fileURLToPath(import.meta.url)), '..', 'public', 'icons');
const BG = [79, 70, 229];
const FG = [255, 255, 255];
const DOT = [251, 191, 36];

function crc32(buf) {
  let c, crc = 0xffffffff;
  for (let n = 0; n < buf.length; n++) {
    c = (crc ^ buf[n]) & 0xff;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    crc = (crc >>> 8) ^ c;
  }
  return (crc ^ 0xffffffff) >>> 0;
}
function chunk(type, data) {
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type), data]);
  const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(td));
  return Buffer.concat([len, td, crc]);
}
function png(size, rgba) {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0); ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; ihdr[9] = 6; ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0;
  const raw = Buffer.alloc((size * 4 + 1) * size);
  for (let y = 0; y < size; y++) {
    raw[y * (size * 4 + 1)] = 0;
    rgba.copy(raw, y * (size * 4 + 1) + 1, y * size * 4, (y + 1) * size * 4);
  }
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0)),
  ]);
}

// Shapes in unit coordinates (0..1). `inset` shrinks the glyph for maskable safe zone.
function sample(x, y, maskable) {
  const s = maskable ? 0.72 : 1; // glyph scale
  const gx = (x - 0.5) / s + 0.5, gy = (y - 0.5) / s + 0.5;
  // background
  let inBg = true;
  if (!maskable) {
    const r = 0.22, m = 0.02;
    const cx = Math.min(Math.max(x, m + r), 1 - m - r), cy = Math.min(Math.max(y, m + r), 1 - m - r);
    inBg = x >= m && x <= 1 - m && y >= m && y <= 1 - m && (x - cx) ** 2 + (y - cy) ** 2 <= r * r;
  }
  if (!inBg) return null;
  // "L" glyph
  const inL = (gx >= 0.3 && gx <= 0.43 && gy >= 0.22 && gy <= 0.78) || (gx >= 0.3 && gx <= 0.7 && gy >= 0.65 && gy <= 0.78);
  if (inL) return FG;
  if ((gx - 0.66) ** 2 + (gy - 0.33) ** 2 <= 0.085 ** 2) return DOT;
  return BG;
}

function render(size, maskable) {
  const SS = 4, buf = Buffer.alloc(size * size * 4);
  for (let py = 0; py < size; py++) for (let px = 0; px < size; px++) {
    let r = 0, g = 0, b = 0, a = 0;
    for (let sy = 0; sy < SS; sy++) for (let sx = 0; sx < SS; sx++) {
      const c = sample((px + (sx + 0.5) / SS) / size, (py + (sy + 0.5) / SS) / size, maskable);
      if (c) { r += c[0]; g += c[1]; b += c[2]; a++; }
    }
    const i = (py * size + px) * 4;
    if (a) { buf[i] = r / a; buf[i + 1] = g / a; buf[i + 2] = b / a; }
    buf[i + 3] = Math.round((a / (SS * SS)) * 255);
  }
  return png(size, buf);
}

mkdirSync(OUT, { recursive: true });
for (const size of [192, 512]) {
  writeFileSync(join(OUT, `icon-${size}.png`), render(size, false));
  writeFileSync(join(OUT, `maskable-${size}.png`), render(size, true));
}
writeFileSync(join(OUT, 'icon.svg'), `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100">
<rect x="2" y="2" width="96" height="96" rx="22" fill="rgb(${BG})"/>
<rect x="30" y="22" width="13" height="56" fill="#fff"/><rect x="30" y="65" width="40" height="13" fill="#fff"/>
<circle cx="66" cy="33" r="8.5" fill="rgb(${DOT})"/></svg>
`);
console.log('icons written to', OUT);
