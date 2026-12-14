import assert from 'node:assert/strict';
import { test } from 'node:test';
import { bookingCustomerNames, validBookingName } from './booking-customer';

test('booking profile accepts complete names and preserves legacy names', () => {
  assert.deepEqual(bookingCustomerNames(null), { firstName: '', lastName: '' });
  assert.deepEqual(bookingCustomerNames({ firstName: null, lastName: null, name: '  زهرا  مصری ' }), { firstName: 'زهرا', lastName: 'مصری' });
  assert.deepEqual(bookingCustomerNames({ firstName: 'زهرا', lastName: null, name: null }), { firstName: 'زهرا', lastName: '' });
  assert.equal(validBookingName('   '), false);
  assert.equal(validBookingName('الف\nب'), false);
  assert.equal(validBookingName('نام خانوادگی'), true);
});
