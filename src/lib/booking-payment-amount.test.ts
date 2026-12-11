import assert from 'node:assert/strict';
import { test } from 'node:test';
import { bookingPaymentAmount } from './booking-payment-amount';

test('calculates full and configured deposit amounts in whole tomans', () => {
  assert.equal(bookingPaymentAmount(1001, 'FULL', null), 1001);
  assert.equal(bookingPaymentAmount(1001, 'DEPOSIT', 30), 301);
  assert.equal(bookingPaymentAmount(1, 'DEPOSIT', 1), 1);
  assert.equal(bookingPaymentAmount(1001, 'DEPOSIT', 100), 1001);
  assert.equal(bookingPaymentAmount(1001, 'DEPOSIT', null), null);
  assert.equal(bookingPaymentAmount(1001, 'DEPOSIT', 101), null);
  assert.equal(bookingPaymentAmount(0, 'FULL', null), null);
});
