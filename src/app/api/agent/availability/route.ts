import { GET as getAvailability } from '@/app/api/business/[id]/availability/route';
import { z } from 'zod';

const querySchema = z.object({
  businessId: z.string().min(1).max(36),
  services: z.string().min(1).max(1849),
  date: z.string().length(10),
});

export async function GET(request: Request) {
  const url = new URL(request.url);
  const parsed = querySchema.safeParse({ businessId: url.searchParams.get('businessId'), services: url.searchParams.get('services'), date: url.searchParams.get('date') });
  if (!parsed.success) return Response.json({ error: 'اطلاعات درخواست معتبر نیست.' }, { status: 400 });
  const response = await getAvailability(request, { params: Promise.resolve({ id: parsed.data.businessId }) });
  if (!response.ok) return response;
  const data = await response.json() as { slots: number[]; professionals: { id: string; name: string; jobTitle: string | null }[] };
  const bookingParams = new URLSearchParams({ source: 'business', step: 'time', services: parsed.data.services });
  return Response.json({
    businessId: parsed.data.businessId,
    date: parsed.data.date,
    timezone: 'Asia/Tehran',
    professionals: data.professionals.map(({ id, name, jobTitle }) => ({ id, name, jobTitle })),
    slots: data.slots.map(slot => {
      const params = new URLSearchParams(bookingParams);
      params.set('slot', String(slot));
      return { startsAt: new Date(slot).toISOString(), bookingUrl: `/salon/${encodeURIComponent(parsed.data.businessId)}/book/services?${params}` };
    }),
    notice: 'زمان‌ها تا تأیید نهایی مشتری تضمین نمی‌شوند.',
  }, { headers: { 'Cache-Control': 'no-store' } });
}
