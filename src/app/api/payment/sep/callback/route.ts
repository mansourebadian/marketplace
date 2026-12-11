import { prisma } from '@/lib/prisma';
import { parseSepCallback, sepProductionConfig, tomanToRial, verifySepPayment } from '@/lib/sep-gateway';
import { claimSepReservationVerification, recordSepVerification, settleSepReservationPayment } from '@/lib/sep-settlement';
import { readSepCallbackBody } from '@/lib/sep-callback-body';
import { sepTransactionKey, verifySepCallbackSignature } from '@/lib/sep-callback-signature';

function unavailable() {
  return new Response('درگاه پرداخت هنوز راه‌اندازی نشده است. وضعیت پرداخت را از پشتیبانی پیگیری کنید.', {
    status: 503,
    headers: {
      'Content-Type': 'text/plain; charset=utf-8',
      'Cache-Control': 'no-store',
    },
  });
}

export function GET() {
  return unavailable();
}

export async function POST(request: Request) {
  const config = sepProductionConfig();
  if (!config) return unavailable();
  const form = await readSepCallbackBody(request);
  if (!form) return new Response('Invalid request', { status: 400 });
  const callback = parseSepCallback(form);
  if (!callback || callback.terminalId !== config.terminalId) return new Response('Invalid request', { status: 400 });
  const url = new URL(request.url);
  const signatures = url.searchParams.getAll('signature');
  if (signatures.length !== 1 || !verifySepCallbackSignature(callback.reservationNumber, signatures[0], process.env.SEP_CALLBACK_SECRET ?? '')) return new Response('Invalid request', { status: 400 });
  try {
    const attempt = await prisma.sepPaymentAttempt.findUnique({ where: { requestId: callback.reservationNumber } });
    if (!attempt || attempt.terminalId !== callback.terminalId) return new Response('Invalid request', { status: 400 });
    if (callback.state !== 'OK' || !callback.referenceNumber) return new Response('پرداخت تأیید نشده است. وضعیت آن را از پشتیبانی پیگیری کنید.', { status: 200, headers: { 'Cache-Control': 'no-store' } });
    const claim = await claimSepReservationVerification(attempt.id, callback.referenceNumber);
    if (claim === 'paid') return new Response('پرداخت قبلاً ثبت شده است.', { headers: { 'Cache-Control': 'no-store' } });
    if (claim === 'review') return new Response('وضعیت پرداخت نیاز به بررسی دارد.', { status: 409, headers: { 'Cache-Control': 'no-store' } });
    if (claim === 'claimed') {
      const verified = await verifySepPayment(config, callback.referenceNumber, tomanToRial(attempt.amountToman), fetch, sepTransactionKey(attempt.requestId, process.env.SEP_CALLBACK_SECRET ?? ''));
      if (!verified) return new Response('پرداخت تأیید نشد؛ وضعیت آن را از پشتیبانی پیگیری کنید.', { status: 409, headers: { 'Cache-Control': 'no-store' } });
      if (!await recordSepVerification(attempt.id, callback.referenceNumber)) return new Response('وضعیت پرداخت نیاز به بررسی دارد.', { status: 409, headers: { 'Cache-Control': 'no-store' } });
    }
    const result = await settleSepReservationPayment(attempt.id, callback.referenceNumber);
    if (result !== 'paid') return new Response('پرداخت نیاز به بررسی دارد؛ با پشتیبانی تماس بگیرید.', { status: 409, headers: { 'Cache-Control': 'no-store' } });
    return new Response('پرداخت و رزرو شما ثبت شد.', { headers: { 'Cache-Control': 'no-store' } });
  } catch (error) {
    console.error('SEP callback settlement failed', error);
    return new Response('وضعیت پرداخت نیاز به بررسی دارد؛ با پشتیبانی تماس بگیرید.', { status: 503, headers: { 'Cache-Control': 'no-store' } });
  }
}
