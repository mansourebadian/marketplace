import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readSepCallbackBody } from './sep-callback-body';

test('reads URL encoded callbacks while preserving duplicate fields', async () => {
  const request = new Request('https://example.com/callback', {
    method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded; charset=utf-8' },
    body: 'State=OK&State=failed&ResNum=one',
  });
  const form = await readSepCallbackBody(request);
  assert.deepEqual(form?.getAll('State'), ['OK', 'failed']);
});

test('rejects oversized streamed bodies even without a content length', async () => {
  const request = new Request('https://example.com/callback', {
    method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: 'a='.padEnd(16385, 'x'),
  });
  assert.equal(await readSepCallbackBody(request), null);
});

test('rejects invalid lengths and content types', async () => {
  const cases: Record<string, string>[] = [
    { 'content-type': 'application/x-www-form-urlencoded', 'content-length': '-1' },
    { 'content-type': 'application/x-www-form-urlencoded-incorrect' },
  ];
  for (const headers of cases) {
    const request = new Request('https://example.com/callback', { method: 'POST', headers, body: 'State=OK' });
    assert.equal(await readSepCallbackBody(request), null);
  }
});
