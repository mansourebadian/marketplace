import assert from 'node:assert/strict';
import { test } from 'node:test';
import { sepCallbackSignature, sepReservationNumber, signedSepCallbackUrl, verifySepCallbackSignature, verifySepReservationNumber } from './sep-callback-signature';

test('callback signature binds the request and requires a secret', () => {
  const secret = 'an-independent-secret-at-least-32-characters';
  const signature = sepCallbackSignature('request-1', secret);
  assert.equal(verifySepCallbackSignature('request-1', signature, secret), true);
  assert.equal(verifySepCallbackSignature('request-2', signature, secret), false);
  assert.equal(verifySepCallbackSignature('request-1', signature, 'short'), false);
  assert.equal(verifySepCallbackSignature('request-1', null, secret), false);
  assert.equal(verifySepCallbackSignature('request-1', 'x'.repeat(64), secret), false);
});

test('generates an HTTPS callback with a transaction-specific signature', () => {
  const secret = 'an-independent-secret-at-least-32-characters';
  const url = new URL(signedSepCallbackUrl('https://example.test/callback', 'request-1', secret));
  assert.equal(verifySepCallbackSignature('request-1', url.searchParams.get('signature'), secret), true);
  assert.throws(() => signedSepCallbackUrl('http://example.test/callback', 'request-1', secret));
  assert.throws(() => signedSepCallbackUrl('https://example.test/callback?other=1', 'request-1', secret));
});

test('signed gateway reservation numbers recover the request without a dynamic callback URL', () => {
  const secret = 'an-independent-secret-at-least-32-characters';
  const requestId = '123e4567-e89b-42d3-a456-426614174000';
  const value = sepReservationNumber(requestId, secret);
  assert.equal(value.length, 36);
  assert.equal(verifySepReservationNumber(value, secret), requestId);
  assert.equal(verifySepReservationNumber(`${value.slice(0, -1)}${value.endsWith('A') ? 'B' : 'A'}`, secret), null);
  assert.equal(verifySepReservationNumber(value, `${secret}other`), null);
  assert.equal(verifySepReservationNumber(value, 'short'), null);
  assert.throws(() => sepReservationNumber('not-a-uuid', secret));
});
