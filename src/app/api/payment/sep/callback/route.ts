import { prisma } from '@/lib/prisma';
import { parseSepCallback, SepNetworkError, sepProductionConfig, tomanToRial, verifySepPaymentWithRetry } from '@/lib/sep-gateway';
import { claimSepReservationVerification, markSepVerificationForReview, recordSepVerification, settleSepReservationPayment } from '@/lib/sep-settlement';
import { readSepCallbackBody } from '@/lib/sep-callback-body';
import { sepTransactionKey, verifySepCallbackSignature, verifySepReservationNumber } from '@/lib/sep-callback-signature';

function resultPage(message: string, status = 200) {
  return new Response(`<!doctype html><html lang="fa" dir="rtl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>نتیجه پرداخت | آرینو</title></head><body style="font-family:sans-serif;max-width:36rem;margin:5rem auto;padding:1rem;line-height:2;text-align:center"><h1>نتیجه پرداخت</h1><p>${message}</p><a href="/activities">مشاهده نوبت‌ها</a></body></html>`, { status, headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' } });
}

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
  const secret = process.env.SEP_CALLBACK_SECRET ?? '';
  const requestId = signatures.length === 0 ? verifySepReservationNumber(callback.reservationNumber, secret) : signatures.length === 1 && verifySepCallbackSignature(callback.reservationNumber, signatures[0], secret) ? callback.reservationNumber : null;
  if (!requestId) return new Response('Invalid request', { status: 400 });
  try {
    const attempt = await prisma.sepPaymentAttempt.findUnique({ where: { requestId } });
    if (!attempt || attempt.terminalId !== callback.terminalId) return new Response('Invalid request', { status: 400 });
    if (callback.state !== 'OK' || !callback.referenceNumber) return resultPage('پرداخت تأیید نشده است. وضعیت پرداخت و نوبت را از پشتیبانی پیگیری کنید.');
    const claim = await claimSepReservationVerification(attempt.id, callback.referenceNumber);
    if (claim === 'paid') return resultPage('پرداخت و رزرو شما قبلاً ثبت شده است.');
    if (claim === 'review') return resultPage('وضعیت پرداخت نیاز به بررسی دارد. با پشتیبانی تماس بگیرید.', 409);
    if (claim === 'claimed') {
      let verified: boolean;
      try {
        verified = await verifySepPaymentWithRetry(config, callback.referenceNumber, tomanToRial(attempt.amountToman), fetch, sepTransactionKey(attempt.requestId, process.env.SEP_CALLBACK_SECRET ?? ''));
      } catch (error) {
        if (!(error instanceof SepNetworkError)) await markSepVerificationForReview(attempt.id, callback.referenceNumber);
        throw error;
      }
      if (!verified) {
        await markSepVerificationForReview(attempt.id, callback.referenceNumber);
        return resultPage('پرداخت تأیید نشد؛ وضعیت آن را از پشتیبانی پیگیری کنید.', 409);
      }
      if (!await recordSepVerification(attempt.id, callback.referenceNumber)) return resultPage('وضعیت پرداخت نیاز به بررسی دارد. با پشتیبانی تماس بگیرید.', 409);
    }
    const result = await settleSepReservationPayment(attempt.id, callback.referenceNumber);
    if (result !== 'paid') return resultPage('پرداخت نیاز به بررسی دارد؛ با پشتیبانی تماس بگیرید.', 409);
    return resultPage('پرداخت و رزرو شما ثبت شد.');
  } catch (error) {
    console.error('SEP callback settlement failed', error);
    return resultPage('وضعیت پرداخت نیاز به بررسی دارد؛ با پشتیبانی تماس بگیرید.', 503);
  }
}
