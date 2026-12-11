import { cookies } from 'next/headers';
import { prisma } from '@/lib/prisma';
import { EMAIL_OTP_COOKIE, getEmailChallenge } from '@/lib/email-otp';
import { EmailAuthForm } from './EmailAuthForm';

export default async function EmailPage({ searchParams }: { searchParams: Promise<{ flow?: string; callbackUrl?: string; verify?: string }> }) {
  const params = await searchParams;
  const id = (await cookies()).get(EMAIL_OTP_COOKIE)?.value;
  const challenge = params.verify === '1' && id && /^[a-f0-9]{64}$/.test(id)
    ? await getEmailChallenge(prisma, id)
    : null;
  return <main dir="rtl" className="flex min-h-screen items-center justify-center bg-white px-5 py-12"><section className="w-full max-w-md"><EmailAuthForm email={challenge?.email || ''} flow={challenge?.flow === 'business' || params.flow === 'business' ? 'business' : 'customer'} callbackUrl={challenge?.callbackUrl || params.callbackUrl || '/profile'} verifying={Boolean(challenge)} /></section></main>;
}
