import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@/lib/database.types';
import { MAX_CHAT_FILE_BYTES } from '@/lib/chatMedia';

export const REQUEST_PHOTOS_BUCKET = 'request-photos';
export const CHAT_FILES_BUCKET = 'chat-files';
export const EXPENSE_RECEIPTS_BUCKET = 'uk-expense-receipts';
export const POLL_IMAGES_BUCKET = 'poll-images';
export const INVENTORY_DOCUMENTS_BUCKET = 'inventory-documents';
export const COMPLEX_BRANDING_BUCKET = 'complex-branding';
export const ANNOUNCEMENT_ATTACHMENTS_BUCKET = 'announcement-attachments';
export const OWNER_DEPOSIT_ATTACHMENTS_BUCKET = 'owner-deposit-attachments';

export const MAX_PRIVATE_UPLOAD_BYTES = 10 * 1024 * 1024;
export const MAX_INVENTORY_UPLOAD_BYTES = 20 * 1024 * 1024;
export const MAX_COMPLEX_LOGO_BYTES = 2 * 1024 * 1024;
export const MAX_ANNOUNCEMENT_ATTACHMENT_BYTES = 10 * 1024 * 1024;

const IMAGE_MIMES = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/gif',
  'image/heic',
  'image/heif',
  'image/bmp',
]);

const CHAT_MIMES = new Set([
  ...IMAGE_MIMES,
  'application/pdf',
  'application/msword',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.ms-excel',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'text/plain',
  'video/mp4',
  'video/webm',
  'video/quicktime',
  'video/x-msvideo',
  'video/3gpp',
]);

export class PrivateUploadValidationError extends Error {
  readonly reason: 'type' | 'size';

  constructor(reason: 'type' | 'size') {
    super(reason === 'size' ? 'upload_size' : 'upload_type');
    this.name = 'PrivateUploadValidationError';
    this.reason = reason;
  }
}

export function messageForUploadError(error: unknown, typeMsg: string, sizeMsg: string) {
  if (error instanceof PrivateUploadValidationError) {
    return error.reason === 'size' ? sizeMsg : typeMsg;
  }
  return null;
}

function normalizedMime(file: File) {
  return file.type.toLowerCase().split(';')[0].trim();
}

const BRANDING_IMAGE_MIMES = new Set([
  'image/png',
  'image/jpeg',
  'image/webp',
  'image/gif',
]);

const ANNOUNCEMENT_ATTACHMENT_MIMES = new Set([
  'application/pdf',
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/gif',
]);

export function privateUploadRejectReason(bucket: string, file: File): 'type' | 'size' | null {
  if (bucket === INVENTORY_DOCUMENTS_BUCKET) {
    if (file.size > MAX_INVENTORY_UPLOAD_BYTES) return 'size';
    return CHAT_MIMES.has(normalizedMime(file)) ? null : 'type';
  }
  if (bucket === COMPLEX_BRANDING_BUCKET) {
    if (file.size > MAX_COMPLEX_LOGO_BYTES) return 'size';
    return BRANDING_IMAGE_MIMES.has(normalizedMime(file)) ? null : 'type';
  }
  if (bucket === ANNOUNCEMENT_ATTACHMENTS_BUCKET) {
    if (file.size > MAX_ANNOUNCEMENT_ATTACHMENT_BYTES) return 'size';
    return ANNOUNCEMENT_ATTACHMENT_MIMES.has(normalizedMime(file)) ? null : 'type';
  }
  if (bucket === OWNER_DEPOSIT_ATTACHMENTS_BUCKET) {
    if (file.size > MAX_PRIVATE_UPLOAD_BYTES) return 'size';
    const mime = normalizedMime(file);
    if (IMAGE_MIMES.has(mime) || mime === 'application/pdf') return null;
    return 'type';
  }
  if (bucket === CHAT_FILES_BUCKET) {
    if (file.size > MAX_CHAT_FILE_BYTES) return 'size';
    return CHAT_MIMES.has(normalizedMime(file)) ? null : 'type';
  }
  if (file.size > MAX_PRIVATE_UPLOAD_BYTES) return 'size';
  const mime = normalizedMime(file);
  if (bucket === EXPENSE_RECEIPTS_BUCKET) {
    if (IMAGE_MIMES.has(mime) || mime === 'application/pdf') return null;
    return 'type';
  }
  if (bucket === POLL_IMAGES_BUCKET) {
    if (IMAGE_MIMES.has(mime) || mime === 'application/pdf') return null;
    return 'type';
  }
  if (bucket === REQUEST_PHOTOS_BUCKET) {
    return IMAGE_MIMES.has(mime) ? null : 'type';
  }
  return null;
}

