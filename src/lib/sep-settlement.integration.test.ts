import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { prisma } from './prisma';
import { claimSepReservationVerification, failPendingSepReservationPayment, failReversedSepReservationPayment, recordSepVerification, settleSepReservationPayment } from './sep-settlement';

test('payment settlement persists verification and records one sale', { skip: process.env.SEP_DB_TEST !== '1' }, async () => {
  const tables = await prisma.$queryRaw<{ tableId: number | null }[]>`SELECT OBJECT_ID(N'dbo.SepPaymentAttempt', N'U') AS [tableId]`;
  assert.ok(tables[0]?.tableId, 'Apply the SEP migration to the test database before running this test');
  const marker = randomUUID();
  let ownerId = '';
  let customerId = '';
  let businessId = '';
  try {
    const owner = await prisma.user.create({ data: { email: `${marker}-owner@sep-test.invalid`, role: 'OWNER' } });
    ownerId = owner.id;
    const customer = await prisma.user.create({ data: { email: `${marker}-customer@sep-test.invalid`, role: 'CUSTOMER' } });
    customerId = customer.id;
    const business = await prisma.business.create({ data: { ownerId, name: 'SEP settlement test', businessAddress: '{}' } });
    businessId = business.id;
    const service = await prisma.businessService.create({ data: { businessId, categoryKey: 'test', name: 'Test', durationMin: 60, price: 100000 } });
    const start = new Date(Date.now() + 86400000);
    const reservation = await prisma.businessReservation.create({ data: {
      requestId: randomUUID(), businessId, customerId, status: 'PENDING_PAYMENT', firstVisit: true, total: 100000,
      items: { create: { memberKey: 'owner', serviceId: service.id, serviceName: service.name, position: 0, startsAt: start, endsAt: new Date(start.getTime() + 3600000), price: 100000 } },
    } });
    const attempt = await prisma.sepPaymentAttempt.create({ data: { requestId: randomUUID(), businessId, customerId, reservationId: reservation.id, amountToman: 100000, terminalId: '1234', status: 'PENDING' } });
    const reference = `test-${marker}`;

    assert.equal(await settleSepReservationPayment(attempt.id, reference), 'review');
    const claims = await Promise.allSettled([
      claimSepReservationVerification(attempt.id, reference),
      claimSepReservationVerification(attempt.id, reference),
    ]);
    assert.equal(claims.filter(result => result.status === 'fulfilled' && result.value === 'claimed').length, 1);
    assert.equal(await claimSepReservationVerification(attempt.id, reference), 'review');
    await prisma.sepPaymentAttempt.update({ where: { id: attempt.id }, data: { updatedAt: new Date(Date.now() - 120000) } });
    assert.equal(await claimSepReservationVerification(attempt.id, 'other'), 'review');
    assert.equal(await claimSepReservationVerification(attempt.id, reference), 'claimed');
    assert.equal(await recordSepVerification(attempt.id, 'wrong'), false);
    assert.equal(await recordSepVerification(attempt.id, reference), true);
    assert.equal(await claimSepReservationVerification(attempt.id, reference), 'verified');
    assert.equal(await settleSepReservationPayment(attempt.id, reference), 'paid');
    assert.equal(await settleSepReservationPayment(attempt.id, reference), 'paid');
    assert.equal(await claimSepReservationVerification(attempt.id, 'other'), 'review');
    assert.equal((await prisma.businessReservation.findUniqueOrThrow({ where: { id: reservation.id } })).status, 'CONFIRMED');
    assert.equal(await prisma.businessSale.count({ where: { businessId } }), 1);
    assert.equal(await failReversedSepReservationPayment(attempt.id, reference), false);

    const reversedReservation = await prisma.businessReservation.create({ data: {
      requestId: randomUUID(), businessId, customerId, status: 'PENDING_PAYMENT', firstVisit: true, total: 100000,
      items: { create: { memberKey: 'owner', serviceId: service.id, serviceName: service.name, position: 0, startsAt: new Date(start.getTime() + 7200000), endsAt: new Date(start.getTime() + 10800000), price: 100000 } },
    } });
    const reversedReference = `reversed-${marker}`;
    const reversedAttempt = await prisma.sepPaymentAttempt.create({ data: { requestId: randomUUID(), businessId, customerId, reservationId: reversedReservation.id, amountToman: 100000, terminalId: '1234', status: 'VERIFYING', reference: reversedReference } });
    assert.equal(await failReversedSepReservationPayment(reversedAttempt.id, 'wrong'), false);
    assert.equal(await failReversedSepReservationPayment(reversedAttempt.id, reversedReference), true);
    assert.equal((await prisma.sepPaymentAttempt.findUniqueOrThrow({ where: { id: reversedAttempt.id } })).status, 'FAILED');
    assert.equal((await prisma.businessReservation.findUniqueOrThrow({ where: { id: reversedReservation.id } })).status, 'CANCELLED');
    assert.equal(await failReversedSepReservationPayment(reversedAttempt.id, reversedReference), false);
    assert.equal(await failPendingSepReservationPayment(attempt.id), false);

    const cancelledReservation = await prisma.businessReservation.create({ data: {
      requestId: randomUUID(), businessId, customerId, status: 'PENDING_PAYMENT', firstVisit: true, total: 100000,
      items: { create: { memberKey: 'owner', serviceId: service.id, serviceName: service.name, position: 0, startsAt: new Date(start.getTime() + 14400000), endsAt: new Date(start.getTime() + 18000000), price: 100000 } },
    } });
    const cancelledAttempt = await prisma.sepPaymentAttempt.create({ data: { requestId: randomUUID(), businessId, customerId, reservationId: cancelledReservation.id, amountToman: 100000, terminalId: '1234', status: 'PENDING' } });
    assert.equal(await failPendingSepReservationPayment(cancelledAttempt.id), true);
    assert.equal(await failPendingSepReservationPayment(cancelledAttempt.id), true);
    assert.equal((await prisma.sepPaymentAttempt.findUniqueOrThrow({ where: { id: cancelledAttempt.id } })).status, 'FAILED');
    assert.equal((await prisma.businessReservation.findUniqueOrThrow({ where: { id: cancelledReservation.id } })).status, 'CANCELLED');
    assert.equal(await claimSepReservationVerification(cancelledAttempt.id, `late-${marker}`), 'review');
  } finally {
    if (businessId) {
      await prisma.sepPaymentAttempt.deleteMany({ where: { businessId } });
      await prisma.businessSale.deleteMany({ where: { businessId } });
      await prisma.businessReservation.deleteMany({ where: { businessId } });
      await prisma.businessService.deleteMany({ where: { businessId } });
      await prisma.business.delete({ where: { id: businessId } });
    }
    await prisma.user.deleteMany({ where: { id: { in: [ownerId, customerId].filter(Boolean) } } });
    await prisma.$disconnect();
  }
});
