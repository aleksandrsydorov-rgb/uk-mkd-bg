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

export async function sha256HexOfBlob(blob: Blob): Promise<string> {
  const buf = await blob.arrayBuffer();
  const digest = await crypto.subtle.digest('SHA-256', buf);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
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
