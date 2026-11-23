function unavailable() {
  return new Response('درگاه پرداخت هنوز راه‌اندازی نشده است. وضعیت پرداخت را از پشتیبانی پیگیری کنید.', {
    status: 503,
    headers: {
      'Content-Type': 'text/plain; charset=utf-8',
      'Cache-Control': 'no-store',
    },
  });
}

export function GET() {
  return unavailable();
}

export function POST() {
  return unavailable();
}
