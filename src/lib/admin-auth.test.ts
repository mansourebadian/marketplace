import assert from 'node:assert/strict';
import { test } from 'node:test';
import { adminCodeMatches, adminDigest } from './admin-auth';

test('admin codes are bound to their challenge and factor', () => {
  const previousSecret = process.env.AUTH_SECRET;
  process.env.AUTH_SECRET = 'test-admin-auth-secret-at-least-32-characters';
  try {
    const digest = adminDigest('admin-code:challenge:email:123456');
    assert.equal(adminCodeMatches('challenge', 'email', '123456', digest), true);
    assert.equal(adminCodeMatches('challenge', 'phone1', '123456', digest), false);
    assert.equal(adminCodeMatches('another', 'email', '123456', digest), false);
    assert.equal(adminCodeMatches('challenge', 'email', '123457', digest), false);
  } finally {
    if (previousSecret === undefined) delete process.env.AUTH_SECRET;
    else process.env.AUTH_SECRET = previousSecret;
  }
});
