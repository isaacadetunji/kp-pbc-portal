/* Document scanning: find the page, straighten it, clean it up, file it as a
   PDF. Pure functions over pixel arrays, so nothing leaves the device until
   the finished file is uploaded. */
export interface Pixels { data: Uint8ClampedArray; width: number; height: number }
export interface Point { x: number; y: number }
/** top-left, top-right, bottom-right, bottom-left, in source pixels */
export type Quad = [Point, Point, Point, Point];

export const fullFrame = (w: number, h: number, inset = 0.04): Quad => [
  { x: w * inset, y: h * inset }, { x: w * (1 - inset), y: h * inset }, { x: w * (1 - inset), y: h * (1 - inset) }, { x: w * inset, y: h * (1 - inset) },
];
const dist = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);
const area = (q: Quad) => Math.abs(q.reduce((s, p, i) => { const n = q[(i + 1) % 4]!; return s + p.x * n.y - n.x * p.y; }, 0)) / 2;

/** Looks for one bright sheet on a darker surface. Null when unsure, so the person places the corners. */
export function detectPage(src: Pixels): Quad | null {
  const step = Math.max(1, Math.ceil(Math.max(src.width, src.height) / 360));
  const w = Math.floor(src.width / step), h = Math.floor(src.height / step), n = w * h;
  if (w < 20 || h < 20) return null;
  const grey = new Uint8Array(n), hist = new Uint32Array(256);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    let sum = 0, c = 0;
    for (let dy = 0; dy < step; dy += Math.max(1, step >> 1)) for (let dx = 0; dx < step; dx += Math.max(1, step >> 1)) {
      const i = ((y * step + dy) * src.width + x * step + dx) * 4;
      sum += src.data[i]! * 0.299 + src.data[i + 1]! * 0.587 + src.data[i + 2]! * 0.114; c++;
    }
    const g = Math.round(sum / c); grey[y * w + x] = g; hist[g]!++;
  }
  /* Otsu: the brightness that best splits paper from table */
  let total = 0; for (let i = 0; i < 256; i++) total += i * hist[i]!;
  let wb = 0, sb = 0, best = 0, cut = 0, mb = 0, mf = 0;
  for (let t = 0; t < 256; t++) {
    wb += hist[t]!; if (!wb) continue; const wf = n - wb; if (!wf) break;
    sb += t * hist[t]!; const b = sb / wb, f = (total - sb) / wf, v = wb * wf * (b - f) ** 2;
    if (v > best) { best = v; cut = t; mb = b; mf = f; }
  }
  if (mf - mb < 35) return null;
  /* largest bright region */
  const seen = new Uint8Array(n), stack = new Int32Array(n); let top: number[] = [];
  for (let s = 0; s < n; s++) {
    if (seen[s] || grey[s]! <= cut) continue;
    let sp = 0; const region: number[] = []; stack[sp++] = s; seen[s] = 1;
    while (sp) {
      const p = stack[--sp]!; region.push(p); const x = p % w;
      for (const q of [x > 0 ? p - 1 : -1, x < w - 1 ? p + 1 : -1, p - w, p + w]) if (q >= 0 && q < n && !seen[q] && grey[q]! > cut) { seen[q] = 1; stack[sp++] = q; }
    }
    if (region.length > top.length) top = region;
  }
  if (top.length < n * 0.12) return null;
  const pick = (f: (x: number, y: number) => number): Point => {
    let bp = 0, bv = -Infinity;
    for (const p of top) { const v = f(p % w, Math.floor(p / w)); if (v > bv) { bv = v; bp = p; } }
    return { x: (bp % w + 0.5) * step, y: (Math.floor(bp / w) + 0.5) * step };
  };
  const q: Quad = [pick((x, y) => -x - y), pick((x, y) => x - y), pick((x, y) => x + y), pick((x, y) => y - x)];
  /* a sheet of paper fills its own outline; a lamp or a window does not */
  const fill = (top.length * step * step) / Math.max(1, area(q));
  return area(q) > src.width * src.height * 0.1 && fill > 0.72 && fill < 1.35 ? q : null;
}

/** Straighten: maps the four corners onto an upright page. */
export function straighten(src: Pixels, q: Quad, maxSide = 2200): Pixels {
  let w = Math.max(dist(q[0], q[1]), dist(q[3], q[2])), h = Math.max(dist(q[0], q[3]), dist(q[1], q[2]));
  const k = Math.min(1, maxSide / Math.max(w, h)); w = Math.max(8, Math.round(w * k)); h = Math.max(8, Math.round(h * k));
  /* projective map from the unit square to the quad */
  const [a, b, c, d] = q, dx1 = b.x - c.x, dx2 = d.x - c.x, dy1 = b.y - c.y, dy2 = d.y - c.y;
  const sx = a.x - b.x + c.x - d.x, sy = a.y - b.y + c.y - d.y, det = dx1 * dy2 - dx2 * dy1 || 1e-9;
  const g = (sx * dy2 - dx2 * sy) / det, hh = (dx1 * sy - sx * dy1) / det;
  const m = [b.x - a.x + g * b.x, d.x - a.x + hh * d.x, a.x, b.y - a.y + g * b.y, d.y - a.y + hh * d.y, a.y];
  const out = new Uint8ClampedArray(w * h * 4), S = src.data, W = src.width, H = src.height;
  for (let y = 0; y < h; y++) {
    const v = (y + 0.5) / h;
    for (let x = 0; x < w; x++) {
      const u = (x + 0.5) / w, z = g * u + hh * v + 1;
      const px = Math.min(W - 1.001, Math.max(0, (m[0]! * u + m[1]! * v + m[2]!) / z - 0.5)), py = Math.min(H - 1.001, Math.max(0, (m[3]! * u + m[4]! * v + m[5]!) / z - 0.5));
      const x0 = px | 0, y0 = py | 0, fx = px - x0, fy = py - y0, i = (y0 * W + x0) * 4, o = (y * w + x) * 4;
      for (let ch = 0; ch < 3; ch++) out[o + ch] = (S[i + ch]! * (1 - fx) + S[i + 4 + ch]! * fx) * (1 - fy) + (S[i + W * 4 + ch]! * (1 - fx) + S[i + W * 4 + 4 + ch]! * fx) * fy;
      out[o + 3] = 255;
    }
  }
  return { data: out, width: w, height: h };
}

