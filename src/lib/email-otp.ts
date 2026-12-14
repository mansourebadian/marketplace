import { createHmac, randomBytes, randomInt, randomUUID, timingSafeEqual } from 'node:crypto';
import { Prisma, type PrismaClient } from '@prisma/client';
import { safePhoneCallback } from './phone';

export const EMAIL_OTP_COOKIE = 'aryno-email-challenge';
export const EMAIL_OTP_COOLDOWN = 60_000;

function digest(value: string) {
  const secret = process.env.AUTH_SECRET;
  if (!secret || secret.length < 32) throw new Error('AUTH_SECRET is not configured');
  return createHmac('sha256', secret).update(value).digest('hex');
}

export function normalizeEmail(value: string) {
  const email = value.trim().toLowerCase();
  if (email.length > 320 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.endsWith('@phone.invalid')) return null;
  return email;
}

export function emailRequestDigest(source: string) {
  return digest(`email-request:${source}`);
}

export async function getEmailChallenge(db: PrismaClient, id: string) {
  return db.emailChallenge.findFirst({ where: { id, delivered: true, consumedAt: null, createdAt: { gt: new Date(Date.now() - 3600_000) } } });
}

export async function issueEmailCode(db: PrismaClient, input: { email: string; flow: 'business' | 'customer'; callbackUrl: string; requestKey: string }, send: (email: string, code: string) => Promise<void>) {
  const id = randomBytes(32).toString('hex');
  const code = String(randomInt(0, 1_000_000)).padStart(6, '0');
  const now = new Date();
  await db.$transaction(async tx => {
    const latest = await tx.emailChallenge.findFirst({ where: { email: input.email }, orderBy: { createdAt: 'desc' } });
    if (latest && now.getTime() - latest.createdAt.getTime() < EMAIL_OTP_COOLDOWN) throw new Error('EMAIL_RATE_LIMIT');
    const since = new Date(now.getTime() - 5 * 60_000);
    const [emailCount, sourceCount] = await Promise.all([
      tx.emailChallenge.count({ where: { email: input.email, createdAt: { gt: since } } }),
      tx.emailChallenge.count({ where: { requestKey: input.requestKey, createdAt: { gt: since } } }),
    ]);
    if (emailCount >= 5 || sourceCount >= 20) throw new Error('EMAIL_RATE_LIMIT');
    await tx.emailChallenge.updateMany({ where: { email: input.email, consumedAt: null }, data: { consumedAt: now } });
    await tx.emailChallenge.create({ data: { ...input, id, codeHash: digest(`email-code:${id}:${code}`), expiresAt: new Date(now.getTime() + 300_000) } });
  }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
  try {
    await send(input.email, code);
    await db.emailChallenge.update({ where: { id }, data: { delivered: true } });
  } catch (error) {
    await db.emailChallenge.update({ where: { id }, data: { consumedAt: new Date() } });
    const details = error as { code?: unknown; responseCode?: unknown; command?: unknown };
    console.error('Verification email delivery to SMTP failed', { code: details?.code, responseCode: details?.responseCode, command: details?.command });
    throw new Error('EMAIL_SEND_FAILED');
  }
  return id;
}

export async function verifyEmailCode(db: PrismaClient, id: string, code: string) {
  return db.$transaction(async tx => {
    const claimed = await tx.emailChallenge.updateMany({ where: { id, delivered: true, consumedAt: null, attempts: { lt: 5 }, expiresAt: { gt: new Date() } }, data: { attempts: { increment: 1 } } });
    if (!claimed.count) return { error: 'کد منقضی یا غیرفعال شده است. کد جدید درخواست کنید.' } as const;
    const challenge = await tx.emailChallenge.findUniqueOrThrow({ where: { id } });
    const actual = Buffer.from(digest(`email-code:${id}:${code}`), 'hex');
    const expected = Buffer.from(challenge.codeHash, 'hex');
    if (!/^\d{6}$/.test(code) || actual.length !== expected.length || !timingSafeEqual(actual, expected)) return { error: 'کد تأیید نادرست است.' } as const;
    const now = new Date();
    if (challenge.expiresAt <= now) return { error: 'کد منقضی شده است.' } as const;
    await tx.emailChallenge.update({ where: { id }, data: { consumedAt: now } });
    let user = await tx.user.findUnique({ where: { email: challenge.email }, include: { business: { select: { businessAddress: true } } } });
    if (user?.deletedAt) {
      await tx.account.deleteMany({ where: { userId: user.id } });
      await tx.user.update({ where: { id: user.id }, data: { email: `${randomUUID()}@deleted.invalid`, phone: null } });
      user = null;
    }
    if (user && (!user.isActive || !user.emailVerified)) return { error: 'ورود به این حساب ممکن نیست. با پشتیبانی تماس بگیرید.' } as const;
    if (!user) user = await tx.user.create({ data: { email: challenge.email, emailVerified: now, role: 'CUSTOMER' }, include: { business: { select: { businessAddress: true } } } });
    const sessionToken = randomBytes(32).toString('hex');
    const expires = new Date(now.getTime() + 30 * 24 * 60 * 60_000);
    await tx.session.create({ data: { sessionToken, userId: user.id, expires } });
    const destination = user.role === 'OWNER' ? (user.business?.businessAddress ? '/calendar' : '/onboarding/business-name') : user.role !== 'CUSTOMER' ? '/' : challenge.flow === 'business' ? '/auth/business/complete' : safePhoneCallback(challenge.callbackUrl);
    return { sessionToken, expires, destination } as const;
  }, { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted });
}
