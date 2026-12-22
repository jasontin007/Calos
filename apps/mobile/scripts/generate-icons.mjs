// Generates placeholder app icon + splash PNGs with no dependencies.
// Run automatically via eas-build-pre-install; replace with final artwork anytime
// by committing real PNGs to assets/ and removing the hook.
import { deflateSync } from 'node:zlib';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const CRC_TABLE = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});

function crc32(buf) {
  let c = 0xffffffff;
  for (const b of buf) c = CRC_TABLE[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body));
  return Buffer.concat([len, body, crc]);
}

function encodePng(size, pixelAt) {
  const raw = Buffer.alloc(size * (size * 3 + 1));
  let o = 0;
  for (let y = 0; y < size; y++) {
    raw[o++] = 0; // filter: none
    for (let x = 0; x < size; x++) {
      const [r, g, b] = pixelAt(x / size, y / size);
      raw[o++] = r;
      raw[o++] = g;
      raw[o++] = b;
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 2; // color type RGB
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(raw)),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

function pixelAt(u, v) {
  // Teal-to-green vertical gradient
  const top = [13, 84, 74];
  const bot = [34, 160, 110];
  let rgb = top.map((c, i) => Math.round(c + (bot[i] - c) * v));
  // Calorie ring: annulus centred, 270 degrees bright + 90 degrees dim
  const dx = u - 0.5;
  const dy = v - 0.5;
  const dist = Math.hypot(dx, dy);
  if (dist > 0.255 && dist < 0.345) {
    const angle = ((Math.atan2(dy, dx) * 180) / Math.PI + 360) % 360;
    const bright = angle >= 270 || angle < 180;
    const a = bright ? 1 : 0.35;
    rgb = rgb.map((c) => Math.round(c + (255 - c) * a));
  }
  if (dist < 0.06) rgb = [255, 255, 255];
  return rgb;
}

const assetsDir = join(dirname(fileURLToPath(import.meta.url)), '..', 'assets');
mkdirSync(assetsDir, { recursive: true });
writeFileSync(join(assetsDir, 'icon.png'), encodePng(1024, pixelAt));
writeFileSync(join(assetsDir, 'splash-icon.png'), encodePng(512, pixelAt));
console.log('Generated assets/icon.png and assets/splash-icon.png');
