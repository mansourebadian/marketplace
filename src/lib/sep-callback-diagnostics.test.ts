import assert from 'node:assert/strict';
import { test } from 'node:test';
import { isSepDefiniteFailure, sepCallbackDiagnostics } from './sep-callback-diagnostics';

test('callback diagnostics include cancellation status without sensitive values', () => {
  const form = new FormData();
  form.set('State', 'CanceledByUser');
  form.set('Status', '1');
  form.set('ResNum', 'private-reservation');
  form.set('TerminalId', '1234');
  form.set('RefNum', 'private-reference');
  form.set('CardNumber', 'private-card');
  assert.deepEqual(sepCallbackDiagnostics(form), { state: 'CanceledByUser', status: 1, hasReference: true, hasReservationNumber: true, hasTerminalId: true, duplicateFields: [] });
});

test('only matching documented failure states without a receipt release a pending booking', () => {
  const form = new FormData();
  form.set('State', 'CanceledByUser');
  form.set('Status', '1');
  assert.equal(isSepDefiniteFailure(form), true);
  form.set('State', 'Failed');
  form.set('Status', '3');
  assert.equal(isSepDefiniteFailure(form), true);
  form.set('Status', '1');
  assert.equal(isSepDefiniteFailure(form), false);
  form.set('Status', '3');
  form.set('RefNum', 'receipt');
  assert.equal(isSepDefiniteFailure(form), false);
  form.delete('RefNum');
  form.append('status', '3');
  assert.equal(isSepDefiniteFailure(form), false);
});

test('callback diagnostics do not log untrusted or duplicate field values', () => {
  const form = new FormData();
  form.append('State', 'private-value');
  form.append('state', 'Failed');
  form.set('Status', '123456789');
  assert.deepEqual(sepCallbackDiagnostics(form), { state: 'other', status: null, hasReference: false, hasReservationNumber: false, hasTerminalId: false, duplicateFields: ['state'] });
});
