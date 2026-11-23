import assert from 'node:assert/strict';
import { test } from 'node:test';
import { GET as discover } from './route';
import { GET as search } from './services/route';
import { GET as availability } from './availability/route';

test('agent discovery describes a browser confirmation flow', async () => {
  const response = discover();
  const body = await response.json();
  assert.equal(body.booking.method, 'customer_confirmation_in_browser');
  assert.equal(response.headers.get('cache-control'), 'no-store');
});

test('agent endpoints reject invalid input without looking up bookings', async () => {
  const searchResponse = await search(new Request(`http://localhost/api/agent/services?q=${'x'.repeat(201)}`));
  assert.equal(searchResponse.status, 400);
  const availabilityResponse = await availability(new Request('http://localhost/api/agent/availability?businessId=test&services=one&date=2026-02-30'));
  assert.equal(availabilityResponse.status, 400);
  const missingBusiness = await availability(new Request('http://localhost/api/agent/availability?services=one&date=2026-12-01'));
  assert.equal(missingBusiness.status, 400);
});
