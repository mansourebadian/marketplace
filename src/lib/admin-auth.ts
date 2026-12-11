import { createHmac, timingSafeEqual } from 'node:crypto';
import { cookies } from 'next/headers';
import { prisma } from '@/lib/prisma';

export const ADMIN_SESSION_COOKIE = 'aryno-admin-session';
export const ADMIN_CHALLENGE_COOKIE = 'aryno-admin-challenge';
export const ADMIN_EMAIL = 'm92ebadian@gmail.com';
export const ADMIN_PHONES = ['+989195265935', '+989301174532'] as const;

export function adminDigest(value: string) {
  const secret = process.env.AUTH_SECRET;
  if (!secret || secret.length < 32) throw new Error('AUTH_SECRET is not configured');
  return createHmac('sha256', secret).update(value).digest('hex');
}

export function adminCodeMatches(id: string, factor: string, code: string, expected: string) {
  const actual = Buffer.from(adminDigest(`admin-code:${id}:${factor}:${code}`), 'hex');
  const target = Buffer.from(expected, 'hex');
  return actual.length === target.length && timingSafeEqual(actual, target);
}

export function adminCookieOptions() {
  const url = process.env.AUTH_URL ?? process.env.NEXTAUTH_URL;
  return { httpOnly: true, secure: url ? new URL(url).protocol === 'https:' : process.env.NODE_ENV === 'production', sameSite: 'strict' as const, path: '/admin' };
}

export async function requireAdminSession() {
  const token = (await cookies()).get(ADMIN_SESSION_COOKIE)?.value;
  if (!token || !/^[a-f0-9]{64}$/.test(token)) return false;
  const session = await prisma.adminSession.findUnique({ where: { tokenHash: adminDigest(`admin-session:${token}`) }, select: { expiresAt: true } });
  return Boolean(session && session.expiresAt > new Date());
}
