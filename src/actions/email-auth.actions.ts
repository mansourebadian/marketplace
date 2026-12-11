'use server';

import { cookies, headers } from 'next/headers';
import { redirect } from 'next/navigation';
import { prisma } from '@/lib/prisma';
import { adminEmailConfigured, sendVerificationEmail } from '@/lib/admin-email';
import { EMAIL_OTP_COOKIE, emailRequestDigest, issueEmailCode, normalizeEmail, verifyEmailCode } from '@/lib/email-otp';
import { latinDigits, safePhoneCallback } from '@/lib/phone';
import { sessionCookie } from '@/lib/session-cookie';

export type EmailAuthState = { error?: string; sent?: boolean };

export async function requestEmailOtp(formData: FormData): Promise<EmailAuthState> {
  const email = normalizeEmail(String(formData.get('email') || ''));
  const flow = formData.get('flow');
  if (!email || (flow !== 'customer' && flow !== 'business')) return { error: 'لطفاً ایمیل معتبر وارد کنید.' };
  if (!adminEmailConfigured()) return { error: 'سرویس ایمیل تنظیم نشده است. با پشتیبانی تماس بگیرید.' };
  try {
    const requestHeaders = await headers();
    const ipHeader = process.env.OTP_TRUSTED_IP_HEADER;
    const source = ipHeader ? requestHeaders.get(ipHeader)?.split(',')[0]?.trim() : null;
    const id = await issueEmailCode(prisma, { email, flow, callbackUrl: safePhoneCallback(String(formData.get('callbackUrl') || '/profile').slice(0, 2048)), requestKey: emailRequestDigest(source || 'shared') }, sendVerificationEmail);
    (await cookies()).set(EMAIL_OTP_COOKIE, id, { ...sessionCookie().options, maxAge: 3600 });
    return { sent: true };
  } catch (error) {
    if (error instanceof Error && error.message === 'EMAIL_RATE_LIMIT') return { error: 'برای ارسال مجدد کد کمی صبر کنید.' };
    return { error: 'ارسال کد ایمیل انجام نشد. دوباره تلاش کنید.' };
  }
}

export async function confirmEmailOtp(_previous: EmailAuthState, formData: FormData): Promise<EmailAuthState> {
  const store = await cookies();
  const id = store.get(EMAIL_OTP_COOKIE)?.value;
  const code = latinDigits(String(formData.get('code') || '')).trim();
  if (!id || !/^[a-f0-9]{64}$/.test(id) || !/^\d{6}$/.test(code)) return { error: 'کد شش‌رقمی معتبر وارد کنید.' };
  let destination: string;
  try {
    const result = await verifyEmailCode(prisma, id, code);
    if ('error' in result) return { error: result.error };
    const cookie = sessionCookie();
    store.set(cookie.name, result.sessionToken, { ...cookie.options, expires: result.expires });
    store.delete(EMAIL_OTP_COOKIE);
    destination = result.destination;
  } catch {
    return { error: 'تأیید ایمیل انجام نشد. دوباره تلاش کنید.' };
  }
  redirect(destination);
}
