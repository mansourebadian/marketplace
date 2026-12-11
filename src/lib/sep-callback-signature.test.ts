import assert from 'node:assert/strict';
import { test } from 'node:test';
import { sepCallbackSignature, signedSepCallbackUrl, verifySepCallbackSignature } from './sep-callback-signature';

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
