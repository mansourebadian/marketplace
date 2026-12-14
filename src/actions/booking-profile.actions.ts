'use server';

import { auth } from '@/auth';
import prisma from '@/lib/prisma';
import { validBookingName } from '@/lib/booking-customer';

export async function saveBookingProfile(formData: FormData): Promise<{ error?: string }> {
  const session = await auth();
  if (!session?.user?.id || session.user.role !== 'CUSTOMER') return { error: 'برای تکمیل مشخصات وارد حساب مشتری شوید.' };
  const firstName = String(formData.get('firstName') ?? '').trim();
  const lastName = String(formData.get('lastName') ?? '').trim();
  if (!validBookingName(firstName) || !validBookingName(lastName)) return { error: 'نام و نام خانوادگی معتبر وارد کنید.' };
  const updated = await prisma.user.updateMany({ where: { id: session.user.id, role: 'CUSTOMER', isActive: true, deletedAt: null }, data: { firstName, lastName, name: `${firstName} ${lastName}` } });
  return updated.count === 1 ? {} : { error: 'حساب مشتری فعال پیدا نشد.' };
}
