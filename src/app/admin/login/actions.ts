'use server';

import { randomBytes, randomInt } from 'node:crypto';
import { Prisma } from '@prisma/client';
import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { prisma } from '@/lib/prisma';
import { sendPhoneCode, smsConfigured } from '@/lib/sms';
import { adminEmailConfigured, sendAdminEmailCode } from '@/lib/admin-email';
import { latinDigits } from '@/lib/phone';
import { ADMIN_CHALLENGE_COOKIE, ADMIN_PHONES, ADMIN_SESSION_COOKIE, adminCodeMatches, adminCookieOptions, adminDigest } from '@/lib/admin-auth';

export type AdminLoginState = { error?: string; sent?: boolean };

export async function requestAdminCodes(): Promise<AdminLoginState> {
  if (!smsConfigured() || process.env.SMS_PROVIDER === 'console' || !adminEmailConfigured()) return { error: 'ارسال کدهای مدیریت هنوز تنظیم نشده است. تنظیمات ایمیل و پیامک را بررسی کنید.' };
  const challengeId = randomBytes(32).toString('hex');
  const codes = Array.from({ length: 3 }, () => String(randomInt(0, 1_000_000)).padStart(6, '0'));
  const now = new Date();
  try {
    const created = await prisma.$transaction(async tx => {
      const recent = await tx.adminLoginChallenge.count({ where: { createdAt: { gte: new Date(now.getTime() - 60 * 60_000) } } });
      const latest = await tx.adminLoginChallenge.findFirst({ orderBy: { createdAt: 'desc' }, select: { createdAt: true } });
      if (recent >= 5 || (latest && latest.createdAt.getTime() > now.getTime() - 60_000)) return false;
      await tx.adminLoginChallenge.create({ data: { id: adminDigest(`admin-challenge:${challengeId}`), emailHash: adminDigest(`admin-code:${challengeId}:email:${codes[0]}`), phone1Hash: adminDigest(`admin-code:${challengeId}:phone1:${codes[1]}`), phone2Hash: adminDigest(`admin-code:${challengeId}:phone2:${codes[2]}`), expiresAt: new Date(now.getTime() + 5 * 60_000) } });
      return true;
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
    if (!created) return { error: 'تعداد درخواست‌ها بیش از حد مجاز است. بعداً دوباره تلاش کنید.' };
    const deliveries = await Promise.allSettled([
      sendAdminEmailCode(codes[0]),
      sendPhoneCode(ADMIN_PHONES[0], codes[1]),
      sendPhoneCode(ADMIN_PHONES[1], codes[2]),
    ]);
    const emailFailed = deliveries[0].status === 'rejected';
    const smsFailed = deliveries.slice(1).some(delivery => delivery.status === 'rejected');
    if (emailFailed || smsFailed) {
      console.error('Admin code delivery failed', { emailFailed, smsFailed });
      if (emailFailed && smsFailed) return { error: 'ارسال ایمیل و پیامک انجام نشد. تنظیمات هر دو سرویس را بررسی کنید.' };
      if (emailFailed) return { error: 'ارسال کد ایمیل انجام نشد. تنظیمات سرویس ایمیل را بررسی کنید.' };
      return { error: 'ارسال کد پیامک انجام نشد. تنظیمات و اعتبار سرویس پیامک را بررسی کنید.' };
    }
    await prisma.adminLoginChallenge.update({ where: { id: adminDigest(`admin-challenge:${challengeId}`) }, data: { delivered: true } });
    (await cookies()).set(ADMIN_CHALLENGE_COOKIE, challengeId, { ...adminCookieOptions(), maxAge: 5 * 60 });
    return { sent: true };
  } catch (error) {
    console.error('Admin login challenge failed', { name: error instanceof Error ? error.name : 'UnknownError' });
    return { error: 'ارسال کدها انجام نشد. تنظیمات سرویس ایمیل و پیامک را بررسی کنید.' };
  }
}

export async function verifyAdminCodes(_state: AdminLoginState, formData: FormData): Promise<AdminLoginState> {
  const store = await cookies();
  const id = store.get(ADMIN_CHALLENGE_COOKIE)?.value;
  const codes = ['email', 'phone1', 'phone2'].map(key => latinDigits(String(formData.get(key) ?? '')).trim());
  if (!id || !/^[a-f0-9]{64}$/.test(id) || codes.some(code => !/^\d{6}$/.test(code))) return { error: 'سه کد شش‌رقمی معتبر را وارد کنید.' };
  const token = randomBytes(32).toString('hex');
  const expiresAt = new Date(Date.now() + 12 * 60 * 60_000);
  try {
    const valid = await prisma.$transaction(async tx => {
      const key = adminDigest(`admin-challenge:${id}`);
      const claimed = await tx.adminLoginChallenge.updateMany({ where: { id: key, delivered: true, consumedAt: null, attempts: { lt: 5 }, expiresAt: { gt: new Date() } }, data: { attempts: { increment: 1 } } });
      if (!claimed.count) return false;
      const challenge = await tx.adminLoginChallenge.findUniqueOrThrow({ where: { id: key } });
      if (!adminCodeMatches(id, 'email', codes[0], challenge.emailHash) || !adminCodeMatches(id, 'phone1', codes[1], challenge.phone1Hash) || !adminCodeMatches(id, 'phone2', codes[2], challenge.phone2Hash)) return false;
      await tx.adminLoginChallenge.update({ where: { id: key }, data: { consumedAt: new Date() } });
      await tx.adminSession.create({ data: { tokenHash: adminDigest(`admin-session:${token}`), expiresAt } });
      return true;
    });
    if (!valid) return { error: 'کدها نادرست یا منقضی شده‌اند. پس از پنج تلاش کد جدید درخواست کنید.' };
    store.set(ADMIN_SESSION_COOKIE, token, { ...adminCookieOptions(), expires: expiresAt });
    store.set(ADMIN_CHALLENGE_COOKIE, '', { ...adminCookieOptions(), maxAge: 0 });
  } catch {
    return { error: 'تأیید کدها انجام نشد. دوباره تلاش کنید.' };
  }
  redirect('/admin');
}

export async function signOutAdmin() {
  const store = await cookies();
  const token = store.get(ADMIN_SESSION_COOKIE)?.value;
  if (token && /^[a-f0-9]{64}$/.test(token)) await prisma.adminSession.deleteMany({ where: { tokenHash: adminDigest(`admin-session:${token}`) } });
  store.set(ADMIN_SESSION_COOKIE, '', { ...adminCookieOptions(), maxAge: 0 });
  redirect('/admin/login');
}
