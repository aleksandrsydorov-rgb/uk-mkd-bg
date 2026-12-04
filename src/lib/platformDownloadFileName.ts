/**
 * Browser download file names: prefix / replace legacy `mkd-` with the complex name.
 * ComplexBrandingProvider keeps the name in sync for all export helpers.
 */

let complexNameForDownloads = '';

export function setPlatformDownloadComplexName(name: string | null | undefined) {
  complexNameForDownloads = String(name ?? '').trim();
}

export function getPlatformDownloadComplexName() {
  return complexNameForDownloads;
}

/** Strip characters illegal in Windows / common FS file names. */
export function sanitizeDownloadFileNamePart(raw: string): string {
  const cleaned = String(raw ?? '')
    .trim()
    .replace(/[<>:"/\\|?*\u0000-\u001f]+/g, '')
    .replace(/\s+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^\.+|\.+$/g, '');
  return cleaned.slice(0, 80);
}

function complexSlug(): string {
  return sanitizeDownloadFileNamePart(complexNameForDownloads) || 'mkd';
}

/**
 * Build the final download file name from a stem or full name with extension.
 * - `mkd-summary-2026.xlsx` → `{Complex}-summary-2026.xlsx`
 * - `protokol-pokana.pdf` → `{Complex}-protokol-pokana.pdf`
 */
export function platformDownloadFileName(rawName: string): string {
  const input = String(rawName ?? '').trim() || 'download';
  const base = input.replace(/^.*[\\/]/, '');
  const extMatch = base.match(/(\.[A-Za-z0-9]{1,8})$/);
  const ext = extMatch?.[1] ?? '';
  let stem = ext ? base.slice(0, -ext.length) : base;
  stem = sanitizeDownloadFileNamePart(stem) || 'download';

  const slug = complexSlug();
  const slugLower = slug.toLowerCase();

  if (/^mkd-/i.test(stem)) {
    stem = `${slug}-${stem.slice(4)}`;
  } else if (!stem.toLowerCase().startsWith(`${slugLower}-`) && stem.toLowerCase() !== slugLower) {
    stem = `${slug}-${stem}`;
  }

  return `${stem}${ext}`;
}
