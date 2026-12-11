import { redirect } from 'next/navigation';
import { requireAdminSession } from '@/lib/admin-auth';
import { AdminLoginForm } from './AdminLoginForm';

export const dynamic = 'force-dynamic';

export default async function AdminLoginPage() {
  if (await requireAdminSession()) redirect('/admin');
  return <main className="flex min-h-screen items-center justify-center bg-slate-50 p-4"><section className="w-full max-w-lg rounded-3xl border border-slate-200 bg-white p-8 shadow-sm"><p className="font-bold text-violet-700">آرینو</p><h1 className="mt-5 text-2xl font-bold">ورود به مدیریت</h1><p className="mt-3 text-sm leading-7 text-slate-500">برای ورود، هر سه کد ارسال‌شده به ایمیل و دو شماره مدیر را وارد کنید.</p><AdminLoginForm /></section></main>;
}
