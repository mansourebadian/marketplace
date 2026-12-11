'use server';

import { revalidatePath } from 'next/cache';
import { prisma } from '@/lib/prisma';
import { requireAdminSession } from '@/lib/admin-auth';

export async function changeAccountStatus(formData: FormData) {
  if (!await requireAdminSession()) throw new Error('Unauthorized');
  const type = formData.get('type');
  const id = formData.get('id');
  const active = formData.get('active');
  if (typeof id !== 'string' || !id || id.length > 100 || !['business', 'customer'].includes(String(type)) || !['true', 'false'].includes(String(active))) throw new Error('Invalid request');
  const isActive = active === 'true';
  if (type === 'business') {
    await prisma.business.updateMany({ where: { id }, data: { isActive } });
  } else {
    await prisma.$transaction(async tx => {
      const updated = await tx.user.updateMany({ where: { id, role: 'CUSTOMER' }, data: { isActive } });
      if (updated.count && !isActive) await tx.session.deleteMany({ where: { userId: id } });
    });
  }
  revalidatePath('/admin');
  revalidatePath('/');
  revalidatePath('/search');
}
