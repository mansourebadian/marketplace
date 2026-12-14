'use server';

import { z } from 'zod';
import { auth } from '@/auth';
import { prisma } from '@/lib/prisma';
import { createTestBookingRecord } from '@/lib/test-booking';
import { revalidatePath } from 'next/cache';
import { requestSepToken, sepProductionConfig, SepTokenRejectedError, tomanToRial } from '@/lib/sep-gateway';
import { sepTransactionKey, signedSepCallbackUrl } from '@/lib/sep-callback-signature';
import { bookingCustomerNames, validBookingName } from '@/lib/booking-customer';

async function customerReadyForBooking(userId: string) {
  const customer = await prisma.user.findFirst({ where: { id: userId, role: 'CUSTOMER', isActive: true, deletedAt: null }, select: { firstName: true, lastName: true, name: true, accounts: { where: { provider: 'phone' }, select: { id: true }, take: 1 } } });
  if (!customer) return 'برای ثبت رزرو وارد حساب مشتری فعال شوید.';
  if (!customer.accounts.length) return 'شماره موبایل خود را تأیید کنید.';
  const names = bookingCustomerNames(customer);
  if (!validBookingName(names.firstName) || !validBookingName(names.lastName)) return 'برای ثبت نوبت، نام و نام خانوادگی خود را کامل کنید.';
  return null;
}

const inputSchema = z.object({
  businessId: z.string().min(1).max(36),
  requestId: z.string().uuid(),
  start: z.number().int().safe().positive().max(253402300799999),
  firstVisit: z.boolean(),
  note: z.string().max(1000),
  services: z.array(z.object({ id: z.string().min(1).max(36), memberKey: z.string().min(1).max(36) })).min(1).max(50),
});

export async function createTestBooking(input: unknown): Promise<{ id?: string; error?: string }> {
  if (process.env.NODE_ENV !== 'development' || process.env.BOOKING_TEST_PAYMENTS !== '1') return { error: 'پرداخت آزمایشی در این محیط فعال نیست.' };
  const parsed = inputSchema.safeParse(input);
  if (!parsed.success || new Set(parsed.data.services.map(service => service.id)).size !== parsed.data.services.length) return { error: 'اطلاعات رزرو معتبر نیست.' };
  const session = await auth();
  if (!session?.user?.id) return { error: 'برای ثبت رزرو دوباره وارد حساب خود شوید.' };
  const customerId = session.user.id;
  const profileError = await customerReadyForBooking(customerId);
  if (profileError) return { error: profileError };
  const result = await createTestBookingRecord(parsed.data, customerId);
  if (result.id) revalidatePath('/');
  return result;
}

export async function createPayAtVenueBooking(input: unknown): Promise<{ id?: string; error?: string }> {
  const parsed = inputSchema.safeParse(input);
  if (!parsed.success || new Set(parsed.data.services.map(service => service.id)).size !== parsed.data.services.length) return { error: 'اطلاعات رزرو معتبر نیست.' };
  const session = await auth();
  if (!session?.user?.id) return { error: 'برای ثبت رزرو دوباره وارد حساب خود شوید.' };
  const profileError = await customerReadyForBooking(session.user.id);
  if (profileError) return { error: profileError };
  const result = await createTestBookingRecord(parsed.data, session.user.id, 'CONFIRMED');
  if (result.id) revalidatePath('/');
  return result;
}

export async function createOnlineBooking(input: unknown, paymentKind: 'FULL' | 'DEPOSIT'): Promise<{ token?: string; paymentUrl?: string; error?: string; retryable?: boolean }> {
  const config = sepProductionConfig();
  const secret = process.env.SEP_CALLBACK_SECRET ?? '';
  if (!config || secret.length < 32) return { error: 'درگاه پرداخت آنلاین هنوز آماده نیست.' };
  const parsed = inputSchema.safeParse(input);
  if (!parsed.success || !['FULL', 'DEPOSIT'].includes(paymentKind) || new Set(parsed.data.services.map(service => service.id)).size !== parsed.data.services.length) return { error: 'اطلاعات رزرو معتبر نیست.' };
  const session = await auth();
  if (!session?.user?.id || session.user.role !== 'CUSTOMER') return { error: 'برای ثبت رزرو وارد حساب مشتری شوید.' };
  const profileError = await customerReadyForBooking(session.user.id);
  if (profileError) return { error: profileError };
  const reservation = await createTestBookingRecord(parsed.data, session.user.id, 'PENDING_PAYMENT', config.terminalId, paymentKind);
  if (!reservation.id) return { error: reservation.error || 'ایجاد رزرو انجام نشد.' };
  const attempt = await prisma.sepPaymentAttempt.findUnique({ where: { requestId: parsed.data.requestId } });
  if (!attempt || attempt.customerId !== session.user.id || attempt.reservationId !== reservation.id) return { error: 'درخواست پرداخت معتبر نیست.' };
  const claimed = await prisma.sepPaymentAttempt.updateMany({ where: { id: attempt.id, status: 'CREATED' }, data: { status: 'TOKEN_REQUESTING' } });
  if (claimed.count !== 1) return { error: attempt.status === 'TOKEN_REQUESTING' ? 'درخواست پرداخت در حال بررسی است؛ کمی بعد دوباره تلاش کنید.' : 'وضعیت پرداخت قبلی نیاز به بررسی دارد؛ با پشتیبانی تماس بگیرید.' };
  let token: string;
  try {
    const callbackUrl = signedSepCallbackUrl(config.callbackUrl, attempt.requestId, secret);
    token = await requestSepToken({ ...config, callbackUrl }, attempt.requestId, tomanToRial(attempt.amountToman), fetch, sepTransactionKey(attempt.requestId, secret));
  } catch (error) {
    console.error('SEP token request failed', error);
    try {
      await prisma.$transaction(async tx => {
        const released = await tx.sepPaymentAttempt.updateMany({ where: { id: attempt.id, status: 'TOKEN_REQUESTING', reference: null }, data: { status: 'FAILED' } });
        if (released.count !== 1) throw new Error('Payment attempt state changed');
        const cancelled = await tx.businessReservation.updateMany({ where: { id: reservation.id, status: 'PENDING_PAYMENT' }, data: { status: 'CANCELLED' } });
        if (cancelled.count !== 1) throw new Error('Reservation state changed');
      });
    } catch (releaseError) {
      console.error('SEP failed attempt release failed', releaseError);
      return { error: 'وضعیت رزرو نیاز به بررسی دارد؛ با پشتیبانی تماس بگیرید.' };
    }
    if (error instanceof SepTokenRejectedError) return { retryable: true, error: `درگاه درخواست پرداخت را نپذیرفت${error.code ? ` (کد ${error.code})` : ''}${error.description ? `: ${error.description}` : '.'}` };
    return { retryable: true, error: 'ارتباط با درگاه برقرار نشد. لطفاً دوباره تلاش کنید.' };
  }
  try {
    const updated = await prisma.sepPaymentAttempt.updateMany({ where: { id: attempt.id, status: 'TOKEN_REQUESTING' }, data: { status: 'PENDING' } });
    if (updated.count !== 1) throw new Error('Payment attempt state changed');
    return { token, paymentUrl: config.paymentUrl };
  } catch (error) {
    console.error('SEP payment state update failed', error);
    return { error: 'دریافت درگاه انجام نشد. وضعیت رزرو را با پشتیبانی بررسی کنید.' };
  }
}
