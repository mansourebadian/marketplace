'use server';

import { revalidatePath } from 'next/cache';
import { prisma } from '@/lib/prisma';
import { requireAdminSession } from '@/lib/admin-auth';
import { randomUUID } from 'node:crypto';

export async function changeAccountStatus(formData: FormData) {
  if (!await requireAdminSession()) throw new Error('Unauthorized');
  const type = formData.get('type');
  const id = formData.get('id');
  const active = formData.get('active');
  if (typeof id !== 'string' || !id || id.length > 100 || !['business', 'customer'].includes(String(type)) || !['true', 'false'].includes(String(active))) throw new Error('Invalid request');
  const isActive = active === 'true';
  if (type === 'business') {
    await prisma.business.updateMany({ where: { id, deletedAt: null }, data: { isActive } });
  } else {
    await prisma.$transaction(async tx => {
      const updated = await tx.user.updateMany({ where: { id, role: 'CUSTOMER', deletedAt: null }, data: { isActive } });
      if (updated.count && !isActive) await tx.session.deleteMany({ where: { userId: id } });
    });
  }
  revalidatePath('/admin');
  revalidatePath('/');
  revalidatePath('/search');
}

export async function deleteSupportAccount(type: string, id: string): Promise<{ error?: string }> {
  if (!await requireAdminSession()) return { error: 'نشست مدیریت منقضی شده است. دوباره وارد شوید.' };
  if (!['business', 'customer'].includes(type) || typeof id !== 'string' || !id || id.length > 100) return { error: 'درخواست معتبر نیست.' };
  try {
    const result = await prisma.$transaction(async tx => {
      if (type === 'business') {
        const business = await tx.business.findFirst({ where: { id, deletedAt: null }, select: { id: true, ownerId: true } });
        if (!business) return { error: 'کسب‌وکار پیدا نشد.' };
        const [reservations, payments, partialPayments] = await Promise.all([
          tx.businessReservation.count({ where: { businessId: id, status: { notIn: ['COMPLETED', 'CANCELLED', 'NO_SHOW'] }, appointmentStatus: { notIn: ['COMPLETED', 'CANCELLED', 'NO_SHOW'] } } }),
          tx.sepPaymentAttempt.count({ where: { businessId: id, status: { notIn: ['PAID', 'FAILED'] } } }),
          tx.sepPaymentAttempt.findMany({ where: { businessId: id, status: 'PAID', reservationId: { not: null } }, select: { reservationId: true, amountToman: true } }),
        ]);
        if (reservations || payments || await hasIncompletePayments(tx, partialPayments)) return { error: 'این کسب‌وکار نوبت تکمیل‌نشده یا پرداخت ناتمام دارد.' };
        await tx.business.update({ where: { id }, data: { isActive: false, deletedAt: new Date() } });
        await tx.user.update({ where: { id: business.ownerId }, data: { isActive: false } });
        await tx.session.deleteMany({ where: { userId: business.ownerId } });
      } else {
        const customer = await tx.user.findFirst({ where: { id, role: 'CUSTOMER', deletedAt: null }, select: { id: true, email: true, business: { select: { id: true } } } });
        if (!customer) return { error: 'مشتری پیدا نشد.' };
        if (customer.business) return { error: 'این حساب به یک کسب‌وکار متصل است و حذف مشتری امکان‌پذیر نیست.' };
        const [reservations, bookings, payments, partialPayments] = await Promise.all([
          tx.businessReservation.count({ where: { customerId: id, status: { notIn: ['COMPLETED', 'CANCELLED', 'NO_SHOW'] }, appointmentStatus: { notIn: ['COMPLETED', 'CANCELLED', 'NO_SHOW'] } } }),
          tx.booking.count({ where: { userId: id, status: { notIn: ['COMPLETED', 'CANCELLED', 'NO_SHOW'] } } }),
          tx.sepPaymentAttempt.count({ where: { customerId: id, status: { notIn: ['PAID', 'FAILED'] } } }),
          tx.sepPaymentAttempt.findMany({ where: { customerId: id, status: 'PAID', reservationId: { not: null } }, select: { reservationId: true, amountToman: true } }),
        ]);
        if (reservations || bookings || payments || await hasIncompletePayments(tx, partialPayments)) return { error: 'این مشتری نوبت تکمیل‌نشده یا پرداخت ناتمام دارد.' };
        await tx.phoneChallenge.deleteMany({ where: { linkUserId: id } });
        await tx.emailChallenge.deleteMany({ where: { email: customer.email } });
        await tx.businessClientPhoto.deleteMany({ where: { customerId: id } });
        await tx.session.deleteMany({ where: { userId: id } });
        await tx.account.deleteMany({ where: { userId: id } });
        await tx.user.update({ where: { id }, data: { isActive: false, deletedAt: new Date(), email: `${randomUUID()}@deleted.invalid`, phone: null } });
      }
      return {};
    }, { isolationLevel: 'Serializable' });
    if ('error' in result) return result;
    revalidatePath('/admin');
    revalidatePath('/');
    revalidatePath('/search');
    return {};
  } catch (error) {
    console.error('Support account deletion failed', error);
    return { error: 'حذف انجام نشد. لطفاً دوباره تلاش کنید.' };
  }
}

async function hasIncompletePayments(tx: import('@prisma/client').Prisma.TransactionClient, attempts: { reservationId: string | null; amountToman: number }[]) {
  const amounts = new Map<string, number>();
  for (const attempt of attempts) if (attempt.reservationId) amounts.set(attempt.reservationId, (amounts.get(attempt.reservationId) ?? 0) + attempt.amountToman);
  if (!amounts.size) return false;
  const reservations = await tx.businessReservation.findMany({ where: { id: { in: [...amounts.keys()] } }, select: { id: true, total: true } });
  return reservations.some(reservation => (amounts.get(reservation.id) ?? 0) < reservation.total);
}
