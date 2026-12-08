import { REGISTRY_PDF_ROWS_PER_CHUNK } from '@/lib/registry';
import { platformDownloadFileName } from '@/lib/platformDownloadFileName';

/**
 * Fast layout height for page fitting — DOM scrollHeight, not html2canvas.
 * Keeps a small safety margin vs final canvas render.
 */
function measureHtmlHeightPx(html: string): number {
  const host = document.createElement('div');
  host.setAttribute('aria-hidden', 'true');
  host.style.cssText =
    'position:fixed;left:-12000px;top:0;width:794px;background:#fff;z-index:-1;pointer-events:none;';
  host.innerHTML = html;
  document.body.appendChild(host);
  try {
    // Force layout; scrollHeight matches the CSS box we will rasterize.
    return Math.ceil(host.scrollHeight);
  } finally {
    host.remove();
  }
}

/**
 * Render one HTML page into the PDF. Never slices a tall canvas across pages —
 * callers must pass HTML that fits a single A4 page.
 */
type PdfRenderLibs = {
  JsPDF: typeof import('jspdf').jsPDF;
  html2canvas: (element: HTMLElement, options?: object) => Promise<HTMLCanvasElement>;
};

async function renderSinglePageHtmlToPdf(
  html: string,
  pdf: import('jspdf').jsPDF | null,
  libs?: PdfRenderLibs,
): Promise<import('jspdf').jsPDF> {
  const resolved: PdfRenderLibs =
    libs ??
    (await Promise.all([import('jspdf'), import('html2canvas')]).then(([jspdfMod, html2canvasMod]) => ({
      JsPDF: jspdfMod.jsPDF,
      html2canvas: html2canvasMod.default,
    })));
  const host = document.createElement('div');
  host.setAttribute('aria-hidden', 'true');
  host.style.cssText =
    'position:fixed;left:-12000px;top:0;width:794px;background:#fff;z-index:-1;pointer-events:none;';
  host.innerHTML = html;
  document.body.appendChild(host);
  try {
    const canvas = await resolved.html2canvas(host, {
      scale: 2,
      backgroundColor: '#ffffff',
      useCORS: true,
      windowWidth: 794,
      height: Math.min(host.scrollHeight + 8, 16000),
      windowHeight: Math.min(host.scrollHeight + 8, 16000),
    });
    const doc = pdf ?? new resolved.JsPDF({ unit: 'mm', format: 'a4', orientation: 'portrait' });
    const pageW = doc.internal.pageSize.getWidth();
    const pageH = doc.internal.pageSize.getHeight();
    const imgW = pageW;
    const imgH = (canvas.height * imgW) / canvas.width;
    if (imgH > pageH + 0.75) {
      throw new Error(
        `PDF page overflow: rendered ${imgH.toFixed(1)}mm exceeds A4 ${pageH.toFixed(1)}mm`,
      );
    }
    if (pdf) doc.addPage();
    const imgData = canvas.toDataURL('image/jpeg', 0.92);
    doc.addImage(imgData, 'JPEG', 0, 0, imgW, imgH);
    return doc;
  } finally {
    host.remove();
  }
}

/** Max CSS px that still fits one A4 page at content width 794px. */
export function a4PageMaxContentHeightPx(): number {
  // A4 height 297mm; content width 794px ≈ 210mm → px-per-mm = 794/210
  return Math.floor((297 * 794) / 210) - 8;
}

/**
 * Pack rows into page-sized HTML chunks. Each chunk includes the table header.
 * Grows toward a high cap, then binary-searches down so pages stay dense
 * without cutting mid-row. Cap is reset every page (no permanent ratchet-down).
 */
