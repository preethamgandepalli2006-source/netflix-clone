// Generates original SVG artwork used when a title has no poster/backdrop image.
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const hash = (s) => { let h = 2166136261; for (const c of String(s)) { h ^= c.charCodeAt(0); h = Math.imul(h, 16777619); } return h >>> 0; };

function wrap(title, max) {
  const lines = []; let cur = '';
  for (const w of String(title).split(/\s+/)) {
    if ((cur + ' ' + w).trim().length > max && cur) { lines.push(cur); cur = w; } else cur = (cur + ' ' + w).trim();
  }
  if (cur) lines.push(cur);
  return lines.slice(0, 4);
}

function svg({ title = 'Untitled', year = '', hue, kind = 'poster' }) {
  title = String(title).slice(0, 80);
  const h = Number.isFinite(+hue) && hue !== undefined && hue !== '' ? ((+hue % 360) + 360) % 360 : hash(title) % 360;
  const w = kind === 'backdrop' ? 1280 : 300; const ht = kind === 'backdrop' ? 720 : 450;
  const size = kind === 'backdrop' ? 84 : 30; const max = kind === 'backdrop' ? 22 : 11;
  const lines = wrap(title.toUpperCase(), max);
  const x = kind === 'backdrop' ? 90 : 24; const startY = kind === 'backdrop' ? ht - 120 - (lines.length - 1) * size * 1.1 : ht - 90 - (lines.length - 1) * size * 1.15;
  const text = lines.map((l, i) => `<text x="${x}" y="${startY + i * size * 1.12}" font-family="Inter,Arial,sans-serif" font-weight="900" font-size="${size}" fill="#fff" letter-spacing="1">${esc(l)}</text>`).join('');
  const s = hash(title);
  const shapes = [0, 1, 2].map((i) => `<circle cx="${(s >> (i * 3)) % w}" cy="${(s >> (i * 5 + 1)) % (ht / 1.6)}" r="${(w / 3) + ((s >> i) % 60)}" fill="hsl(${(h + 40 * (i + 1)) % 360} 80% 55%)" opacity="0.18"/>`).join('');
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${ht}" width="${w}" height="${ht}"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="hsl(${h} 70% 28%)"/><stop offset="1" stop-color="hsl(${(h + 50) % 360} 75% 8%)"/></linearGradient><linearGradient id="f" x1="0" y1="0" x2="0" y2="1"><stop offset="0.45" stop-color="#000" stop-opacity="0"/><stop offset="1" stop-color="#000" stop-opacity="0.85"/></linearGradient></defs><rect width="${w}" height="${ht}" fill="url(#g)"/>${shapes}<rect width="${w}" height="${ht}" fill="url(#f)"/>${text}${year ? `<text x="${x}" y="${startY + lines.length * size * 1.12 + 6}" font-family="Inter,Arial,sans-serif" font-size="${size * 0.5}" fill="#ffffffb0">${esc(year)}</text>` : ''}<rect x="${kind === 'backdrop' ? 90 : 24}" y="${kind === 'backdrop' ? 60 : 28}" width="34" height="5" rx="2" fill="#e50914"/></svg>`;
}
const url = (title, year, kind = 'poster') => `/api/art/${kind}.svg?t=${encodeURIComponent(title)}${year ? `&y=${year}` : ''}`;
module.exports = { svg, url };
