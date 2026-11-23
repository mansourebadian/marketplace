export function GET() {
  return Response.json({
    name: 'Aryno booking',
    version: '1',
    description: 'Search public services and available times, then hand the booking link to the customer for authentication and confirmation.',
    endpoints: {
      search: '/api/agent/services?q={query}&location={location}&cursor={cursor}',
      availability: '/api/agent/availability?businessId={businessId}&services={serviceIds}&date={YYYY-MM-DD}',
    },
    booking: {
      method: 'customer_confirmation_in_browser',
      instructions: 'Open the returned bookingUrl for the customer. The customer must verify their phone, review the details and explicitly confirm the booking. A link alone never creates a reservation.',
    },
    timezone: 'Asia/Tehran',
    currency: 'IRR_TOMAN',
  }, { headers: { 'Cache-Control': 'no-store' } });
}