export async function buildFittedRegistryPdfHtmlPages(args: {
  buildPageHtml: (rows: string[][], pageIndex: number, pageCountHint: number) => string;
  rows: string[][];
  initialRowsPerPage?: number;
  minRowsPerPage?: number;
}): Promise<string[]> {
  const highCap = Math.max(1, args.initialRowsPerPage ?? REGISTRY_PDF_ROWS_PER_CHUNK);
  const minRows = Math.max(1, args.minRowsPerPage ?? 1);
  // scrollHeight is slightly optimistic vs final html2canvas → small headroom
  const maxPx = Math.floor(a4PageMaxContentHeightPx() * 0.98);

  const fits = (slice: string[][], pageIndex: number, pageCountHint: number): boolean => {
    const html = args.buildPageHtml(slice, pageIndex, pageCountHint);
    return measureHtmlHeightPx(html) <= maxPx;
  };

  /** Largest take in [minRows, hi] that fits; always returns at least minRows. */
  const packPage = (offset: number, pageIndex: number): number => {
    const remaining = args.rows.length - offset;
    if (remaining <= 0) return 0;
    const hi = Math.min(highCap, remaining);
    const pageCountHint = Math.max(1, Math.ceil(args.rows.length / hi));

    if (hi <= minRows) return hi;
    if (fits(args.rows.slice(offset, offset + hi), pageIndex, pageCountHint)) {
      return hi;
    }

    let best = minRows;
    let left = minRows;
    let right = hi - 1;
    while (left <= right) {
      const mid = Math.floor((left + right) / 2);
      const take = Math.max(minRows, mid);
      if (fits(args.rows.slice(offset, offset + take), pageIndex, pageCountHint)) {
        best = take;
        left = mid + 1;
      } else {
        right = mid - 1;
      }
    }
    return best;
  };

  const slices: string[][][] = [];
  let offset = 0;
  while (offset < args.rows.length) {
    const take = packPage(offset, slices.length);
    if (take <= 0) break;
    slices.push(args.rows.slice(offset, offset + take));
    offset += take;
  }

  if (slices.length === 0) {
    return [args.buildPageHtml([], 0, 1)];
  }

  const pageCount = slices.length;
  return slices.map((slice, pageIndex) => args.buildPageHtml(slice, pageIndex, pageCount));
}

export async function downloadHtmlAsPdf(
  filename: string,
  html: string,
  opts?: { htmlChunks?: string[] },
) {
  const chunks = opts?.htmlChunks?.filter(Boolean).length ? opts!.htmlChunks! : [html];
  const [jspdfMod, html2canvasMod] = await Promise.all([import('jspdf'), import('html2canvas')]);
  const libs: PdfRenderLibs = { JsPDF: jspdfMod.jsPDF, html2canvas: html2canvasMod.default };
  let pdf: import('jspdf').jsPDF | null = null;
  for (let i = 0; i < chunks.length; i++) {
    pdf = await renderSinglePageHtmlToPdf(chunks[i]!, pdf, libs);
  }
  if (!pdf) {
    throw new Error('PDF render produced no pages');
  }
  pdf.save(platformDownloadFileName(filename));
}

/** Build a real PDF Blob from frozen HTML (browser). */
export async function htmlToPdfBlob(html: string, opts?: { htmlChunks?: string[] }): Promise<Blob> {
  const chunks = opts?.htmlChunks?.filter(Boolean).length ? opts!.htmlChunks! : [html];
  const [jspdfMod, html2canvasMod] = await Promise.all([import('jspdf'), import('html2canvas')]);
  const libs: PdfRenderLibs = { JsPDF: jspdfMod.jsPDF, html2canvas: html2canvasMod.default };
  let pdf: import('jspdf').jsPDF | null = null;
  for (let i = 0; i < chunks.length; i++) {
    pdf = await renderSinglePageHtmlToPdf(chunks[i]!, pdf, libs);
  }
  if (!pdf) {
    throw new Error('PDF render produced no pages');
  }
  return pdf.output('blob');
}

function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

function isInsecureBrowserContext(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof window.isSecureContext === 'boolean' &&
    window.isSecureContext === false
  );
}

/**
 * SHA-256 hex of a Blob.
 * Prefer Web Crypto on secure contexts; on insecure LAN HTTP (http://10.x)
 * `crypto.subtle` is missing — use a pure-JS impl so receipt finalize still
 * gets a real 64-char hex digest (never throw on undefined `.digest`).
 */
export async function sha256HexOfBlob(blob: Blob): Promise<string> {
  const buf = await blob.arrayBuffer();
  const bytes = new Uint8Array(buf);

  // Never call subtle on http://LAN — it is undefined and historically threw.
  if (!isInsecureBrowserContext()) {
    try {
      const subtle = globalThis.crypto?.subtle;
      if (subtle && typeof subtle.digest === 'function') {
        const digest = await subtle.digest('SHA-256', buf);
        return bytesToHex(new Uint8Array(digest));
      }
    } catch {
      /* subtle blocked — fall through */
    }
  }
  return sha256HexFallback(bytes);
}

