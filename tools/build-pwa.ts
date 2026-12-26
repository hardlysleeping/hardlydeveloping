import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { deflateSync } from "node:zlib";

const PNG_SIGNATURE = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
const INK: readonly [number, number, number, number] = [12, 9, 14, 255];
const EMBER: readonly [number, number, number, number] = [255, 154, 92, 255];

// 16x16 ember port arch framing a juniper tree.
const MARK = [
  "..############..",
  ".##############.",
  ".##..........##.",
  ".#............#.",
  ".#.....###....#.",
  ".#....##.##...#.",
  ".#...##...##..#.",
  ".#...##...##..#.",
  ".#..###...###.#.",
  ".#..##.....##.#.",
  ".#..##.....##.#.",
  ".#...##...##..#.",
  ".#....#####...#.",
  ".#............#.",
  ".##############.",
  "..############..",
] as const;

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++)
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(bytes: Uint8Array): number {
  let crc = 0xffffffff;
  for (const byte of bytes)
    crc = CRC_TABLE[(crc ^ byte) & 0xff] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

function pngChunk(type: string, data: Buffer): Buffer {
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length, 0);
  const name = Buffer.from(type, "ascii");
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([name, data])), 0);
  return Buffer.concat([length, name, data, crc]);
}

function encodePng(width: number, height: number, pixels: Buffer): Buffer {
  const stride = 1 + width * 4;
  const scanlines = Buffer.alloc(height * stride);
  for (let y = 0; y < height; y++) {
    scanlines[y * stride] = 0;
    pixels.copy(scanlines, y * stride + 1, y * width * 4, (y + 1) * width * 4);
  }
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header[8] = 8;
  header[9] = 6;
  header[10] = 0;
  header[11] = 0;
  header[12] = 0;
  return Buffer.concat([
    PNG_SIGNATURE,
    pngChunk("IHDR", header),
    pngChunk("IDAT", deflateSync(scanlines)),
    pngChunk("IEND", Buffer.alloc(0)),
  ]);
}

function fillRect(
  pixels: Buffer,
  width: number,
  x: number,
  y: number,
  w: number,
  h: number,
  colour: readonly [number, number, number, number],
) {
  for (let py = y; py < y + h; py++) {
    for (let px = x; px < x + w; px++) {
      if (px < 0 || py < 0 || px >= width) continue;
      const at = (py * width + px) * 4;
      if (at + 3 >= pixels.length) continue;
      pixels[at] = colour[0];
      pixels[at + 1] = colour[1];
      pixels[at + 2] = colour[2];
      pixels[at + 3] = colour[3];
    }
  }
}

function drawIcon(size: number, maskable: boolean): Buffer {
  const pixels = Buffer.alloc(size * size * 4);
  fillRect(pixels, size, 0, 0, size, size, INK);
  const cell = maskable ? Math.floor(size / 32) : Math.floor(size / 20);
  const markSize = cell * MARK.length;
  const offset = Math.floor((size - markSize) / 2);
  for (let row = 0; row < MARK.length; row++) {
    for (let col = 0; col < MARK[row].length; col++) {
      if (MARK[row][col] !== "#") continue;
      fillRect(
        pixels,
        size,
        offset + col * cell,
        offset + row * cell,
        cell,
        cell,
        EMBER,
      );
    }
  }
  return encodePng(size, size, pixels);
}

export async function writePwaAssets(
  publicDir = "apps/game/public",
): Promise<void> {
  await mkdir(publicDir, { recursive: true });
  const manifest = {
    name: "HardlyDeveloping — Port Juniper",
    short_name: "HardlyDeveloping",
    start_url: "/",
    scope: "/",
    display: "standalone",
    background_color: "#0c090e",
    theme_color: "#0c090e",
    icons: [
      { src: "/icon-192.png", sizes: "192x192", type: "image/png" },
      { src: "/icon-512.png", sizes: "512x512", type: "image/png" },
      {
        src: "/icon-maskable-512.png",
        sizes: "512x512",
        type: "image/png",
        purpose: "maskable",
      },
    ],
  };
  await writeFile(
    join(publicDir, "manifest.webmanifest"),
    JSON.stringify(manifest, null, 2) + "\n",
  );
  await writeFile(join(publicDir, "icon-192.png"), drawIcon(192, false));
  await writeFile(join(publicDir, "icon-512.png"), drawIcon(512, false));
  await writeFile(
    join(publicDir, "icon-maskable-512.png"),
    drawIcon(512, true),
  );
}

if (import.meta.main) {
  await writePwaAssets();
  console.log("Wrote PWA manifest and icons to apps/game/public");
}
