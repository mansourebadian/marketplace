import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { PrismaClient } from '@prisma/client';
import { issueEmailCode, normalizeEmail, verifyEmailCode } from './email-otp';

test('email normalization rejects invalid and synthetic phone addresses', () => {
  assert.equal(normalizeEmail('  Person@Example.com '), 'person@example.com');
  assert.equal(normalizeEmail('bad address'), null);
  assert.equal(normalizeEmail('id@phone.invalid'), null);
});

test('a delivered code signs in a verified account once and rejects an incorrect code', async () => {
  const previous = process.env.AUTH_SECRET;
  process.env.AUTH_SECRET = 'email-otp-test-secret-with-at-least-32-characters';
  let challenge: Record<string, unknown> = {};
  let sentCode = '';
  let sessionCount = 0;
  const tx = {
    emailChallenge: {
      findFirst: async () => null,
      count: async () => 0,
      create: async ({ data }: { data: Record<string, unknown> }) => { challenge = { ...data, delivered: false, consumedAt: null }; },
      updateMany: async ({ where }: { where: Record<string, unknown> }) => where.id ? { count: challenge.delivered && !challenge.consumedAt ? 1 : 0 } : { count: 0 },
      update: async ({ data }: { data: Record<string, unknown> }) => { Object.assign(challenge, data); },
      findUniqueOrThrow: async () => challenge,
    },
    user: { findUnique: async () => ({ id: 'verified-user', emailVerified: new Date(), isActive: true, role: 'CUSTOMER', business: null }) },
    session: { create: async () => { sessionCount++; } },
  };
  const db = { ...tx, $transaction: async (operation: (client: typeof tx) => Promise<unknown>) => operation(tx) } as unknown as PrismaClient;
  try {
    const id = await issueEmailCode(db, { email: 'person@example.com', flow: 'customer', callbackUrl: '/profile', requestKey: 'source' }, async (_email, code) => { sentCode = code; });
    const invalid = await verifyEmailCode(db, id, sentCode === '000000' ? '000001' : '000000');
    assert.ok('error' in invalid);
    const valid = await verifyEmailCode(db, id, sentCode);
    assert.ok('sessionToken' in valid);
    assert.equal(valid.destination, '/profile');
    assert.equal(sessionCount, 1);
    assert.ok('error' in await verifyEmailCode(db, id, sentCode));
  } finally {
    if (previous === undefined) delete process.env.AUTH_SECRET;
    else process.env.AUTH_SECRET = previous;
  }
});
