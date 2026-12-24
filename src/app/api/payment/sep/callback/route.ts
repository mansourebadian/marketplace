import { prisma } from '@/lib/prisma';
import { parseSepCallback, SepGatewayHttpError, SepNetworkError, sepProductionConfig, tomanToRial, verifySepPaymentWithRetry } from '@/lib/sep-gateway';
import { claimSepReservationVerification, failPendingSepReservationPayment, failReversedSepReservationPayment, markSepVerificationForReview, recordSepVerification, settleSepReservationPayment } from '@/lib/sep-settlement';
import { readSepCallbackBody } from '@/lib/sep-callback-body';
import { isSepDefiniteFailure, sepCallbackDiagnostics } from '@/lib/sep-callback-diagnostics';
import { verifySepCallbackSignature, verifySepReservationNumber } from '@/lib/sep-callback-signature';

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
  console.warn('SEP callback received', { method: 'GET', outcome: 'unsupported-method' });
  return unavailable();
}

export async function POST(request: Request) {
  const config = sepProductionConfig();
  if (!config) {
    console.warn('SEP callback received', { method: 'POST', outcome: 'gateway-not-configured' });
    return unavailable();
  }
  const form = await readSepCallbackBody(request);
  if (!form) {
    console.warn('SEP callback received', { method: 'POST', outcome: 'invalid-body' });
    return new Response('Invalid request', { status: 400 });
  }
  const diagnostic = sepCallbackDiagnostics(form);
  const callback = parseSepCallback(form);
  if (!callback || callback.terminalId !== config.terminalId) {
    console.warn('SEP callback received', { method: 'POST', outcome: callback ? 'terminal-mismatch' : 'invalid-fields', ...diagnostic });
    return new Response('Invalid request', { status: 400 });
  }
  const url = new URL(request.url);
  const signatures = url.searchParams.getAll('signature');
  const secret = process.env.SEP_CALLBACK_SECRET ?? '';
  const requestId = signatures.length === 0 ? verifySepReservationNumber(callback.reservationNumber, secret) : signatures.length === 1 && verifySepCallbackSignature(callback.reservationNumber, signatures[0], secret) ? callback.reservationNumber : null;
  if (!requestId) {
    console.warn('SEP callback received', { method: 'POST', outcome: 'invalid-reservation-signature', ...diagnostic });
    return new Response('Invalid request', { status: 400 });
  }
  let stage = 'find-attempt';
  try {
    const attempt = await prisma.sepPaymentAttempt.findUnique({ where: { requestId } });
    if (!attempt || attempt.terminalId !== callback.terminalId) {
      console.warn('SEP callback received', { requestId, outcome: 'attempt-not-found-or-terminal-mismatch', ...diagnostic });
      return new Response('Invalid request', { status: 400 });
    }
    console.info('SEP callback received', { requestId, outcome: callback.state === 'OK' && callback.referenceNumber ? 'verify' : 'not-verified', attemptStatus: attempt.status, ...diagnostic });
    if (isSepDefiniteFailure(form)) {
      stage = 'release-failed-payment';
      const released = await failPendingSepReservationPayment(attempt.id);
      console.info('SEP failed payment release', { requestId, released, state: diagnostic.state, status: diagnostic.status });
      if (released) return resultPage(callback.state === 'CanceledByUser' ? 'پرداخت لغو شد و نوبت ثبت نشد. زمان انتخاب‌شده آزاد شد.' : 'پرداخت ناموفق بود و نوبت ثبت نشد. زمان انتخاب‌شده آزاد شد.');
      return resultPage('وضعیت پرداخت نیاز به بررسی دارد؛ با پشتیبانی تماس بگیرید.', 409);
    }
    if (callback.state !== 'OK' || !callback.referenceNumber) return resultPage('پرداخت تأیید نشده است. وضعیت پرداخت و نوبت را از پشتیبانی پیگیری کنید.');
    stage = 'claim-verification';
    const claim = await claimSepReservationVerification(attempt.id, callback.referenceNumber);
    if (claim === 'paid') return resultPage('پرداخت و رزرو شما قبلاً ثبت شده است.');
    if (claim === 'review') {
      const current = await prisma.sepPaymentAttempt.findUnique({ where: { id: attempt.id }, select: { status: true } });
      console.warn('SEP callback requires review', { requestId, stage, attemptStatus: current?.status });
      return resultPage('وضعیت پرداخت نیاز به بررسی دارد. با پشتیبانی تماس بگیرید.', 409);
    }
    if (claim === 'claimed') {
      stage = 'verify-with-sep';
      let verified: boolean;
      const verification = { resultCode: null as number | null };
      try {
        verified = await verifySepPaymentWithRetry(config, callback.referenceNumber, tomanToRial(attempt.amountToman), fetch, undefined, diagnostic => {
          verification.resultCode = diagnostic.resultCode;
          console.info('SEP verification response', { requestId, ...diagnostic });
        });
      } catch (error) {
        if (!(error instanceof SepNetworkError)) await markSepVerificationForReview(attempt.id, callback.referenceNumber);
        throw error;
      }
      if (!verified) {
        if (verification.resultCode === 5) {
          stage = 'release-reversed-payment';
          if (await failReversedSepReservationPayment(attempt.id, callback.referenceNumber)) return resultPage('پرداخت برگشت خورده است و نوبت ثبت نشد. زمان انتخاب‌شده آزاد شد.');
        }
        stage = 'mark-review';
        await markSepVerificationForReview(attempt.id, callback.referenceNumber);
        return resultPage('پرداخت تأیید نشد؛ وضعیت آن را از پشتیبانی پیگیری کنید.', 409);
      }
      stage = 'record-verification';
      if (!await recordSepVerification(attempt.id, callback.referenceNumber)) {
        console.warn('SEP callback requires review', { requestId, stage });
        return resultPage('وضعیت پرداخت نیاز به بررسی دارد. با پشتیبانی تماس بگیرید.', 409);
      }
    }
    stage = 'settle-reservation';
    const result = await settleSepReservationPayment(attempt.id, callback.referenceNumber);
    if (result !== 'paid') {
      console.warn('SEP callback requires review', { requestId, stage });
      return resultPage('پرداخت نیاز به بررسی دارد؛ با پشتیبانی تماس بگیرید.', 409);
    }
    return resultPage('پرداخت و رزرو شما ثبت شد.');
  } catch (error) {
    const details = error instanceof Error ? { name: error.name, code: 'code' in error && typeof error.code === 'string' ? error.code : undefined, httpStatus: error instanceof SepGatewayHttpError ? error.status : undefined, causeCode: error instanceof SepNetworkError && error.cause && typeof error.cause === 'object' && 'code' in error.cause && typeof error.cause.code === 'string' ? error.cause.code : undefined } : { name: 'UnknownError' };
    console.error('SEP callback settlement failed', { requestId, stage, ...details });
    return resultPage('وضعیت پرداخت نیاز به بررسی دارد؛ با پشتیبانی تماس بگیرید.', 503);
  }
}
