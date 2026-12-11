import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { formatBusinessAddress } from '@/lib/business-address';
import { businessAddressFields, matchesSearch } from '@/lib/search-matching';
import { isServiceOffered } from '@/lib/offered-services';

const querySchema = z.object({
  q: z.string().trim().max(200).default(''),
  location: z.string().trim().max(200).default(''),
  cursor: z.string().min(1).max(36).optional(),
});

export async function GET(request: Request) {
  const params = new URL(request.url).searchParams;
  const parsed = querySchema.safeParse({ q: params.get('q') ?? '', location: params.get('location') ?? '', cursor: params.get('cursor') ?? undefined });
  if (!parsed.success) return Response.json({ error: 'پارامترهای جست‌وجو معتبر نیستند.' }, { status: 400 });
  try {
    const businesses = await prisma.business.findMany({
      where: { isActive: true, businessAddress: { not: null }, ...(parsed.data.cursor ? { id: { gt: parsed.data.cursor } } : {}) },
      orderBy: { id: 'asc' },
      take: 101,
      select: {
        id: true, name: true, businessAddress: true, businessLocation: true,
        teamMembers: { select: { id: true } },
        memberServices: { select: { memberKey: true, serviceIds: true } },
        services: { select: { id: true, name: true, description: true, durationMin: true, price: true, priceType: true, treatmentType: { select: { name: true, groupName: true } } } },
      },
    });
    const results = businesses.slice(0, 100).flatMap(business => {
      if (!matchesSearch(parsed.data.location, businessAddressFields(business.businessAddress, business.businessLocation))) return [];
      const memberKeys = ['owner', ...business.teamMembers.map(member => member.id)];
      const nameMatches = matchesSearch(parsed.data.q, [business.name]);
      const services = business.services.filter(service => isServiceOffered(service.id, memberKeys, business.memberServices) && (nameMatches || matchesSearch(parsed.data.q, [service.name, service.treatmentType?.name, service.treatmentType?.groupName])));
      return services.length ? [{
        id: business.id,
        name: business.name,
        address: formatBusinessAddress(business.businessAddress, business.businessLocation),
        services: services.map(service => ({ id: service.id, name: service.name, description: service.description, durationMinutes: service.durationMin, price: service.priceType === 'FREE' ? 0 : service.price, priceType: service.priceType, currency: 'IRR_TOMAN' })),
        profileUrl: `/salon/${encodeURIComponent(business.id)}?source=business`,
      }] : [];
    });
    return Response.json({ results, nextCursor: businesses.length > 100 ? businesses[99].id : null }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (error) {
    console.error('Agent service search failed', error);
    return Response.json({ error: 'جست‌وجوی خدمات انجام نشد.' }, { status: 500 });
  }
}
