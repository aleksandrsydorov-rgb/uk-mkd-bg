'use client';

import { isImageAttachment, isVideoAttachment } from '@/lib/chatMedia';
import {
  SignedStorageImage,
  SignedStorageLink,
  SignedStorageVideo,
} from '@/components/SignedStorageMedia';

export function ChatMedia({
  url,
  fileName,
}: {
  url: string;
  fileName?: string | null;
}) {
  if (isImageAttachment(url, fileName)) {
    return (
      <SignedStorageImage
        stored={url}
        alt={fileName ?? ''}
        className="max-h-56 max-w-full rounded-xl object-cover"
      />
    );
  }

  if (isVideoAttachment(url, fileName)) {
    return (
      <SignedStorageVideo
        stored={url}
        fileName={fileName}
        className="max-h-56 max-w-full rounded-xl bg-black"
      />
    );
  }

  return (
    <SignedStorageLink
      stored={url}
      className="inline-flex max-w-full items-center gap-2 rounded-lg bg-hover px-3 py-2 text-sm hover:bg-hover"
    >
      <span aria-hidden>📎</span>
      <span className="truncate">{fileName?.trim() || '…'}</span>
    </SignedStorageLink>
  );
}
