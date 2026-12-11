'use client';

import { useActionState, useState, useTransition, type FormEvent } from 'react';
import Link from 'next/link';
import { confirmEmailOtp, requestEmailOtp } from '@/actions/email-auth.actions';

export function EmailAuthForm({ email: initialEmail, flow, callbackUrl, verifying }: { email: string; flow: 'customer' | 'business'; callbackUrl: string; verifying: boolean }) {
  const [email, setEmail] = useState(initialEmail);
  const [error, setError] = useState('');
  const [pending, startTransition] = useTransition();
  const [state, action, confirming] = useActionState(confirmEmailOtp, {});
  function request(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError('');
    const data = new FormData(event.currentTarget);
    data.set('flow', flow);
    data.set('callbackUrl', callbackUrl);
    startTransition(async () => {
      try {
        const result = await requestEmailOtp(data);
        if (result.sent) window.location.assign('/auth/email?verify=1');
        else setError(result.error || 'ارسال کد انجام نشد.');
      } catch { setError('ارسال کد انجام نشد. دوباره تلاش کنید.'); }
    });
  }
  return <div className="space-y-6"><Link href={flow === 'business' ? '/auth/business' : '/auth/customer'} className="text-sm text-violet-700">بازگشت</Link><h1 className="text-2xl font-bold">{verifying ? 'ایمیل خود را تأیید کنید' : 'ورود یا ثبت‌نام با ایمیل'}</h1>{verifying ? <><p className="text-sm text-neutral-500">کد شش‌رقمی به <bdi>{email}</bdi> ارسال شد.</p><form action={action} className="space-y-4"><label className="block text-sm font-semibold">کد تأیید<input name="code" required inputMode="numeric" autoComplete="one-time-code" maxLength={6} dir="ltr" className="mt-2 h-12 w-full rounded-xl border border-neutral-300 px-4 text-center tracking-widest" /></label>{state.error && <p role="alert" className="text-sm text-red-600">{state.error}</p>}<button disabled={confirming} className="h-12 w-full rounded-full bg-black font-bold text-white disabled:opacity-50">{confirming ? 'در حال تأیید…' : 'تأیید و ادامه'}</button></form><form onSubmit={request}><input type="hidden" name="email" value={email} /><button disabled={pending} className="text-sm text-violet-700 disabled:opacity-50">{pending ? 'در حال ارسال…' : 'ارسال دوباره کد'}</button></form><Link href={`/auth/email?flow=${flow}&callbackUrl=${encodeURIComponent(callbackUrl)}`} className="block text-sm text-violet-700">ویرایش ایمیل</Link></> : <form onSubmit={request} className="space-y-4"><label className="block text-sm font-semibold">ایمیل<input name="email" type="email" required autoComplete="email" dir="ltr" value={email} onChange={event => setEmail(event.target.value)} className="mt-2 h-12 w-full rounded-xl border border-neutral-300 px-4 text-left" /></label><button disabled={pending} className="h-12 w-full rounded-full bg-black font-bold text-white disabled:opacity-50">{pending ? 'در حال ارسال…' : 'ارسال کد تأیید'}</button></form>}{error && <p role="alert" className="text-sm text-red-600">{error}</p>}</div>;
}
