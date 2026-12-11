export function bookingPaymentAmount(total: number, kind: 'FULL' | 'DEPOSIT', depositPercent: number | null): number | null {
  if (!Number.isSafeInteger(total) || total <= 0 || total > 2147483647) return null;
  if (kind === 'FULL') return total;
  if (!Number.isInteger(depositPercent) || depositPercent === null || depositPercent < 1 || depositPercent > 100) return null;
  return Math.ceil(total * depositPercent / 100);
}
