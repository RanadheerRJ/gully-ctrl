/**
 * Generates every raster icon + iOS splash image from one master SVG.
 *
 *   node scripts/generate-icons.mjs
 *
 * Output: public/favicon.svg, public/icons/*.png, public/apple-touch-icon.png,
 * public/splash/*.png.  Run it after editing the artwork below.
 */
import sharp from 'sharp';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';

const BG = '#120F1C';
const GOLD = '#F5B335';
const GOLD_DEEP = '#FF7A1A';
const CREAM = '#FFF4DC';
const FELT = '#0B4D3A';

/**
 * The Gully Ctrl mark: a chunky casino chip with a gold "G" on a midnight
 * background, ringed with marigold dashes like a truck-art border.
 * `pad` is the safe-area inset used by maskable icons.
 */
function logoSvg(size, { pad = 0, background = BG } = {}) {
  const s = size;
  const c = s / 2;
  const outer = c - pad;
  const ring = outer * 0.94;
  const inner = outer * 0.72;
  const dashR = (outer * 0.9 + inner) / 2;
  const dashCount = 12;
  const dashes = Array.from({ length: dashCount }, (_, i) => {
    const a = (i / dashCount) * Math.PI * 2 - Math.PI / 2;
    const x1 = c + Math.cos(a) * (dashR - outer * 0.085);
    const y1 = c + Math.sin(a) * (dashR - outer * 0.085);
    const x2 = c + Math.cos(a) * (dashR + outer * 0.085);
    const y2 = c + Math.sin(a) * (dashR + outer * 0.085);
    const color = i % 2 === 0 ? GOLD : GOLD_DEEP;
    return `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="${color}" stroke-width="${outer * 0.075}" stroke-linecap="round" />`;
  }).join('');

  // The "G": a ring with a 70-degree notch on the right, plus a horizontal bar.
  const gR = inner * 0.6;
  const sw = inner * 0.3;
  const circ = 2 * Math.PI * gR;
  const gap = circ * (70 / 360);
  const barFrom = c + gR * 0.02;
  const barTo = c + gR + sw * 0.55;

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${s}" height="${s}" viewBox="0 0 ${s} ${s}" role="img" aria-label="Gully Ctrl">
  <defs>
    <radialGradient id="feltBg" cx="50%" cy="35%" r="78%">
      <stop offset="0%" stop-color="${FELT}" />
      <stop offset="62%" stop-color="${background}" />
      <stop offset="100%" stop-color="${background}" />
    </radialGradient>
    <linearGradient id="goldGrad" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="#FFD772" />
      <stop offset="55%" stop-color="${GOLD}" />
      <stop offset="100%" stop-color="${GOLD_DEEP}" />
    </linearGradient>
    <filter id="glow" x="-30%" y="-30%" width="160%" height="160%">
      <feGaussianBlur stdDeviation="${s * 0.016}" result="b" />
      <feMerge><feMergeNode in="b" /><feMergeNode in="SourceGraphic" /></feMerge>
    </filter>
  </defs>
  <rect width="${s}" height="${s}" fill="url(#feltBg)" />
  <circle cx="${c}" cy="${c}" r="${ring}" fill="#1A1529" stroke="url(#goldGrad)" stroke-width="${outer * 0.055}" />
  <circle cx="${c}" cy="${c}" r="${inner}" fill="#141021" stroke="url(#goldGrad)" stroke-width="${outer * 0.028}" stroke-dasharray="${outer * 0.05} ${outer * 0.045}" />
  ${dashes}
  <g filter="url(#glow)">
    <circle cx="${c}" cy="${c}" r="${gR}" fill="none" stroke="url(#goldGrad)" stroke-width="${sw}"
      stroke-dasharray="${circ - gap} ${gap}" transform="rotate(${90 + 35} ${c} ${c})" stroke-linecap="butt" />
    <rect x="${barFrom}" y="${c - sw / 2}" width="${barTo - barFrom}" height="${sw}" rx="${sw * 0.1}" fill="url(#goldGrad)" />
  </g>
</svg>`;
}

const png = (svg, size) => sharp(Buffer.from(svg)).resize(size, size).png({ compressionLevel: 9 });

await mkdir('public/icons', { recursive: true });
await mkdir('public/splash', { recursive: true });

const favicon = logoSvg(512);
await writeFile('public/favicon.svg', favicon);

await png(logoSvg(192), 192).toFile('public/icons/icon-192.png');
await png(logoSvg(512), 512).toFile('public/icons/icon-512.png');
await png(logoSvg(1024), 512).toFile('public/icons/icon-512-rounded.png');
// Maskable: keep the mark inside the central 80% safe circle.
await png(logoSvg(1024, { pad: 132 }), 512).toFile('public/icons/maskable-512.png');
await png(logoSvg(192, { pad: 26 }), 192).toFile('public/icons/maskable-192.png');
await png(logoSvg(180), 180).toFile('public/apple-touch-icon.png');
await png(logoSvg(32), 32).toFile('public/icons/favicon-32.png');
await png(logoSvg(16), 16).toFile('public/icons/favicon-16.png');

// iOS splash screens: logo centred on midnight, one per common device size.
const splashSizes = [
  [1290, 2796],
  [1179, 2556],
  [1284, 2778],
  [1170, 2532],
  [1125, 2436],
  [828, 1792],
  [1242, 2688],
  [750, 1334],
  [1536, 2048],
  [1668, 2388],
  [2048, 2732],
];
for (const [w, h] of splashSizes) {
  const mark = Math.round(Math.min(w, h) * 0.42);
  const logo = await png(logoSvg(mark + 4), mark).toBuffer();
  await sharp({
    create: { width: w, height: h, channels: 4, background: BG },
  })
    .composite([{ input: logo, gravity: 'center' }])
    .png({ compressionLevel: 9 })
    .toFile(`public/splash/apple-splash-${w}x${h}.png`);
}

console.log('icons + splash screens generated');