/** Minimal SHA-256 (browser / insecure-context fallback). */
function sha256HexFallback(bytes: Uint8Array): string {
  const K = new Uint32Array([
    0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4,
    0xab1c5ed5, 0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe,
    0x9bdc06a7, 0xc19bf174, 0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f,
    0x4a7484aa, 0x5cb0a9dc, 0x76f988da, 0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7,
    0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967, 0x27b70a85, 0x2e1b2138, 0x4d2c6dfc,
    0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85, 0xa2bfe8a1, 0xa81a664b,
    0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070, 0x19a4c116,
    0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
    0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7,
    0xc67178f2,
  ]);
  const rotr = (n: number, x: number) => (x >>> n) | (x << (32 - n));
  const bitLen = BigInt(bytes.length) * BigInt(8);
  const withPad = new Uint8Array(((bytes.length + 9 + 63) & ~63));
  withPad.set(bytes);
  withPad[bytes.length] = 0x80;
  const view = new DataView(withPad.buffer);
  // 64-bit big-endian bit length at end of padded block.
  view.setUint32(withPad.length - 8, Number((bitLen >> BigInt(32)) & BigInt(0xffffffff)));
  view.setUint32(withPad.length - 4, Number(bitLen & BigInt(0xffffffff)));

  let h0 = 0x6a09e667;
  let h1 = 0xbb67ae85;
  let h2 = 0x3c6ef372;
  let h3 = 0xa54ff53a;
  let h4 = 0x510e527f;
  let h5 = 0x9b05688c;
  let h6 = 0x1f83d9ab;
  let h7 = 0x5be0cd19;
  const w = new Uint32Array(64);

  for (let i = 0; i < withPad.length; i += 64) {
    for (let t = 0; t < 16; t += 1) w[t] = view.getUint32(i + t * 4);
    for (let t = 16; t < 64; t += 1) {
      const s0 = rotr(7, w[t - 15]!) ^ rotr(18, w[t - 15]!) ^ (w[t - 15]! >>> 3);
      const s1 = rotr(17, w[t - 2]!) ^ rotr(19, w[t - 2]!) ^ (w[t - 2]! >>> 10);
      w[t] = (w[t - 16]! + s0 + w[t - 7]! + s1) >>> 0;
    }
    let a = h0;
    let b = h1;
    let c = h2;
    let d = h3;
    let e = h4;
    let f = h5;
    let g = h6;
    let h = h7;
    for (let t = 0; t < 64; t += 1) {
      const S1 = rotr(6, e) ^ rotr(11, e) ^ rotr(25, e);
      const ch = (e & f) ^ (~e & g);
      const temp1 = (h + S1 + ch + K[t]! + w[t]!) >>> 0;
      const S0 = rotr(2, a) ^ rotr(13, a) ^ rotr(22, a);
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const temp2 = (S0 + maj) >>> 0;
      h = g;
      g = f;
      f = e;
      e = (d + temp1) >>> 0;
      d = c;
      c = b;
      b = a;
      a = (temp1 + temp2) >>> 0;
    }
    h0 = (h0 + a) >>> 0;
    h1 = (h1 + b) >>> 0;
    h2 = (h2 + c) >>> 0;
    h3 = (h3 + d) >>> 0;
    h4 = (h4 + e) >>> 0;
    h5 = (h5 + f) >>> 0;
    h6 = (h6 + g) >>> 0;
    h7 = (h7 + h) >>> 0;
  }

  return [h0, h1, h2, h3, h4, h5, h6, h7]
    .map((x) => x.toString(16).padStart(8, '0'))
    .join('');
}

/** True only when bytes start with %PDF */
export function looksLikePdf(bytes: ArrayBuffer | Uint8Array): boolean {
  const u8 = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  return (
    u8.length >= 4 &&
    u8[0] === 0x25 &&
    u8[1] === 0x50 &&
    u8[2] === 0x44 &&
    u8[3] === 0x46
  );
}
