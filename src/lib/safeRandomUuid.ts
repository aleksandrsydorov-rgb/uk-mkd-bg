/**
 * crypto.randomUUID() is secure-context only (HTTPS or localhost).
 * LAN stands on http://10.x / http://192.168.x need a fallback or admin mounts crash.
 */
export function safeRandomUUID(): string {
  try {
    if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
      return crypto.randomUUID();
    }
  } catch {
    /* insecure context */
  }
  // RFC4122-ish v4 fallback (idempotency / UI keys only — not for crypto secrets).
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    const v = c === 'x' ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}

/** Inline before React: patch crypto.randomUUID on insecure LAN origins. */
export function randomUuidPolyfillInlineScript(): string {
  return `(function(){try{var c=globalThis.crypto;if(!c)return;if(typeof c.randomUUID==='function'){try{c.randomUUID();return;}catch(e){}}c.randomUUID=function(){return'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g,function(ch){var r=Math.random()*16|0;var v=ch==='x'?r:(r&0x3|0x8);return v.toString(16);});};}catch(e){}})();`;
}
