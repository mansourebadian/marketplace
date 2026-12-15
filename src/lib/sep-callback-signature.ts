import { createHmac, timingSafeEqual } from 'node:crypto';

export function sepCallbackSignature(requestId: string, secret: string): string {
  if (!/^[A-Za-z0-9_-]{1,36}$/.test(requestId) || secret.length < 32) throw new Error('Invalid callback signature input');
  return createHmac('sha256', secret).update(`sep-callback:${requestId}`).digest('hex');
}

export function sepTransactionKey(requestId: string, secret: string): string {
  if (!/^[A-Za-z0-9_-]{1,36}$/.test(requestId) || secret.length < 32) throw new Error('Invalid transaction key input');
  return createHmac('sha256', secret).update(`sep-transaction:${requestId}`).digest('hex');
}

export function sepReservationNumber(requestId: string, secret: string): string {
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(requestId) || secret.length < 32) throw new Error('Invalid reservation number input');
  const encoded = Buffer.from(requestId.replace(/-/g, ''), 'hex').toString('base64url');
  const signature = createHmac('sha256', secret).update(`sep-reservation:${requestId}`).digest('base64url').slice(0, 14);
  return encoded + signature;
}

export function verifySepReservationNumber(value: string, secret: string): string | null {
  if (!/^[A-Za-z0-9_-]{36}$/.test(value) || secret.length < 32) return null;
  const bytes = Buffer.from(value.slice(0, 22), 'base64url');
  if (bytes.length !== 16 || bytes.toString('base64url') !== value.slice(0, 22)) return null;
  const hex = bytes.toString('hex');
  const requestId = `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
  const expected = Buffer.from(sepReservationNumber(requestId, secret));
  const actual = Buffer.from(value);
  return timingSafeEqual(expected, actual) ? requestId : null;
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
