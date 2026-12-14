'use client';

import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { deleteSupportAccount } from './actions';

export function SupportDeleteButton({ type, id, name }: { type: 'business' | 'customer'; id: string; name: string }) {
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState('');
  const router = useRouter();
  function remove() {
    if (!window.confirm(`آیا از حذف ${type === 'business' ? 'کسب‌وکار' : 'مشتری'} «${name}» مطمئن هستید؟ سوابق گذشته حفظ و دسترسی حساب غیرفعال می‌شود.`)) return;
    setError('');
    startTransition(async () => {
      try {
        const result = await deleteSupportAccount(type, id);
        if (result.error) setError(result.error);
        else router.refresh();
      } catch {
        setError('حذف انجام نشد. لطفاً دوباره تلاش کنید.');
      }
    });
  }
  return <div><button type="button" onClick={remove} disabled={pending} className="rounded-lg border border-red-200 px-3 py-2 text-red-700 hover:bg-red-50 disabled:opacity-50">{pending ? 'در حال حذف…' : 'حذف'}</button>{error && <p role="alert" className="mt-2 max-w-64 text-xs leading-5 text-red-700">{error}</p>}</div>;
}
