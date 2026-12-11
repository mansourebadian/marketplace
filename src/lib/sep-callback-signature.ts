import { createHmac, timingSafeEqual } from 'node:crypto';

export function sepCallbackSignature(requestId: string, secret: string): string {
  if (!/^[A-Za-z0-9_-]{1,36}$/.test(requestId) || secret.length < 32) throw new Error('Invalid callback signature input');
  return createHmac('sha256', secret).update(`sep-callback:${requestId}`).digest('hex');
}

export function sepTransactionKey(requestId: string, secret: string): string {
  if (!/^[A-Za-z0-9_-]{1,36}$/.test(requestId) || secret.length < 32) throw new Error('Invalid transaction key input');
  return createHmac('sha256', secret).update(`sep-transaction:${requestId}`).digest('hex');
}

export function signedSepCallbackUrl(callbackUrl: string, requestId: string, secret: string): string {
  const url = new URL(callbackUrl);
  if (url.protocol !== 'https:' || url.username || url.password || url.search || url.hash) throw new Error('Invalid callback URL');
  url.searchParams.set('signature', sepCallbackSignature(requestId, secret));
  return url.href;
}

export function verifySepCallbackSignature(requestId: string, signature: string | null, secret: string): boolean {
  if (!signature || !/^[0-9a-f]{64}$/.test(signature)) return false;
  try {
    const expected = Buffer.from(sepCallbackSignature(requestId, secret), 'hex');
    return timingSafeEqual(expected, Buffer.from(signature, 'hex'));
  } catch {
    return false;
  }
}
