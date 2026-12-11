import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { auth } from '@/auth';
import { prisma } from '@/lib/prisma';
import { BusinessCalendar } from '@/components/features/calendar/BusinessCalendar';

export const metadata: Metadata = { title: 'تقویم | آرینو' };

export default async function CalendarPage() {
  const session = await auth();
  if (!session?.user?.id || session.user.role !== 'OWNER') redirect('/auth/business');
  const business = await prisma.business.findUnique({
    where: { ownerId: session.user.id },
    select: { name: true, businessAddress: true, demoMemberRemoved: true, teamMembers: { select: { id: true, firstName: true, lastName: true, imageName: true }, orderBy: { createdAt: 'asc' } } },
  });
  if (!business) redirect('/onboarding/business-name');
  if (!business.businessAddress) redirect('/onboarding/business-address');

  return <BusinessCalendar ownerName={session.user.name || business.name} businessName={business.name} members={business.teamMembers} demoMemberRemoved={business.demoMemberRemoved} />;
}
