// Gera os PNGs do PWA, do Windows e da extensão a partir de public/icon.svg.
import sharp from 'sharp';
import { mkdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const svg = readFileSync(new URL('../public/icon.svg', import.meta.url));
mkdirSync(new URL('../build/', import.meta.url), { recursive: true });
mkdirSync(new URL('../extension/static/icons/', import.meta.url), { recursive: true });
const out = (p) => fileURLToPath(new URL('../' + p, import.meta.url));

await sharp(svg).resize(192, 192).png().toFile(out('public/icon-192.png'));
await sharp(svg).resize(512, 512).png().toFile(out('public/icon-512.png'));
await sharp({ create: { width: 512, height: 512, channels: 4, background: '#c2410c' } })
  .composite([{ input: await sharp(svg).resize(360, 360).png().toBuffer(), gravity: 'center' }])
  .png()
  .toFile(out('public/icon-maskable-512.png'));
await sharp(svg).resize(512, 512).png().toFile(out('build/icon.png'));
await sharp(svg).resize(32, 32).png().toFile(out('electron/tray.png'));
for (const s of [16, 32, 48, 128]) await sharp(svg).resize(s, s).png().toFile(out(`extension/static/icons/icon-${s}.png`));
console.log('ícones gerados');