/** Evens out shadows so paper is white, then sharpens the text. */
export function clean(src: Pixels): Pixels {
  const { width: w, height: h, data: S } = src, cell = Math.max(16, Math.round(Math.max(w, h) / 48));
  const gw = Math.ceil(w / cell) + 1, gh = Math.ceil(h / cell) + 1, bg = new Float32Array(gw * gh);
  const lum = new Float32Array(w * h);
  for (let i = 0, p = 0; p < lum.length; p++, i += 4) lum[p] = S[i]! * 0.299 + S[i + 1]! * 0.587 + S[i + 2]! * 0.114;
  /* paper brightness per cell: the 85th percentile ignores the ink */
  const bins = new Uint16Array(256);
  for (let gy = 0; gy < gh; gy++) for (let gx = 0; gx < gw; gx++) {
    bins.fill(0); let c = 0;
    for (let y = Math.max(0, gy * cell - cell); y < Math.min(h, gy * cell + cell); y += 2) for (let x = Math.max(0, gx * cell - cell); x < Math.min(w, gx * cell + cell); x += 2) { bins[lum[y * w + x]! | 0]!++; c++; }
    let left = c * 0.15, t = 255; while (t > 0 && (left -= bins[t]!) > 0) t--;
    bg[gy * gw + gx] = Math.max(70, t);
  }
  const out = new Uint8ClampedArray(S.length);
  for (let y = 0; y < h; y++) {
    const gy = Math.min(gh - 2, (y / cell) | 0), fy = y / cell - gy;
    for (let x = 0; x < w; x++) {
      const gx = Math.min(gw - 2, (x / cell) | 0), fx = x / cell - gx, k = gy * gw + gx, p = y * w + x, i = p * 4;
      const paper = (bg[k]! * (1 - fx) + bg[k + 1]! * fx) * (1 - fy) + (bg[k + gw]! * (1 - fx) + bg[k + gw + 1]! * fx) * fy;
      const l = lum[p]!, blur = (lum[p - (x > 0 ? 1 : 0)]! + lum[p + (x < w - 1 ? 1 : 0)]! + lum[p - (y > 0 ? w : 0)]! + lum[p + (y < h - 1 ? w : 0)]!) / 4;
      const edge = (l - blur) * 0.9, gain = 250 / paper;
      for (let ch = 0; ch < 3; ch++) {
        const v = Math.min(255, Math.max(0, (S[i + ch]! + edge) * gain)) / 255;
        out[i + ch] = Math.min(1, Math.max(0, (v - 0.06) / 0.88)) ** 1.15 * 255;
      }
      out[i + 3] = 255;
    }
  }
  return { data: out, width: w, height: h };
}

export interface JpegPage { bytes: Uint8Array; width: number; height: number }

/** One JPEG per A4 page, centred. A minimal PDF, so no library is shipped to phones. */
export function jpegsToPdf(pages: JpegPage[]): Uint8Array {
  const enc = new TextEncoder(), parts: Uint8Array[] = [], offsets: number[] = []; let size = 0;
  const put = (b: Uint8Array | string) => { const u = typeof b === "string" ? enc.encode(b) : b; parts.push(u); size += u.length; };
  const obj = (id: number, body: () => void) => { offsets[id] = size; put(`${id} 0 obj\n`); body(); put("\nendobj\n"); };
  put("%PDF-1.4\n%\u00e2\u00e3\n");
  obj(1, () => put("<< /Type /Catalog /Pages 2 0 R >>"));
  obj(2, () => put(`<< /Type /Pages /Count ${pages.length} /Kids [${pages.map((_, i) => `${3 + i * 3} 0 R`).join(" ")}] >>`));
  pages.forEach((p, i) => {
    const id = 3 + i * 3, land = p.width > p.height, W = land ? 842 : 595, H = land ? 595 : 842, k = Math.min(W / p.width, H / p.height);
    const w = p.width * k, h = p.height * k, draw = `q ${w.toFixed(2)} 0 0 ${h.toFixed(2)} ${((W - w) / 2).toFixed(2)} ${((H - h) / 2).toFixed(2)} cm /I Do Q`;
    obj(id, () => put(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${W} ${H}] /Resources << /XObject << /I ${id + 1} 0 R >> >> /Contents ${id + 2} 0 R >>`));
    obj(id + 1, () => { put(`<< /Type /XObject /Subtype /Image /Width ${p.width} /Height ${p.height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${p.bytes.length} >>\nstream\n`); put(p.bytes); put("\nendstream"); });
    obj(id + 2, () => put(`<< /Length ${draw.length} >>\nstream\n${draw}\nendstream`));
  });
  const xref = size, count = offsets.length;
  put(`xref\n0 ${count}\n0000000000 65535 f \n${offsets.slice(1).map((o) => `${String(o).padStart(10, "0")} 00000 n \n`).join("")}`);
  put(`trailer\n<< /Size ${count} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`);
  const out = new Uint8Array(size); let at = 0;
  for (const p of parts) { out.set(p, at); at += p.length; }
  return out;
}
