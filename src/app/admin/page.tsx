import Link from 'next/link';
import { redirect } from 'next/navigation';
import { prisma } from '@/lib/prisma';
import { requireAdminSession } from '@/lib/admin-auth';
import { changeAccountStatus } from './actions';
import { signOutAdmin } from './login/actions';
import { SupportDeleteButton } from './SupportDeleteButton';

export const dynamic = 'force-dynamic';

export default async function AdminPage({ searchParams }: { searchParams: Promise<{ tab?: string; q?: string; page?: string }> }) {
  if (!await requireAdminSession()) redirect('/admin/login');
  const params = await searchParams;
  const tab = params.tab === 'customers' ? 'customers' : 'businesses';
  const query = typeof params.q === 'string' ? params.q.trim().slice(0, 100) : '';
  const page = Math.min(10000, Math.max(1, Number.parseInt(params.page || '1', 10) || 1));
  const take = 25;
  const businessWhere = { deletedAt: null, ...(query ? { OR: [{ name: { contains: query } }, { owner: { name: { contains: query } } }, { owner: { phone: { contains: query } } }] } : {}) };
  const customerWhere = { role: 'CUSTOMER', deletedAt: null, ...(query ? { OR: [{ name: { contains: query } }, { firstName: { contains: query } }, { lastName: { contains: query } }, { email: { contains: query } }, { phone: { contains: query } }] } : {}) };
  const [businessCount, customerCount, businesses, customers] = await Promise.all([
    prisma.business.count({ where: businessWhere }),
    prisma.user.count({ where: customerWhere }),
    tab === 'businesses' ? prisma.business.findMany({ where: businessWhere, orderBy: { createdAt: 'desc' }, skip: (page - 1) * take, take, select: { id: true, name: true, isActive: true, createdAt: true, owner: { select: { name: true, phone: true } } } }) : [],
    tab === 'customers' ? prisma.user.findMany({ where: customerWhere, orderBy: { createdAt: 'desc' }, skip: (page - 1) * take, take, select: { id: true, name: true, firstName: true, lastName: true, email: true, phone: true, isActive: true, createdAt: true } }) : [],
  ]);
  const rows = tab === 'businesses' ? businesses.map(item => ({ id: item.id, name: item.name, detail: item.owner.name || 'نام صاحب ثبت نشده', contact: item.owner.phone || '—', isActive: item.isActive, createdAt: item.createdAt })) : customers.map(item => ({ id: item.id, name: item.name || [item.firstName, item.lastName].filter(Boolean).join(' ') || 'بدون نام', detail: item.email.endsWith('@phone.invalid') ? '—' : item.email, contact: item.phone || '—', isActive: item.isActive, createdAt: item.createdAt }));
  const count = tab === 'businesses' ? businessCount : customerCount;
  const link = (nextPage: number) => `/admin?${new URLSearchParams({ tab, q: query, page: String(nextPage) })}`;
  return <main className="min-h-screen bg-slate-50 px-4 py-8 text-slate-900 sm:px-8">
    <div className="mx-auto max-w-6xl">
      <header className="flex flex-wrap items-center justify-between gap-4"><div><Link href="/" className="text-sm font-bold text-violet-700">آرینو</Link><h1 className="mt-3 text-3xl font-bold">مدیریت سامانه</h1><p className="mt-2 text-sm text-slate-500">مشاهده و مدیریت وضعیت آرایشگاه‌ها و مشتریان</p></div><div className="flex gap-2"><Link href="/" className="rounded-full border border-slate-300 bg-white px-5 py-3 text-sm">بازگشت به سایت</Link><form action={signOutAdmin}><button className="rounded-full border border-slate-300 bg-white px-5 py-3 text-sm">خروج از مدیریت</button></form></div></header>
      <nav className="mt-8 flex gap-2 rounded-2xl bg-white p-2 shadow-sm"><Link href="/admin?tab=businesses" className={`rounded-xl px-5 py-3 text-sm ${tab === 'businesses' ? 'bg-violet-100 font-bold text-violet-700' : 'text-slate-600'}`}>آرایشگاه‌ها</Link><Link href="/admin?tab=customers" className={`rounded-xl px-5 py-3 text-sm ${tab === 'customers' ? 'bg-violet-100 font-bold text-violet-700' : 'text-slate-600'}`}>مشتریان</Link></nav>
      <section className="mt-6 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm"><div className="flex flex-wrap items-center justify-between gap-4"><div><h2 className="text-xl font-bold">{tab === 'businesses' ? 'آرایشگاه‌ها' : 'مشتریان'}</h2><p className="mt-1 text-sm text-slate-500">{count.toLocaleString('fa-IR')} نتیجه</p></div><form className="flex gap-2"><input type="hidden" name="tab" value={tab} /><input name="q" defaultValue={query} placeholder="جست‌وجو بر اساس نام یا شماره" className="w-56 rounded-xl border border-slate-300 px-4 py-2 text-sm" /><button className="rounded-xl bg-slate-900 px-4 py-2 text-sm text-white">جست‌وجو</button></form></div>
        <div className="mt-6 overflow-x-auto"><table className="w-full min-w-[650px] text-right text-sm"><thead className="border-b border-slate-200 text-slate-500"><tr><th className="p-3">نام</th><th className="p-3">{tab === 'businesses' ? 'صاحب کسب‌وکار' : 'ایمیل'}</th><th className="p-3">شماره تماس</th><th className="p-3">تاریخ ثبت</th><th className="p-3">وضعیت</th><th className="p-3">عملیات</th></tr></thead><tbody>{rows.map(row => <tr key={row.id} className="border-b border-slate-100"><td className="p-3 font-semibold">{row.name}</td><td className="p-3">{row.detail}</td><td className="p-3" dir="auto">{row.contact}</td><td className="p-3">{new Intl.DateTimeFormat('fa-IR', { dateStyle: 'medium', timeZone: 'Asia/Tehran' }).format(row.createdAt)}</td><td className="p-3"><span className={`rounded-full px-3 py-1 text-xs ${row.isActive ? 'bg-green-50 text-green-700' : 'bg-red-50 text-red-700'}`}>{row.isActive ? 'فعال' : 'غیرفعال'}</span></td><td className="p-3"><div className="flex flex-wrap items-start gap-2"><form action={changeAccountStatus}><input type="hidden" name="type" value={tab === 'businesses' ? 'business' : 'customer'} /><input type="hidden" name="id" value={row.id} /><input type="hidden" name="active" value={String(!row.isActive)} /><button className="rounded-lg border border-slate-300 px-3 py-2 hover:bg-slate-50">{row.isActive ? 'غیرفعال کردن' : 'فعال کردن'}</button></form><SupportDeleteButton type={tab === 'businesses' ? 'business' : 'customer'} id={row.id} name={row.name} /></div></td></tr>)}</tbody></table>{rows.length === 0 && <p className="py-12 text-center text-slate-500">موردی پیدا نشد.</p>}</div>
        <div className="mt-5 flex justify-between text-sm"><span>صفحه {page.toLocaleString('fa-IR')}</span><div className="flex gap-4">{page > 1 && <Link href={link(page - 1)} className="text-violet-700">قبلی</Link>}{page * take < count && <Link href={link(page + 1)} className="text-violet-700">بعدی</Link>}</div></div>
      </section>
    </div>
  </main>;
}
