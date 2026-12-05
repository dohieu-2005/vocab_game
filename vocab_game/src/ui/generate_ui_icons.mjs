import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

// Xuất thẳng vào thư mục vocab_game/ảnh (không còn thư mục con /ui)
const OUT_DIR = path.resolve(import.meta.dirname, '../../ảnh');
fs.mkdirSync(OUT_DIR, { recursive: true });

function createPngBuffer(width, height, drawFn) {
  const raw = Buffer.alloc((width * 4 + 1) * height);

  const setPixel = (x, y, r, g, b, a = 255) => {
    const ix = Math.round(x);
    const iy = Math.round(y);
    if (ix < 0 || ix >= width || iy < 0 || iy >= height) return;
    const rowOffset = iy * (width * 4 + 1);
    const idx = rowOffset + 1 + ix * 4;
    const alpha = a / 255;
    const inv = 1 - alpha;
    raw[idx] = Math.round(r * alpha + raw[idx] * inv);
    raw[idx + 1] = Math.round(g * alpha + raw[idx + 1] * inv);
    raw[idx + 2] = Math.round(b * alpha + raw[idx + 2] * inv);
    raw[idx + 3] = Math.min(255, Math.round(a + raw[idx + 3] * inv));
  };

  const fillCircle = (cx, cy, radius, [r, g, b, a = 255]) => {
    const r2 = radius * radius;
    for (let y = Math.floor(cy - radius - 1); y <= Math.ceil(cy + radius + 1); y++) {
      for (let x = Math.floor(cx - radius - 1); x <= Math.ceil(cx + radius + 1); x++) {
        const dx = x - cx;
        const dy = y - cy;
        const d2 = dx * dx + dy * dy;
        if (d2 <= r2) {
          const edge = Math.min(1, (radius - Math.sqrt(d2)) * 1.5);
          setPixel(x, y, r, g, b, Math.round(a * Math.max(0, edge)));
        }
      }
    }
  };

  const fillRect = (x0, y0, w, h, [r, g, b, a = 255]) => {
    for (let y = Math.floor(y0); y < Math.ceil(y0 + h); y++) {
      for (let x = Math.floor(x0); x < Math.ceil(x0 + w); x++) {
        setPixel(x, y, r, g, b, a);
      }
    }
  };

  const fillRoundRect = (x0, y0, w, h, rad, color) => {
    fillRect(x0 + rad, y0, w - 2 * rad, h, color);
    fillRect(x0, y0 + rad, w, h - 2 * rad, color);
    fillCircle(x0 + rad, y0 + rad, rad, color);
    fillCircle(x0 + w - rad - 1, y0 + rad, rad, color);
    fillCircle(x0 + rad, y0 + h - rad - 1, rad, color);
    fillCircle(x0 + w - rad - 1, y0 + h - rad - 1, rad, color);
  };

  const fillTriangle = (p1, p2, p3, color) => {
    const minX = Math.floor(Math.min(p1[0], p2[0], p3[0]));
    const maxX = Math.ceil(Math.max(p1[0], p2[0], p3[0]));
    const minY = Math.floor(Math.min(p1[1], p2[1], p3[1]));
    const maxY = Math.ceil(Math.max(p1[1], p2[1], p3[1]));
    const area = (p2[0] - p1[0]) * (p3[1] - p1[1]) - (p2[1] - p1[1]) * (p3[0] - p1[0]);
    if (area === 0) return;

    for (let y = minY; y <= maxY; y++) {
      for (let x = minX; x <= maxX; x++) {
        const w1 = ((p2[0] - p1[0]) * (y - p1[1]) - (p2[1] - p1[1]) * (x - p1[0])) / area;
        const w2 = ((p3[0] - p2[0]) * (y - p2[1]) - (p3[1] - p2[1]) * (x - p2[0])) / area;
        const w3 = 1 - w1 - w2;
        if (w1 >= 0 && w2 >= 0 && w3 >= 0) {
          setPixel(x, y, color[0], color[1], color[2], color[3] ?? 255);
        }
      }
    }
  };

  drawFn({ width, height, setPixel, fillCircle, fillRect, fillRoundRect, fillTriangle });

  const crcTable = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
    crcTable[n] = c;
  }
  const crc32 = (buf) => {
    let c = 0xffffffff;
    for (let i = 0; i < buf.length; i++) c = crcTable[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
  };
  const makeChunk = (type, data) => {
    const typeBuf = Buffer.from(type, 'ascii');
    const lenBuf = Buffer.alloc(4);
    lenBuf.writeUInt32BE(data.length, 0);
    const crcBuf = Buffer.alloc(4);
    crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
    return Buffer.concat([lenBuf, typeBuf, data, crcBuf]);
  };

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;
  const compressed = zlib.deflateSync(raw);

  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    makeChunk('IHDR', ihdr),
    makeChunk('IDAT', compressed),
    makeChunk('IEND', Buffer.alloc(0))
  ]);
}

