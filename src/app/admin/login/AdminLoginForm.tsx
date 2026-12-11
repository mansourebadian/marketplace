'use client';

import { useActionState, useState, useTransition } from 'react';
import { requestAdminCodes, verifyAdminCodes } from './actions';

export function AdminLoginForm() {
  const [sent, setSent] = useState(false);
  const [requestError, setRequestError] = useState('');
  const [requesting, startRequest] = useTransition();
  const [state, submit, pending] = useActionState(verifyAdminCodes, {});
  function requestCodes() {
    setRequestError('');
    startRequest(async () => {
      try {
        const result = await requestAdminCodes();
        if (result.sent) setSent(true);
        else setRequestError(result.error || 'ارسال کدها انجام نشد.');
      } catch { setRequestError('ارسال کدها انجام نشد.'); }
    });
  }
  return <div className="mt-6">{!sent ? <button type="button" onClick={requestCodes} disabled={requesting} className="w-full rounded-xl bg-violet-700 px-5 py-3 font-bold text-white disabled:opacity-50">{requesting ? 'در حال ارسال…' : 'ارسال کدهای ورود'}</button> : <form action={submit} className="space-y-4">{[{ name: 'email', label: 'کد ایمیل' }, { name: 'phone1', label: 'کد شماره اول' }, { name: 'phone2', label: 'کد شماره دوم' }].map(field => <label key={field.name} className="block text-sm font-semibold">{field.label}<input required name={field.name} inputMode="numeric" autoComplete="one-time-code" maxLength={6} dir="ltr" className="mt-2 block w-full rounded-xl border border-slate-300 px-4 py-3 text-center tracking-widest" /></label>)}{state.error && <p role="alert" className="text-sm text-red-600">{state.error}</p>}<button disabled={pending} className="w-full rounded-xl bg-violet-700 px-5 py-3 font-bold text-white disabled:opacity-50">{pending ? 'در حال بررسی…' : 'تأیید و ورود'}</button><button type="button" onClick={requestCodes} disabled={requesting} className="w-full text-sm text-violet-700 disabled:opacity-50">ارسال دوباره کدها</button></form>}{requestError && <p role="alert" className="mt-4 text-sm text-red-600">{requestError}</p>}</div>;
}
