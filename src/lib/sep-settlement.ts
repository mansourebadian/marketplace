import { Prisma } from '@prisma/client';
import { prisma } from '@/lib/prisma';

export async function claimSepReservationVerification(attemptId: string, reference: string): Promise<'claimed' | 'verified' | 'paid' | 'review'> {
  return prisma.$transaction(async tx => {
    const attempt = await tx.sepPaymentAttempt.findUnique({ where: { id: attemptId } });
    if (!attempt) return 'review';
    if (attempt.status === 'PAID') return attempt.reference === reference ? 'paid' : 'review';
    if (attempt.status === 'VERIFIED') return attempt.reference === reference ? 'verified' : 'review';
    if (attempt.status === 'VERIFYING' && attempt.reference === reference) {
      const reclaimed = await tx.sepPaymentAttempt.updateMany({
        where: { id: attempt.id, status: 'VERIFYING', reference, updatedAt: { lte: new Date(Date.now() - 60_000) } },
        data: { status: 'VERIFYING', updatedAt: new Date() },
      });
      return reclaimed.count === 1 ? 'claimed' : 'review';
    }
    if (attempt.status !== 'PENDING' || attempt.reference || !attempt.reservationId || !attempt.customerId) return 'review';

    const usedReference = await tx.sepPaymentAttempt.findFirst({ where: { reference, id: { not: attempt.id } }, select: { id: true } });
    if (usedReference) return 'review';

    const reservation = await tx.businessReservation.findFirst({
      where: { id: attempt.reservationId, businessId: attempt.businessId, customerId: attempt.customerId, status: 'PENDING_PAYMENT', total: { gte: attempt.amountToman }, items: { some: {} } },
      select: { id: true },
    });
    if (!reservation || attempt.amountToman <= 0) return 'review';
    const claimed = await tx.sepPaymentAttempt.updateMany({
      where: { id: attempt.id, status: 'PENDING', reference: null },
      data: { status: 'VERIFYING', reference },
    });
    return claimed.count === 1 ? 'claimed' : 'review';
  }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable, timeout: 15000 });
}

export async function markSepVerificationForReview(attemptId: string, reference: string): Promise<void> {
  await prisma.sepPaymentAttempt.updateMany({
    where: { id: attemptId, status: 'VERIFYING', reference },
    data: { status: 'REVIEW' },
  });
}

export async function failPendingSepReservationPayment(attemptId: string): Promise<boolean> {
  return prisma.$transaction(async tx => {
    const attempt = await tx.sepPaymentAttempt.findUnique({ where: { id: attemptId } });
    if (!attempt || !attempt.reservationId || !attempt.customerId || attempt.reference) return false;
    if (attempt.status === 'FAILED') {
      const reservation = await tx.businessReservation.findFirst({ where: { id: attempt.reservationId, businessId: attempt.businessId, customerId: attempt.customerId, status: 'CANCELLED' }, select: { id: true } });
      return Boolean(reservation);
    }
    if (attempt.status !== 'PENDING') return false;
    const failed = await tx.sepPaymentAttempt.updateMany({ where: { id: attempt.id, status: 'PENDING', reference: null }, data: { status: 'FAILED' } });
    if (failed.count !== 1) return false;
    const cancelled = await tx.businessReservation.updateMany({
      where: { id: attempt.reservationId, businessId: attempt.businessId, customerId: attempt.customerId, status: 'PENDING_PAYMENT' },
      data: { status: 'CANCELLED' },
    });
    if (cancelled.count !== 1) throw new Error('Reservation cancellation conflict');
    return true;
  }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable, timeout: 15000 });
}

export async function failReversedSepReservationPayment(attemptId: string, reference: string): Promise<boolean> {
  return prisma.$transaction(async tx => {
    const attempt = await tx.sepPaymentAttempt.findUnique({ where: { id: attemptId } });
    if (!attempt || attempt.status !== 'VERIFYING' || attempt.reference !== reference || !attempt.reservationId || !attempt.customerId) return false;
    const failed = await tx.sepPaymentAttempt.updateMany({
      where: { id: attempt.id, status: 'VERIFYING', reference },
      data: { status: 'FAILED' },
    });
    if (failed.count !== 1) return false;
    const cancelled = await tx.businessReservation.updateMany({
      where: { id: attempt.reservationId, businessId: attempt.businessId, customerId: attempt.customerId, status: 'PENDING_PAYMENT' },
      data: { status: 'CANCELLED' },
    });
    if (cancelled.count !== 1) throw new Error('Reservation cancellation conflict');
    return true;
  }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable, timeout: 15000 });
}

export async function recordSepVerification(attemptId: string, reference: string): Promise<boolean> {
  const updated = await prisma.sepPaymentAttempt.updateMany({
    where: { id: attemptId, status: 'VERIFYING', reference },
    data: { status: 'VERIFIED' },
  });
  return updated.count === 1;
}

export async function settleSepReservationPayment(attemptId: string, reference: string): Promise<'paid' | 'review'> {
  return prisma.$transaction(async tx => {
    const attempt = await tx.sepPaymentAttempt.findUnique({ where: { id: attemptId } });
    if (!attempt) return 'review';
    if (attempt.status === 'PAID') return attempt.reference === reference ? 'paid' : 'review';
    if (attempt.status !== 'VERIFIED' || attempt.reference !== reference || !attempt.reservationId || !attempt.customerId) return 'review';

    const reservation = await tx.businessReservation.findFirst({
      where: { id: attempt.reservationId, businessId: attempt.businessId, customerId: attempt.customerId, status: 'PENDING_PAYMENT', total: { gte: attempt.amountToman } },
      select: { id: true, items: { select: { id: true } } },
    });
    if (!reservation || attempt.amountToman <= 0 || reservation.items.length === 0) return 'review';

    const claimed = await tx.sepPaymentAttempt.updateMany({
      where: { id: attempt.id, status: 'VERIFIED', reference },
      data: { status: 'PAID' },
    });
    if (claimed.count !== 1) throw new Error('Payment settlement conflict');
    const confirmed = await tx.businessReservation.updateMany({
      where: { id: reservation.id, status: 'PENDING_PAYMENT' }, data: { status: 'CONFIRMED' },
    });
    if (confirmed.count !== 1) throw new Error('Reservation settlement conflict');
    const dateParts = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Tehran', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(new Date());
    const part = (name: string) => dateParts.find(item => item.type === name)?.value;
    const sale = await tx.businessSale.create({ data: {
      businessId: attempt.businessId, customerId: attempt.customerId, date: `${part('year')}-${part('month')}-${part('day')}`,
      kind: 'SALE', category: 'SERVICE', paymentType: 'OTHER', quantity: reservation.items.length,
      amount: attempt.amountToman,
    }, select: { id: true } });
    await tx.sepPaymentAttempt.update({ where: { id: attempt.id }, data: { saleId: sale.id } });
    return 'paid';
  }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable, timeout: 15000 });
}
