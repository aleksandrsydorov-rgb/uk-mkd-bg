/**
 * Announcements admin presentation helpers.
 * Current model: insert publishes immediately; archive hides from owners.
 */

export type AnnouncementStatus = 'published' | 'archived';

export function announcementStatus(row?: {
  id?: number | null;
  created_at?: string | null;
  archived_at?: string | null;
}): AnnouncementStatus {
  return row?.archived_at ? 'archived' : 'published';
}

export function announcementStatusLabelKey(status: AnnouncementStatus): string {
  return status === 'archived' ? 'admin.annStatusArchived' : 'admin.annStatusPublished';
}

export function announcementStatusTone(
  status: AnnouncementStatus,
): 'success' | 'info' | 'neutral' {
  return status === 'archived' ? 'neutral' : 'info';
}

export function announcementBodyPreview(
  body: string | null | undefined,
  maxChars = 140,
): string {
  const text = String(body ?? '')
    .replace(/\s+/g, ' ')
    .trim();
  if (text.length <= maxChars) return text;
  return `${text.slice(0, Math.max(0, maxChars - 1)).trimEnd()}…`;
}

export function validateAnnouncementInput(input: {
  title: string;
  body: string;
}): { ok: true } | { ok: false; errorKey: string } {
  if (!String(input.title ?? '').trim()) {
    return { ok: false, errorKey: 'admin.annErrTitle' };
  }
  if (!String(input.body ?? '').trim()) {
    return { ok: false, errorKey: 'admin.annErrBody' };
  }
  return { ok: true };
}

export function formatAnnouncementReadStats(
  readCount: number,
  audienceCount: number,
): { read: number; audience: number; label: string } {
  const read = Math.max(0, Math.floor(readCount) || 0);
  const audience = Math.max(0, Math.floor(audienceCount) || 0);
  return { read, audience, label: `${read} / ${audience}` };
}
