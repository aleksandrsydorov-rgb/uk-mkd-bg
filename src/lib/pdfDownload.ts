async function measureHtmlHeightPx(html: string): Promise<number> {
  const html2canvasMod = await import('html2canvas');
  const html2canvas = html2canvasMod.default;
  const host = document.createElement('div');
  host.setAttribute('aria-hidden', 'true');
  host.style.cssText =
    'position:fixed;left:-12000px;top:0;width:794px;background:#fff;z-index:-1;pointer-events:none;';
  host.innerHTML = html;
  document.body.appendChild(host);
  try {
    const canvas = await html2canvas(host, {
      scale: 1,
      backgroundColor: '#ffffff',
      useCORS: true,
      windowWidth: 794,
      height: Math.min(host.scrollHeight + 8, 20000),
      windowHeight: Math.min(host.scrollHeight + 8, 20000),
    });
    return canvas.height;
  } finally {
    host.remove();
  }
}

/**
 * Render one HTML page into the PDF. Never slices a tall canvas across pages —
 * callers must pass HTML that fits a single A4 page.
 */
async function renderSinglePageHtmlToPdf(
  html: string,
  pdf: import('jspdf').jsPDF | null,
): Promise<import('jspdf').jsPDF> {
  const [{ jsPDF }, html2canvasMod] = await Promise.all([import('jspdf'), import('html2canvas')]);
  const html2canvas = html2canvasMod.default;
  const host = document.createElement('div');
  host.setAttribute('aria-hidden', 'true');
  host.style.cssText =
    'position:fixed;left:-12000px;top:0;width:794px;background:#fff;z-index:-1;pointer-events:none;';
  host.innerHTML = html;
  document.body.appendChild(host);
  try {
    const canvas = await html2canvas(host, {
      scale: 2,
      backgroundColor: '#ffffff',
      useCORS: true,
      windowWidth: 794,
      height: Math.min(host.scrollHeight + 8, 16000),
      windowHeight: Math.min(host.scrollHeight + 8, 16000),
    });
    const doc = pdf ?? new jsPDF({ unit: 'mm', format: 'a4', orientation: 'portrait' });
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

/** Max canvas px that still fits one A4 page at scale=2 (794css → page width). */
export function a4PageMaxContentHeightPx(): number {
  // A4 height 297mm; content width 794px ≈ 210mm → px-per-mm = 794/210
  return Math.floor((297 * 794) / 210) - 8;
}

/**
 * Pack rows into page-sized HTML chunks. Each chunk includes the table header.
 * Shrinks the row window until the measured render fits one A4 page.
 */
export async function buildFittedRegistryPdfHtmlPages(args: {
  buildPageHtml: (rows: string[][], pageIndex: number, pageCountHint: number) => string;
  rows: string[][];
  initialRowsPerPage?: number;
  minRowsPerPage?: number;
}): Promise<string[]> {
  const initial = Math.max(1, args.initialRowsPerPage ?? 12);
  const minRows = Math.max(1, args.minRowsPerPage ?? 1);
  const maxPx = a4PageMaxContentHeightPx();
  const pages: string[] = [];
  let offset = 0;
  let rowsPerPage = initial;

  while (offset < args.rows.length) {
    let take = Math.min(rowsPerPage, args.rows.length - offset);
    let html = '';
    // Shrink until this slice fits one page (never cut mid-row).
    for (;;) {
      const slice = args.rows.slice(offset, offset + take);
      // pageCountHint is approximate; final titles can say "continued"
      html = args.buildPageHtml(slice, pages.length, Math.ceil(args.rows.length / take));
      const h = await measureHtmlHeightPx(html);
      if (h <= maxPx || take <= minRows) {
        if (h > maxPx && take <= minRows) {
          // Single oversized row/card: still emit whole unit on its own page
          // (better than slicing through the middle of a cell).
          break;
        }
        rowsPerPage = take;
        break;
      }
      take = Math.max(minRows, take - 1);
    }
    pages.push(html);
    offset += take;
  }

  if (pages.length === 0) {
    pages.push(args.buildPageHtml([], 0, 1));
  }
  return pages;
}

export async function downloadHtmlAsPdf(
  filename: string,
  html: string,
  opts?: { htmlChunks?: string[] },
) {
  const chunks = opts?.htmlChunks?.filter(Boolean).length ? opts!.htmlChunks! : [html];
  let pdf: import('jspdf').jsPDF | null = null;
  for (let i = 0; i < chunks.length; i++) {
    pdf = await renderSinglePageHtmlToPdf(chunks[i]!, pdf);
  }
  if (!pdf) {
    throw new Error('PDF render produced no pages');
  }
  pdf.save(filename);
}

/** Build a real PDF Blob from frozen HTML (browser). */
export async function htmlToPdfBlob(html: string, opts?: { htmlChunks?: string[] }): Promise<Blob> {
  const chunks = opts?.htmlChunks?.filter(Boolean).length ? opts!.htmlChunks! : [html];
  let pdf: import('jspdf').jsPDF | null = null;
  for (let i = 0; i < chunks.length; i++) {
    pdf = await renderSinglePageHtmlToPdf(chunks[i]!, pdf);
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
