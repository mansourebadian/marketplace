export function bookingCustomerNames(customer: { firstName: string | null; lastName: string | null; name: string | null } | null) {
  const parts = customer?.name?.trim().split(/\s+/).filter(Boolean) ?? [];
  return {
    firstName: customer?.firstName?.trim() || parts[0] || '',
    lastName: customer?.lastName?.trim() || parts.slice(1).join(' '),
  };
}

export function validBookingName(value: string) {
  return value.trim().length > 0 && value.trim().length <= 100 && !/[\u0000-\u001f\u007f]/.test(value);
}
