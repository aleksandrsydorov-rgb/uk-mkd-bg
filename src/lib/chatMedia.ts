/** Chat attachments (images, docs, video) — keep in sync with storage.buckets chat-files. */
export const MAX_CHAT_FILE_BYTES = 25 * 1024 * 1024;

export const CHAT_FILE_ACCEPT =
  'image/*,video/mp4,video/webm,video/quicktime,.mp4,.webm,.mov,.pdf,.doc,.docx,.xls,.xlsx,.txt';

export function isImageAttachment(url: string, fileName?: string | null) {
  const source = (fileName || url).split('?')[0].toLowerCase();
  return /\.(png|jpe?g|gif|webp|heic|bmp)$/.test(source);
}

export function isVideoAttachment(url: string, fileName?: string | null) {
  const source = (fileName || url).split('?')[0].toLowerCase();
  return /\.(mp4|webm|mov|m4v|ogv)$/.test(source);
}

export function chatPreviewText(message: string, fileName?: string | null, photoUrl?: string | null) {
  const text = message.trim();
  if (text) return text;
  if (fileName?.trim()) return fileName;
  if (photoUrl) return '📎';
  return '';
}