const UUID_FILE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.[a-z0-9]{1,8}$/i;

export function storageExtension(fileName: string) {
  const dot = fileName.lastIndexOf('.');
  if (dot < 0 || dot === fileName.length - 1) return 'bin';
  const raw = fileName.slice(dot + 1).toLowerCase().replace(/[^a-z0-9]/g, '');
  if (raw.length < 1 || raw.length > 8) return 'bin';
  return raw;
}

function objectFileName(fileName: string) {
  return `${crypto.randomUUID()}.${storageExtension(fileName)}`;
}

export function requestPhotoPath(propertyId: number, fileName: string) {
  return `requests/${propertyId}/${objectFileName(fileName)}`;
}

export function chatFilePath(propertyId: number, fileName: string) {
  return `properties/${propertyId}/${objectFileName(fileName)}`;
}

export function expenseReceiptPath(expenseId: number, fileName: string) {
  return `expenses/${expenseId}/${objectFileName(fileName)}`;
}

export function expensePendingReceiptPath(fileName: string) {
  return `expenses/pending/${objectFileName(fileName)}`;
}

export function pollImagePath(pollId: number, fileName: string) {
  return `polls/${pollId}/${objectFileName(fileName)}`;
}

export function securityPhotoPath(propertyId: number, fileName: string) {
  return `security/${propertyId}/${objectFileName(fileName)}`;
}

export function announcementAttachmentPath(announcementId: number, fileName: string) {
  return `announcements/${announcementId}/${objectFileName(fileName)}`;
}

const BUCKET_PREFIXES = [
  EXPENSE_RECEIPTS_BUCKET,
  REQUEST_PHOTOS_BUCKET,
  CHAT_FILES_BUCKET,
  POLL_IMAGES_BUCKET,
  COMPLEX_BRANDING_BUCKET,
  ANNOUNCEMENT_ATTACHMENTS_BUCKET,
  OWNER_DEPOSIT_ATTACHMENTS_BUCKET,
  INVENTORY_DOCUMENTS_BUCKET,
] as const;

/** Strip bucket prefix / legacy public URL; returns object path used by Storage APIs. */
export function normalizeStoredObjectPath(stored: string | null | undefined): string {
  let path = stored?.trim() ?? '';
  if (!path || path.includes('..')) return '';

  if (/^https?:\/\//i.test(path)) {
    try {
      const u = new URL(path);
      const m = u.pathname.match(
        /\/storage\/v1\/object\/(?:public|sign|authenticated)\/([^/]+)\/(.+)$/i,
      );
      if (!m?.[2]) return '';
      path = decodeURIComponent(m[2]);
    } catch {
      return '';
    }
  }

  while (path.startsWith('/')) path = path.slice(1);

  for (const bucket of BUCKET_PREFIXES) {
    const prefix = `${bucket}/`;
    if (path.startsWith(prefix)) {
      path = path.slice(prefix.length);
      break;
    }
  }
  return path;
}

export function bucketForStoredPath(stored: string | null | undefined) {
  const path = normalizeStoredObjectPath(stored);
  if (!path) return null;
  const file = path.split('/').pop() ?? '';
  if (!UUID_FILE.test(file)) return null;
  if (/^requests\/[0-9]+\//i.test(path)) return REQUEST_PHOTOS_BUCKET;
  if (/^security\/[0-9]+\//i.test(path)) return REQUEST_PHOTOS_BUCKET;
  if (/^properties\/[0-9]+\//i.test(path)) return CHAT_FILES_BUCKET;
  if (/^expenses\/(?:pending|[0-9]+)\//i.test(path)) return EXPENSE_RECEIPTS_BUCKET;
  if (/^polls\/[0-9]+\//i.test(path)) return POLL_IMAGES_BUCKET;
  if (/^logo\//i.test(path)) return COMPLEX_BRANDING_BUCKET;
  if (/^announcements\/[0-9]+\//i.test(path)) return ANNOUNCEMENT_ATTACHMENTS_BUCKET;
  if (/^deposits\/[0-9]+\//i.test(path)) return OWNER_DEPOSIT_ATTACHMENTS_BUCKET;
  if (/^inventory\/[a-z0-9_-]+\/(asset|stock|session-item|maintenance)\//i.test(path)) {
    return INVENTORY_DOCUMENTS_BUCKET;
  }
  return null;
}

export async function uploadPrivateFile(
  supabase: SupabaseClient<Database>,
  bucket: string,
  path: string,
  file: File,
) {
  const rejected = privateUploadRejectReason(bucket, file);
  if (rejected) throw new PrivateUploadValidationError(rejected);
  const { error } = await supabase.storage.from(bucket).upload(path, file, { upsert: false });
  if (error) throw error;
  return path;
}