const GOLD = [251, 191, 36, 255];
const GOLD_LIGHT = [254, 240, 138, 255];
const RED = [220, 38, 38, 255];
const GREEN_DARK = [21, 128, 61, 255];
const GREEN = [34, 197, 94, 255];
const SKY = [56, 189, 248, 255];
const WHITE = [248, 250, 252, 255];

const ICONS = {
  'icon-gear.png': ({ fillCircle, fillRect }) => {
    for (let i = 0; i < 8; i++) {
      const ang = (i * Math.PI) / 4;
      fillCircle(32 + Math.cos(ang) * 20, 32 + Math.sin(ang) * 20, 5.5, GOLD);
    }
    fillCircle(32, 32, 18, GOLD);
    fillCircle(32, 32, 12, GOLD_LIGHT);
    fillCircle(32, 32, 7, [15, 23, 42, 255]);
    fillRect(30, 30, 4, 4, [15, 23, 42, 255]);
  },
  'icon-voice.png': ({ fillRect, fillTriangle, fillCircle }) => {
    fillRect(14, 24, 12, 16, SKY);
    fillTriangle([24, 24], [38, 13], [38, 51], GOLD);
    fillTriangle([24, 24], [24, 40], [38, 51], GOLD);
    fillCircle(45, 32, 4, GOLD_LIGHT);
    fillCircle(51, 32, 4, SKY);
  },
  'icon-music.png': ({ fillCircle, fillRect }) => {
    fillCircle(22, 46, 8, GOLD);
    fillCircle(44, 42, 8, GOLD);
    fillRect(27, 16, 5, 30, GOLD_LIGHT);
    fillRect(49, 12, 5, 30, GOLD_LIGHT);
    fillRect(27, 12, 27, 7, RED);
  },
  'icon-bell.png': ({ fillCircle, fillTriangle, fillRoundRect }) => {
    fillCircle(32, 12, 5, RED);
    fillTriangle([32, 14], [14, 46], [50, 46], GOLD);
    fillRoundRect(12, 42, 40, 8, 4, GOLD_LIGHT);
    fillCircle(32, 52, 5, RED);
  },
  'icon-dino-mini.png': ({ fillCircle, fillRoundRect, fillTriangle }) => {
    fillRoundRect(20, 22, 26, 26, 10, GREEN);
    fillRoundRect(16, 36, 14, 16, 6, GREEN_DARK);
    fillTriangle([32, 6], [22, 22], [44, 22], RED);
    fillRoundRect(20, 20, 26, 5, 2, WHITE);
    fillCircle(32, 6, 4, WHITE);
    fillCircle(38, 30, 3, [15, 23, 42, 255]);
  },
  'icon-folder.png': ({ fillRoundRect }) => {
    fillRoundRect(10, 14, 22, 10, 4, GOLD);
    fillRoundRect(10, 20, 44, 30, 6, GOLD_LIGHT);
    fillRoundRect(14, 26, 36, 20, 4, [217, 119, 6, 255]);
  },
  'icon-quill.png': ({ fillTriangle, fillRoundRect }) => {
    fillTriangle([14, 50], [20, 36], [28, 44], GOLD_LIGHT);
    fillTriangle([20, 36], [46, 12], [52, 18], RED);
    fillTriangle([20, 36], [28, 44], [52, 18], GOLD);
    fillRoundRect(44, 10, 10, 10, 3, GOLD_LIGHT);
  },
  'icon-ornament.png': ({ fillCircle, fillRoundRect }) => {
    fillRoundRect(27, 8, 10, 7, 2, GOLD);
    fillCircle(32, 36, 20, RED);
    fillRoundRect(13, 33, 38, 6, 3, GOLD_LIGHT);
    fillCircle(25, 27, 4, [255, 255, 255, 160]);
  },
  'icon-heart.png': ({ fillCircle, fillTriangle }) => {
    fillCircle(23, 24, 11, RED);
    fillCircle(41, 24, 11, RED);
    fillTriangle([12, 27], [52, 27], [32, 52], RED);
    fillCircle(20, 21, 3.5, [254, 202, 202, 200]);
  },
  'icon-rounds.png': ({ fillCircle, fillTriangle }) => {
    fillCircle(32, 32, 20, SKY);
    fillCircle(32, 32, 12, [10, 22, 43, 255]);
    fillTriangle([46, 16], [56, 28], [40, 28], GOLD_LIGHT);
    fillTriangle([18, 48], [8, 36], [24, 36], GOLD_LIGHT);
  },
  'icon-clock.png': ({ fillCircle, fillRect }) => {
    fillRect(28, 7, 8, 5, GOLD);
    fillCircle(32, 34, 21, GOLD);
    fillCircle(32, 34, 16, [15, 23, 42, 255]);
    fillRect(30, 22, 4, 13, RED);
    fillRect(30, 32, 11, 4, GOLD_LIGHT);
  },
  'icon-bot.png': ({ fillRoundRect, fillCircle, fillRect }) => {
    fillRect(30, 8, 4, 8, GOLD);
    fillCircle(32, 7, 4, RED);
    fillRoundRect(14, 16, 36, 34, 9, [71, 85, 105, 255]);
    fillRoundRect(18, 20, 28, 26, 6, [30, 41, 59, 255]);
    fillCircle(25, 30, 4, SKY);
    fillCircle(39, 30, 4, SKY);
    fillRect(24, 40, 16, 3, GOLD_LIGHT);
  },
  'diff-easy.png': ({ fillCircle, fillTriangle }) => {
    fillCircle(32, 37, 16, GREEN);
    fillTriangle([32, 12], [17, 34], [47, 34], GREEN);
    fillCircle(27, 34, 3.5, GOLD_LIGHT);
    fillCircle(38, 40, 3, GOLD_LIGHT);
  },
  'diff-medium.png': ({ fillTriangle, fillRect }) => {
    fillTriangle([32, 8], [26, 40], [38, 40], SKY);
    fillRect(20, 39, 24, 5, GOLD);
    fillRect(29, 44, 6, 11, RED);
  },
  'diff-hard.png': ({ fillCircle, fillTriangle }) => {
    fillCircle(32, 39, 16, RED);
    fillTriangle([32, 10], [16, 38], [48, 38], RED);
    fillCircle(32, 41, 9, GOLD);
    fillTriangle([32, 22], [23, 41], [41, 41], GOLD_LIGHT);
  }
};

for (const [filename, draw] of Object.entries(ICONS)) {
  const png = createPngBuffer(64, 64, draw);
  fs.writeFileSync(path.join(OUT_DIR, filename), png);
}

console.log(`✅ Đã tạo xong ${Object.keys(ICONS).length} file PNG tại: ${OUT_DIR}`);